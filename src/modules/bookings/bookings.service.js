const { randomUUID } = require('crypto');
const bookingsRepo = require('./bookings.repository');
const db = require('../../config/db');
const env = require('../../config/env');
const { AppError } = require('../../middlewares/errorHandler');
const lockManager = require('../../infrastructure/lockManager');
const geospatial = require('../../infrastructure/geospatial');
const surgeEngine = require('../pricing/surge.engine');
const pricingService = require('../pricing/pricing.service');
const vouchersService = require('../vouchers/vouchers.service');
const platformRepo = require('../platform/platform.repository');
const eventBus = require('../../infrastructure/eventBus');
const smsService = require('../sms/sms.service');
const customerActivityService = require('../users/customerActivity.service');

function safeParseJson(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try {
        return JSON.parse(val);
    } catch (_) {
        return fallback;
    }
}

function buildPhoneVariants(rawPhone) {
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) return [];
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 6) return [];
    const variants = new Set([trimmed, digits]);
    if (digits.startsWith('880') && digits.length >= 13) {
        const local = `0${digits.slice(3)}`;
        variants.add(local);
        variants.add(`+${digits}`);
        variants.add(`+880${digits.slice(3)}`);
    } else if (digits.startsWith('01') && digits.length === 11) {
        variants.add(`880${digits.slice(1)}`);
        variants.add(`+880${digits.slice(1)}`);
    }
    return [...variants];
}

function normalizePhoneTail(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length < 6) return null;
    if (digits.startsWith('880') && digits.length >= 13) return `0${digits.slice(3)}`;
    return digits;
}

function redactBookingForRole(booking, role, requesterUserId = null, isCustomerOwner = false) {
    if (!booking) return booking;
    const out = { ...booking };
    const parsedMeta = safeParseJson(booking.metadataJson, null);
    if (parsedMeta && typeof parsedMeta === 'object') {
        if (parsedMeta.promoCode && !out.promoCode) out.promoCode = parsedMeta.promoCode;
        if (parsedMeta.discountAmount !== undefined && out.discountAmount === undefined) out.discountAmount = parsedMeta.discountAmount;
    }
    if (Array.isArray(booking.assignments)) {
        out.assignments = booking.assignments.map(a => ({ ...a }));
    }

    const canSeeDecoration =
        role === 'admin' ||
        (role === 'customer' && (isCustomerOwner || !requesterUserId || booking.customerId === requesterUserId));

    if (!canSeeDecoration) {
        delete out.decorationTier;
        delete out.decorationCharge;
        delete out.customerTotalPrice;
        delete out.advanceAmount;
        if (role !== 'driver' && role !== 'owner') {
            delete out.driverBalance;
        }
        delete out.advancePercent;

        if (out.carFare !== undefined && out.carFare !== null) {
            out.price = `৳${out.carFare}`;
        } else if (out.quoteStatus === 'awaiting_quote') {
            out.price = 'Awaiting Quote';
        }

        if (out.metadataJson) {
            const meta = safeParseJson(out.metadataJson, null);
            if (meta && typeof meta === 'object') {
                delete meta.decorationTier;
                delete meta.decorationCharge;
                delete meta.customerTotalPrice;
                delete meta.advanceAmount;
                delete meta.driverBalance;
                out.metadataJson = JSON.stringify(meta);
            }
        }

        if ((role === 'owner' || role === 'driver') && requesterUserId && Array.isArray(out.assignments)) {
            const allOwnerIds = new Set(booking.assignments.map(a => a.ownerId).filter(Boolean));
            const firstAssign = booking.assignments[0];
            if (firstAssign && firstAssign.ownerId && firstAssign.ownerId !== requesterUserId) {
                delete out.driverName;
                delete out.driverPhone;
                delete out.driverLicense;
                delete out.driverPhoto;
                delete out.vehicleId;
                delete out.vehicleRegistration;
            }
            out.assignments = out.assignments.filter(a => a.ownerId && a.ownerId === requesterUserId);
            if (out.assignments.length > 0 && (allOwnerIds.size > 1 || out.assignments.length < booking.assignments.length)) {
                const ownerFareSum = out.assignments.reduce((sum, a) => sum + (Number(a.rowCarFare) || 0), 0);
                if (ownerFareSum > 0) {
                    out.carFare = ownerFareSum;
                    out.price = `৳${ownerFareSum}`;
                }
            }
        }
    }

    if (role === 'public') {
        delete out.customerPhone;
        delete out.driverPhone;
    }

    return out;
}

class BookingsService {
    setSocketIO(io) {
        this.io = io;
        smsService.setSocketIO(io);
    }

    redactBookingForRole(booking, role, requesterUserId = null) {
        return redactBookingForRole(booking, role, requesterUserId);
    }

    async _resolveDriverIdsForUser(user) {
        if (!user) return [];
        const ids = new Set([user.userId]);
        const rows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]);
        for (const r of rows) ids.add(r.id);
        return Array.from(ids);
    }

    async _assertPartnerAccess(booking, user) {
        const matchesOwnerHeader = booking.ownerId === user.userId;
        const matchesOwnerAssign = Array.isArray(booking.assignments) && booking.assignments.some(a => a.ownerId === user.userId);
        if (matchesOwnerHeader || matchesOwnerAssign) return;
        const driverIds = await this._resolveDriverIdsForUser(user);
        const matchesDriverHeader = booking.driverId && driverIds.includes(booking.driverId);
        const matchesDriverAssign = Array.isArray(booking.assignments) && booking.assignments.some(a => a.driverId && driverIds.includes(a.driverId));
        if (!matchesDriverHeader && !matchesDriverAssign) {
            throw new AppError('Forbidden: Access denied to this booking', 403);
        }
    }

    async getBookings({ user, page = 1, limit = 10, status, search, includeDeleted = false, ownerId, customerId }) {
        const offset = (page - 1) * limit;

        let targetOwnerId = ownerId;
        let targetCustomerId = customerId;
        let targetDriverIds = null;

        if (user.role === 'customer') {
            const dbUser = await db.queryOne('SELECT id, phone FROM users WHERE id = ?', [user.userId]).catch(() => null);
            const phones = buildPhoneVariants(dbUser?.phone);
            targetCustomerId = phones.length > 0 ? { id: user.userId, phones } : user.userId;
        } else if (user.role === 'owner' || user.role === 'driver') {
            targetOwnerId = user.userId;
            targetDriverIds = await this._resolveDriverIdsForUser(user);
        }

        const rawData = await bookingsRepo.findAll({
            limit,
            offset,
            status,
            search,
            customerId: targetCustomerId,
            ownerId: targetOwnerId,
            driverIds: targetDriverIds,
            includeDeleted: user.role === 'admin' ? includeDeleted : false
        });

        const data = rawData.map(b => redactBookingForRole(b, user.role, user.userId, user.role === 'customer'));

        const total = await bookingsRepo.count({
            status,
            search,
            customerId: targetCustomerId,
            ownerId: targetOwnerId,
            driverIds: targetDriverIds,
            includeDeleted: user.role === 'admin' ? includeDeleted : false
        });

        return {
            data,
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil(total / limit) || 1
        };
    }

    async _isCustomerOwner(booking, user) {
        if (!booking || !user) return false;
        if (booking.customerId === user.userId) return true;
        if (!booking.customerPhone) return false;
        const dbUser = await db.queryOne('SELECT phone FROM users WHERE id = ?', [user.userId]).catch(() => null);
        const userNorm = normalizePhoneTail(dbUser?.phone);
        const bookNorm = normalizePhoneTail(booking.customerPhone);
        return Boolean(userNorm && bookNorm && userNorm === bookNorm);
    }

    async getBookingById(id, user) {
        const booking = await bookingsRepo.findById(id);
        if (!booking) {
            throw new AppError('Booking not found', 404);
        }

        const customerOwner = user && user.role === 'customer' ? await this._isCustomerOwner(booking, user) : false;
        if (user && user.role === 'customer' && !customerOwner) {
            throw new AppError('Forbidden: Access denied to this booking', 403);
        }
        if (user && (user.role === 'owner' || user.role === 'driver')) {
            await this._assertPartnerAccess(booking, user);
        }

        return redactBookingForRole(booking, user?.role || 'public', user?.userId || null, customerOwner);
    }

    async validateVehicleAndDriverAssignment(vehicleId, driverId) {
        if (!vehicleId) {
            throw new AppError('vehicleId is required for dispatch assignment', 400);
        }
        const vehicle = await db.queryOne('SELECT * FROM inventory WHERE id = ? AND deletedAt IS NULL', [vehicleId]);
        if (!vehicle) {
            throw new AppError('Vehicle not found', 404);
        }
        if (vehicle.approvalStatus && vehicle.approvalStatus !== 'approved') {
            throw new AppError('Vehicle is not approved for dispatch', 400);
        }

        const effectiveDriverId = driverId || vehicle.primaryDriverId || null;
        let driver = null;
        let isReplacementDriver = 0;

        if (effectiveDriverId) {
            driver = await db.queryOne('SELECT * FROM drivers WHERE id = ?', [effectiveDriverId]);
            if (!driver) {
                throw new AppError('Driver not found', 404);
            }
            if (driver.approvalStatus && driver.approvalStatus !== 'approved') {
                throw new AppError('Driver is not approved for dispatch', 400);
            }
            if (!driver.phone || String(driver.phone).replace(/\D/g, '').length < 5) {
                throw new AppError('Assigned driver must have a valid contact phone number registered before dispatch.', 400);
            }

            const regCase = vehicle.registrationCase || 'case_3';
            if (regCase === 'case_1' || regCase === 'case_2') {
                if (vehicle.primaryDriverId && driver.id !== vehicle.primaryDriverId) {
                    throw new AppError('Driver cannot be changed for Case 1/Case 2 locked vehicles', 400);
                }
            } else if (regCase === 'case_3') {
                if (!vehicle.organizationId && vehicle.registeredByAdminId) {
                    throw new AppError('Case 3 vehicle must belong to a registered organization', 400);
                }
                if (vehicle.organizationId) {
                    const org = await db.queryOne('SELECT id, approvalStatus FROM organizations WHERE id = ?', [vehicle.organizationId]);
                    if (!org) {
                        throw new AppError('Vehicle organization not found', 404);
                    }
                    if (org.approvalStatus === 'rejected') {
                        throw new AppError('Vehicle organization is rejected and cannot be dispatched', 400);
                    }
                    if (driver.organizationId !== vehicle.organizationId) {
                        throw new AppError('Forbidden: Replacement driver must belong to the same organization', 403);
                    }
                }
            }

            if (vehicle.primaryDriverId && driver.id !== vehicle.primaryDriverId) {
                isReplacementDriver = 1;
            }
        }

        return { vehicle, driver, isReplacementDriver };
    }

    _detectServiceType(bookingData) {
        if (bookingData.serviceType) return bookingData.serviceType;
        const s = String(bookingData.service || '').toLowerCase();
        if (s.includes('ambulance')) return 'ambulance';
        if (s.includes('event') || s.includes('wedding')) return 'event_wedding';
        return null;
    }

    async createBooking(bookingData, user) {
        const customerId = (user && user.userId) ? user.userId : (bookingData.customerId || 'cust-1');
        const dbUser = customerId ? await db.queryOne('SELECT id, name, phone FROM users WHERE id = ?', [customerId]).catch(() => null) : null;
        const customerName = bookingData.customerName || (user && user.name) || dbUser?.name || 'Valued Customer';
        const rawCustomerPhone = bookingData.customerPhone !== undefined ? String(bookingData.customerPhone).trim() : '';
        if (rawCustomerPhone && rawCustomerPhone.replace(/\D/g, '').length < 6) {
            throw new AppError('Please provide a valid customer contact phone number', 400);
        }
        const resolvedCustomerPhone = rawCustomerPhone || (dbUser?.phone ? String(dbUser.phone).trim() : '');
        if (dbUser && (!dbUser.phone || !String(dbUser.phone).trim()) && resolvedCustomerPhone) {
            await db.execute('UPDATE users SET phone = ? WHERE id = ?', [resolvedCustomerPhone, dbUser.id]).catch(() => { });
        }
        bookingData = { ...bookingData, customerPhone: resolvedCustomerPhone };
        const targetDateTime = bookingData.dateTime || 'Immediate Dispatch';
        const detectedType = this._detectServiceType(bookingData);

        // Enforce Admin "Active Services" toggle cleanly
        const svcRaw = String(bookingData.service || '').toLowerCase();
        const resolvedSvcKey = detectedType === 'ambulance' ? 'ambulance'
            : (detectedType === 'event_wedding' ? 'event_wedding'
                : (svcRaw.includes('airport') ? 'airport'
                    : (svcRaw.includes('hourly') ? 'hourly'
                        : (svcRaw.includes('intercity') ? 'intercity'
                            : (svcRaw.includes('corporate') ? 'corporate'
                                : (svcRaw.includes('tour') ? 'tour' : null))))));
        if (resolvedSvcKey) {
            const allSettings = await platformRepo.getAllSettings().catch(() => ({}));
            if (allSettings.services && allSettings.services[resolvedSvcKey] === false) {
                throw new AppError(`Service '${resolvedSvcKey}' is currently turned off by administrator.`, 400);
            }
        }

        if (bookingData.linkedBookingId) {
            const linked = await bookingsRepo.findById(bookingData.linkedBookingId);
            if (!linked) {
                throw new AppError('Linked booking not found', 404);
            }
            if (user?.role !== 'admin' && linked.customerId !== customerId) {
                throw new AppError('Forbidden: Linked booking belongs to another customer', 403);
            }
        }

        const isCategoryIntake =
            detectedType === 'ambulance' ||
            detectedType === 'event_wedding' ||
            (!bookingData.vehicle && (bookingData.vehicleRows || bookingData.rows || bookingData.ambulanceCategoryId || bookingData.requestedCategory));

        if (isCategoryIntake) {
            return await this._createStructuredCategoryBooking(bookingData, user, {
                customerId,
                customerName,
                targetDateTime,
                detectedType
            });
        }

        // Standard single-vehicle booking flow (backwards-compatible)
        let vehicleName = bookingData.vehicle;
        if (!vehicleName && bookingData.service) {
            const parts = bookingData.service.split(' - ');
            if (parts.length > 1) {
                vehicleName = parts[1].trim();
            }
        }
        if (!vehicleName) vehicleName = 'Toyota Axio';

        let car = null;
        if (bookingData.vehicleId) {
            car = await db.queryOne('SELECT * FROM inventory WHERE id = ? AND deletedAt IS NULL', [bookingData.vehicleId]);
        } else {
            car = await db.queryOne(
                "SELECT * FROM inventory WHERE name LIKE ? AND deletedAt IS NULL ORDER BY CASE WHEN approvalStatus = 'approved' OR approvalStatus IS NULL THEN 0 ELSE 1 END LIMIT 1",
                [`%${vehicleName}%`]
            );
            // Fallback: if customer selected a category label (e.g. "Standard Sedan (4 Seats)"), match an approved car in that category
            if (!car) {
                const lowerV = String(vehicleName || '').toLowerCase();
                let catHint = null;
                if (lowerV.includes('sedan') || lowerV.includes('economy') || lowerV.includes('standard') || lowerV.includes('premium')) catHint = '%Sedan%';
                else if (lowerV.includes('suv') || lowerV.includes('prado')) catHint = '%SUV%';
                else if (lowerV.includes('microbus') || lowerV.includes('hiace') || lowerV.includes('noah') || lowerV.includes('mpv')) catHint = '%Microbus%';
                if (catHint) {
                    car = await db.queryOne(
                        "SELECT * FROM inventory WHERE category LIKE ? AND deletedAt IS NULL AND (approvalStatus = 'approved' OR approvalStatus IS NULL) AND (isActive IS NULL OR isActive = 1) ORDER BY id ASC LIMIT 1",
                        [catHint]
                    );
                }
            }
        }

        if (!car) {
            throw new AppError(`Vehicle '${vehicleName}' is currently not available in our fleet.`, 404);
        }
        if (car.approvalStatus && car.approvalStatus !== 'approved') {
            throw new AppError(`Vehicle '${car.name}' is pending approval and cannot be booked yet.`, 400);
        }

        const lockKey = `booking:${car.name}:${targetDateTime}`;

        return await lockManager.withLock(lockKey, async () => {
            const conflicting = await bookingsRepo.findConflictingBooking(car.name, targetDateTime);
            if (conflicting) {
                throw new AppError('Double booking detected: This vehicle is already reserved for the selected date and time.', 409);
            }

            const pickupGeo = (bookingData.pickupLat && bookingData.pickupLng)
                ? {
                    lat: Number(bookingData.pickupLat),
                    lng: Number(bookingData.pickupLng),
                    zone: bookingData.pickupZone || geospatial.detectZone(bookingData.pickupLat, bookingData.pickupLng)
                }
                : geospatial.resolveLocation(bookingData.pickupLocation || 'Dhaka');

            const dropoffGeo = (bookingData.dropoffLat && bookingData.dropoffLng)
                ? {
                    lat: Number(bookingData.dropoffLat),
                    lng: Number(bookingData.dropoffLng),
                    zone: bookingData.dropoffZone || geospatial.detectZone(bookingData.dropoffLat, bookingData.dropoffLng)
                }
                : geospatial.resolveLocation(bookingData.dropoffLocation || 'Destination');

            let distanceKm = Math.min(5000, Math.max(0, Number(bookingData.distanceKm ?? bookingData.distance ?? 0) || 0)) || null;
            let estimatedMinutes = bookingData.estimatedMinutes;
            if (bookingData.pickupLat && bookingData.pickupLng && bookingData.dropoffLat && bookingData.dropoffLng) {
                const roadKm = geospatial.estimateRoadAdjustedKm(pickupGeo.lat, pickupGeo.lng, dropoffGeo.lat, dropoffGeo.lng);
                if (!distanceKm || distanceKm < roadKm * 0.5) {
                    distanceKm = roadKm;
                }
                estimatedMinutes = estimatedMinutes || geospatial.estimateDrivingETA(distanceKm, pickupGeo.zone);
            } else if (!distanceKm && pickupGeo.lat && dropoffGeo.lat) {
                distanceKm = geospatial.estimateRoadAdjustedKm(pickupGeo.lat, pickupGeo.lng, dropoffGeo.lat, dropoffGeo.lng);
                estimatedMinutes = geospatial.estimateDrivingETA(distanceKm, pickupGeo.zone);
            }

            const surgeData = surgeEngine.calculateSurge(pickupGeo.zone || 'Dhaka Central', targetDateTime);
            const surgeMultiplier = surgeData.multiplier || 1.0;

            const id = randomUUID();
            let numericPrice = Number(car.baseRate) || 0;
            let appliedPromoCode = null;
            let appliedDiscountAmount = 0;
            const serviceLower = String(bookingData.service || '').toLowerCase();
            const hasPricingParams = Boolean(
                bookingData.zone ||
                bookingData.distance !== undefined ||
                bookingData.distanceKm !== undefined ||
                bookingData.promoCode ||
                bookingData.is10Hour !== undefined ||
                bookingData.days !== undefined ||
                bookingData.routeId
            );
            if (hasPricingParams) {
                let pricingSvc = null;
                if (serviceLower.includes('hourly')) pricingSvc = 'hourly';
                else if (serviceLower.includes('intercity')) pricingSvc = 'intercity';
                else if (serviceLower.includes('airport')) pricingSvc = 'airport';
                else if (serviceLower.includes('corporate')) pricingSvc = 'corporate';
                else if (serviceLower.includes('tour')) pricingSvc = 'tour';

                if (pricingSvc) {
                    const calc = await pricingService.calculate({
                        service: pricingSvc,
                        category: bookingData.category || car.category,
                        zone: bookingData.zone,
                        distance: Math.min(5000, Math.max(0, Number(bookingData.distance ?? bookingData.distanceKm ?? distanceKm ?? 0) || 0)),
                        is10Hour: Boolean(bookingData.is10Hour),
                        extraHours: Math.min(48, Math.max(0, Number(bookingData.extraHours || 0) || 0)),
                        isRoundTrip: Boolean(bookingData.isRoundTrip),
                        nights: Math.min(60, Math.max(0, parseInt(bookingData.nights, 10) || 0)),
                        days: Math.max(1, parseInt(bookingData.days, 10) || 1),
                        direction: bookingData.direction,
                        isLateNight: Boolean(bookingData.isLateNight),
                        routeId: bookingData.routeId,
                        extraDays: Math.max(0, parseInt(bookingData.extraDays, 10) || 0),
                        promoCode: bookingData.promoCode,
                        userId: customerId
                    });
                    if (calc && calc.netPayable !== undefined && calc.netPayable !== null) {
                        numericPrice = Number(calc.netPayable) || numericPrice;
                    }
                    if (calc && calc.appliedVoucher && calc.discount > 0) {
                        appliedPromoCode = calc.appliedVoucher.code;
                        appliedDiscountAmount = Number(calc.discount || 0);
                        await vouchersService.recordRedemption({
                            voucherId: calc.appliedVoucher.id,
                            code: calc.appliedVoucher.code,
                            userId: customerId,
                            bookingId: id,
                            discountAmount: calc.discount
                        }).catch(() => { });
                    }
                }
            }
            const authenticPrice = `৳${numericPrice}`;
            const serviceString = bookingData.service ? (bookingData.service.includes(car.name) ? bookingData.service : `${bookingData.service} - ${car.name}`) : `Standard Rental - ${car.name}`;

            const newBooking = {
                id,
                service: serviceString,
                serviceType: detectedType,
                vehicle: car.name,
                vehicleId: car.id,
                organizationId: car.organizationId || null,
                customerName,
                customerId,
                customerPhone: bookingData.customerPhone || '',
                pickupLocation: bookingData.pickupLocation || 'Dhaka',
                dropoffLocation: bookingData.dropoffLocation || 'Destination',
                ownerId: car.ownerId || null,
                price: authenticPrice,
                carFare: numericPrice,
                customerTotalPrice: numericPrice,
                quoteStatus: 'priced',
                status: 'Pending',
                dateTime: targetDateTime,
                createdAt: new Date().toISOString(),
                pickupLat: pickupGeo.lat || null,
                pickupLng: pickupGeo.lng || null,
                dropoffLat: dropoffGeo.lat || null,
                dropoffLng: dropoffGeo.lng || null,
                distanceKm: distanceKm || null,
                estimatedMinutes: estimatedMinutes || null,
                surgeMultiplier,
                linkedBookingId: bookingData.linkedBookingId || null,
                metadataJson: appliedPromoCode ? JSON.stringify({ promoCode: appliedPromoCode, discountAmount: appliedDiscountAmount }) : null,
                paymentMethod: bookingData.paymentMethod || null,
                transactionRef: bookingData.transactionRef || null,
                paymentStatus: 'unpaid',
                paymentMode: bookingData.paymentMode || (String(bookingData.paymentMethod || '').toLowerCase().includes('cash') ? 'cash' : null)
            };

            const created = await bookingsRepo.create(newBooking);
            await this._emitCreatedSideEffects(created, car.name, customerName, newBooking.customerPhone, newBooking.pickupLocation, newBooking.dropoffLocation, targetDateTime);
            return redactBookingForRole(created, user?.role || 'customer', customerId);
        });
    }

    async _createStructuredCategoryBooking(bookingData, user, { customerId, customerName, targetDateTime, detectedType }) {
        const id = randomUUID();
        const now = new Date().toISOString();
        const pickupLocation = bookingData.pickupLocation || 'Dhaka';
        const dropoffLocation = bookingData.dropoffLocation || 'Destination';

        const pickupGeo = geospatial.resolveLocation(pickupLocation);
        const dropoffGeo = geospatial.resolveLocation(dropoffLocation);
        const clampedDistance = Math.min(5000, Math.max(0, Number(bookingData.distance ?? bookingData.distanceKm ?? 0) || 0));
        const clampedNights = Math.min(60, Math.max(0, parseInt(bookingData.nights, 10) || 0));
        const clampedExtraHours = Math.min(48, Math.max(0, Number(bookingData.extraHours || 0) || 0));
        const distanceKm = clampedDistance ||
            (pickupGeo.lat && dropoffGeo.lat ? geospatial.haversineDistance(pickupGeo.lat, pickupGeo.lng, dropoffGeo.lat, dropoffGeo.lng) : 0);

        let newBooking = {
            id,
            service: bookingData.service,
            serviceType: detectedType || 'custom',
            subType: bookingData.subType || null,
            customerName,
            customerId,
            customerPhone: bookingData.customerPhone || '',
            pickupLocation,
            dropoffLocation,
            ownerId: null,
            status: 'Pending',
            dateTime: targetDateTime,
            createdAt: now,
            pickupLat: pickupGeo.lat || null,
            pickupLng: pickupGeo.lng || null,
            dropoffLat: dropoffGeo.lat || null,
            dropoffLng: dropoffGeo.lng || null,
            distanceKm: distanceKm || null,
            surgeMultiplier: 1.0,
            linkedBookingId: bookingData.linkedBookingId || null,
            approximateGuestCount: bookingData.approximateGuestCount !== undefined ? Number(bookingData.approximateGuestCount) : null,
            paymentMethod: bookingData.paymentMethod || null,
            transactionRef: bookingData.transactionRef || null,
            paymentStatus: 'unpaid',
            paymentMode: bookingData.paymentMode || (String(bookingData.paymentMethod || '').toLowerCase().includes('cash') ? 'cash' : null)
        };

        let assignmentsToInsert = [];

        if (detectedType === 'ambulance') {
            const ambCatId = bookingData.ambulanceCategoryId || bookingData.category || bookingData.requestedCategory;
            const calc = await pricingService.calculate({
                service: 'ambulance',
                ambulanceCategoryId: ambCatId,
                distance: clampedDistance,
                isRoundTrip: Boolean(bookingData.isRoundTrip),
                nights: clampedNights,
                promoCode: bookingData.promoCode,
                userId: customerId
            });

            if (calc && calc.appliedVoucher && calc.discount > 0) {
                await vouchersService.recordRedemption({
                    voucherId: calc.appliedVoucher.id,
                    code: calc.appliedVoucher.code,
                    userId: customerId,
                    bookingId: id,
                    discountAmount: calc.discount
                }).catch(() => { });
            }

            newBooking = {
                ...newBooking,
                service: bookingData.service || `Ambulance Service - ${calc.category}`,
                vehicle: calc.category,
                ambulanceCategoryId: calc.categoryId,
                quoteStatus: 'priced',
                carFare: calc.netPayable,
                customerTotalPrice: calc.netPayable,
                price: `৳${calc.netPayable}`,
                totalCars: 1,
                metadataJson: JSON.stringify({
                    categoryId: calc.categoryId,
                    isRoundTrip: Boolean(bookingData.isRoundTrip),
                    nights: clampedNights,
                    equipmentNeeds: bookingData.equipmentNeeds || [],
                    ...(calc?.appliedVoucher ? { promoCode: calc.appliedVoucher.code, discountAmount: calc.discount } : {})
                })
            };

            assignmentsToInsert.push({
                id: `asgn-${randomUUID().slice(0, 8)}`,
                bookingId: id,
                rowIndex: 0,
                slotIndex: 0,
                requestedCategory: calc.categoryId,
                status: 'pending',
                createdAt: now,
                updatedAt: now
            });
        } else if (detectedType === 'event_wedding') {
            const subType = bookingData.subType || 'wedding_groom';
            const rows = Array.isArray(bookingData.vehicleRows) && bookingData.vehicleRows.length > 0
                ? bookingData.vehicleRows
                : (Array.isArray(bookingData.rows) && bookingData.rows.length > 0
                    ? bookingData.rows
                    : [{ category: bookingData.category || bookingData.requestedCategory || 'sedan_economy', quantity: Math.min(50, Math.max(1, parseInt(bookingData.quantity, 10) || 1)) }]);

            const calc = await pricingService.calculate({
                service: 'event_wedding',
                subType,
                rows,
                pickupLocation,
                dropoffLocation,
                isInsideDhaka: bookingData.isInsideDhaka,
                distance: clampedDistance,
                isRoundTrip: Boolean(bookingData.isRoundTrip),
                nights: clampedNights,
                is10Hour: Boolean(bookingData.is10Hour),
                extraHours: clampedExtraHours,
                decorationTier: bookingData.decorationTier || 'none',
                promoCode: bookingData.promoCode,
                userId: customerId
            });

            if (calc && !calc.quoteRequired && calc.appliedVoucher && calc.discount > 0) {
                await vouchersService.recordRedemption({
                    voucherId: calc.appliedVoucher.id,
                    code: calc.appliedVoucher.code,
                    userId: customerId,
                    bookingId: id,
                    discountAmount: calc.discount
                }).catch(() => { });
            }

            const totalCars = calc.totalCars;
            const summaryLabel = rows.map(r => `${r.quantity || 1}x ${r.category}`).join(', ');

            if (calc.quoteRequired) {
                newBooking = {
                    ...newBooking,
                    service: bookingData.service || `Event & Wedding (${subType})`,
                    subType,
                    vehicle: summaryLabel,
                    isInsideDhaka: calc.isInsideDhaka,
                    totalCars,
                    quoteStatus: 'awaiting_quote',
                    price: 'Awaiting Quote',
                    carFare: null,
                    decorationTier: 'none',
                    decorationCharge: 0,
                    advancePercent: 0,
                    advanceAmount: 0,
                    driverBalance: 0,
                    customerTotalPrice: null,
                    metadataJson: JSON.stringify({ vehicleRows: rows, quoteRequired: true })
                };
            } else {
                newBooking = {
                    ...newBooking,
                    service: bookingData.service || `Event & Wedding (${subType})`,
                    subType,
                    vehicle: summaryLabel,
                    isInsideDhaka: calc.isInsideDhaka,
                    totalCars: 1,
                    quoteStatus: 'priced',
                    price: `৳${calc.carFare}`,
                    carFare: calc.carFare,
                    decorationTier: calc.decorationTier,
                    decorationCharge: calc.decorationCharge,
                    advancePercent: calc.carAdvancePercent,
                    advanceAmount: calc.advanceAmount,
                    driverBalance: calc.driverBalance,
                    customerTotalPrice: calc.netPayable,
                    metadataJson: JSON.stringify({
                        vehicleRows: rows,
                        pricingSource: calc.pricingSource,
                        decorationTier: calc.decorationTier,
                        decorationCharge: calc.decorationCharge,
                        customerTotalPrice: calc.netPayable
                    })
                };
            }

            rows.forEach((r, rowIndex) => {
                const qty = Math.max(1, Number(r.quantity) || 1);
                for (let slotIndex = 0; slotIndex < qty; slotIndex++) {
                    assignmentsToInsert.push({
                        id: `asgn-${randomUUID().slice(0, 8)}`,
                        bookingId: id,
                        rowIndex,
                        slotIndex,
                        requestedCategory: r.category,
                        status: 'pending',
                        createdAt: now,
                        updatedAt: now
                    });
                }
            });
        } else {
            const reqCat = bookingData.requestedCategory || bookingData.category || 'Standard';
            newBooking = {
                ...newBooking,
                vehicle: reqCat,
                price: 'Awaiting Quote',
                carFare: null,
                customerTotalPrice: null,
                quoteStatus: 'awaiting_quote'
            };
        }

        const fullCreated = await db.transaction(async (tx) => {
            await bookingsRepo.create(newBooking, tx);
            if (assignmentsToInsert.length > 0) {
                await bookingsRepo.createAssignments(assignmentsToInsert, tx);
            }
            return await bookingsRepo.findById(id, tx);
        });

        await this._emitCreatedSideEffects(
            fullCreated,
            fullCreated.vehicle,
            customerName,
            fullCreated.customerPhone,
            pickupLocation,
            dropoffLocation,
            targetDateTime
        );

        return redactBookingForRole(fullCreated, user?.role || 'customer', customerId);
    }

    async _emitCreatedSideEffects(created, vehicleLabel, customerName, customerPhone, pickupLocation, dropoffLocation, targetDateTime) {
        const custPhone = customerPhone || '';
        await db.execute(
            `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [
                `notif-${randomUUID().slice(0, 8)}`,
                'admin',
                'New Booking Received',
                `Booking #${created.id.slice(0, 8)} for ${vehicleLabel} by ${customerName} (${custPhone}).`,
                'success',
                new Date().toISOString()
            ]
        );

        await customerActivityService.recordActivity({
            customerId: created.customerId,
            bookingId: created.id,
            activityType: 'BOOKING_CREATED',
            title: `Booked ${created.service || 'Car Service'} (${vehicleLabel})`,
            description: `${pickupLocation || 'Pickup'} → ${dropoffLocation || 'Destination'} · Scheduled: ${targetDateTime}`,
            serviceType: created.service || null,
            vehicleName: vehicleLabel || null,
            pickupLocation: pickupLocation || null,
            dropoffLocation: dropoffLocation || null,
            amount: created.price || (created.customerTotalPrice ? `৳${created.customerTotalPrice}` : null),
            status: created.status || 'Pending',
            actorId: created.customerId,
            actorRole: 'customer',
            metadata: {
                bookingId: created.id,
                totalCars: created.totalCars || 1,
                subType: created.subType || null,
                quoteStatus: created.quoteStatus || null
            }
        });

        const ownerSafe = redactBookingForRole(created, 'owner');
        if (created.ownerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    created.ownerId,
                    'New Booking Request',
                    `New booking #${created.id.slice(0, 8)} for ${vehicleLabel} on ${targetDateTime}. Car fare: ${ownerSafe.price}.`,
                    'info',
                    new Date().toISOString()
                ]
            );
        }

        await eventBus.publish('booking:created', ownerSafe, {
            room: created.ownerId ? `owner_${created.ownerId}` : 'admin',
            broadcastWs: true
        });

        if (this.io) {
            this.io.to('admin').emit('booking_created', created);
            if (created.ownerId) this.io.to(`owner_${created.ownerId}`).emit('booking_created', ownerSafe);
            if (created.customerId) this.io.to(`user_${created.customerId}`).emit('booking_created', redactBookingForRole(created, 'customer', created.customerId));
        }
    }

    async assignBooking(bookingId, { vehicleId, driverId, assignmentId, rowIndex, slotIndex, rowCarFare }, user) {
        const existing = await bookingsRepo.findById(bookingId);
        if (!existing) throw new AppError('Booking not found', 404);

        const { vehicle, driver, isReplacementDriver } = await this.validateVehicleAndDriverAssignment(vehicleId, driverId);
        const now = new Date().toISOString();

        let targetAssignment = null;
        if (assignmentId) {
            targetAssignment = (existing.assignments || []).find(a => a.id === assignmentId);
            if (!targetAssignment) throw new AppError('Assignment slot not found', 404);
        } else if (rowIndex !== undefined && slotIndex !== undefined) {
            targetAssignment = (existing.assignments || []).find(a => a.rowIndex === rowIndex && a.slotIndex === slotIndex);
        } else if (existing.assignments && existing.assignments.length > 0) {
            targetAssignment = existing.assignments.find(a => !a.vehicleId) || existing.assignments[0];
        }

        if (targetAssignment) {
            await bookingsRepo.updateAssignment(targetAssignment.id, {
                vehicleId: vehicle.id,
                vehicleName: vehicle.name,
                driverId: driver ? driver.id : null,
                driverName: driver ? driver.name : null,
                driverPhone: driver ? driver.phone : null,
                organizationId: vehicle.organizationId || null,
                ownerId: vehicle.ownerId || null,
                isReplacementDriver,
                rowCarFare: rowCarFare !== undefined ? rowCarFare : targetAssignment.rowCarFare,
                status: 'assigned',
                updatedAt: now
            });
        } else {
            await bookingsRepo.createAssignments([{
                id: `asgn-${randomUUID().slice(0, 8)}`,
                bookingId,
                rowIndex: 0,
                slotIndex: 0,
                requestedCategory: vehicle.category,
                vehicleId: vehicle.id,
                vehicleName: vehicle.name,
                driverId: driver ? driver.id : null,
                driverName: driver ? driver.name : null,
                driverPhone: driver ? driver.phone : null,
                organizationId: vehicle.organizationId || null,
                ownerId: vehicle.ownerId || null,
                isReplacementDriver,
                rowCarFare: rowCarFare ?? existing.carFare ?? 0,
                status: 'assigned',
                createdAt: now,
                updatedAt: now
            }]);
        }

        const shouldUpdateHeader = !targetAssignment || (targetAssignment.rowIndex === 0 && targetAssignment.slotIndex === 0) || (existing.totalCars || 1) <= 1;
        let updated = await bookingsRepo.findById(bookingId);
        if (shouldUpdateHeader) {
            updated = await bookingsRepo.updateFields(bookingId, {
                vehicleId: vehicle.id,
                vehicle: vehicle.name,
                driverId: driver ? driver.id : null,
                driverName: driver ? driver.name : null,
                driverPhone: driver ? driver.phone : null,
                organizationId: vehicle.organizationId || null,
                ownerId: vehicle.ownerId || existing.ownerId,
                isReplacementDriver
            });
        }

        await this._emitDispatchNotifications(updated, vehicle, driver, isReplacementDriver, false);
        await customerActivityService.recordActivity({
            customerId: updated.customerId,
            bookingId: updated.id,
            activityType: 'DRIVER_ASSIGNED',
            title: `Vehicle & Chauffeur Assigned (${vehicle.name})`,
            description: `Vehicle: ${vehicle.name} · Driver: ${driver ? driver.name : 'Assigned'} (${driver?.phone || 'N/A'})`,
            serviceType: updated.service || null,
            vehicleName: vehicle.name,
            pickupLocation: updated.pickupLocation || null,
            dropoffLocation: updated.dropoffLocation || null,
            amount: updated.price || null,
            status: updated.status || 'Confirmed',
            actorId: user?.userId || null,
            actorRole: user?.role || 'admin'
        });

        return redactBookingForRole(updated, user.role, user.userId);
    }

    async swapDriver(bookingId, { driverId, assignmentId }, user) {
        const existing = await bookingsRepo.findById(bookingId);
        if (!existing) throw new AppError('Booking not found', 404);

        let targetAssignment = null;
        if (assignmentId) {
            targetAssignment = (existing.assignments || []).find(a => a.id === assignmentId);
            if (!targetAssignment) throw new AppError('Assignment slot not found', 404);
        } else if (existing.assignments && existing.assignments.length > 0) {
            targetAssignment = existing.assignments.find(a => a.vehicleId) || existing.assignments[0];
        }

        const targetVehicleId = targetAssignment?.vehicleId || existing.vehicleId;
        if (!targetVehicleId) {
            throw new AppError('Assign a vehicle before swapping driver', 400);
        }

        const { vehicle, driver, isReplacementDriver } = await this.validateVehicleAndDriverAssignment(targetVehicleId, driverId);
        const now = new Date().toISOString();

        if (targetAssignment) {
            await bookingsRepo.updateAssignment(targetAssignment.id, {
                driverId: driver.id,
                driverName: driver.name,
                driverPhone: driver.phone,
                isReplacementDriver,
                updatedAt: now
            });
        }

        const shouldUpdateHeader = !targetAssignment || targetAssignment.vehicleId === existing.vehicleId || (existing.totalCars || 1) <= 1;
        let updated = await bookingsRepo.findById(bookingId);
        if (shouldUpdateHeader) {
            updated = await bookingsRepo.updateFields(bookingId, {
                driverId: driver.id,
                driverName: driver.name,
                driverPhone: driver.phone,
                isReplacementDriver
            });
        }

        await this._emitDispatchNotifications(updated, vehicle, driver, isReplacementDriver, true);
        await customerActivityService.recordActivity({
            customerId: updated.customerId,
            bookingId: updated.id,
            activityType: 'BOOKING_DRIVER_SWAPPED',
            title: `Driver Swapped: ${driver.name}`,
            description: `${updated.service || 'Car Booking'} (${vehicle.name}) assigned to ${driver.name} (${driver.phone})`,
            serviceType: updated.service || null,
            vehicleName: vehicle.name || updated.vehicle || null,
            pickupLocation: updated.pickupLocation || null,
            dropoffLocation: updated.dropoffLocation || null,
            amount: updated.price || null,
            status: updated.status,
            actorId: user?.userId || null,
            actorRole: user?.role || null
        });

        return redactBookingForRole(updated, user.role, user.userId);
    }

    async _emitDispatchNotifications(booking, vehicle, driver, isReplacementDriver, isSwap) {
        const driverText = driver ? `${driver.name} (${driver.phone})` : 'Driver pending';
        const swapTag = isReplacementDriver ? ' [Replacement Driver]' : '';

        if (booking.customerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    booking.customerId,
                    isSwap ? 'Driver Updated for Your Trip' : 'Vehicle & Driver Assigned',
                    `Booking #${booking.id.slice(0, 8)}: Vehicle ${vehicle.name} (${vehicle.registration || 'Verified'}), Driver: ${driverText}${swapTag}.`,
                    'info',
                    new Date().toISOString()
                ]
            );
        }

        const ownerSafe = redactBookingForRole(booking, 'owner');
        if (vehicle.ownerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    vehicle.ownerId,
                    isSwap ? 'Driver Swapped' : 'Vehicle Dispatched',
                    `Trip #${booking.id.slice(0, 8)} (${vehicle.name}) ${isSwap ? 'driver changed to' : 'assigned with'} ${driverText}. Car fare: ${ownerSafe.price}.`,
                    'info',
                    new Date().toISOString()
                ]
            );
        }

        await eventBus.publish(isSwap ? 'booking:driver_swapped' : 'booking:assigned', ownerSafe, {
            room: `user_${booking.customerId}`,
            broadcastWs: true
        });
        if (this.io) {
            this.io.to('admin').emit('booking_updated', { id: booking.id, status: booking.status });
            if (booking.ownerId) this.io.to(`owner_${booking.ownerId}`).emit('booking_updated', ownerSafe);
            if (booking.customerId) this.io.to(`user_${booking.customerId}`).emit('booking_updated', redactBookingForRole(booking, 'customer', booking.customerId));
            const drvUserId = driver?.userId || (driver?.id ? (await db.queryOne('SELECT userId FROM drivers WHERE id = ?', [driver.id]).catch(() => null))?.userId : null);
            if (drvUserId) {
                const driverSafe = redactBookingForRole(booking, 'driver', drvUserId);
                this.io.to(`user_${drvUserId}`).to(`driver_${drvUserId}`).emit('booking_updated', driverSafe);
                await db.execute(
                    `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                     VALUES (?, ?, ?, ?, 'info', 0, ?)`,
                    [
                        `notif-${randomUUID().slice(0, 8)}`,
                        drvUserId,
                        'New Trip Assigned',
                        `You have been assigned to Booking #${booking.id.slice(0, 8)} (${booking.vehicle || booking.service || 'Trip'}) at ${booking.dateTime || 'Scheduled'}.`,
                        new Date().toISOString()
                    ]
                ).catch(() => { });
            }
            if (isSwap) {
                const swapEvent = {
                    bookingId: booking.id,
                    vehicleId: vehicle.id,
                    driverId: driver?.id || null,
                    driverName: driver?.name || null,
                    isReplacementDriver: Boolean(isReplacementDriver)
                };
                this.io.to('admin').emit('driver_swapped', swapEvent);
                if (booking.ownerId) this.io.to(`owner_${booking.ownerId}`).emit('driver_swapped', swapEvent);
                if (booking.customerId) this.io.to(`user_${booking.customerId}`).emit('driver_swapped', swapEvent);
                if (drvUserId) this.io.to(`user_${drvUserId}`).to(`driver_${drvUserId}`).emit('driver_swapped', swapEvent);
            }
        }
    }

    async quoteBooking(bookingId, { carFare, decorationCharge, decorationTier, advancePercent }, user) {
        const existing = await bookingsRepo.findById(bookingId);
        if (!existing) throw new AppError('Booking not found', 404);

        const decCharge = decorationCharge !== undefined ? Number(decorationCharge) : Number(existing.decorationCharge || 0);
        if (decCharge > 0 && existing.subType !== 'wedding_groom') {
            throw new AppError('Decoration charge can only be applied to Wedding Groom Car bookings', 400);
        }

        const config = await pricingService.getConfig();
        const advPct = Number(advancePercent ?? existing.advancePercent ?? config.eventWedding?.carAdvancePercent ?? 25);
        const carAdvance = Math.round(carFare * (advPct / 100));
        const advanceAmount = carAdvance + decCharge;
        const driverBalance = Math.max(0, carFare - carAdvance);
        const customerTotalPrice = carFare + decCharge;
        const decTier = decorationTier || (decCharge > 0 ? (existing.decorationTier || 'standard') : (existing.decorationTier || 'none'));

        const updated = await bookingsRepo.updateFields(bookingId, {
            quoteStatus: 'quoted',
            carFare,
            decorationTier: decTier,
            decorationCharge: decCharge,
            advancePercent: advPct,
            advanceAmount,
            driverBalance,
            customerTotalPrice,
            price: `৳${carFare}`
        });

        if (existing.customerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    existing.customerId,
                    'Custom Quote Ready',
                    `Your quote for booking #${bookingId.slice(0, 8)} is ready. Total: ৳${customerTotalPrice}. Advance required: ৳${advanceAmount}.`,
                    'success',
                    new Date().toISOString()
                ]
            );
        }

        if (this.io) {
            this.io.to('admin').emit('booking_updated', { id: updated.id, quoteStatus: updated.quoteStatus });
            if (updated.customerId) this.io.to(`user_${updated.customerId}`).emit('booking_updated', redactBookingForRole(updated, 'customer', updated.customerId));
        }

        await customerActivityService.recordActivity({
            customerId: updated.customerId,
            bookingId: updated.id,
            activityType: `BOOKING_${String(updated.status || 'UPDATED').toUpperCase().replace(/\s+/g, '_')}`,
            title: `Trip Status Changed to ${updated.status}`,
            description: `${updated.service || 'Car Booking'} (${updated.vehicle || 'Standard'}) · ${updated.pickupLocation || 'Pickup'} → ${updated.dropoffLocation || 'Destination'}`,
            serviceType: updated.service || null,
            vehicleName: updated.vehicle || null,
            pickupLocation: updated.pickupLocation || null,
            dropoffLocation: updated.dropoffLocation || null,
            amount: updated.price || null,
            status: updated.status,
            actorId: user?.userId || null,
            actorRole: user?.role || null
        });

        return redactBookingForRole(updated, user.role, user.userId);
    }

    async confirmQuote(bookingId, payload, user) {
        const existing = await bookingsRepo.findById(bookingId);
        if (!existing) throw new AppError('Booking not found', 404);

        if (user.role !== 'admin' && existing.customerId !== user.userId) {
            throw new AppError('Forbidden: You can only confirm your own quotes', 403);
        }
        if (existing.quoteStatus === 'awaiting_quote') {
            throw new AppError('Quote has not been priced by admin yet', 400);
        }
        if (existing.quoteStatus === 'confirmed') {
            return redactBookingForRole(existing, user.role, user.userId);
        }

        const updatePayload = {
            quoteStatus: 'confirmed',
            status: 'Confirmed'
        };
        if (payload?.paymentMethod) updatePayload.paymentMethod = String(payload.paymentMethod).slice(0, 60);
        if (payload?.transactionRef) updatePayload.transactionRef = String(payload.transactionRef).slice(0, 120);
        if (user.role === 'admin' && payload?.advancePaid !== undefined && Number(payload.advancePaid) >= 0) {
            updatePayload.advanceAmount = Number(payload.advancePaid);
        }

        const updated = await bookingsRepo.updateFields(bookingId, updatePayload);

        await db.execute(
            `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [
                `notif-${randomUUID().slice(0, 8)}`,
                'admin',
                'Customer Confirmed Quote',
                `Booking #${bookingId.slice(0, 8)} quote confirmed by ${existing.customerName}. Advance: ৳${updated.advanceAmount || 0}.`,
                'success',
                new Date().toISOString()
            ]
        );

        const ownerSafe = redactBookingForRole(updated, 'owner');
        if (updated.ownerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    updated.ownerId,
                    'Booking Confirmed',
                    `Booking #${bookingId.slice(0, 8)} is confirmed. Car fare: ${ownerSafe.price}.`,
                    'success',
                    new Date().toISOString()
                ]
            );
        }

        if (this.io) {
            this.io.to('admin').emit('booking_updated', { id: updated.id, status: updated.status, quoteStatus: updated.quoteStatus });
            if (updated.ownerId) this.io.to(`owner_${updated.ownerId}`).emit('booking_updated', ownerSafe);
            if (updated.customerId) this.io.to(`user_${updated.customerId}`).emit('booking_updated', redactBookingForRole(updated, 'customer', updated.customerId));
        }

        await customerActivityService.recordActivity({
            customerId: updated.customerId,
            bookingId: updated.id,
            activityType: `BOOKING_${String(updated.status || 'UPDATED').toUpperCase().replace(/\s+/g, '_')}`,
            title: `Trip Status Changed to ${updated.status}`,
            description: `${updated.service || 'Car Booking'} (${updated.vehicle || 'Standard'}) · ${updated.pickupLocation || 'Pickup'} → ${updated.dropoffLocation || 'Destination'}`,
            serviceType: updated.service || null,
            vehicleName: updated.vehicle || null,
            pickupLocation: updated.pickupLocation || null,
            dropoffLocation: updated.dropoffLocation || null,
            amount: updated.price || null,
            status: updated.status,
            actorId: user?.userId || null,
            actorRole: user?.role || null
        });

        return redactBookingForRole(updated, user.role, user.userId);
    }

    async updateStatus(id, newStatus, user) {
        const existing = await bookingsRepo.findById(id);
        if (!existing || existing.deletedAt) {
            throw new AppError('Booking not found', 404);
        }

        if (user.role === 'customer' && !(await this._isCustomerOwner(existing, user))) {
            throw new AppError('Forbidden: You can only update your own bookings.', 403);
        }
        if (user.role === 'owner' || user.role === 'driver') {
            await this._assertPartnerAccess(existing, user);
        }

        const isObjectPayload = typeof newStatus === 'object' && newStatus !== null;
        if (user.role !== 'admin' && isObjectPayload) {
            const privilegedKeys = [
                'carFare', 'decorationCharge', 'decorationTier', 'quoteStatus',
                'advanceAmount', 'driverBalance', 'customerTotalPrice', 'price',
                'ownerId', 'isReplacementDriver', 'organizationId',
                'vehicleId', 'driverId', 'driverName', 'driverPhone', 'vehicle', 'assignmentId'
            ];
            for (const key of privilegedKeys) {
                if (newStatus[key] !== undefined) {
                    throw new AppError('Forbidden: Only administrators can modify privileged booking or dispatch fields.', 403);
                }
            }
        }

        const requestedStatus = typeof newStatus === 'string' ? newStatus : newStatus?.status;
        const validStatuses = ['Pending', 'Confirmed', 'In Progress', 'Ongoing', 'Completed', 'Cancelled'];
        if (requestedStatus !== undefined && !validStatuses.includes(requestedStatus)) {
            throw new AppError(`Invalid booking status: ${requestedStatus}`, 400);
        }

        const statusStr = requestedStatus || existing.status;

        if (user.role === 'customer' && statusStr !== 'Cancelled') {
            throw new AppError('Forbidden: Customers can only cancel their own bookings.', 403);
        }

        const allowedTransitions = {
            'Pending': ['Pending', 'Confirmed', 'In Progress', 'Ongoing', 'Completed', 'Cancelled'],
            'Confirmed': ['Confirmed', 'In Progress', 'Ongoing', 'Completed', 'Cancelled'],
            'In Progress': ['In Progress', 'Ongoing', 'Completed', 'Cancelled'],
            'Ongoing': ['Ongoing', 'In Progress', 'Completed', 'Cancelled'],
            'Completed': ['Completed'],
            'Cancelled': ['Cancelled']
        };
        const currentStatus = existing.status || 'Pending';
        const allowedNext = allowedTransitions[currentStatus] || validStatuses;
        if (!allowedNext.includes(statusStr)) {
            throw new AppError(`Illegal state transition from ${currentStatus} to ${statusStr}`, 400);
        }

        let updatePayload;
        if (user.role !== 'admin') {
            updatePayload = { status: statusStr };
        } else if (isObjectPayload && (newStatus.vehicleId || newStatus.driverId)) {
            const targetVehicleId = newStatus.vehicleId || existing.vehicleId;
            const { vehicle, driver, isReplacementDriver } = await this.validateVehicleAndDriverAssignment(targetVehicleId, newStatus.driverId);
            updatePayload = {
                status: statusStr,
                vehicleId: vehicle.id,
                vehicle: vehicle.name,
                organizationId: vehicle.organizationId || null,
                ownerId: vehicle.ownerId || existing.ownerId,
                isReplacementDriver,
                ...(driver ? {
                    driverId: driver.id,
                    driverName: driver.name,
                    driverPhone: driver.phone
                } : {})
            };
        } else {
            updatePayload = { status: statusStr };
        }

        const updated = await bookingsRepo.updateStatus(id, updatePayload);

        if (existing.customerId) {
            const driverInfo = typeof updatePayload === 'object' && updatePayload.driverName
                ? ` Assigned Driver: ${updatePayload.driverName} (${updatePayload.driverPhone || 'Contact assigned'}).`
                : '';
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    existing.customerId,
                    `Trip Status Updated: ${statusStr}`,
                    `Your booking for ${existing.vehicle || existing.service} is now marked as ${statusStr}.${driverInfo}`,
                    statusStr === 'Confirmed' ? 'success' : 'info',
                    new Date().toISOString()
                ]
            );
        }

        if (typeof updatePayload === 'object' && updatePayload.driverName) {
            const driverPhone = updatePayload.driverPhone || '';
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    'admin',
                    'Driver Assigned',
                    `Trip #${id.slice(0, 8)} assigned to chauffeur ${updatePayload.driverName} (${driverPhone}). Portal notification dispatched.`,
                    'success',
                    new Date().toISOString()
                ]
            );
        }

        const ownerSafe = redactBookingForRole(updated, 'owner');

        await eventBus.publish('booking:status_updated', ownerSafe, {
            room: `user_${existing.customerId}`,
            broadcastWs: true
        });

        if (this.io) {
            this.io.to('admin').emit('booking_updated', { id: updated.id, status: updated.status });
            if (updated.ownerId) this.io.to(`owner_${updated.ownerId}`).emit('booking_updated', ownerSafe);
            if (updated.customerId) this.io.to(`user_${updated.customerId}`).emit('booking_updated', redactBookingForRole(updated, 'customer', updated.customerId));
            if (updated.driverId) {
                const drvRow = await db.queryOne('SELECT userId FROM drivers WHERE id = ?', [updated.driverId]).catch(() => null);
                const drvTarget = drvRow?.userId || updated.driverId;
                this.io.to(`user_${drvTarget}`).to(`driver_${drvTarget}`).emit('booking_updated', redactBookingForRole(updated, 'driver', drvTarget));
            }
        }

        await customerActivityService.recordActivity({
            customerId: updated.customerId,
            bookingId: updated.id,
            activityType: `BOOKING_${String(updated.status || 'UPDATED').toUpperCase().replace(/\s+/g, '_')}`,
            title: `Trip Status Changed to ${updated.status}`,
            description: `${updated.service || 'Car Booking'} (${updated.vehicle || 'Standard'}) · ${updated.pickupLocation || 'Pickup'} → ${updated.dropoffLocation || 'Destination'}`,
            serviceType: updated.service || null,
            vehicleName: updated.vehicle || null,
            pickupLocation: updated.pickupLocation || null,
            dropoffLocation: updated.dropoffLocation || null,
            amount: updated.price || null,
            status: updated.status,
            actorId: user?.userId || null,
            actorRole: user?.role || null
        });

        return redactBookingForRole(updated, user.role, user.userId);
    }

    async deleteBooking(id, user) {
        const existing = await bookingsRepo.findById(id);
        if (!existing) {
            throw new AppError('Booking not found', 404);
        }

        if (user.role === 'driver') {
            throw new AppError('Forbidden: Drivers cannot delete bookings.', 403);
        }
        if (user.role === 'customer' && existing.customerId !== user.userId) {
            throw new AppError('Forbidden', 403);
        }
        if (user.role === 'owner') {
            await this._assertOwnerAccess(existing, user);
        }

        await bookingsRepo.softDelete(id);
        await customerActivityService.recordActivity({
            customerId: existing.customerId,
            bookingId: existing.id,
            activityType: 'BOOKING_DELETED',
            title: `Booking #${existing.id.slice(0, 8)} Removed`,
            description: `${existing.service || 'Car Booking'} (${existing.vehicle || 'Standard'}) archived`,
            serviceType: existing.service || null,
            vehicleName: existing.vehicle || null,
            amount: existing.price || null,
            status: 'Deleted',
            actorId: user?.userId || null,
            actorRole: user?.role || null
        });
        return { success: true };
    }

    async restoreBooking(id, user) {
        if (user.role !== 'admin') {
            throw new AppError('Forbidden: Only administrators can restore deleted bookings.', 403);
        }
        const restored = await bookingsRepo.restore(id);
        if (!restored) {
            throw new AppError('Booking not found', 404);
        }
        return redactBookingForRole(restored, user.role, user.userId);
    }
}

module.exports = new BookingsService();
