const { randomUUID } = require('crypto');
const db = require('../../config/db');
const driversService = require('./drivers.service');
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

class DriverActivityService {
    async recordObservation({
        driverId,
        bookingId = null,
        activityType = 'DRIVER_ADMIN_NOTE',
        title,
        description = '',
        status = null,
        actorId = null,
        actorRole = null
    }) {
        if (!driverId || !title) return null;
        const id = `dact-${randomUUID().slice(0, 12)}`;
        const createdAt = new Date().toISOString();
        await db.execute(
            `INSERT INTO customer_activities (
                id, customerId, bookingId, activityType, title, description,
                status, actorId, actorRole, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id,
                `driver:${driverId}`,
                bookingId ? String(bookingId) : null,
                String(activityType),
                String(title),
                String(description || ''),
                status ? String(status) : null,
                actorId ? String(actorId) : null,
                actorRole ? String(actorRole) : null,
                createdAt
            ]
        );
        return { id, driverId, bookingId, activityType, title, description, createdAt };
    }

    async getDriverFullProfile(driverId, requestingUser) {
        const driver = await driversService.getDriverById(driverId, requestingUser);
        const userRow = await db.queryOne(
            `SELECT id, name, username, email, avatar, status, phone, createdAt
             FROM users WHERE id = ? OR (phone IS NOT NULL AND phone = ?) LIMIT 1`,
            [driver.userId || driver.id, driver.phone || null]
        );

        const assignmentBookingRows = await db.queryAll(
            `SELECT DISTINCT bookingId FROM booking_assignments
             WHERE driverId = ? OR (? IS NOT NULL AND driverPhone = ?) OR (? IS NOT NULL AND driverName = ?)`,
            [driver.id, driver.phone || null, driver.phone || null, driver.name || null, driver.name || null]
        ).catch(() => []);
        const assignedBookingIds = assignmentBookingRows.map(r => r.bookingId).filter(Boolean);

        let bookings;
        if (assignedBookingIds.length > 0) {
            const ph = assignedBookingIds.map(() => '?').join(',');
            bookings = await db.queryAll(
                `SELECT * FROM bookings
                 WHERE deletedAt IS NULL
                   AND (driverId = ? OR (? IS NOT NULL AND driverPhone = ?) OR (? IS NOT NULL AND driverName = ?) OR id IN (${ph}))
                 ORDER BY createdAt DESC`,
                [driver.id, driver.phone || null, driver.phone || null, driver.name || null, driver.name || null, ...assignedBookingIds]
            );
        } else {
            bookings = await db.queryAll(
                `SELECT * FROM bookings
                 WHERE deletedAt IS NULL
                   AND (driverId = ? OR (? IS NOT NULL AND driverPhone = ?) OR (? IS NOT NULL AND driverName = ?))
                 ORDER BY createdAt DESC`,
                [driver.id, driver.phone || null, driver.phone || null, driver.name || null, driver.name || null]
            );
        }

        // Resolve driver's primary assigned vehicle from inventory
        let assignedVehicleRow = null;
        if (driver.vehicleId) {
            assignedVehicleRow = await db.queryOne('SELECT id, name, category, registration FROM inventory WHERE id = ?', [driver.vehicleId]).catch(() => null);
        }
        if (!assignedVehicleRow) {
            assignedVehicleRow = await db.queryOne('SELECT id, name, category, registration FROM inventory WHERE primaryDriverId = ? LIMIT 1', [driver.id]).catch(() => null);
        }

        // Resolve customer profiles served by this driver
        const allCustomers = await db.queryAll(
            `SELECT id, name, username, email, phone, avatar, zones, status FROM users WHERE role = 'customer'`
        ).catch(() => []);
        const custById = new Map();
        const custByPhone = new Map();
        for (const c of allCustomers) {
            if (c.id) custById.set(c.id, c);
            const normP = String(c.phone || '').replace(/\D/g, '');
            if (normP.length >= 6) custByPhone.set(normP.slice(-10), c);
        }
        const linkedCustomerMap = new Map();
        const enrichedBookings = bookings.map(b => {
            let matchedCust = b.customerId && custById.has(b.customerId) ? custById.get(b.customerId) : null;
            if (!matchedCust && b.customerPhone) {
                const normP = String(b.customerPhone).replace(/\D/g, '');
                if (normP.length >= 6 && custByPhone.has(normP.slice(-10))) matchedCust = custByPhone.get(normP.slice(-10));
            }
            const resolvedCustomerId = matchedCust?.id || b.customerId || null;
            const resolvedName = sanitizePlainText(matchedCust?.name || b.customerName || 'Guest Customer', 'Customer');
            const resolvedPhone = matchedCust?.phone || b.customerPhone || null;
            const mapKey = resolvedCustomerId || `${resolvedName}|${resolvedPhone || ''}`;
            if (!linkedCustomerMap.has(mapKey)) {
                linkedCustomerMap.set(mapKey, {
                    customerId: resolvedCustomerId,
                    name: resolvedName,
                    phone: resolvedPhone,
                    email: matchedCust?.email || null,
                    avatar: matchedCust?.avatar || null,
                    zones: matchedCust?.zones || null,
                    status: matchedCust?.status || 'active',
                    tripCount: 0,
                    activeTripsCount: 0,
                    completedTripsCount: 0,
                    totalVolume: 0,
                    lastBookingId: b.id,
                    lastBookingStatus: b.status || 'Pending',
                    lastService: b.service || null,
                    lastVehicle: b.vehicle || null,
                    lastRoute: `${b.pickupLocation || 'Pickup'} → ${b.dropoffLocation || 'Destination'}`,
                    lastTripAt: b.createdAt || null
                });
            }
            const agg = linkedCustomerMap.get(mapKey);
            agg.tripCount++;
            const stLower = String(b.status || '').toLowerCase();
            if (stLower === 'completed') agg.completedTripsCount++;
            else if (stLower !== 'cancelled' && stLower !== 'rejected') agg.activeTripsCount++;
            if (stLower !== 'cancelled' && stLower !== 'rejected') {
                agg.totalVolume += parseNumericPrice(b.price);
            }
            return {
                ...b,
                customerProfileId: resolvedCustomerId,
                customerNameResolved: resolvedName,
                customerPhoneResolved: resolvedPhone
            };
        });
        const linkedCustomers = Array.from(linkedCustomerMap.values()).sort((a, b) =>
            (b.activeTripsCount - a.activeTripsCount) ||
            String(b.lastTripAt || '').localeCompare(String(a.lastTripAt || ''))
        );

        const bookingIds = bookings.map(b => b.id).filter(Boolean);
        let reviews = [];
        if (bookingIds.length > 0) {
            const placeholders = bookingIds.map(() => '?').join(',');
            reviews = await db.queryAll(
                `SELECT * FROM reviews WHERE bookingId IN (${placeholders}) ORDER BY createdAt DESC`,
                bookingIds
            );
        }

        const storedNotes = await db.queryAll(
            `SELECT * FROM customer_activities WHERE customerId = ? ORDER BY createdAt DESC LIMIT 200`,
            [`driver:${driver.id}`]
        );

        const synthesized = bookings.map(b => ({
            id: `dhist-${b.id}`,
            driverId: driver.id,
            bookingId: b.id,
            activityType: 'TRIP_ASSIGNED',
            title: `${b.service || 'Trip'} · ${b.vehicle || 'Vehicle'}`,
            description: `${b.pickupLocation || 'Pickup'} → ${b.dropoffLocation || 'Destination'} · Customer: ${b.customerName || 'Guest'} (${b.price || '৳0'})`,
            status: b.status || 'Pending',
            actorRole: 'system',
            createdAt: b.createdAt || new Date().toISOString()
        }));

        const activities = [...storedNotes, ...synthesized].sort((a, b) =>
            String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );

        let completedTrips = 0;
        let activeTrips = 0;
        let cancelledTrips = 0;
        let totalVolume = 0;
        const services = [];

        for (const b of bookings) {
            const st = String(b.status || '').toLowerCase();
            if (st === 'completed') completedTrips++;
            else if (st === 'cancelled' || st === 'rejected') cancelledTrips++;
            else activeTrips++;

            if (st !== 'cancelled' && st !== 'rejected') {
                totalVolume += parseNumericPrice(b.price);
            }
            if (b.service) services.push(b.service);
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
            driver: {
                ...driver,
                email: driver.email || userRow?.email || null,
                avatar: driver.photo || userRow?.avatar || null,
                assignedVehicle: assignedVehicleRow
                    ? `${assignedVehicleRow.name}${assignedVehicleRow.registration ? ' (' + assignedVehicleRow.registration + ')' : ''}`
                    : (driver.assignedVehicle || driver.vehicleType || 'Unassigned'),
                assignedVehicleId: assignedVehicleRow?.id || driver.vehicleId || null,
                accountStatus: userRow?.status || driver.status || 'pending'
            },
            stats: {
                totalTrips: bookings.length,
                completedTrips,
                activeTrips,
                cancelledTrips,
                totalVolume,
                topService: mostFrequent(services) || 'N/A',
                lastTripAt: bookings[0]?.createdAt || null,
                reviewsCount: reviews.length,
                complaintsCount,
                averageRating: avgRating
            },
            bookings: enrichedBookings,
            linkedCustomers,
            reviews,
            activities
        };
    }

    async addAdminNote(driverId, note, adminUser) {
        const cleanNote = sanitizePlainText(note, '');
        if (!cleanNote) {
            throw new AppError('Observation note text is required', 400);
        }
        const driver = await driversService.getDriverById(driverId, adminUser);
        if (!driver) {
            throw new AppError('Driver not found', 404);
        }
        return await this.recordObservation({
            driverId: driver.id,
            activityType: 'DRIVER_ADMIN_NOTE',
            title: 'Admin Observation Note',
            description: cleanNote,
            actorId: adminUser?.userId || 'admin',
            actorRole: adminUser?.role || 'admin'
        });
    }
}

module.exports = new DriverActivityService();
