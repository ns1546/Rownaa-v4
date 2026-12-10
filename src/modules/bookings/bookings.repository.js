const db = require('../../config/db');

function safeParseJson(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try {
        return JSON.parse(val);
    } catch (_) {
        return fallback;
    }
}

function formatJoinedRow(row) {
    if (!row) return row;
    return {
        ...row,
        vehicleEquipment: safeParseJson(row.vehicleEquipment, [])
    };
}

function appendCustomerFilter(customerFilter, alias = '') {
    if (!customerFilter) return null;
    const prefix = alias ? `${alias}.` : '';
    if (typeof customerFilter === 'string') {
        return { sql: `${prefix}customerId = ?`, params: [customerFilter] };
    }
    if (typeof customerFilter === 'object') {
        const clauses = [];
        const params = [];
        if (customerFilter.id) {
            clauses.push(`${prefix}customerId = ?`);
            params.push(customerFilter.id);
        }
        const phones = Array.isArray(customerFilter.phones)
            ? [...new Set(customerFilter.phones.map(p => String(p || '').trim()).filter(Boolean))]
            : [];
        if (phones.length > 0) {
            const ph = phones.map(() => '?').join(', ');
            clauses.push(`(${prefix}customerId IS NULL AND ${prefix}customerPhone IS NOT NULL AND ${prefix}customerPhone <> '' AND ${prefix}customerPhone IN (${ph}))`);
            params.push(...phones);
        }
        if (clauses.length === 0) return null;
        return { sql: `(${clauses.join(' OR ')})`, params };
    }
    return null;
}

class BookingsRepository {
    async findAssignmentsByBookingIds(bookingIds, tx = null) {
        if (!bookingIds || bookingIds.length === 0) return new Map();
        const exec = tx || db;
        const placeholders = bookingIds.map(() => '?').join(', ');
        const rows = await exec.queryAll(
            `SELECT ba.*,
                    i.registration AS vehicleRegistration,
                    i.equipmentChecklist AS vehicleEquipment,
                    i.vehicleType AS vehicleType,
                    d.photo AS driverPhoto,
                    d.licenseNumber AS driverLicense
             FROM booking_assignments ba
             LEFT JOIN inventory i ON i.id = ba.vehicleId
             LEFT JOIN drivers d ON d.id = ba.driverId
             WHERE ba.bookingId IN (${placeholders})
             ORDER BY ba.rowIndex ASC, ba.slotIndex ASC`,
            bookingIds
        );
        const map = new Map();
        for (const r of rows) {
            const formatted = formatJoinedRow(r);
            if (!map.has(formatted.bookingId)) map.set(formatted.bookingId, []);
            map.get(formatted.bookingId).push(formatted);
        }
        return map;
    }

    async findAll({ limit = 50, offset = 0, status, search, customerId, ownerId, driverIds, includeDeleted = false }) {
        let sql = `
            SELECT b.*,
                   i.registration AS vehicleRegistration,
                   i.equipmentChecklist AS vehicleEquipment,
                   i.vehicleType AS vehicleType,
                   d.photo AS driverPhoto,
                   d.licenseNumber AS driverLicense
            FROM bookings b
            LEFT JOIN inventory i ON i.id = b.vehicleId
            LEFT JOIN drivers d ON d.id = b.driverId
            WHERE 1=1
        `;
        const params = [];

        if (!includeDeleted) {
            sql += ' AND b.deletedAt IS NULL';
        }
        if (status) {
            sql += ' AND b.status = ?';
            params.push(status);
        }
        if (search && String(search).trim()) {
            const q = `%${String(search).trim()}%`;
            sql += ' AND (b.id LIKE ? OR b.customerName LIKE ? OR b.customerPhone LIKE ? OR b.vehicle LIKE ? OR b.service LIKE ? OR b.pickupLocation LIKE ? OR b.dropoffLocation LIKE ?)';
            params.push(q, q, q, q, q, q, q);
        }
        const custClause = appendCustomerFilter(customerId, 'b');
        if (custClause) {
            sql += ` AND ${custClause.sql}`;
            params.push(...custClause.params);
        }
        if (ownerId && Array.isArray(driverIds) && driverIds.length > 0) {
            const ph = driverIds.map(() => '?').join(', ');
            sql += ` AND (b.ownerId = ? OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = b.id AND ba.ownerId = ?) OR b.driverId IN (${ph}) OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = b.id AND ba.driverId IN (${ph})))`;
            params.push(ownerId, ownerId, ...driverIds, ...driverIds);
        } else if (ownerId) {
            sql += ' AND (b.ownerId = ? OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = b.id AND ba.ownerId = ?))';
            params.push(ownerId, ownerId);
        } else if (Array.isArray(driverIds) && driverIds.length > 0) {
            const ph = driverIds.map(() => '?').join(', ');
            sql += ` AND (b.driverId IN (${ph}) OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = b.id AND ba.driverId IN (${ph})))`;
            params.push(...driverIds, ...driverIds);
        }

        sql += ' ORDER BY b.createdAt DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const rows = await db.queryAll(sql, params);
        const assignMap = await this.findAssignmentsByBookingIds(rows.map(r => r.id));
        return rows.map(r => ({
            ...formatJoinedRow(r),
            assignments: assignMap.get(r.id) || []
        }));
    }

    async count({ status, search, customerId, ownerId, driverIds, includeDeleted = false }) {
        let sql = 'SELECT COUNT(*) as count FROM bookings WHERE 1=1';
        const params = [];

        if (!includeDeleted) {
            sql += ' AND deletedAt IS NULL';
        }
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        if (search && String(search).trim()) {
            const q = `%${String(search).trim()}%`;
            sql += ' AND (id LIKE ? OR customerName LIKE ? OR customerPhone LIKE ? OR vehicle LIKE ? OR service LIKE ? OR pickupLocation LIKE ? OR dropoffLocation LIKE ?)';
            params.push(q, q, q, q, q, q, q);
        }
        const custClause = appendCustomerFilter(customerId, '');
        if (custClause) {
            sql += ` AND ${custClause.sql}`;
            params.push(...custClause.params);
        }
        if (ownerId && Array.isArray(driverIds) && driverIds.length > 0) {
            const ph = driverIds.map(() => '?').join(', ');
            sql += ` AND (ownerId = ? OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = bookings.id AND ba.ownerId = ?) OR driverId IN (${ph}) OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = bookings.id AND ba.driverId IN (${ph})))`;
            params.push(ownerId, ownerId, ...driverIds, ...driverIds);
        } else if (ownerId) {
            sql += ' AND (ownerId = ? OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = bookings.id AND ba.ownerId = ?))';
            params.push(ownerId, ownerId);
        } else if (Array.isArray(driverIds) && driverIds.length > 0) {
            const ph = driverIds.map(() => '?').join(', ');
            sql += ` AND (driverId IN (${ph}) OR EXISTS (SELECT 1 FROM booking_assignments ba WHERE ba.bookingId = bookings.id AND ba.driverId IN (${ph})))`;
            params.push(...driverIds, ...driverIds);
        }

        const row = await db.queryOne(sql, params);
        return row ? row.count : 0;
    }

    async findById(id, tx = null) {
        const exec = tx || db;
        const row = await exec.queryOne(
            `SELECT b.*,
                    i.registration AS vehicleRegistration,
                    i.equipmentChecklist AS vehicleEquipment,
                    i.vehicleType AS vehicleType,
                    d.photo AS driverPhoto,
                    d.licenseNumber AS driverLicense
             FROM bookings b
             LEFT JOIN inventory i ON i.id = b.vehicleId
             LEFT JOIN drivers d ON d.id = b.driverId
             WHERE b.id = ?`,
            [id]
        );
        if (!row) return null;
        const assignMap = await this.findAssignmentsByBookingIds([id], tx);
        return {
            ...formatJoinedRow(row),
            assignments: assignMap.get(id) || []
        };
    }

    async findConflictingBooking(vehicle, dateTime) {
        return await db.queryOne(
            `SELECT * FROM bookings 
             WHERE (vehicle = ? OR service LIKE ?) 
               AND dateTime = ? 
               AND status NOT IN ('Cancelled', 'Completed') 
               AND deletedAt IS NULL`,
            [vehicle, `%${vehicle}%`, dateTime]
        );
    }

    async create(booking, tx = null) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO bookings (
                id, service, customerName, customerId, ownerId, price, status, 
                dateTime, vehicle, pickupLocation, dropoffLocation, customerPhone, createdAt,
                pickupLat, pickupLng, dropoffLat, dropoffLng, distanceKm, estimatedMinutes, surgeMultiplier,
                serviceType, subType, vehicleId, driverId, organizationId, isReplacementDriver,
                isInsideDhaka, totalCars, approximateGuestCount, quoteStatus,
                carFare, decorationTier, decorationCharge, advancePercent, advanceAmount,
                driverBalance, customerTotalPrice, linkedBookingId, ambulanceCategoryId, metadataJson,
                paymentMethod, transactionRef, paymentStatus, paymentMode
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                booking.id,
                booking.service,
                booking.customerName,
                booking.customerId,
                booking.ownerId,
                booking.price,
                booking.status,
                booking.dateTime,
                booking.vehicle,
                booking.pickupLocation || '',
                booking.dropoffLocation || '',
                booking.customerPhone || '',
                booking.createdAt,
                booking.pickupLat !== undefined ? booking.pickupLat : null,
                booking.pickupLng !== undefined ? booking.pickupLng : null,
                booking.dropoffLat !== undefined ? booking.dropoffLat : null,
                booking.dropoffLng !== undefined ? booking.dropoffLng : null,
                booking.distanceKm !== undefined ? booking.distanceKm : null,
                booking.estimatedMinutes !== undefined ? booking.estimatedMinutes : null,
                booking.surgeMultiplier !== undefined ? booking.surgeMultiplier : 1.0,
                booking.serviceType || null,
                booking.subType || null,
                booking.vehicleId || null,
                booking.driverId || null,
                booking.organizationId || null,
                booking.isReplacementDriver ? 1 : 0,
                booking.isInsideDhaka !== undefined && booking.isInsideDhaka !== null ? (booking.isInsideDhaka ? 1 : 0) : null,
                booking.totalCars || 1,
                booking.approximateGuestCount !== undefined ? booking.approximateGuestCount : null,
                booking.quoteStatus || 'priced',
                booking.carFare !== undefined ? booking.carFare : null,
                booking.decorationTier || null,
                booking.decorationCharge || 0,
                booking.advancePercent || 0,
                booking.advanceAmount || 0,
                booking.driverBalance || 0,
                booking.customerTotalPrice !== undefined ? booking.customerTotalPrice : null,
                booking.linkedBookingId || null,
                booking.ambulanceCategoryId || null,
                booking.metadataJson || null,
                booking.paymentMethod || null,
                booking.transactionRef || null,
                booking.paymentStatus || 'unpaid',
                booking.paymentMode || null
            ]
        );
        return this.findById(booking.id, tx);
    }

    async createAssignments(assignments, tx = null) {
        if (!Array.isArray(assignments) || assignments.length === 0) return [];
        const exec = tx || db;
        for (const a of assignments) {
            await exec.execute(
                `INSERT INTO booking_assignments (
                    id, bookingId, rowIndex, slotIndex, requestedCategory,
                    vehicleId, vehicleName, driverId, driverName, driverPhone,
                    organizationId, ownerId, isReplacementDriver, rowCarFare, status,
                    createdAt, updatedAt
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    a.id,
                    a.bookingId,
                    a.rowIndex ?? 0,
                    a.slotIndex ?? 0,
                    a.requestedCategory || null,
                    a.vehicleId || null,
                    a.vehicleName || null,
                    a.driverId || null,
                    a.driverName || null,
                    a.driverPhone || null,
                    a.organizationId || null,
                    a.ownerId || null,
                    a.isReplacementDriver ? 1 : 0,
                    a.rowCarFare ?? 0,
                    a.status || 'pending',
                    a.createdAt,
                    a.updatedAt
                ]
            );
        }
        return await exec.queryAll('SELECT * FROM booking_assignments WHERE bookingId = ? ORDER BY rowIndex ASC, slotIndex ASC', [assignments[0].bookingId]);
    }

    async updateAssignment(id, updates) {
        const allowed = ['vehicleId', 'vehicleName', 'driverId', 'driverName', 'driverPhone', 'organizationId', 'ownerId', 'isReplacementDriver', 'rowCarFare', 'status', 'updatedAt'];
        const fields = [];
        const values = [];
        for (const k of allowed) {
            if (updates[k] !== undefined) {
                fields.push(`${k} = ?`);
                values.push(k === 'isReplacementDriver' ? (updates[k] ? 1 : 0) : updates[k]);
            }
        }
        if (fields.length > 0) {
            values.push(id);
            await db.execute(`UPDATE booking_assignments SET ${fields.join(', ')} WHERE id = ?`, values);
        }
        return await db.queryOne('SELECT * FROM booking_assignments WHERE id = ?', [id]);
    }

    async updateFields(id, updates) {
        const allowed = [
            'status', 'vehicle', 'vehicleId', 'driverId', 'driverName', 'driverPhone',
            'organizationId', 'ownerId', 'isReplacementDriver', 'quoteStatus',
            'carFare', 'decorationTier', 'decorationCharge', 'advancePercent',
            'advanceAmount', 'driverBalance', 'customerTotalPrice', 'price', 'metadataJson',
            'paymentMethod', 'transactionRef', 'paymentStatus', 'paymentMode'
        ];
        const fields = [];
        const values = [];
        for (const k of allowed) {
            if (updates[k] !== undefined) {
                fields.push(`${k} = ?`);
                values.push(k === 'isReplacementDriver' ? (updates[k] ? 1 : 0) : updates[k]);
            }
        }
        if (fields.length > 0) {
            values.push(id);
            await db.execute(`UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`, values);
        }
        return this.findById(id);
    }

    async updateStatus(id, updateData) {
        if (typeof updateData === 'string') {
            await db.execute('UPDATE bookings SET status = ? WHERE id = ?', [updateData, id]);
        } else if (typeof updateData === 'object' && updateData !== null) {
            return await this.updateFields(id, updateData);
        }
        return this.findById(id);
    }

    async softDelete(id) {
        await db.execute('UPDATE bookings SET deletedAt = ? WHERE id = ?', [new Date().toISOString(), id]);
        return true;
    }

    async restore(id) {
        await db.execute('UPDATE bookings SET deletedAt = NULL WHERE id = ?', [id]);
        return this.findById(id);
    }
}

module.exports = new BookingsRepository();
