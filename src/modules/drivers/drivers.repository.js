const db = require('../../config/db');

class DriversRepository {
    async findAll(status, scope = null) {
        const clauses = ['deletedAt IS NULL'];
        const params = [];
        if (status) {
            clauses.push('status = ?');
            params.push(status);
        }
        if (scope && (scope.ownerId || scope.organizationId || scope.userId)) {
            const orParts = [];
            if (scope.ownerId) {
                orParts.push('ownerId = ?');
                params.push(scope.ownerId);
            }
            if (scope.organizationId) {
                orParts.push('organizationId = ?');
                params.push(scope.organizationId);
            }
            if (scope.userId) {
                orParts.push('userId = ?');
                params.push(scope.userId);
            }
            clauses.push(`(${orParts.join(' OR ')})`);
        }
        const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        return await db.queryAll(`SELECT * FROM drivers ${where} ORDER BY createdAt DESC`, params);
    }

    async findById(id) {
        return await db.queryOne('SELECT * FROM drivers WHERE id = ? AND deletedAt IS NULL', [id]);
    }

    async findByPhone(phone) {
        return await db.queryOne('SELECT * FROM drivers WHERE phone = ? AND deletedAt IS NULL', [phone]);
    }

    async create({
        id, name, phone, licenseNumber, nidNumber, vehicleAssigned,
        status = 'available', rating = 5.0, totalTrips = 0, createdAt,
        ownerId = null, organizationId = null, userId = null, approvalStatus = 'approved'
    }) {
        await db.execute(
            `INSERT INTO drivers (id, name, phone, licenseNumber, nidNumber, vehicleAssigned, status, rating, totalTrips, createdAt, ownerId, organizationId, userId, approvalStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, name, phone, licenseNumber, nidNumber, vehicleAssigned, status, rating, totalTrips, createdAt, ownerId, organizationId, userId, approvalStatus]
        );
        return await this.findById(id);
    }

    async updateStatus(id, status) {
        await db.execute('UPDATE drivers SET status = ? WHERE id = ?', [status, id]);
        return await this.findById(id);
    }

    async incrementTrips(id) {
        await db.execute('UPDATE drivers SET totalTrips = totalTrips + 1 WHERE id = ?', [id]);
        return await this.findById(id);
    }
}

module.exports = new DriversRepository();
