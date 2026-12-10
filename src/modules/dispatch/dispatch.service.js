/**
 * Enterprise Dispatch & Fleet Matching Service
 * High-performance nearest-neighbor dispatching, OSRM road routing,
 * live car-to-customer tracking, and multi-provider geocoding.
 */

const db = require('../../config/db');
const cache = require('../../infrastructure/cache');
const geospatial = require('../../infrastructure/geospatial');
const surgeEngine = require('../pricing/surge.engine');
const pricingService = require('../pricing/pricing.service');
const platformService = require('../platform/platform.service');
const inventoryService = require('../inventory/inventory.service');
const eventBus = require('../../infrastructure/eventBus');
const { AppError } = require('../../middlewares/errorHandler');

class DispatchService {
    async _assertMapPolicy(user, featureKey = null, { trackQuota = false, clientIp = '' } = {}) {
        const settings = await platformService.getSettings().catch(() => ({}));
        const maps = settings?.maps || {};
        const role = user?.role || 'public';

        if (maps.enabled === false && role !== 'admin') {
            throw new AppError('Map services are currently disabled by administrator.', 403);
        }
        if (maps.roles && maps.roles[role] === false) {
            throw new AppError(`Map access is currently disabled for ${role} users.`, 403);
        }
        if (featureKey && maps.features && maps.features[featureKey] === false && role !== 'admin') {
            throw new AppError(`Map feature '${featureKey}' is disabled by administrator.`, 403);
        }
        if (trackQuota && role !== 'admin') {
            const limit = Number(maps.dailySearchLimit || 0);
            if (limit > 0) {
                const day = new Date().toISOString().slice(0, 10);
                const actor = user?.userId || clientIp || 'anon';
                const qKey = `geo:quota:${day}:${actor}`;
                const used = Number((await cache.get(qKey)) || 0);
                if (used >= limit) {
                    throw new AppError(`Daily map search limit (${limit}) reached for your account.`, 429);
                }
                await cache.set(qKey, used + 1, 86400);
            }
        }
        return maps;
    }

    async geocodeLocations(query, { lat, lng, limit, user, clientIp } = {}) {
        await this._assertMapPolicy(user, 'autocompleteSearch', { trackQuota: Boolean(String(query || '').trim()), clientIp });
        return await geospatial.geocodeQuery(query, {
            biasLat: Number.isFinite(Number(lat)) ? Number(lat) : 23.7936,
            biasLng: Number.isFinite(Number(lng)) ? Number(lng) : 90.4137,
            limit: Math.min(12, Math.max(1, parseInt(limit, 10) || 8))
        });
    }

    async reverseGeocodeCoords(lat, lng, { user } = {}) {
        await this._assertMapPolicy(user, 'tapToPinOnMap');
        const la = Number(lat);
        const lo = Number(lng);
        if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
            throw new AppError('Valid lat and lng coordinates are required.', 400);
        }
        return await geospatial.reverseGeocode(la, lo);
    }

    async _resolveCoordsOrText(lat, lng, text, fallbackText) {
        const hasCoords = lat !== null && lat !== undefined && lat !== '' &&
            lng !== null && lng !== undefined && lng !== '' &&
            Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
            (Math.abs(Number(lat)) > 0.01 || Math.abs(Number(lng)) > 0.01);
        if (hasCoords) {
            const la = Number(lat);
            const lo = Number(lng);
            return {
                name: text || `${la.toFixed(4)}, ${lo.toFixed(4)}`,
                lat: la,
                lng: lo,
                zone: geospatial.detectZone(la, lo),
                precision: 'exact_pin'
            };
        }

        const resolved = geospatial.resolveLocation(text || fallbackText);
        if (resolved && resolved.matched !== 'fallback' && resolved.matched !== 'default') {
            return { ...resolved, name: text || resolved.name, precision: resolved.matched };
        }

        // Attempt live geocoder if keyword fallback missed
        if (text && String(text).trim().length >= 3) {
            const matches = await geospatial.geocodeQuery(text, { limit: 1 });
            if (Array.isArray(matches) && matches[0]) {
                return {
                    name: text,
                    lat: matches[0].lat,
                    lng: matches[0].lng,
                    zone: matches[0].zone || geospatial.detectZone(matches[0].lat, matches[0].lng),
                    precision: matches[0].source || 'geocoded'
                };
            }
        }

        return { ...resolved, name: text || resolved.name, precision: 'zone_fallback' };
    }

    async computeRoute({ pickupLat, pickupLng, dropoffLat, dropoffLng, pickupLocation, dropoffLocation }, { user } = {}) {
        await this._assertMapPolicy(user, 'routeDistanceCalc');
        const pickup = await this._resolveCoordsOrText(pickupLat, pickupLng, pickupLocation, 'Dhaka');
        const dropoff = await this._resolveCoordsOrText(dropoffLat, dropoffLng, dropoffLocation, 'Dhaka');
        const route = await geospatial.calculateRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, pickup.zone);
        return {
            pickup,
            dropoff,
            ...route
        };
    }

    /**
     * Locate nearest active fleet vehicles to a given pickup point
     */
    async findNearbyFleet({ lat, lng, pickupLocation, category, limit = 10, maxRadiusKm = 25 }, { user } = {}) {
        const maps = await this._assertMapPolicy(user).catch(() => null);
        if (!maps || (maps.features && maps.features.liveCarMarkers === false && user?.role !== 'admin')) {
            return {
                pickup: { location: pickupLocation || 'Dhaka', lat: Number(lat) || 23.7936, lng: Number(lng) || 90.4137, zone: 'Gulshan 2' },
                surge: { multiplier: 1, isSurgeActive: false, reason: 'Normal' },
                totalCandidates: 0,
                nearbyCount: 0,
                fleet: []
            };
        }
        let pickupCoords = { lat: Number(lat), lng: Number(lng) };

        if (!Number.isFinite(pickupCoords.lat) || !Number.isFinite(pickupCoords.lng) || lat == null || lng == null) {
            if (!pickupLocation) {
                throw new AppError('Either lat/lng coordinates or pickupLocation string is required.', 400);
            }
            const resolved = await this._resolveCoordsOrText(null, null, pickupLocation, 'Dhaka');
            pickupCoords = { lat: resolved.lat, lng: resolved.lng, zone: resolved.zone };
        } else {
            pickupCoords.zone = geospatial.detectZone(pickupCoords.lat, pickupCoords.lng);
        }

        const fleet = await inventoryService.getInventory({ includeDeleted: false });

        let candidates = fleet;
        if (category) {
            const catLower = category.toLowerCase();
            candidates = fleet.filter(car =>
                (car.category && car.category.toLowerCase().includes(catLower)) ||
                (car.name && car.name.toLowerCase().includes(catLower))
            );
        }

        const rankedVehicles = geospatial.findNearbyFleet(
            pickupCoords.lat,
            pickupCoords.lng,
            candidates,
            parseInt(limit, 10) || 10,
            parseFloat(maxRadiusKm) || 25
        );

        const surge = surgeEngine.calculateSurge(pickupCoords.zone);

        return {
            pickup: {
                location: pickupLocation || `${pickupCoords.lat.toFixed(4)}, ${pickupCoords.lng.toFixed(4)}`,
                lat: pickupCoords.lat,
                lng: pickupCoords.lng,
                zone: pickupCoords.zone
            },
            surge: {
                multiplier: surge.multiplier,
                isSurgeActive: surge.isSurgeActive,
                reason: surge.reason
            },
            totalCandidates: candidates.length,
            nearbyCount: rankedVehicles.length,
            fleet: rankedVehicles
        };
    }

    /**
     * Accurate trip estimation using exact coordinates + OSRM road route + surge + pricing engine
     */
    async estimateTrip({ pickupLocation, dropoffLocation, pickupLat, pickupLng, dropoffLat, dropoffLng, category, service = 'hourly', isRoundTrip = false, nights = 0, days = 1, promoCode }, { user } = {}) {
        if (!pickupLocation || !dropoffLocation) {
            throw new AppError('Both pickupLocation and dropoffLocation are required for trip estimation.', 400);
        }

        const pickupGeo = await this._resolveCoordsOrText(pickupLat, pickupLng, pickupLocation, 'Dhaka');
        const dropoffGeo = await this._resolveCoordsOrText(dropoffLat, dropoffLng, dropoffLocation, 'Dhaka');

        const roadRoute = await geospatial.calculateRoadRoute(
            pickupGeo.lat,
            pickupGeo.lng,
            dropoffGeo.lat,
            dropoffGeo.lng,
            pickupGeo.zone
        );

        const distanceKm = roadRoute.distanceKm;
        const estimatedMinutes = roadRoute.estimatedMinutes;
        const surge = surgeEngine.calculateSurge(pickupGeo.zone);

        const fareQuote = await pricingService.calculate({
            service,
            category,
            zone: pickupGeo.zone,
            pickupLocation,
            dropoffLocation,
            distance: distanceKm,
            isRoundTrip,
            nights,
            days,
            promoCode
        });

        const baseTotal = fareQuote.total || 0;
        const surgedTotal = Math.round(baseTotal * surge.multiplier);

        return {
            route: {
                pickup: {
                    name: pickupLocation,
                    lat: pickupGeo.lat,
                    lng: pickupGeo.lng,
                    zone: pickupGeo.zone,
                    precision: pickupGeo.precision
                },
                dropoff: {
                    name: dropoffLocation,
                    lat: dropoffGeo.lat,
                    lng: dropoffGeo.lng,
                    zone: dropoffGeo.zone,
                    precision: dropoffGeo.precision
                },
                distanceKm,
                estimatedMinutes,
                polyline: roadRoute.polyline,
                source: roadRoute.source
            },
            surge: {
                multiplier: surge.multiplier,
                isSurgeActive: surge.isSurgeActive,
                reason: surge.reason
            },
            fareBreakdown: {
                ...fareQuote,
                subtotal: baseTotal,
                surgeMultiplier: surge.multiplier,
                estimatedTotal: surgedTotal
            }
        };
    }

    /**
     * Live GPS ping telemetry update for a vehicle in the fleet (driver, owner, or admin)
     */
    async recordTelemetryPing({ vehicleId, lat, lng, heading = 0, speed = 0 }, user) {
        if (!vehicleId || lat === undefined || lng === undefined) {
            throw new AppError('vehicleId, lat, and lng are required for telemetry ping.', 400);
        }

        const existing = await inventoryService.getCarById(vehicleId, user);
        const isPartnerRole = user?.role === 'owner' || user?.role === 'driver';
        const isAllowedDriver = isPartnerRole && (
            existing.assignedDriverId === user.userId ||
            existing.driverId === user.userId
        );
        if (user && user.role !== 'admin' && existing.ownerId !== user.userId && !isAllowedDriver) {
            let driverAssignedOnBooking = false;
            if (isPartnerRole) {
                const drvRows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]).catch(() => []);
                const drvIds = [user.userId, ...drvRows.map(r => r.id)];
                const ph = drvIds.map(() => '?').join(', ');
                const row = await db.queryOne(
                    `SELECT id FROM bookings WHERE vehicleId = ? AND driverId IN (${ph}) AND status IN ('Confirmed','Ongoing','In Progress') LIMIT 1`,
                    [vehicleId, ...drvIds]
                );
                driverAssignedOnBooking = Boolean(row) || (existing.primaryDriverId && drvIds.includes(existing.primaryDriverId));
            }
            if (!driverAssignedOnBooking) {
                throw new AppError('Forbidden: You can only send telemetry for your assigned vehicles.', 403);
            }
        }

        const numLat = parseFloat(lat);
        const numLng = parseFloat(lng);
        const currentZone = geospatial.detectZone(numLat, numLng);
        const updated = await inventoryService.updateLocation(vehicleId, {
            lat: numLat,
            lng: numLng,
            currentZone
        });

        const pingEvent = {
            vehicleId,
            lat: numLat,
            lng: numLng,
            heading,
            speed,
            currentZone,
            timestamp: new Date().toISOString()
        };

        await eventBus.publish('telemetry:location_updated', pingEvent, { room: 'admin', broadcastWs: true });
        if (existing.ownerId) {
            await eventBus.publish('telemetry:location_updated', pingEvent, { room: `owner_${existing.ownerId}`, broadcastWs: true });
        }

        const safeVehicle = inventoryService.redactInventoryForRole
            ? inventoryService.redactInventoryForRole(updated, user)
            : updated;

        return {
            success: true,
            telemetry: pingEvent,
            vehicle: safeVehicle
        };
    }

    /**
     * Combined Live Map Snapshot showing Car positions & Customer Pickup/Dropoff locations
     */
    async getLiveMapSnapshot(user) {
        const maps = await this._assertMapPolicy(user);
        const showCars = !(maps.features && maps.features.liveCarMarkers === false && user?.role !== 'admin');
        const fleet = showCars ? await inventoryService.getInventory({ includeDeleted: false }) : [];
        const isPartner = user?.role === 'owner' || user?.role === 'driver';
        let partnerDriverIds = [];
        if (isPartner && user?.userId) {
            const drvRows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]).catch(() => []);
            partnerDriverIds = [...new Set([user.userId, ...drvRows.map(r => r.id)])];
        }
        const vehicles = fleet
            .filter(c => {
                if (isPartner) {
                    return c.ownerId === user.userId || (c.primaryDriverId && partnerDriverIds.includes(c.primaryDriverId)) || c.driverId === user.userId;
                }
                return true;
            })
            .map(car => {
                const fallbackZone = car.currentZone && geospatial.GEO_ZONES[car.currentZone]
                    ? geospatial.GEO_ZONES[car.currentZone]
                    : geospatial.GEO_ZONES['gulshan'];
                return {
                    id: car.id,
                    name: car.name,
                    category: car.category,
                    lat: Number(car.lat || fallbackZone.lat),
                    lng: Number(car.lng || fallbackZone.lng),
                    hasLiveGps: Boolean(car.lat && car.lng),
                    zone: car.currentZone || fallbackZone.zone,
                    status: car.status || 'available',
                    lastTelemetryAt: car.lastTelemetryAt || null
                };
            });

        let bookingSql = `SELECT id, customerName, customerPhone, pickupLocation, dropoffLocation, pickupLat, pickupLng, dropoffLat, dropoffLng, distanceKm, estimatedMinutes, vehicle, vehicleId, driverId, driverName, driverPhone, status, dateTime FROM bookings WHERE deletedAt IS NULL AND status IN ('Pending', 'Confirmed', 'Ongoing', 'In Progress')`;
        const params = [];
        if (user?.role === 'customer') {
            const dbUser = await db.queryOne('SELECT phone FROM users WHERE id = ? AND deletedAt IS NULL', [user.userId]).catch(() => null);
            const digits = String(dbUser?.phone || '').replace(/\D/g, '');
            const localPhone = digits.startsWith('880') && digits.length >= 13 ? `0${digits.slice(3)}` : digits;
            if (localPhone.length >= 6) {
                bookingSql += ' AND (customerId = ? OR (customerId IS NULL AND (customerPhone = ? OR customerPhone = ?)))';
                params.push(user.userId, String(dbUser.phone).trim(), localPhone);
            } else {
                bookingSql += ' AND customerId = ?';
                params.push(user.userId);
            }
        } else if (isPartner) {
            const drvPh = partnerDriverIds.map(() => '?').join(', ');
            bookingSql += ` AND (ownerId = ? OR driverId IN (${drvPh}))`;
            params.push(user.userId, ...partnerDriverIds);
        }
        bookingSql += ' ORDER BY createdAt DESC LIMIT 50';

        const activeBookings = await db.queryAll(bookingSql, params);
        const bookingsWithCoords = activeBookings.map(b => {
            const pHasCoords = b.pickupLat !== null && b.pickupLat !== undefined && b.pickupLng !== null && b.pickupLng !== undefined && Number.isFinite(Number(b.pickupLat)) && Number.isFinite(Number(b.pickupLng));
            const dHasCoords = b.dropoffLat !== null && b.dropoffLat !== undefined && b.dropoffLng !== null && b.dropoffLng !== undefined && Number.isFinite(Number(b.dropoffLat)) && Number.isFinite(Number(b.dropoffLng));
            const dropText = String(b.dropoffLocation || '').trim();
            const isAsDirected = !dHasCoords && (!dropText || /^(as directed|hourly|tour|charter|local|tbd|flexible|dedicated fleet|corporate)/i.test(dropText));
            const pGeo = pHasCoords
                ? { lat: Number(b.pickupLat), lng: Number(b.pickupLng), zone: geospatial.detectZone(b.pickupLat, b.pickupLng) }
                : geospatial.resolveLocation(b.pickupLocation || 'Dhaka');
            const dGeo = dHasCoords
                ? { lat: Number(b.dropoffLat), lng: Number(b.dropoffLng), zone: geospatial.detectZone(b.dropoffLat, b.dropoffLng) }
                : (isAsDirected ? null : geospatial.resolveLocation(dropText));
            const matchedCar = vehicles.find(v => (b.vehicleId && v.id === b.vehicleId) || (b.vehicle && v.name === b.vehicle)) || null;
            const carToCustomerKm = matchedCar
                ? geospatial.estimateRoadAdjustedKm(matchedCar.lat, matchedCar.lng, pGeo.lat, pGeo.lng)
                : null;
            const roadKm = b.distanceKm || (dGeo ? geospatial.estimateRoadAdjustedKm(pGeo.lat, pGeo.lng, dGeo.lat, dGeo.lng) : null);
            return {
                id: b.id,
                customerName: user?.role === 'admin' || user?.role === 'customer' ? b.customerName : 'Passenger',
                customerPhone: (user?.role === 'admin' || isPartner || user?.role === 'customer') ? (b.customerPhone || '') : '',
                pickupLocation: b.pickupLocation,
                dropoffLocation: b.dropoffLocation,
                isAsDirected,
                pickupLat: pGeo.lat,
                pickupLng: pGeo.lng,
                dropoffLat: dGeo ? dGeo.lat : null,
                dropoffLng: dGeo ? dGeo.lng : null,
                distanceKm: roadKm,
                estimatedMinutes: b.estimatedMinutes || (roadKm ? geospatial.estimateDrivingETA(roadKm, pGeo.zone) : null),
                dateTime: b.dateTime || 'Scheduled',
                vehicle: b.vehicle,
                vehicleId: b.vehicleId,
                driverName: b.driverName,
                driverPhone: b.driverPhone || '',
                status: b.status,
                carLocation: matchedCar ? { lat: matchedCar.lat, lng: matchedCar.lng, name: matchedCar.name, category: matchedCar.category, hasLiveGps: matchedCar.hasLiveGps, zone: matchedCar.zone } : null,
                carToCustomerKm
            };
        });

        return {
            vehicles,
            activeBookings: bookingsWithCoords
        };
    }

    async getDispatchMetrics() {
        const [bookings, assignments, drivers, vehicles, pendingOwnersRow, pendingOrgsRow] = await Promise.all([
            db.queryAll(
                `SELECT id, customerName, customerPhone, service, vehicle, vehicleId, driverId, driverName,
                        pickupLocation, dropoffLocation, dateTime, price, status, createdAt
                 FROM bookings WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 500`
            ),
            db.queryAll('SELECT bookingId, driverId, driverName, vehicleId FROM booking_assignments').catch(() => []),
            db.queryAll(
                `SELECT id, name, phone, status, approvalStatus, vehicleAssigned, rating, totalTrips
                 FROM drivers WHERE deletedAt IS NULL ORDER BY createdAt DESC`
            ),
            db.queryAll(
                `SELECT id, name, category, isActive, approvalStatus, currentZone
                 FROM inventory WHERE deletedAt IS NULL`
            ),
            db.queryOne("SELECT COUNT(*) AS c FROM users WHERE role = 'owner' AND status = 'pending' AND deletedAt IS NULL").catch(() => ({ c: 0 })),
            db.queryOne("SELECT COUNT(*) AS c FROM organizations WHERE approvalStatus = 'pending' AND deletedAt IS NULL").catch(() => ({ c: 0 }))
        ]);

        const assignByBooking = new Map();
        assignments.forEach(a => {
            if (!a.bookingId) return;
            const list = assignByBooking.get(a.bookingId) || [];
            list.push(a);
            assignByBooking.set(a.bookingId, list);
        });

        const nowMs = Date.now();
        const activeStatuses = new Set(['Pending', 'Confirmed', 'Ongoing', 'In Progress']);
        let activeBookings = 0;
        let pendingBookings = 0;
        let ongoingBookings = 0;
        let completedBookings = 0;
        let cancelledBookings = 0;
        let unassignedBookings = 0;
        let overduePendingBookings = 0;
        const dispatchQueue = [];

        bookings.forEach(b => {
            const st = String(b.status || 'Pending');
            if (st === 'Completed') completedBookings++;
            else if (st === 'Cancelled' || st === 'Rejected') cancelledBookings++;

            if (activeStatuses.has(st)) {
                activeBookings++;
                if (st === 'Pending') {
                    pendingBookings++;
                    const ageMs = b.createdAt ? (nowMs - new Date(b.createdAt).getTime()) : 0;
                    if (ageMs > 30 * 60 * 1000) overduePendingBookings++;
                }
                if (st === 'Ongoing' || st === 'In Progress') ongoingBookings++;

                const extra = assignByBooking.get(b.id) || [];
                const hasDriver = Boolean(b.driverId || b.driverName || extra.some(a => a.driverId || a.driverName));
                const hasVehicle = Boolean(b.vehicleId || extra.some(a => a.vehicleId));
                if (!hasDriver) unassignedBookings++;
                if (!hasDriver || st === 'Pending') {
                    dispatchQueue.push({
                        id: b.id,
                        customerName: b.customerName || 'Passenger',
                        customerPhone: b.customerPhone || '',
                        service: b.service || 'Car Rental',
                        vehicle: b.vehicle || 'Unassigned',
                        pickupLocation: b.pickupLocation || '',
                        dropoffLocation: b.dropoffLocation || '',
                        dateTime: b.dateTime || b.createdAt || '',
                        status: st,
                        price: b.price || '৳0',
                        hasDriver,
                        hasVehicle
                    });
                }
            }
        });

        let availableDrivers = 0;
        let busyDrivers = 0;
        let pendingDrivers = 0;
        const freeDriversList = [];
        drivers.forEach(d => {
            const app = String(d.approvalStatus || 'approved').toLowerCase();
            const dst = String(d.status || 'available').toLowerCase();
            if (app === 'pending') pendingDrivers++;
            if (app === 'approved' && dst === 'available') {
                availableDrivers++;
                if (freeDriversList.length < 15) {
                    freeDriversList.push({
                        id: d.id,
                        name: d.name,
                        phone: d.phone,
                        vehicleAssigned: d.vehicleAssigned || 'Pool',
                        rating: Number(d.rating || 5.0),
                        totalTrips: Number(d.totalTrips || 0)
                    });
                }
            } else if (dst === 'on_trip') {
                busyDrivers++;
            }
        });

        let readyVehicles = 0;
        let pendingVehicles = 0;
        vehicles.forEach(v => {
            const app = String(v.approvalStatus || 'approved').toLowerCase();
            if (app === 'pending') pendingVehicles++;
            if (app === 'approved' && v.isActive !== 0 && v.isActive !== false) readyVehicles++;
        });

        const pendingOwners = Number(pendingOwnersRow?.c || 0) + Number(pendingOrgsRow?.c || 0);
        const totalPendingApprovals = pendingOwners + pendingVehicles + pendingDrivers;

        const closedTotal = completedBookings + cancelledBookings;
        const fulfillmentRate = closedTotal > 0 ? Math.round((completedBookings / closedTotal) * 100) : 100;

        const unassignedPenalty = Math.min(32, unassignedBookings * 8);
        const overduePenalty = Math.min(20, overduePendingBookings * 10);
        const approvalPenalty = Math.min(18, totalPendingApprovals * 3);
        const supplyShortagePenalty = (unassignedBookings > 0 && availableDrivers === 0) ? 14 : 0;
        const cancelDrag = Math.round((100 - fulfillmentRate) * 0.25);

        const slaScore = Math.max(15, Math.min(100, 100 - unassignedPenalty - overduePenalty - approvalPenalty - supplyShortagePenalty - cancelDrag));
        const slaStatusLabel = slaScore >= 85
            ? 'All dispatch queues healthy'
            : (slaScore >= 65 ? 'Dispatch assignment needed' : 'Action needed in dispatch queue');

        return {
            slaScore,
            slaStatusLabel,
            fulfillmentRate,
            counts: {
                activeBookings,
                pendingBookings,
                ongoingBookings,
                completedBookings,
                cancelledBookings,
                unassignedBookings,
                overduePendingBookings,
                totalDrivers: drivers.length,
                availableDrivers,
                busyDrivers,
                pendingDrivers,
                totalVehicles: vehicles.length,
                readyVehicles,
                pendingVehicles,
                pendingOwners,
                totalPendingApprovals
            },
            slaBreakdown: [
                { label: 'Unassigned Active Trips', value: unassignedBookings, penalty: unassignedPenalty, status: unassignedBookings === 0 ? 'clear' : 'warn' },
                { label: 'Overdue Pending (>30m)', value: overduePendingBookings, penalty: overduePenalty, status: overduePendingBookings === 0 ? 'clear' : 'warn' },
                { label: 'Available Chauffeurs', value: availableDrivers, penalty: supplyShortagePenalty, status: availableDrivers > 0 || unassignedBookings === 0 ? 'clear' : 'danger' },
                { label: 'Pending Partner/Fleet Approvals', value: totalPendingApprovals, penalty: approvalPenalty, status: totalPendingApprovals === 0 ? 'clear' : 'warn' },
                { label: 'Trip Completion vs Cancel', value: `${fulfillmentRate}%`, penalty: cancelDrag, status: fulfillmentRate >= 80 ? 'clear' : 'warn' }
            ],
            dispatchQueue: dispatchQueue.slice(0, 20),
            freeDriversList
        };
    }
}

module.exports = new DispatchService();
