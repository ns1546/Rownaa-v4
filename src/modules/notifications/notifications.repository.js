const db = require('../../config/db');

class NotificationsRepository {
    _userFilterClause(userIdOrList) {
        if (Array.isArray(userIdOrList)) {
            const unique = [...new Set(userIdOrList.filter(Boolean))];
            if (unique.length > 1) {
                return { clause: `userId IN (${unique.map(() => '?').join(', ')})`, params: unique };
            }
            return { clause: 'userId = ?', params: [unique[0] || ''] };
        }
        return { clause: 'userId = ?', params: [userIdOrList] };
    }

    _buildFilterConditions(userIdOrList, filters = {}) {
        const { clause: userClause, params: userParams } = this._userFilterClause(userIdOrList);
        const conditions = [userClause, 'deletedAt IS NULL'];
        const params = [...userParams];

        if (filters.fromDate) {
            const fromIso = String(filters.fromDate).trim();
            if (fromIso) {
                conditions.push('createdAt >= ?');
                params.push(fromIso.length === 10 ? `${fromIso}T00:00:00.000Z` : fromIso);
            }
        }
        if (filters.toDate) {
            const toIso = String(filters.toDate).trim();
            if (toIso) {
                conditions.push('createdAt <= ?');
                params.push(toIso.length === 10 ? `${toIso}T23:59:59.999Z` : toIso);
            }
        }
        if (filters.status === 'unread') {
            conditions.push('isRead = 0');
        } else if (filters.status === 'read') {
            conditions.push('isRead = 1');
        }
        if (filters.type && filters.type !== 'all') {
            const t = String(filters.type).trim().toLowerCase();
            if (t === 'payment') {
                conditions.push("(LOWER(type) LIKE '%payment%' OR LOWER(title) LIKE '%payment%' OR LOWER(message) LIKE '%payment%' OR LOWER(title) LIKE '%bkash%' OR LOWER(message) LIKE '%bkash%' OR LOWER(title) LIKE '%nagad%' OR LOWER(message) LIKE '%nagad%' OR LOWER(title) LIKE '%rocket%' OR LOWER(title) LIKE '%payout%' OR LOWER(message) LIKE '%payout%' OR LOWER(title) LIKE '%trx%')");
            } else if (t === 'booking') {
                conditions.push("(LOWER(type) LIKE '%booking%' OR LOWER(title) LIKE '%booking%' OR LOWER(message) LIKE '%booking%' OR LOWER(title) LIKE '%trip%' OR LOWER(message) LIKE '%trip%' OR LOWER(title) LIKE '%airport%' OR LOWER(title) LIKE '%dispatch%' OR LOWER(title) LIKE '%ambulance%')");
            } else if (t === 'registration') {
                conditions.push("(LOWER(type) LIKE '%reg%' OR LOWER(type) LIKE '%driver%' OR LOWER(type) LIKE '%owner%' OR LOWER(title) LIKE '%registered%' OR LOWER(title) LIKE '%application%' OR LOWER(title) LIKE '%driver%' OR LOWER(message) LIKE '%driver%' OR LOWER(title) LIKE '%owner%' OR LOWER(message) LIKE '%owner%' OR LOWER(title) LIKE '%kyc%')");
            } else if (t === 'alert') {
                conditions.push("(LOWER(type) IN ('warning', 'error', 'alert', 'security') OR LOWER(title) LIKE '%alert%' OR LOWER(title) LIKE '%urgent%' OR LOWER(title) LIKE '%lock%' OR LOWER(title) LIKE '%fail%' OR LOWER(message) LIKE '%urgent%')");
            } else if (t === 'system') {
                conditions.push("(LOWER(type) IN ('info', 'success', 'system') AND LOWER(title) NOT LIKE '%payment%' AND LOWER(title) NOT LIKE '%booking%' AND LOWER(title) NOT LIKE '%driver%' AND LOWER(title) NOT LIKE '%owner%')");
            } else {
                conditions.push('(LOWER(type) = ? OR LOWER(title) LIKE ? OR LOWER(message) LIKE ?)');
                params.push(t, `%${t}%`, `%${t}%`);
            }
        }
        if (filters.search) {
            const q = `%${String(filters.search).trim().toLowerCase()}%`;
            conditions.push('(LOWER(title) LIKE ? OR LOWER(message) LIKE ?)');
            params.push(q, q);
        }

        return { whereSql: conditions.join(' AND '), params };
    }

    async findByUserId(userId, filters = {}) {
        const { whereSql, params } = this._buildFilterConditions(userId, filters);
        const limit = filters.limit ? Math.max(1, Math.min(2000, parseInt(filters.limit, 10) || 500)) : null;
        const limitSql = limit ? ` LIMIT ${limit}` : '';
        return await db.queryAll(`SELECT * FROM notifications WHERE ${whereSql} ORDER BY createdAt DESC${limitSql}`, params);
    }

    async countUnread(userId) {
        const { clause, params } = this._userFilterClause(userId);
        const row = await db.queryOne(`SELECT COUNT(*) as count FROM notifications WHERE ${clause} AND deletedAt IS NULL AND isRead = 0`, params);
        return row ? Number(row.count || 0) : 0;
    }

    async create({ id, userId, title, message, type = 'info', createdAt }) {
        await db.execute(
            `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [id, userId, title, message, type, createdAt]
        );
        return await db.queryOne('SELECT * FROM notifications WHERE id = ?', [id]);
    }

    async markAsRead(id, userId) {
        const { clause, params } = this._userFilterClause(userId);
        const res = await db.execute(`UPDATE notifications SET isRead = 1 WHERE id = ? AND ${clause}`, [id, ...params]);
        return Boolean(res && res.changes > 0);
    }

    async markAllAsRead(userId) {
        const { clause, params } = this._userFilterClause(userId);
        await db.execute(`UPDATE notifications SET isRead = 1 WHERE ${clause}`, params);
        return true;
    }

    async deleteOne(id, userId) {
        const { clause, params } = this._userFilterClause(userId);
        const res = await db.execute(`DELETE FROM notifications WHERE id = ? AND ${clause}`, [id, ...params]);
        return Boolean(res && res.changes > 0);
    }

    async clearAll(userId, filters = {}) {
        const { whereSql, params } = this._buildFilterConditions(userId, filters);
        const res = await db.execute(`DELETE FROM notifications WHERE ${whereSql}`, params);
        return Number(res?.changes || 0);
    }
}

module.exports = new NotificationsRepository();
