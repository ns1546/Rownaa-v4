const { randomUUID } = require('crypto');
const vouchersRepo = require('./vouchers.repository');
const db = require('../../config/db');
const cache = require('../../infrastructure/cache');
const eventBus = require('../../infrastructure/eventBus');
const auditLogger = require('../../infrastructure/auditLogger');
const { AppError } = require('../../middlewares/errorHandler');
const { sanitizePlainText } = require('../../utils/sanitize');

function normalizeServiceKey(service) {
    const s = String(service || '').toLowerCase();
    if (!s) return '';
    if (s.includes('airport')) return 'airport';
    if (s.includes('hourly')) return 'hourly';
    if (s.includes('intercity')) return 'intercity';
    if (s.includes('corporate')) return 'corporate';
    if (s.includes('tour')) return 'tour';
    if (s.includes('ambulance')) return 'ambulance';
    if (s.includes('event') || s.includes('wedding')) return 'event_wedding';
    return s;
}

class VouchersService {
    async listAllAdmin() {
        return await vouchersRepo.findAll();
    }

    async listActivePublic() {
        return await cache.getOrSet('vouchers:active_public', async () => {
            const rows = await vouchersRepo.findActivePublic();
            const now = Date.now();
            return rows.filter(v => {
                if (!v.isActive || !v.isPublicInHub) return false;
                if (v.startsAt && new Date(v.startsAt).getTime() > now) return false;
                if (v.expiresAt && new Date(v.expiresAt).getTime() < now) return false;
                if (v.usageLimitTotal > 0 && v.usedCount >= v.usageLimitTotal) return false;
                return true;
            });
        }, 60);
    }

    async createVoucher(payload, adminUser) {
        const cleanCode = String(payload.code || '').trim().toUpperCase();
        if (!cleanCode) throw new AppError('Voucher code is required', 400);

        const existing = await vouchersRepo.findByCode(cleanCode);
        if (existing) throw new AppError(`Voucher code ${cleanCode} already exists.`, 409);

        if (payload.discountType === 'pct' && Number(payload.discountValue) > 90) {
            throw new AppError('Percentage discount cannot exceed 90%.', 400);
        }

        const rawSvcScope = payload.applicableServices !== undefined
            ? payload.applicableServices
            : (payload.applicableService !== undefined
                ? (payload.applicableService && payload.applicableService !== 'all' ? [payload.applicableService] : 'all')
                : 'all');

        const now = new Date().toISOString();
        const created = await vouchersRepo.create({
            id: `vch-${randomUUID().slice(0, 8)}`,
            code: cleanCode,
            title: sanitizePlainText(payload.title, cleanCode),
            description: payload.description ? sanitizePlainText(payload.description, '') : '',
            badgeText: payload.badgeText ? sanitizePlainText(payload.badgeText, '') : 'Offer',
            discountType: payload.discountType,
            discountValue: Number(payload.discountValue),
            maxDiscount: Number(payload.maxDiscount || 0),
            minFare: Number(payload.minFare || 0),
            applicableServices: rawSvcScope,
            firstRideOnly: Boolean(payload.firstRideOnly),
            usageLimitTotal: Number(payload.usageLimitTotal ?? payload.maxUsesTotal ?? 0),
            usageLimitPerUser: Number(payload.usageLimitPerUser ?? payload.maxUsesPerUser ?? 0),
            startsAt: payload.startsAt || null,
            expiresAt: payload.expiresAt || null,
            isActive: payload.isActive !== false,
            isPublicInHub: payload.isPublicInHub !== false,
            createdBy: adminUser?.userId || 'admin',
            createdAt: now,
            updatedAt: now
        });

        await cache.del('vouchers:active_public');
        eventBus.publish('voucher:updated', { action: 'created', voucher: created }, created.isPublicInHub ? { broadcastWs: true } : { room: 'admin', broadcastWs: true });
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'VOUCHER_CREATED',
            entityType: 'voucher',
            entityId: created.id,
            summary: `Created voucher ${created.code} (${created.discountType === 'pct' ? created.discountValue + '%' : '৳' + created.discountValue})`
        });
        return created;
    }

    async updateVoucher(id, payload, adminUser) {
        const existing = await vouchersRepo.findById(id);
        if (!existing) throw new AppError('Voucher not found', 404);

        const nextCode = payload.code ? String(payload.code).trim().toUpperCase() : existing.code;
        if (nextCode !== existing.code) {
            const clash = await vouchersRepo.findByCode(nextCode);
            if (clash && clash.id !== id) throw new AppError(`Voucher code ${nextCode} already exists.`, 409);
        }
        const nextType = payload.discountType || existing.discountType;
        const nextVal = payload.discountValue !== undefined ? Number(payload.discountValue) : existing.discountValue;
        if (nextType === 'pct' && nextVal > 90) {
            throw new AppError('Percentage discount cannot exceed 90%.', 400);
        }

        const rawSvcScope = payload.applicableServices !== undefined
            ? payload.applicableServices
            : (payload.applicableService !== undefined
                ? (payload.applicableService && payload.applicableService !== 'all' ? [payload.applicableService] : 'all')
                : undefined);

        const updated = await vouchersRepo.update(id, {
            ...payload,
            applicableServices: rawSvcScope,
            usageLimitTotal: payload.usageLimitTotal ?? payload.maxUsesTotal,
            usageLimitPerUser: payload.usageLimitPerUser ?? payload.maxUsesPerUser,
            code: nextCode,
            title: payload.title !== undefined ? sanitizePlainText(payload.title, existing.title) : undefined,
            description: payload.description !== undefined ? sanitizePlainText(payload.description, '') : undefined,
            badgeText: payload.badgeText !== undefined ? sanitizePlainText(payload.badgeText, '') : undefined
        });

        await cache.del('vouchers:active_public');
        eventBus.publish('voucher:updated', { action: 'updated', voucher: updated }, updated.isPublicInHub ? { broadcastWs: true } : { room: 'admin', broadcastWs: true });
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'VOUCHER_UPDATED',
            entityType: 'voucher',
            entityId: id,
            summary: `Updated voucher ${updated.code}`
        });
        return updated;
    }

    async toggleVoucher(id, isActive, adminUser) {
        const existing = await vouchersRepo.findById(id);
        if (!existing) throw new AppError('Voucher not found', 404);
        const nextActive = isActive !== undefined ? Boolean(isActive) : !existing.isActive;
        const updated = await vouchersRepo.update(id, { isActive: nextActive });
        await cache.del('vouchers:active_public');
        eventBus.publish('voucher:updated', { action: 'toggled', voucher: updated }, updated.isPublicInHub ? { broadcastWs: true } : { room: 'admin', broadcastWs: true });
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'VOUCHER_TOGGLED',
            entityType: 'voucher',
            entityId: id,
            summary: `Voucher ${updated.code} set to ${nextActive ? 'active' : 'inactive'}`
        });
        return updated;
    }

    async deleteVoucher(id, adminUser) {
        const existing = await vouchersRepo.findById(id);
        if (!existing) throw new AppError('Voucher not found', 404);
        await vouchersRepo.remove(id, adminUser?.userId || 'admin');
        await cache.del('vouchers:active_public');
        eventBus.publish('voucher:updated', { action: 'deleted', voucherId: id }, { broadcastWs: true });
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'VOUCHER_MOVED_TO_TRASH',
            entityType: 'voucher',
            entityId: id,
            summary: `Moved voucher ${existing.code} to Trash`
        });
        return { success: true, trashed: true };
    }

    async evaluateVoucher(rawCode, { amount = 0, service = '', userId = null } = {}) {
        const code = String(rawCode || '').trim().toUpperCase();
        if (!code) {
            return { valid: false, discountAmount: 0, error: 'Please enter a voucher code.' };
        }
        const voucher = await vouchersRepo.findByCode(code);
        if (!voucher || !voucher.isActive) {
            return { valid: false, discountAmount: 0, error: 'Invalid or inactive voucher code.' };
        }

        const now = Date.now();
        if (voucher.startsAt && new Date(voucher.startsAt).getTime() > now) {
            return { valid: false, discountAmount: 0, error: 'This voucher is not active yet.' };
        }
        if (voucher.expiresAt && new Date(voucher.expiresAt).getTime() < now) {
            return { valid: false, discountAmount: 0, error: 'This voucher has expired.' };
        }
        if (voucher.usageLimitTotal > 0 && voucher.usedCount >= voucher.usageLimitTotal) {
            return { valid: false, discountAmount: 0, error: 'This voucher redemption limit has been reached.' };
        }

        const svcKey = normalizeServiceKey(service);
        if (Array.isArray(voucher.applicableServices) && voucher.applicableServices.length > 0 && svcKey) {
            const allowed = voucher.applicableServices.map(normalizeServiceKey);
            if (!allowed.includes(svcKey) && !allowed.includes('all')) {
                return { valid: false, discountAmount: 0, error: `Voucher ${code} is not valid for ${svcKey} rides.` };
            }
        }

        const numAmount = Math.max(0, Number(amount) || 0);
        if (voucher.minFare > 0 && numAmount < voucher.minFare) {
            return { valid: false, discountAmount: 0, error: voucher.isPublicInHub ? `Minimum fare ৳${voucher.minFare.toLocaleString()} required for ${code}.` : 'Invalid or ineligible promo code.' };
        }

        if (userId && voucher.usageLimitPerUser > 0) {
            const userUses = await vouchersRepo.countUserRedemptions(voucher.id, userId);
            if (userUses >= voucher.usageLimitPerUser) {
                return { valid: false, discountAmount: 0, error: `You have already used voucher ${code} the maximum allowed times.` };
            }
        }

        if (userId && voucher.firstRideOnly) {
            const priorRide = await db.queryOne(
                "SELECT id FROM bookings WHERE customerId = ? AND status != 'Cancelled' AND deletedAt IS NULL LIMIT 1",
                [userId]
            ).catch(() => null);
            if (priorRide) {
                return { valid: false, discountAmount: 0, error: `Voucher ${code} is valid on first booking only.` };
            }
        }

        let discountAmount = 0;
        if (voucher.discountType === 'pct') {
            discountAmount = Math.round(numAmount * (voucher.discountValue / 100));
            if (voucher.maxDiscount > 0) {
                discountAmount = Math.min(discountAmount, voucher.maxDiscount);
            }
        } else {
            discountAmount = Math.round(voucher.discountValue);
        }
        discountAmount = Math.min(numAmount, discountAmount);

        return {
            valid: true,
            voucher,
            discountAmount: Math.max(0, discountAmount)
        };
    }

    async recordRedemption({ voucherId, code, userId, bookingId, discountAmount }, tx = null) {
        if (!voucherId) return;
        await vouchersRepo.recordRedemption({
            id: `vrd-${randomUUID().slice(0, 8)}`,
            voucherId,
            code,
            userId,
            bookingId,
            discountAmount,
            createdAt: new Date().toISOString()
        }, tx);
        await cache.del('vouchers:active_public');
    }
}

module.exports = new VouchersService();
