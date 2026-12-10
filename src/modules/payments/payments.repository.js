const db = require('../../config/db');

class PaymentsRepository {
    async findById(id, tx = null) {
        const exec = tx || db;
        return await exec.queryOne(
            `SELECT p.*,
                    b.service AS bookingService,
                    b.customerName AS bookingCustomerName,
                    b.customerPhone AS bookingCustomerPhone,
                    b.price AS bookingPrice,
                    b.advanceAmount AS bookingAdvanceAmount,
                    b.customerTotalPrice AS bookingTotalPrice,
                    b.status AS bookingStatus,
                    b.quoteStatus AS bookingQuoteStatus
             FROM payments p
             LEFT JOIN bookings b ON b.id = p.bookingId
             WHERE p.id = ? AND p.deletedAt IS NULL`,
            [id]
        );
    }

    async findByGatewaySessionKey(gatewaySessionKey, tx = null) {
        if (!gatewaySessionKey) return null;
        const exec = tx || db;
        return await exec.queryOne('SELECT * FROM payments WHERE gatewaySessionKey = ?', [gatewaySessionKey]);
    }

    async findByProviderAndTrxId(provider, transactionId, tx = null) {
        if (!provider || !transactionId) return null;
        const exec = tx || db;
        return await exec.queryOne(
            'SELECT * FROM payments WHERE provider = ? AND LOWER(transactionId) = LOWER(?)',
            [provider, String(transactionId).trim()]
        );
    }

    async findByBookingId(bookingId) {
        return await db.queryAll(
            'SELECT * FROM payments WHERE bookingId = ? AND deletedAt IS NULL ORDER BY createdAt DESC',
            [bookingId]
        );
    }

    async findAll({ status, mode, provider, customerId, bookingId, search, limit = 100, offset = 0 } = {}) {
        let sql = `
            SELECT p.*,
                   b.service AS bookingService,
                   b.customerName AS bookingCustomerName,
                   b.customerPhone AS bookingCustomerPhone,
                   b.vehicle AS bookingVehicle,
                   b.dateTime AS bookingDateTime,
                   b.pickupLocation AS bookingPickup,
                   b.dropoffLocation AS bookingDropoff,
                   b.ownerId AS bookingOwnerId,
                   b.driverName AS bookingDriverName,
                   b.paymentMethod AS bookingPaymentMethod,
                   b.price AS bookingPrice,
                   b.advanceAmount AS bookingAdvanceAmount,
                   b.customerTotalPrice AS bookingTotalPrice,
                   b.status AS bookingStatus,
                   b.quoteStatus AS bookingQuoteStatus
            FROM payments p
            LEFT JOIN bookings b ON b.id = p.bookingId
            WHERE p.deletedAt IS NULL
        `;
        const params = [];

        if (status) {
            sql += ' AND p.status = ?';
            params.push(status);
        }
        if (mode) {
            sql += ' AND p.mode = ?';
            params.push(mode);
        }
        if (provider) {
            sql += ' AND p.provider = ?';
            params.push(provider);
        }
        if (customerId) {
            sql += ' AND (p.customerId = ? OR b.customerId = ?)';
            params.push(customerId, customerId);
        }
        if (bookingId) {
            sql += ' AND p.bookingId = ?';
            params.push(bookingId);
        }
        if (search && String(search).trim()) {
            const q = `%${String(search).trim().toLowerCase()}%`;
            sql += ` AND (
                LOWER(COALESCE(p.id, '')) LIKE ?
                OR LOWER(COALESCE(p.bookingId, '')) LIKE ?
                OR LOWER(COALESCE(p.transactionId, '')) LIKE ?
                OR LOWER(COALESCE(p.senderPhone, '')) LIKE ?
                OR LOWER(COALESCE(p.provider, '')) LIKE ?
                OR LOWER(COALESCE(b.customerName, '')) LIKE ?
                OR LOWER(COALESCE(b.customerPhone, '')) LIKE ?
            )`;
            params.push(q, q, q, q, q, q, q);
        }

        sql += ' ORDER BY p.createdAt DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);
        return await db.queryAll(sql, params);
    }

    async create(payment, tx = null) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO payments (
                id, bookingId, customerId, amount, currency, mode, provider, status,
                senderPhone, transactionId, gatewaySessionKey, gatewayValId, gatewayUrl,
                proofNote, rawCallbackJson, verifiedBy, verifiedAt, rejectionReason,
                createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                payment.id,
                payment.bookingId,
                payment.customerId || null,
                Number(payment.amount) || 0,
                payment.currency || 'BDT',
                payment.mode || 'manual',
                payment.provider,
                payment.status || 'initiated',
                payment.senderPhone || null,
                payment.transactionId || null,
                payment.gatewaySessionKey || null,
                payment.gatewayValId || null,
                payment.gatewayUrl || null,
                payment.proofNote || null,
                payment.rawCallbackJson || null,
                payment.verifiedBy || null,
                payment.verifiedAt || null,
                payment.rejectionReason || null,
                payment.createdAt,
                payment.updatedAt
            ]
        );
        return this.findById(payment.id, tx);
    }

    async updateFields(id, updates, tx = null) {
        const exec = tx || db;
        const allowed = [
            'amount', 'status', 'senderPhone', 'transactionId', 'gatewaySessionKey',
            'gatewayValId', 'gatewayUrl', 'proofNote', 'rawCallbackJson',
            'verifiedBy', 'verifiedAt', 'rejectionReason', 'updatedAt'
        ];
        const fields = [];
        const values = [];
        for (const k of allowed) {
            if (updates[k] !== undefined) {
                fields.push(`${k} = ?`);
                values.push(updates[k]);
            }
        }
        if (fields.length > 0) {
            if (!updates.updatedAt) {
                fields.push('updatedAt = ?');
                values.push(new Date().toISOString());
            }
            values.push(id);
            await exec.execute(`UPDATE payments SET ${fields.join(', ')} WHERE id = ?`, values);
        }
        return this.findById(id, tx);
    }
}

module.exports = new PaymentsRepository();
