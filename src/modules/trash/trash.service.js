const db = require('../../config/db');
const cache = require('../../infrastructure/cache');
const eventBus = require('../../infrastructure/eventBus');
const auditLogger = require('../../infrastructure/auditLogger');
const { AppError } = require('../../middlewares/errorHandler');
const platformRepo = require('../platform/platform.repository');
const platformService = require('../platform/platform.service');
const usersService = require('../users/users.service');

const ENTITY_CONFIG = {
    booking: {
        table: 'bookings',
        pk: 'id',
        labelName: 'Bookings',
        selectCols: "id, customerName AS title, COALESCE(service, '') || ' · ' || COALESCE(pickupLocation, '') AS subtitle, status, deletedAt, deletedBy, createdAt",
        wsEvent: 'booking:updated'
    },
    vehicle: {
        table: 'inventory',
        pk: 'id',
        labelName: 'Vehicles',
        selectCols: "id, name AS title, COALESCE(category, '') || ' · ' || COALESCE(registration, '') AS subtitle, approvalStatus AS status, deletedAt, deletedBy, createdAt",
        wsEvent: 'inventory:updated'
    },
    driver: {
        table: 'drivers',
        pk: 'id',
        labelName: 'Drivers',
        selectCols: "id, name AS title, COALESCE(phone, '') || ' · ' || COALESCE(licenseNumber, '') AS subtitle, approvalStatus AS status, deletedAt, deletedBy, createdAt",
        wsEvent: 'driver:updated'
    },
    organization: {
        table: 'organizations',
        pk: 'id',
        labelName: 'Organizations',
        selectCols: "id, name AS title, COALESCE(ownerName, '') || ' · ' || COALESCE(phone, '') AS subtitle, approvalStatus AS status, deletedAt, deletedBy, createdAt",
        wsEvent: 'fleet:updated'
    },
    user: {
        table: 'users',
        pk: 'id',
        labelName: 'Users & Customers',
        selectCols: "id, COALESCE(name, username) AS title, COALESCE(role, '') || ' · ' || COALESCE(email, phone, '') AS subtitle, role, status, deletedAt, deletedBy, createdAt",
        wsEvent: 'user:updated'
    },
    payment: {
        table: 'payments',
        pk: 'id',
        labelName: 'Payments',
        selectCols: "id, COALESCE(provider, 'manual') || ' ৳' || COALESCE(CAST(amount AS TEXT), '0') AS title, COALESCE(bookingId, '') || ' · ' || COALESCE(transactionId, '') AS subtitle, status, deletedAt, deletedBy, createdAt",
        wsEvent: 'payment:updated'
    },
    voucher: {
        table: 'vouchers',
        pk: 'id',
        labelName: 'Vouchers',
        selectCols: "id, code AS title, COALESCE(title, '') AS subtitle, CASE WHEN isActive = 1 THEN 'Active' ELSE 'Inactive' END AS status, deletedAt, deletedBy, createdAt",
        wsEvent: 'voucher:updated'
    },
    poster: {
        virtual: true,
        labelName: 'Promo Posters',
        wsEvent: 'posters:updated'
    },
    review: {
        table: 'reviews',
        pk: 'id',
        labelName: 'Experience Reviews',
        selectCols: "id, '★ ' || COALESCE(CAST(rating AS TEXT), '5') || ' · ' || COALESCE(category, 'overall') AS title, COALESCE(comment, '') AS subtitle, status, deletedAt, deletedBy, createdAt",
        wsEvent: 'review:updated'
    },
    notification: {
        table: 'notifications',
        pk: 'id',
        labelName: 'Notifications',
        selectCols: "id, title, COALESCE(message, '') AS subtitle, type AS status, deletedAt, deletedBy, createdAt",
        wsEvent: 'notification:updated'
    },
    analytics_session: {
        table: 'customer_journey_sessions',
        pk: 'session_id',
        labelName: 'Customer Analytics',
        selectCols: "session_id AS id, COALESCE(lead_name, lead_phone, session_id) AS title, COALESCE(furthest_stage, '') || ' · ' || COALESCE(last_section, '') AS subtitle, outcome AS status, deletedAt, deletedBy, created_at AS createdAt",
        wsEvent: 'analytics:updated'
    }
};

function normalizeItems(payload = {}) {
    const rawList = [];
    if (Array.isArray(payload.items)) {
        for (const it of payload.items) {
            if (it && it.entityType && it.id) {
                rawList.push({ entityType: String(it.entityType).trim(), id: String(it.id).trim() });
            }
        }
    } else if (payload.entityType && Array.isArray(payload.ids)) {
        const et = String(payload.entityType).trim();
        for (const id of payload.ids) {
            if (id) rawList.push({ entityType: et, id: String(id).trim() });
        }
    }

    const seen = new Set();
    const out = [];
    for (const entry of rawList) {
        if (!ENTITY_CONFIG[entry.entityType]) {
            throw new AppError(`Unsupported trash entity type: ${entry.entityType}`, 400);
        }
        const key = `${entry.entityType}::${entry.id}`;
        if (!seen.has(key)) {
            seen.add(key);
            out.push(entry);
        }
    }
    if (out.length === 0) {
        throw new AppError('At least one valid item must be selected.', 400);
    }
    return out;
}

class TrashService {
    async listTrash({ entityType = 'all', search = '' } = {}) {
        const filterType = entityType && entityType !== 'all' ? String(entityType).trim() : null;
        if (filterType && !ENTITY_CONFIG[filterType]) {
            throw new AppError(`Invalid entityType filter: ${filterType}`, 400);
        }

        const items = [];
        const countsByType = {};
        for (const key of Object.keys(ENTITY_CONFIG)) countsByType[key] = 0;

        for (const [key, cfg] of Object.entries(ENTITY_CONFIG)) {
            if (cfg.virtual) continue;
            const rows = await db.queryAll(
                `SELECT ${cfg.selectCols} FROM "${cfg.table}" WHERE deletedAt IS NOT NULL ORDER BY deletedAt DESC`
            ).catch(() => []);
            countsByType[key] = rows.length;
            if (!filterType || filterType === key) {
                for (const r of rows) {
                    items.push({
                        entityType: key,
                        entityLabel: cfg.labelName,
                        id: r.id,
                        title: r.title || r.id,
                        subtitle: String(r.subtitle || '').replace(/^\s*·\s*|\s*·\s*$/g, '').trim(),
                        status: r.status || 'trashed',
                        deletedAt: r.deletedAt,
                        deletedBy: r.deletedBy || null,
                        createdAt: r.createdAt || null
                    });
                }
            }
        }

        // Virtual JSON posters stored inside platform_settings
        const allPosters = await platformService.listCustomerPosters({ includeInactive: true, includeTrashed: true });
        const trashedPosters = allPosters.filter(p => Boolean(p.deletedAt));
        countsByType.poster = trashedPosters.length;
        if (!filterType || filterType === 'poster') {
            for (const p of trashedPosters) {
                items.push({
                    entityType: 'poster',
                    entityLabel: ENTITY_CONFIG.poster.labelName,
                    id: p.id,
                    title: p.title || p.badge || p.id,
                    subtitle: p.subtitle || p.actionValue || 'Customer App Poster',
                    status: 'trashed',
                    deletedAt: p.deletedAt,
                    deletedBy: p.deletedBy || null,
                    createdAt: p.createdAt || null
                });
            }
        }

        const cleanSearch = String(search || '').trim().toLowerCase();
        const filtered = cleanSearch
            ? items.filter(it =>
                String(it.id || '').toLowerCase().includes(cleanSearch)
                || String(it.title || '').toLowerCase().includes(cleanSearch)
                || String(it.subtitle || '').toLowerCase().includes(cleanSearch)
                || String(it.entityLabel || '').toLowerCase().includes(cleanSearch)
            )
            : items;

        filtered.sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')));
        const totalCount = Object.values(countsByType).reduce((acc, n) => acc + n, 0);

        return {
            totalCount,
            countsByType,
            items: filtered
        };
    }

    async _guardUserMutations(userIds, adminUser) {
        if (!userIds.length) return;
        const placeholders = userIds.map(() => '?').join(', ');
        const targets = await db.queryAll(
            `SELECT id, role, username, email FROM users WHERE id IN (${placeholders})`,
            userIds
        );

        for (const t of targets) {
            if (adminUser && t.id === adminUser.userId) {
                throw new AppError('You cannot delete your own active administrator account.', 400);
            }
            if (t.id === 'usr-admin-1' || String(t.username || '').toLowerCase() === 'admin') {
                throw new AppError('Primary Super Admin account cannot be moved to Trash.', 403);
            }
            if (String(t.role || '').toLowerCase() === 'admin') {
                await usersService._assertSuperAdminPrivilege(adminUser, t);
            }
        }

        const adminTargetsCount = targets.filter(t => String(t.role || '').toLowerCase() === 'admin').length;
        if (adminTargetsCount > 0) {
            const activeAdmins = await db.queryAll("SELECT id FROM users WHERE role = 'admin' AND deletedAt IS NULL");
            const remaining = activeAdmins.filter(a => !userIds.includes(a.id));
            if (remaining.length < 1) {
                throw new AppError('Cannot delete the last remaining active administrator account.', 400);
            }
        }
    }

    async softDeleteItems(payload, adminUser) {
        const items = normalizeItems(payload);
        const actorId = adminUser?.userId || 'admin';
        const now = new Date().toISOString();

        const byType = new Map();
        for (const it of items) {
            const list = byType.get(it.entityType) || [];
            list.push(it.id);
            byType.set(it.entityType, list);
        }

        if (byType.has('user')) {
            await this._guardUserMutations(byType.get('user'), adminUser);
        }

        let movedCount = 0;
        const movedItems = [];

        await db.transaction(async (tx) => {
            for (const [entityType, ids] of byType.entries()) {
                const cfg = ENTITY_CONFIG[entityType];
                if (cfg.virtual) continue;
                const ph = ids.map(() => '?').join(', ');
                const existing = await tx.queryAll(
                    `SELECT ${cfg.pk} AS id FROM "${cfg.table}" WHERE ${cfg.pk} IN (${ph}) AND deletedAt IS NULL`,
                    ids
                );
                if (existing.length === 0) continue;

                const validIds = existing.map(r => r.id);
                const validPh = validIds.map(() => '?').join(', ');
                await tx.execute(
                    `UPDATE "${cfg.table}" SET deletedAt = ?, deletedBy = ? WHERE ${cfg.pk} IN (${validPh}) AND deletedAt IS NULL`,
                    [now, actorId, ...validIds]
                );

                if (entityType === 'user') {
                    await tx.execute(
                        `UPDATE users SET tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id IN (${validPh})`,
                        validIds
                    );
                    await tx.execute(
                        `UPDATE staff_members SET status = 'Suspended' WHERE userId IN (${validPh}) AND role != 'Super Admin'`,
                        validIds
                    ).catch(() => {});
                }

                movedCount += validIds.length;
                for (const id of validIds) movedItems.push({ entityType, id });
            }
        });

        // Handle virtual poster entity outside SQL table
        if (byType.has('poster')) {
            const posterIds = new Set(byType.get('poster'));
            const settings = await platformService.getSettings();
            const currentPosters = Array.isArray(settings.customerPosters) ? [...settings.customerPosters] : [];
            let posterChanged = false;
            const nextPosters = currentPosters.map(p => {
                if (posterIds.has(p.id) && !p.deletedAt) {
                    posterChanged = true;
                    movedCount++;
                    movedItems.push({ entityType: 'poster', id: p.id });
                    return { ...p, deletedAt: now, deletedBy: actorId };
                }
                return p;
            });
            if (posterChanged) {
                await platformRepo.setSetting('customerPosters', nextPosters, actorId);
                eventBus.publish('posters:updated', { posters: nextPosters.filter(p => !p.deletedAt && p.isActive !== false) }, { broadcastWs: true });
            }
        }

        if (byType.has('user')) {
            for (const uid of byType.get('user')) {
                await cache.del(`auth:user:${uid}`);
                eventBus.publish('session:revoked', { userId: uid, reason: 'moved_to_trash' }, { room: `user_${uid}`, broadcastWs: true });
            }
        }

        await cache.delPattern('*');
        for (const entityType of byType.keys()) {
            const cfg = ENTITY_CONFIG[entityType];
            if (cfg?.wsEvent) eventBus.publish(cfg.wsEvent, { action: 'trashed', count: movedCount }, { broadcastWs: true });
        }
        eventBus.publish('trash:updated', { action: 'trashed', count: movedCount }, { room: 'admin', broadcastWs: true });

        await auditLogger.log({
            actorId,
            actorRole: 'admin',
            action: 'SOFT_DELETE_ITEMS',
            entityType: 'trash',
            entityId: movedItems[0]?.id || 'batch',
            summary: `Moved ${movedCount} item(s) to Trash (${Array.from(byType.keys()).join(', ')})`,
            metadata: { count: movedCount, items: movedItems.slice(0, 50) }
        });

        return { movedCount, items: movedItems };
    }

    async restoreItems(payload, adminUser) {
        const items = normalizeItems(payload);
        const actorId = adminUser?.userId || 'admin';

        const byType = new Map();
        for (const it of items) {
            const list = byType.get(it.entityType) || [];
            list.push(it.id);
            byType.set(it.entityType, list);
        }

        let restoredCount = 0;
        const restoredItems = [];

        await db.transaction(async (tx) => {
            for (const [entityType, ids] of byType.entries()) {
                const cfg = ENTITY_CONFIG[entityType];
                if (cfg.virtual) continue;
                const ph = ids.map(() => '?').join(', ');
                const existing = await tx.queryAll(
                    `SELECT ${cfg.pk} AS id FROM "${cfg.table}" WHERE ${cfg.pk} IN (${ph}) AND deletedAt IS NOT NULL`,
                    ids
                );
                if (existing.length === 0) continue;

                const validIds = existing.map(r => r.id);
                const validPh = validIds.map(() => '?').join(', ');
                await tx.execute(
                    `UPDATE "${cfg.table}" SET deletedAt = NULL, deletedBy = NULL WHERE ${cfg.pk} IN (${validPh}) AND deletedAt IS NOT NULL`,
                    validIds
                );
                if (entityType === 'user') {
                    await tx.execute(
                        `UPDATE staff_members SET status = 'Active' WHERE userId IN (${validPh})`,
                        validIds
                    ).catch(() => {});
                }
                restoredCount += validIds.length;
                for (const id of validIds) restoredItems.push({ entityType, id });
            }
        });

        if (byType.has('poster')) {
            const posterIds = new Set(byType.get('poster'));
            const settings = await platformService.getSettings();
            const currentPosters = Array.isArray(settings.customerPosters) ? [...settings.customerPosters] : [];
            let posterChanged = false;
            const nextPosters = currentPosters.map(p => {
                if (posterIds.has(p.id) && p.deletedAt) {
                    posterChanged = true;
                    restoredCount++;
                    restoredItems.push({ entityType: 'poster', id: p.id });
                    const copy = { ...p };
                    delete copy.deletedAt;
                    delete copy.deletedBy;
                    return copy;
                }
                return p;
            });
            if (posterChanged) {
                await platformRepo.setSetting('customerPosters', nextPosters, actorId);
                eventBus.publish('posters:updated', { posters: nextPosters.filter(p => !p.deletedAt && p.isActive !== false) }, { broadcastWs: true });
            }
        }

        if (byType.has('user')) {
            for (const uid of byType.get('user')) {
                await cache.del(`auth:user:${uid}`);
            }
        }

        await cache.delPattern('*');
        for (const entityType of byType.keys()) {
            const cfg = ENTITY_CONFIG[entityType];
            if (cfg?.wsEvent) eventBus.publish(cfg.wsEvent, { action: 'restored', count: restoredCount }, { broadcastWs: true });
        }
        eventBus.publish('trash:updated', { action: 'restored', count: restoredCount }, { room: 'admin', broadcastWs: true });

        await auditLogger.log({
            actorId,
            actorRole: 'admin',
            action: 'RESTORE_FROM_TRASH',
            entityType: 'trash',
            entityId: restoredItems[0]?.id || 'batch',
            summary: `Restored ${restoredCount} item(s) from Trash`,
            metadata: { count: restoredCount, items: restoredItems.slice(0, 50) }
        });

        return { restoredCount, items: restoredItems };
    }

    async purgeItems(payload, adminUser) {
        const items = normalizeItems(payload);
        const actorId = adminUser?.userId || 'admin';

        const byType = new Map();
        for (const it of items) {
            const list = byType.get(it.entityType) || [];
            list.push(it.id);
            byType.set(it.entityType, list);
        }

        if (byType.has('user')) {
            await this._guardUserMutations(byType.get('user'), adminUser);
        }

        let purgedCount = 0;
        const purgedItems = [];

        await db.transaction(async (tx) => {
            if (!db.isPostgres()) {
                await tx.execute('PRAGMA defer_foreign_keys = ON');
            }
            for (const [entityType, ids] of byType.entries()) {
                const cfg = ENTITY_CONFIG[entityType];
                if (cfg.virtual) continue;
                const ph = ids.map(() => '?').join(', ');
                // Only permanently purge records already in Trash (deletedAt IS NOT NULL)
                const existing = await tx.queryAll(
                    `SELECT ${cfg.pk} AS id FROM "${cfg.table}" WHERE ${cfg.pk} IN (${ph}) AND deletedAt IS NOT NULL`,
                    ids
                );
                if (existing.length === 0) continue;

                const validIds = existing.map(r => r.id);
                const validPh = validIds.map(() => '?').join(', ');

                if (entityType === 'booking') {
                    await tx.execute(`DELETE FROM booking_assignments WHERE bookingId IN (${validPh})`, validIds).catch(() => {});
                    await tx.execute(`DELETE FROM customer_activities WHERE bookingId IN (${validPh})`, validIds).catch(() => {});
                    await tx.execute(`DELETE FROM voucher_redemptions WHERE bookingId IN (${validPh})`, validIds).catch(() => {});
                } else if (entityType === 'user') {
                    await tx.execute(`DELETE FROM staff_members WHERE userId IN (${validPh})`, validIds).catch(() => {});
                    await tx.execute(`DELETE FROM notifications WHERE userId IN (${validPh})`, validIds).catch(() => {});
                    await tx.execute(`DELETE FROM customer_activities WHERE customerId IN (${validPh})`, validIds).catch(() => {});
                    await tx.execute(`DELETE FROM drivers WHERE userId IN (${validPh})`, validIds).catch(() => {});
                } else if (entityType === 'voucher') {
                    await tx.execute(`DELETE FROM voucher_redemptions WHERE voucherId IN (${validPh})`, validIds).catch(() => {});
                } else if (entityType === 'analytics_session') {
                    await tx.execute(`DELETE FROM customer_journey_events WHERE session_id IN (${validPh})`, validIds).catch(() => {});
                }

                await tx.execute(
                    `DELETE FROM "${cfg.table}" WHERE ${cfg.pk} IN (${validPh}) AND deletedAt IS NOT NULL`,
                    validIds
                );
                purgedCount += validIds.length;
                for (const id of validIds) purgedItems.push({ entityType, id });
            }
        });

        if (byType.has('poster')) {
            const posterIds = new Set(byType.get('poster'));
            const settings = await platformService.getSettings();
            const currentPosters = Array.isArray(settings.customerPosters) ? [...settings.customerPosters] : [];
            const nextPosters = [];
            let posterChanged = false;
            for (const p of currentPosters) {
                if (posterIds.has(p.id) && p.deletedAt) {
                    posterChanged = true;
                    purgedCount++;
                    purgedItems.push({ entityType: 'poster', id: p.id });
                    platformService._deletePosterLocalFiles(p.id);
                } else {
                    nextPosters.push(p);
                }
            }
            if (posterChanged) {
                await platformRepo.setSetting('customerPosters', nextPosters, actorId);
                eventBus.publish('posters:updated', { posters: nextPosters.filter(p => !p.deletedAt && p.isActive !== false) }, { broadcastWs: true });
            }
        }

        if (byType.has('user')) {
            for (const uid of byType.get('user')) {
                await cache.del(`auth:user:${uid}`);
            }
        }

        await cache.delPattern('*');
        eventBus.publish('trash:updated', { action: 'purged', count: purgedCount }, { room: 'admin', broadcastWs: true });

        await auditLogger.log({
            actorId,
            actorRole: 'admin',
            action: 'PERMANENT_PURGE_TRASH',
            entityType: 'trash',
            entityId: purgedItems[0]?.id || 'batch',
            summary: `Permanently purged ${purgedCount} item(s) from Trash`,
            metadata: { count: purgedCount, items: purgedItems.slice(0, 50) }
        });

        return { purgedCount, items: purgedItems };
    }

    async emptyTrash(entityType = null, adminUser) {
        const snapshot = await this.listTrash({ entityType: entityType || 'all' });
        if (!snapshot.items.length) {
            return { purgedCount: 0, items: [] };
        }
        return await this.purgeItems({
            items: snapshot.items.map(it => ({ entityType: it.entityType, id: it.id }))
        }, adminUser);
    }
}

module.exports = new TrashService();
