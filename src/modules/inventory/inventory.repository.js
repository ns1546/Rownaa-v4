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

function formatInventoryRow(r) {
    if (!r) return null;
    return {
        ...r,
        hasAc: Boolean(r.hasAc),
        isActive: Boolean(r.isActive),
        approvalStatus: r.approvalStatus || 'approved',
        vehicleType: r.vehicleType || 'car',
        registrationCase: r.registrationCase || 'case_3',
        serviceTags: r.serviceTags
            ? (r.serviceTags.startsWith('[') ? safeParseJson(r.serviceTags, []) : r.serviceTags.split(',').map(s => s.trim()).filter(Boolean))
            : [],
        equipmentChecklist: safeParseJson(r.equipmentChecklist, []),
        photos: safeParseJson(r.photosJson, []),
        documents: safeParseJson(r.documentsJson, {})
    };
}

class InventoryRepository {
    async findAll({ includeDeleted = false, ownerId, category, search, zone, serviceTag, sortBy, sortOrder, approvalStatus = 'approved', vehicleType }) {
        let sql = 'SELECT * FROM inventory WHERE 1=1';
        const params = [];

        if (includeDeleted === 'only') {
            sql += ' AND deletedAt IS NOT NULL';
        } else if (!includeDeleted) {
            sql += ' AND deletedAt IS NULL';
        }

        if (approvalStatus && approvalStatus !== 'all') {
            if (approvalStatus === 'approved') {
                sql += " AND (approvalStatus = 'approved' OR approvalStatus IS NULL) AND COALESCE(kycCompleted, 1) = 1";
            } else {
                sql += ' AND approvalStatus = ?';
                params.push(approvalStatus);
            }
        }

        if (vehicleType) {
            sql += ' AND vehicleType = ?';
            params.push(vehicleType);
        }

        if (ownerId) {
            sql += ' AND ownerId = ?';
            params.push(ownerId);
        }
        if (category) {
            sql += ' AND category LIKE ?';
            params.push(`%${category}%`);
        }
        if (zone) {
            sql += ' AND (currentZone LIKE ? OR registration LIKE ? OR currentZone IS NULL)';
            params.push(`%${zone}%`, `%${zone}%`);
        }
        if (serviceTag) {
            sql += ' AND serviceTags LIKE ?';
            params.push(`%${serviceTag}%`);
        }
        if (search) {
            sql += ' AND (name LIKE ? OR category LIKE ? OR registration LIKE ? OR CAST(seats AS TEXT) LIKE ?)';
            params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
        }

        const dir = String(sortOrder || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        if (sortBy === 'baseRate' || sortBy === 'price') {
            sql += ` ORDER BY baseRate ${dir}, name ASC`;
        } else if (sortBy === 'seats') {
            sql += ` ORDER BY seats ${dir}, name ASC`;
        } else {
            sql += ' ORDER BY name ASC';
        }

        const rows = await db.queryAll(sql, params);
        return rows.map(formatInventoryRow);
    }

    async findById(id) {
        const r = await db.queryOne('SELECT * FROM inventory WHERE id = ?', [id]);
        return formatInventoryRow(r);
    }

    async create(car) {
        const serviceTagsStr = Array.isArray(car.serviceTags) ? JSON.stringify(car.serviceTags) : (car.serviceTags || '');
        const equipmentStr = Array.isArray(car.equipmentChecklist) ? JSON.stringify(car.equipmentChecklist) : (car.equipmentChecklist || null);
        const photosStr = car.photosJson || (car.photos ? JSON.stringify(car.photos) : null);
        const docsStr = car.documentsJson || (car.documents ? JSON.stringify(car.documents) : null);

        await db.execute(
            `INSERT INTO inventory (
                id, name, category, categoryId, image, seats, bags, hasAc, serviceTags, 
                baseRate, isActive, ownerId, registration, createdAt,
                lat, lng, currentZone,
                organizationId, vehicleType, registrationCase, primaryDriverId, approvalStatus,
                model, year, color, equipmentChecklist, photosJson, documentsJson
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                car.id,
                car.name,
                car.category,
                car.categoryId || null,
                car.image || 'assets/hero-car.png',
                car.seats || 4,
                car.bags || 2,
                car.hasAc ? 1 : 0,
                serviceTagsStr,
                car.baseRate || 2000,
                car.isActive !== false ? 1 : 0,
                car.ownerId || null,
                car.registration || 'DHAKA METRO',
                new Date().toISOString(),
                car.lat !== undefined ? car.lat : null,
                car.lng !== undefined ? car.lng : null,
                car.currentZone || null,
                car.organizationId || null,
                car.vehicleType || 'car',
                car.registrationCase || 'case_3',
                car.primaryDriverId || null,
                car.approvalStatus || 'approved',
                car.model || null,
                car.year || null,
                car.color || null,
                equipmentStr,
                photosStr,
                docsStr
            ]
        );
        return this.findById(car.id);
    }

    async update(id, updates) {
        const existing = await this.findById(id);
        if (!existing) return null;

        const merged = { ...existing, ...updates };
        const serviceTagsStr = Array.isArray(merged.serviceTags) ? JSON.stringify(merged.serviceTags) : (merged.serviceTags || '');
        const equipmentStr = Array.isArray(merged.equipmentChecklist) ? JSON.stringify(merged.equipmentChecklist) : (merged.equipmentChecklist || null);
        const photosStr = merged.photosJson || (merged.photos ? JSON.stringify(merged.photos) : null);
        const docsStr = merged.documentsJson || (merged.documents ? JSON.stringify(merged.documents) : null);

        await db.execute(
            `UPDATE inventory SET
                name = ?, category = ?, categoryId = ?, image = ?, seats = ?, bags = ?,
                hasAc = ?, serviceTags = ?, baseRate = ?, isActive = ?,
                ownerId = ?, registration = ?, deletedAt = ?,
                lat = ?, lng = ?, currentZone = ?,
                approvalStatus = ?, adminCategoryOverride = ?,
                organizationId = ?, vehicleType = ?, registrationCase = ?, primaryDriverId = ?,
                model = ?, year = ?, color = ?, equipmentChecklist = ?, photosJson = ?, documentsJson = ?,
                kycCompleted = ?, isFlashProfile = ?
             WHERE id = ?`,
            [
                merged.name,
                merged.category,
                merged.categoryId || null,
                merged.image,
                merged.seats,
                merged.bags,
                merged.hasAc ? 1 : 0,
                serviceTagsStr,
                merged.baseRate,
                merged.isActive ? 1 : 0,
                merged.ownerId,
                merged.registration || 'DHAKA METRO',
                merged.deletedAt || null,
                merged.lat !== undefined ? merged.lat : null,
                merged.lng !== undefined ? merged.lng : null,
                merged.currentZone || null,
                merged.approvalStatus || 'approved',
                merged.adminCategoryOverride || null,
                merged.organizationId || null,
                merged.vehicleType || 'car',
                merged.registrationCase || 'case_3',
                merged.primaryDriverId || null,
                merged.model || null,
                merged.year || null,
                merged.color || null,
                equipmentStr,
                photosStr,
                docsStr,
                merged.kycCompleted !== undefined ? (merged.kycCompleted ? 1 : 0) : 1,
                merged.isFlashProfile !== undefined ? (merged.isFlashProfile ? 1 : 0) : 0,
                id
            ]
        );

        return this.findById(id);
    }

    async softDelete(id) {
        await db.execute('UPDATE inventory SET deletedAt = ? WHERE id = ?', [new Date().toISOString(), id]);
        return true;
    }

    async restore(id) {
        await db.execute('UPDATE inventory SET deletedAt = NULL WHERE id = ?', [id]);
        return this.findById(id);
    }

    async hardDelete(id) {
        await db.execute('DELETE FROM inventory WHERE id = ?', [id]);
        return true;
    }
}

module.exports = new InventoryRepository();
