const db = require('../../config/db');
const cryptoVault = require('../../utils/cryptoVault');

function safeParseJson(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    const plain = cryptoVault.decryptField(val);
    try {
        return JSON.parse(plain);
    } catch (_) {
        return fallback;
    }
}

function serializeJson(val) {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') return val;
    return JSON.stringify(val);
}

function formatVehicleRow(r) {
    if (!r) return null;
    return {
        ...r,
        ownerNidNumber: cryptoVault.decryptField(r.ownerNidNumber),
        ownerTin: cryptoVault.decryptField(r.ownerTin),
        hasAc: Boolean(r.hasAc),
        isActive: Boolean(r.isActive),
        serviceTags: r.serviceTags
            ? (r.serviceTags.startsWith('[') ? safeParseJson(r.serviceTags, []) : r.serviceTags.split(','))
            : [],
        equipmentChecklist: safeParseJson(r.equipmentChecklist, []),
        photos: safeParseJson(r.photosJson, []),
        documents: safeParseJson(r.documentsJson, {}),
        payoutDetails: safeParseJson(r.payoutDetailsJson, null)
    };
}

function formatDriverRow(r) {
    if (!r) return null;
    return {
        ...r,
        nidNumber: cryptoVault.decryptField(r.nidNumber),
        tinNumber: cryptoVault.decryptField(r.tinNumber),
        isOwnerDriver: Boolean(r.isOwnerDriver),
        payoutDetails: safeParseJson(r.payoutDetailsJson, null)
    };
}

class FleetRegistryRepository {
    async createOrganization(tx, org) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO organizations (
                id, name, address, ownerName, ownerPhoto, phone, altPhone,
                ownerPermanentAddress, ownerPresentAddress,
                tradeLicenseNumber, tradeLicensePhoto, tradeLicenseExpiry,
                ownerNidNumber, ownerNidFront, ownerNidBack, ownerTin,
                payoutMethod, payoutDetailsJson, registrationCase, serviceDomain,
                approvalStatus, registeredByAdminId, otpVerified, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                org.id,
                org.name,
                org.address || null,
                org.ownerName,
                org.ownerPhoto || null,
                org.phone,
                org.altPhone || null,
                org.ownerPermanentAddress || null,
                org.ownerPresentAddress || null,
                org.tradeLicenseNumber,
                org.tradeLicensePhoto || null,
                org.tradeLicenseExpiry || null,
                org.ownerNidNumber ? cryptoVault.encryptField(org.ownerNidNumber) : null,
                org.ownerNidFront || null,
                org.ownerNidBack || null,
                org.ownerTin ? cryptoVault.encryptField(org.ownerTin) : null,
                org.payoutMethod || null,
                org.payoutDetailsJson || org.payoutDetails ? cryptoVault.encryptField(serializeJson(org.payoutDetailsJson || org.payoutDetails)) : null,
                org.registrationCase || 'case_3',
                org.serviceDomain || 'car',
                org.approvalStatus || 'pending',
                org.registeredByAdminId || null,
                org.otpVerified ? 1 : 0,
                org.createdAt,
                org.updatedAt
            ]
        );
        return await exec.queryOne('SELECT * FROM organizations WHERE id = ?', [org.id]);
    }

    async createDriver(tx, drv) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO drivers (
                id, name, phone, licenseNumber, nidNumber, vehicleAssigned, status,
                rating, totalTrips, createdAt,
                organizationId, ownerId, userId, vehicleId, registrationCase, approvalStatus,
                isOwnerDriver, photo, permanentAddress, presentAddress,
                nidFront, nidBack, licensePhoto, licenseExpiry, emergencyPhone,
                payoutMethod, payoutDetailsJson, tinNumber
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                drv.id,
                drv.name,
                drv.phone,
                drv.licenseNumber || null,
                drv.nidNumber ? cryptoVault.encryptField(drv.nidNumber) : null,
                drv.vehicleAssigned || null,
                drv.status || 'available',
                drv.rating ?? 5.0,
                drv.totalTrips ?? 0,
                drv.createdAt,
                drv.organizationId || null,
                drv.ownerId || null,
                drv.userId || null,
                drv.vehicleId || null,
                drv.registrationCase || 'case_3',
                drv.approvalStatus || 'pending',
                drv.isOwnerDriver ? 1 : 0,
                drv.photo || null,
                drv.permanentAddress || null,
                drv.presentAddress || null,
                drv.nidFront || null,
                drv.nidBack || null,
                drv.licensePhoto || null,
                drv.licenseExpiry || null,
                drv.emergencyPhone || null,
                drv.payoutMethod || null,
                (drv.payoutDetailsJson || drv.payoutDetails) ? cryptoVault.encryptField(serializeJson(drv.payoutDetailsJson || drv.payoutDetails)) : null,
                drv.tinNumber ? cryptoVault.encryptField(drv.tinNumber) : null
            ]
        );
        return formatDriverRow(await exec.queryOne('SELECT * FROM drivers WHERE id = ?', [drv.id]));
    }

    async createVehicle(tx, veh) {
        const exec = tx || db;
        const serviceTagsStr = Array.isArray(veh.serviceTags)
            ? JSON.stringify(veh.serviceTags)
            : (veh.serviceTags || JSON.stringify(veh.vehicleType === 'ambulance' ? ['ambulance'] : ['hourly', 'intercity']));
        const parsedPhotos = safeParseJson(veh.photosJson || veh.photos, []);
        const fallbackImage = (Array.isArray(parsedPhotos) && typeof parsedPhotos[0] === 'string' && parsedPhotos[0].trim())
            ? parsedPhotos[0].trim()
            : 'assets/hero-car.png';

        let resolvedCategoryId = veh.categoryId || null;
        let resolvedCategoryName = veh.category || 'Sedan (Standard)';
        if (!resolvedCategoryId && veh.category) {
            const rawCat = String(veh.category).trim();
            const catRow = await exec.queryOne(
                'SELECT id, name FROM vehicle_categories WHERE LOWER(id) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1',
                [rawCat, rawCat]
            ).catch(() => null);
            if (catRow) {
                resolvedCategoryId = catRow.id;
                resolvedCategoryName = catRow.name;
            } else {
                resolvedCategoryId = rawCat.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
            }
        }

        await exec.execute(
            `INSERT INTO inventory (
                id, name, category, categoryId, image, seats, bags, hasAc, serviceTags,
                baseRate, isActive, ownerId, registration, createdAt,
                organizationId, vehicleType, registrationCase, primaryDriverId, approvalStatus,
                adminCategoryOverride, model, year, color,
                equipmentChecklist, photosJson, documentsJson,
                ownerName, ownerPhone, ownerPhoto, ownerPermanentAddress, ownerPresentAddress,
                ownerNidNumber, ownerNidFront, ownerNidBack, ownerTin,
                payoutMethod, payoutDetailsJson, registeredByAdminId
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                veh.id,
                veh.name,
                resolvedCategoryName,
                resolvedCategoryId,
                veh.image || fallbackImage,
                veh.seats || 4,
                veh.bags ?? 2,
                veh.hasAc !== false ? 1 : 0,
                serviceTagsStr,
                veh.baseRate ?? 0,
                veh.isActive !== false ? 1 : 0,
                veh.ownerId || null,
                veh.registration || 'DHAKA METRO',
                veh.createdAt,
                veh.organizationId || null,
                veh.vehicleType || 'car',
                veh.registrationCase || 'case_3',
                veh.primaryDriverId || null,
                veh.approvalStatus || 'pending',
                veh.adminCategoryOverride || null,
                veh.model || null,
                veh.year || null,
                veh.color || null,
                serializeJson(veh.equipmentChecklist),
                serializeJson(veh.photosJson || veh.photos),
                serializeJson(veh.documentsJson || veh.documents),
                veh.ownerName || null,
                veh.ownerPhone || null,
                veh.ownerPhoto || null,
                veh.ownerPermanentAddress || null,
                veh.ownerPresentAddress || null,
                veh.ownerNidNumber ? cryptoVault.encryptField(veh.ownerNidNumber) : null,
                veh.ownerNidFront || null,
                veh.ownerNidBack || null,
                veh.ownerTin ? cryptoVault.encryptField(veh.ownerTin) : null,
                veh.payoutMethod || null,
                (veh.payoutDetailsJson || veh.payoutDetails) ? cryptoVault.encryptField(serializeJson(veh.payoutDetailsJson || veh.payoutDetails)) : null,
                veh.registeredByAdminId || null
            ]
        );
        return formatVehicleRow(await exec.queryOne('SELECT * FROM inventory WHERE id = ?', [veh.id]));
    }

    async linkDriverVehicle(tx, driverId, vehicleId, vehicleName) {
        const exec = tx || db;
        await exec.execute(
            'UPDATE drivers SET vehicleId = ?, vehicleAssigned = ? WHERE id = ?',
            [vehicleId, vehicleName, driverId]
        );
    }

    async findVehicles({ approvalStatus, vehicleType, registrationCase, organizationId, ownerId, userOrgId, driverIds }) {
        let sql = `
            SELECT i.*,
                   o.name AS organizationName,
                   o.ownerName AS orgOwnerName,
                   o.phone AS orgPhone,
                   d.name AS primaryDriverName,
                   d.phone AS primaryDriverPhone,
                   d.approvalStatus AS primaryDriverApprovalStatus,
                   d.licenseNumber AS primaryDriverLicense,
                   d.photo AS primaryDriverPhoto
            FROM inventory i
            LEFT JOIN organizations o ON o.id = i.organizationId
            LEFT JOIN drivers d ON d.id = i.primaryDriverId
            WHERE i.deletedAt IS NULL
        `;
        const params = [];

        if (approvalStatus && approvalStatus !== 'all') {
            sql += ' AND i.approvalStatus = ?';
            params.push(approvalStatus);
        }
        if (vehicleType) {
            sql += ' AND i.vehicleType = ?';
            params.push(vehicleType);
        }
        if (registrationCase) {
            sql += ' AND i.registrationCase = ?';
            params.push(registrationCase);
        }
        if (organizationId) {
            sql += ' AND i.organizationId = ?';
            params.push(organizationId);
        }
        if (ownerId) {
            const orParts = ['i.ownerId = ?'];
            params.push(ownerId);
            if (userOrgId) {
                orParts.push('i.organizationId = ?');
                params.push(userOrgId);
            }
            if (Array.isArray(driverIds) && driverIds.length > 0) {
                orParts.push(`i.primaryDriverId IN (${driverIds.map(() => '?').join(', ')})`);
                params.push(...driverIds);
            }
            sql += ` AND (${orParts.join(' OR ')})`;
        }

        sql += ' ORDER BY i.createdAt DESC';
        const rows = await db.queryAll(sql, params);
        return rows.map(r => ({
            ...formatVehicleRow(r),
            primaryDriver: r.primaryDriverId ? {
                id: r.primaryDriverId,
                name: r.primaryDriverName,
                phone: r.primaryDriverPhone,
                approvalStatus: r.primaryDriverApprovalStatus,
                licenseNumber: r.primaryDriverLicense,
                photo: r.primaryDriverPhoto
            } : null
        }));
    }

    async findDrivers({ approvalStatus, registrationCase, organizationId, ownerId, userOrgId, userId }) {
        let sql = `
            SELECT d.*,
                   o.name AS organizationName,
                   o.ownerName AS orgOwnerName,
                   i.name AS vehicleName,
                   i.registration AS vehicleRegistration
            FROM drivers d
            LEFT JOIN organizations o ON o.id = d.organizationId
            LEFT JOIN inventory i ON i.id = d.vehicleId
            WHERE d.deletedAt IS NULL
        `;
        const params = [];

        if (approvalStatus && approvalStatus !== 'all') {
            sql += ' AND d.approvalStatus = ?';
            params.push(approvalStatus);
        }
        if (registrationCase) {
            sql += ' AND d.registrationCase = ?';
            params.push(registrationCase);
        }
        if (organizationId) {
            sql += ' AND d.organizationId = ?';
            params.push(organizationId);
        }
        if (ownerId) {
            const orParts = ['d.ownerId = ?'];
            params.push(ownerId);
            if (userOrgId) {
                orParts.push('d.organizationId = ?');
                params.push(userOrgId);
            }
            if (userId) {
                orParts.push('d.userId = ?');
                params.push(userId);
            }
            sql += ` AND (${orParts.join(' OR ')})`;
        }

        sql += ' ORDER BY d.createdAt DESC';
        const rows = await db.queryAll(sql, params);
        return rows.map(r => formatDriverRow(r));
    }

    async findOrganizations() {
        const rows = await db.queryAll(`
            SELECT o.*,
                   (SELECT COUNT(*) FROM inventory i WHERE i.organizationId = o.id AND i.deletedAt IS NULL) AS vehicleCount,
                   (SELECT COUNT(*) FROM drivers d WHERE d.organizationId = o.id AND d.deletedAt IS NULL) AS driverCount
            FROM organizations o
            WHERE o.deletedAt IS NULL
            ORDER BY o.createdAt DESC
        `);
        return rows.map(r => ({
            ...r,
            ownerNidNumber: cryptoVault.decryptField(r.ownerNidNumber),
            ownerTin: cryptoVault.decryptField(r.ownerTin),
            otpVerified: Boolean(r.otpVerified),
            payoutDetails: safeParseJson(r.payoutDetailsJson, null)
        }));
    }

    async findOrganizationById(id) {
        const org = await db.queryOne('SELECT * FROM organizations WHERE id = ? AND deletedAt IS NULL', [id]);
        if (!org) return null;
        return {
            ...org,
            ownerNidNumber: cryptoVault.decryptField(org.ownerNidNumber),
            ownerTin: cryptoVault.decryptField(org.ownerTin),
            otpVerified: Boolean(org.otpVerified),
            payoutDetails: safeParseJson(org.payoutDetailsJson, null)
        };
    }

    async findVehicleById(id) {
        const row = await db.queryOne('SELECT * FROM inventory WHERE id = ? AND deletedAt IS NULL', [id]);
        return formatVehicleRow(row);
    }

    async findDriverById(id) {
        const row = await db.queryOne('SELECT * FROM drivers WHERE id = ? AND deletedAt IS NULL', [id]);
        return formatDriverRow(row);
    }

    async findUserOrgId(userId) {
        if (!userId) return null;
        const row = await db.queryOne('SELECT organizationId FROM users WHERE id = ?', [userId]);
        return row ? row.organizationId : null;
    }

    async findUserById(userId) {
        if (!userId) return null;
        return await db.queryOne(
            'SELECT id, name, username, role, status, phone, organizationId, createdAt FROM users WHERE id = ?',
            [userId]
        );
    }

    async findUserByPhoneOrUsername(identifier) {
        if (!identifier) return null;
        return await db.queryOne(
            'SELECT * FROM users WHERE username = ? OR phone = ? LIMIT 1',
            [identifier, identifier]
        );
    }

    async createOwnerUser(tx, user) {
        const exec = tx || db;
        await exec.execute(
            `INSERT INTO users (id, name, username, email, emailVerified, password, role, status, phone, organizationId, payoutMethodsJson, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                user.id,
                user.name,
                user.username,
                user.email || null,
                user.emailVerified !== undefined ? user.emailVerified : 1,
                user.password,
                user.role || 'owner',
                user.status || 'pending',
                user.phone || null,
                user.organizationId || null,
                user.payoutMethodsJson || null,
                user.createdAt
            ]
        );
        return await exec.queryOne(
            'SELECT id, name, username, email, emailVerified, role, status, phone, organizationId, payoutMethodsJson, createdAt FROM users WHERE id = ?',
            [user.id]
        );
    }

    async linkUserOrganization(tx, userId, organizationId) {
        if (!userId || !organizationId) return;
        const exec = tx || db;
        await exec.execute(
            'UPDATE users SET organizationId = ? WHERE id = ? AND (organizationId IS NULL OR organizationId = \'\')',
            [organizationId, userId]
        );
    }
}

module.exports = new FleetRegistryRepository();
