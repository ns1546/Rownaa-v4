const { randomUUID } = require('crypto');
const db = require('../../config/db');
const { AppError } = require('../../middlewares/errorHandler');
const { sanitizePlainText } = require('../../utils/sanitize');

function parseNumericPrice(priceStr) {
    if (priceStr === null || priceStr === undefined) return 0;
    const num = Number(String(priceStr).replace(/[^\d.]/g, ''));
    return Number.isFinite(num) ? num : 0;
}

function mostFrequent(items) {
    const counts = new Map();
    let best = null;
    let bestCount = 0;
    for (const item of items) {
        if (!item) continue;
        const c = (counts.get(item) || 0) + 1;
        counts.set(item, c);
        if (c > bestCount) {
            best = item;
            bestCount = c;
        }
    }
    return best;
}

class CustomerActivityService {
    /**
     * Persist a customer car-booking or account activity event.
     */
    async recordActivity({
        customerId,
        bookingId = null,
        activityType,
        title,
        description = '',
        serviceType = null,
        vehicleName = null,
        pickupLocation = null,
        dropoffLocation = null,
        amount = null,
        status = null,
        actorId = null,
        actorRole = null,
        metadata = null
    }) {
        if (!customerId || !activityType || !title) return null;
        try {
            const id = `act-${randomUUID().slice(0, 12)}`;
            const createdAt = new Date().toISOString();
            const metadataJson = metadata ? JSON.stringify(metadata) : null;

            await db.execute(
                `INSERT INTO customer_activities (
                    id, customerId, bookingId, activityType, title, description,
                    serviceType, vehicleName, pickupLocation, dropoffLocation,
                    amount, status, actorId, actorRole, metadataJson, createdAt
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    id,
                    String(customerId),
                    bookingId ? String(bookingId) : null,
                    String(activityType),
                    String(title),
                    description ? String(description) : '',
                    serviceType ? String(serviceType) : null,
                    vehicleName ? String(vehicleName) : null,
                    pickupLocation ? String(pickupLocation) : null,
                    dropoffLocation ? String(dropoffLocation) : null,
                    amount !== null && amount !== undefined ? String(amount) : null,
                    status ? String(status) : null,
                    actorId ? String(actorId) : null,
                    actorRole ? String(actorRole) : null,
                    metadataJson,
                    createdAt
                ]
            );
            return { id, customerId, bookingId, activityType, title, createdAt };
        } catch (err) {
            console.warn('[CustomerActivity] Failed to record activity:', err.message);
            return null;
        }
    }

    /**
     * Build a complete 360-degree profile for a single customer, including
     * personal info, aggregated car booking KPIs, all bookings, reviews/complaints,
     * and the complete chronological activity timeline.
     */
    async getCustomerFullProfile(customerId) {
        const user = await db.queryOne(
            `SELECT id, name, username, email, avatar, role, status, phone, zones, createdAt
             FROM users WHERE id = ? AND deletedAt IS NULL`,
            [customerId]
        );
        if (!user) {
            throw new AppError('Customer profile not found', 404);
        }

        const cleanName = sanitizePlainText(user.name, user.username || 'Customer');
        const bookings = await db.queryAll(
            `SELECT * FROM bookings
             WHERE (deletedAt IS NULL)
               AND (customerId = ? OR (? IS NOT NULL AND customerPhone = ?))
             ORDER BY createdAt DESC`,
            [user.id, user.phone || null, user.phone || null]
        );

        const reviews = await db.queryAll(
            `SELECT * FROM reviews WHERE customerId = ? AND deletedAt IS NULL ORDER BY createdAt DESC`,
            [user.id]
        );

        const storedActivities = await db.queryAll(
            `SELECT * FROM customer_activities WHERE customerId = ? ORDER BY createdAt DESC LIMIT 200`,
            [user.id]
        );

        const bookingIds = bookings.map(b => b.id).filter(Boolean);
        let allAssignments = [];
        if (bookingIds.length > 0) {
            const placeholders = bookingIds.map(() => '?').join(',');
            allAssignments = await db.queryAll(
                `SELECT * FROM booking_assignments WHERE bookingId IN (${placeholders}) ORDER BY rowIndex ASC, slotIndex ASC`,
                bookingIds
            ).catch(() => []);
        }
        const allDrivers = await db.queryAll(
            `SELECT id, name, phone, email, licenseNumber, licenseExpiry, photo, status, approvalStatus, vehicleId FROM drivers WHERE deletedAt IS NULL`
        ).catch(() => []);

        const driverById = new Map();
        const driverByPhone = new Map();
        const driverByName = new Map();
        for (const drv of allDrivers) {
            if (drv.id) driverById.set(drv.id, drv);
            const normP = String(drv.phone || '').replace(/\D/g, '');
            if (normP.length >= 6) driverByPhone.set(normP.slice(-10), drv);
            if (drv.name) driverByName.set(String(drv.name).trim().toLowerCase(), drv);
        }
        const resolveDriverRecord = (id, phone, name) => {
            if (id && driverById.has(id)) return driverById.get(id);
            const normP = String(phone || '').replace(/\D/g, '');
            if (normP.length >= 6 && driverByPhone.has(normP.slice(-10))) return driverByPhone.get(normP.slice(-10));
            if (name && driverByName.has(String(name).trim().toLowerCase())) return driverByName.get(String(name).trim().toLowerCase());
            return null;
        };

        const assignmentsByBooking = new Map();
        for (const a of allAssignments) {
            if (!assignmentsByBooking.has(a.bookingId)) assignmentsByBooking.set(a.bookingId, []);
            assignmentsByBooking.get(a.bookingId).push(a);
        }

        const linkedDriverMap = new Map();
        const enrichedBookings = bookings.map(b => {
            const bAssigns = assignmentsByBooking.get(b.id) || [];
            const assignedDrivers = [];
            const seenInBooking = new Set();
            const pushAssigned = (dId, dName, dPhone, vehName, isRepl, slotSt) => {
                if (!dId && !dName && !dPhone) return;
                const matched = resolveDriverRecord(dId, dPhone, dName);
                const resolvedId = matched?.id || dId || null;
                const resolvedName = sanitizePlainText(matched?.name || dName || 'Assigned Driver', 'Driver');
                const resolvedPhone = matched?.phone || dPhone || null;
                const key = resolvedId || `${resolvedName}|${resolvedPhone || ''}`;
                if (seenInBooking.has(key)) return;
                seenInBooking.add(key);

                assignedDrivers.push({
                    driverId: resolvedId,
                    name: resolvedName,
                    phone: resolvedPhone,
                    photo: matched?.photo || null,
                    licenseNumber: matched?.licenseNumber || null,
                    driverStatus: matched?.approvalStatus || matched?.status || 'approved',
                    vehicleName: vehName || b.vehicle || null,
                    isReplacementDriver: Boolean(isRepl),
                    assignmentStatus: slotSt || b.status || 'Assigned'
                });

                const mapKey = resolvedId || key;
                if (!linkedDriverMap.has(mapKey)) {
                    linkedDriverMap.set(mapKey, {
                        driverId: resolvedId,
                        name: resolvedName,
                        phone: resolvedPhone,
                        email: matched?.email || null,
                        photo: matched?.photo || null,
                        licenseNumber: matched?.licenseNumber || null,
                        status: matched?.approvalStatus || matched?.status || 'approved',
                        tripCount: 0,
                        activeTripsCount: 0,
                        completedTripsCount: 0,
                        lastBookingId: b.id,
                        lastBookingStatus: b.status || 'Pending',
                        lastService: b.service || null,
                        lastVehicle: vehName || b.vehicle || null,
                        lastRoute: `${b.pickupLocation || 'Pickup'} → ${b.dropoffLocation || 'Destination'}`,
                        lastTripAt: b.createdAt || null
                    });
                }
                const agg = linkedDriverMap.get(mapKey);
                agg.tripCount++;
                const bSt = String(b.status || '').toLowerCase();
                if (bSt === 'completed') agg.completedTripsCount++;
                else if (bSt !== 'cancelled' && bSt !== 'rejected') agg.activeTripsCount++;
            };

            if (b.driverId || b.driverName || b.driverPhone) {
                pushAssigned(b.driverId, b.driverName, b.driverPhone, b.vehicle, b.isReplacementDriver, b.status);
            }
            for (const a of bAssigns) {
                if (a.driverId || a.driverName || a.driverPhone) {
                    pushAssigned(a.driverId, a.driverName, a.driverPhone, a.vehicleName, a.isReplacementDriver, a.status);
                }
            }

            return {
                ...b,
                driverProfileId: assignedDrivers[0]?.driverId || b.driverId || null,
                assignedDrivers,
                assignments: bAssigns
            };
        });

        const linkedDrivers = Array.from(linkedDriverMap.values()).sort((a, b) =>
            (b.activeTripsCount - a.activeTripsCount) ||
            String(b.lastTripAt || '').localeCompare(String(a.lastTripAt || ''))
        );

        const journeySessionsRaw = await db.queryAll(
            `SELECT session_id, entry_page, current_page, last_section, furthest_stage, furthest_stage_rank,
                    service_interest, vehicle_interest, pickup_interest, dropoff_interest, estimated_fare,
                    last_error, outcome, outreach_status, drop_reason, admin_note, device_type,
                    duration_seconds, booking_id, created_at, updated_at
             FROM customer_journey_sessions
             WHERE customer_id = ?
             ORDER BY updated_at DESC LIMIT 25`,
            [user.id]
        ).catch(() => []);

        const journeySessions = journeySessionsRaw.map(s => ({
            sessionId: s.session_id,
            entryPage: s.entry_page,
            currentPage: s.current_page,
            lastSection: s.last_section,
            furthestStage: s.furthest_stage,
            furthestStageRank: Number(s.furthest_stage_rank || 1),
            serviceInterest: s.service_interest,
            vehicleInterest: s.vehicle_interest,
            pickupInterest: s.pickup_interest,
            dropoffInterest: s.dropoff_interest,
            estimatedFare: s.estimated_fare,
            lastError: s.last_error,
            outcome: s.outcome,
            outreachStatus: s.outreach_status,
            dropReason: s.drop_reason,
            adminNote: s.admin_note,
            deviceType: s.device_type,
            durationSeconds: Number(s.duration_seconds || 0),
            bookingId: s.booking_id,
            createdAt: s.created_at,
            updatedAt: s.updated_at
        }));

        // Ensure historical bookings without explicit activity rows still appear in timeline
        const loggedBookingIds = new Set(
            storedActivities
                .filter(a => a.bookingId && a.activityType === 'BOOKING_CREATED')
                .map(a => a.bookingId)
        );
        const synthesized = [];
        for (const b of bookings) {
            if (!loggedBookingIds.has(b.id)) {
                synthesized.push({
                    id: `hist-${b.id}`,
                    customerId: user.id,
                    bookingId: b.id,
                    activityType: 'BOOKING_CREATED',
                    title: `Booked ${b.service || 'Car Service'} (${b.vehicle || 'Standard'})`,
                    description: `${b.pickupLocation || 'Pickup'} → ${b.dropoffLocation || 'Destination'} · Scheduled: ${b.dateTime || 'N/A'}`,
                    serviceType: b.service || null,
                    vehicleName: b.vehicle || null,
                    pickupLocation: b.pickupLocation || null,
                    dropoffLocation: b.dropoffLocation || null,
                    amount: b.price || null,
                    status: b.status || 'Pending',
                    actorId: user.id,
                    actorRole: 'customer',
                    metadataJson: null,
                    createdAt: b.createdAt || new Date().toISOString()
                });
            }
        }

        const activities = [...storedActivities, ...synthesized].sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );

        // Compute KPIs
        let completedTrips = 0;
        let activeBookings = 0;
        let cancelledBookings = 0;
        let totalSpent = 0;
        const services = [];
        const vehicles = [];

        for (const b of bookings) {
            const st = String(b.status || '').toLowerCase();
            if (st === 'completed') completedTrips++;
            else if (st === 'cancelled' || st === 'rejected') cancelledBookings++;
            else activeBookings++;

            if (st !== 'cancelled' && st !== 'rejected') {
                totalSpent += parseNumericPrice(b.price);
            }
            if (b.service) services.push(b.service);
            if (b.vehicle) vehicles.push(b.vehicle);
        }

        const ratings = reviews.map(r => Number(r.rating)).filter(n => Number.isFinite(n) && n > 0);
        const avgRating = ratings.length > 0
            ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
            : null;
        const complaintsCount = reviews.filter(r =>
            String(r.sentiment || '').toLowerCase() === 'negative' ||
            String(r.category || '').toLowerCase() === 'complaint' ||
            (Number(r.rating) > 0 && Number(r.rating) <= 2)
        ).length;

        return {
            customer: {
                ...user,
                name: cleanName
            },
            stats: {
                totalBookings: bookings.length,
                completedTrips,
                activeBookings,
                cancelledBookings,
                totalSpent,
                favoriteService: mostFrequent(services) || 'N/A',
                favoriteVehicle: mostFrequent(vehicles) || 'N/A',
                lastBookingAt: bookings[0]?.createdAt || null,
                reviewsCount: reviews.length,
                complaintsCount,
                averageRatingGiven: avgRating,
                journeySessionsCount: journeySessions.length,
                lastTrackedPage: journeySessions[0]?.currentPage || null,
                lastTrackedSection: journeySessions[0]?.lastSection || null,
                lastTrackedAt: journeySessions[0]?.updatedAt || null,
                checkoutDropsCount: journeySessions.filter(s => s.furthestStageRank >= 4 && s.outcome !== 'converted').length
            },
            bookings: enrichedBookings,
            linkedDrivers,
            reviews,
            activities,
            journeySessions
        };
    }

    async addAdminNote(customerId, note, adminUser) {
        const cleanNote = sanitizePlainText(note, '');
        if (!cleanNote) {
            throw new AppError('Note text is required', 400);
        }
        const user = await db.queryOne('SELECT id FROM users WHERE id = ?', [customerId]);
        if (!user) {
            throw new AppError('Customer not found', 404);
        }
        return await this.recordActivity({
            customerId,
            activityType: 'ADMIN_NOTE',
            title: 'Admin CRM Note Added',
            description: cleanNote,
            actorId: adminUser?.userId || 'admin',
            actorRole: adminUser?.role || 'admin'
        });
    }
}

module.exports = new CustomerActivityService();
