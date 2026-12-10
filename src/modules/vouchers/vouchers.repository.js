const db = require('../../config/db');

function parseVoucherRow(r) {
    if (!r) return null;
    let applicableServices = 'all';
    if (r.applicableServices && r.applicableServices !== 'all') {
        try {
            const parsed = JSON.parse(r.applicableServices);
            if (Array.isArray(parsed) && parsed.length > 0) {
                applicableServices = parsed;
            } else if (typeof parsed === 'string' && parsed.trim()) {
                applicableServices = parsed.trim() === 'all' ? 'all' : [parsed.trim()];
            }
        } catch (_) {
            const rawStr = String(r.applicableServices).trim();
            applicableServices = rawStr && rawStr !== 'all' ? [rawStr] : 'all';
        }
    }
    const applicableService = Array.isArray(applicableServices)
        ? (applicableServices[0] || 'all')
        : (applicableServices || 'all');
    return {
        ...r,
        applicableServices,
        applicableService,
        discountValue: Number(r.discountValue || 0),
        maxDiscount: Number(r.maxDiscount || 0),
        minFare: Number(r.minFare || 0),
        firstRideOnly: Boolean(r.firstRideOnly),
        usageLimitTotal: Number(r.usageLimitTotal || 0),
        usageLimitPerUser: Number(r.usageLimitPerUser || 0),
        maxUsesTotal: Number(r.usageLimitTotal || 0),
        maxUsesPerUser: Number(r.usageLimitPerUser || 0),
        usedCount: Number(r.usedCount || 0),
        isActive: r.isActive === undefined || r.isActive === null ? true : Boolean(r.isActive),
        isPublicInHub: r.isPublicInHub === undefined || r.isPublicInHub === null ? true : Boolean(r.isPublicInHub)
    };
}

class VouchersRepository {
    async findAll() {
        const rows = await db.queryAll('SELECT * FROM vouchers WHERE deletedAt IS NULL ORDER BY createdAt DESC');
        return rows.map(parseVoucherRow);
    }

    async findActivePublic() {
        const rows = await db.queryAll(
            'SELECT * FROM vouchers WHERE isActive = 1 AND isPublicInHub = 1 AND deletedAt IS NULL ORDER BY createdAt DESC'
        );
        return rows.map(parseVoucherRow);
    }

    async findById(id) {
        const row = await db.queryOne('SELECT * FROM vouchers WHERE id = ? AND deletedAt IS NULL', [id]);
        return parseVoucherRow(row);
    }

    async findByCode(code) {
        const clean = String(code || '').trim().toUpperCase();
        if (!clean) return null;
        const row = await db.queryOne('SELECT * FROM vouchers WHERE UPPER(code) = ? AND deletedAt IS NULL', [clean]);
        return parseVoucherRow(row);
    }

    async create(data) {
        const svcStr = Array.isArray(data.applicableServices)
            ? JSON.stringify(data.applicableServices)
            : (data.applicableServices || 'all');
        await db.execute(
            `INSERT INTO vouchers (
                id, code, title, description, badgeText, discountType, discountValue,
                maxDiscount, minFare, applicableServices, firstRideOnly, usageLimitTotal,
                usageLimitPerUser, usedCount, startsAt, expiresAt, isActive, isPublicInHub,
                createdBy, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
            [
                data.id,
                data.code,
                data.title,
                data.description || null,
                data.badgeText || null,
                data.discountType,
                data.discountValue,
                data.maxDiscount || 0,
                data.minFare || 0,
                svcStr,
                data.firstRideOnly ? 1 : 0,
                data.usageLimitTotal || 0,
                data.usageLimitPerUser || 0,
                data.startsAt || null,
                data.expiresAt || null,
                data.isActive !== false ? 1 : 0,
                data.isPublicInHub !== false ? 1 : 0,
                data.createdBy || null,
                data.createdAt,
                data.updatedAt || data.createdAt
            ]
        );
        return await this.findById(data.id);
    }

    async update(id, fields) {
        const existing = await this.findById(id);
        if (!existing) return null;
        const svcStr = fields.applicableServices !== undefined
            ? (Array.isArray(fields.applicableServices) ? JSON.stringify(fields.applicableServices) : (fields.applicableServices || 'all'))
            : (Array.isArray(existing.applicableServices) ? JSON.stringify(existing.applicableServices) : existing.applicableServices);
        await db.execute(
            `UPDATE vouchers SET
                code = ?, title = ?, description = ?, badgeText = ?,
                discountType = ?, discountValue = ?, maxDiscount = ?, minFare = ?,
                applicableServices = ?, firstRideOnly = ?, usageLimitTotal = ?, usageLimitPerUser = ?,
                startsAt = ?, expiresAt = ?, isActive = ?, isPublicInHub = ?, updatedAt = ?
             WHERE id = ?`,
            [
                fields.code ?? existing.code,
                fields.title ?? existing.title,
                fields.description !== undefined ? fields.description : existing.description,
                fields.badgeText !== undefined ? fields.badgeText : existing.badgeText,
                fields.discountType ?? existing.discountType,
                fields.discountValue !== undefined ? fields.discountValue : existing.discountValue,
                fields.maxDiscount !== undefined ? fields.maxDiscount : existing.maxDiscount,
                fields.minFare !== undefined ? fields.minFare : existing.minFare,
                svcStr,
                fields.firstRideOnly !== undefined ? (fields.firstRideOnly ? 1 : 0) : (existing.firstRideOnly ? 1 : 0),
                fields.usageLimitTotal !== undefined ? fields.usageLimitTotal : existing.usageLimitTotal,
                fields.usageLimitPerUser !== undefined ? fields.usageLimitPerUser : existing.usageLimitPerUser,
                fields.startsAt !== undefined ? fields.startsAt : existing.startsAt,
                fields.expiresAt !== undefined ? fields.expiresAt : existing.expiresAt,
                fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : (existing.isActive ? 1 : 0),
                fields.isPublicInHub !== undefined ? (fields.isPublicInHub ? 1 : 0) : (existing.isPublicInHub ? 1 : 0),
                new Date().toISOString(),
                id
            ]
        );
        return await this.findById(id);
    }

    async remove(id, deletedBy = 'admin') {
        const now = new Date().toISOString();
        const res = await db.execute(
            'UPDATE vouchers SET deletedAt = ?, deletedBy = ? WHERE id = ? AND deletedAt IS NULL',
            [now, deletedBy, id]
        );
        return res.changes > 0;
    }

    async countUserRedemptions(voucherId, userId) {
        if (!voucherId || !userId) return 0;
        const r = await db.queryOne(
            'SELECT COUNT(*) AS c FROM voucher_redemptions WHERE voucherId = ? AND userId = ?',
            [voucherId, userId]
        );
        return Number(r?.c || 0);
    }

    async recordRedemption({ id, voucherId, code, userId, bookingId, discountAmount, createdAt }, tx = null) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO voucher_redemptions (id, voucherId, code, userId, bookingId, discountAmount, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, voucherId, code, userId || null, bookingId || null, discountAmount || 0, createdAt]
        );
        await exec.execute(
            'UPDATE vouchers SET usedCount = COALESCE(usedCount, 0) + 1 WHERE id = ?',
            [voucherId]
        );
    }
}

module.exports = new VouchersRepository();
