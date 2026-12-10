const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const driversRepo = require('./drivers.repository');
const db = require('../../config/db');
const eventBus = require('../../infrastructure/eventBus');
const { AppError } = require('../../middlewares/errorHandler');

class DriversService {
    constructor() {
        this.io = null;
    }

    setSocketIO(io) {
        this.io = io;
    }

    async _resolveOwnerScope(user) {
        if (!user || user.role === 'admin') return null;
        const row = await db.queryOne('SELECT organizationId FROM users WHERE id = ?', [user.userId]);
        return { ownerId: user.userId, userId: user.userId, organizationId: row?.organizationId || null };
    }

    _assertDriverScope(driver, scope) {
        if (!scope) return;
        const matchesOwner = driver.ownerId && driver.ownerId === scope.ownerId;
        const matchesSelf = scope.userId && driver.userId && driver.userId === scope.userId;
        const matchesOrg = scope.organizationId && driver.organizationId && driver.organizationId === scope.organizationId;
        if (!matchesOwner && !matchesSelf && !matchesOrg) {
            throw new AppError('Forbidden: Access denied to this driver record', 403);
        }
    }

    _redactForNonAdmin(driver, user) {
        if (!driver || user?.role === 'admin') return driver;
        const clean = { ...driver };
        delete clean.nidNumber;
        delete clean.nidFront;
        delete clean.nidBack;
        delete clean.tinNumber;
        delete clean.payoutMethod;
        delete clean.payoutDetailsJson;
        delete clean.permanentAddress;
        delete clean.presentAddress;
        return clean;
    }

    async getAllDrivers(status, user = null) {
        const scope = await this._resolveOwnerScope(user);
        const list = await driversRepo.findAll(status, scope);
        return list.map(d => this._redactForNonAdmin(d, user));
    }

    async getDriverById(id, user = null) {
        const driver = await driversRepo.findById(id);
        if (!driver) {
            throw new AppError('Driver not found', 404);
        }
        const scope = await this._resolveOwnerScope(user);
        this._assertDriverScope(driver, scope);
        return this._redactForNonAdmin(driver, user);
    }

    async applyPublic(driverData) {
        const cleanName = String(driverData?.name || '').trim();
        const cleanPhone = String(driverData?.phone || '').trim();
        const cleanEmail = driverData?.email ? String(driverData.email).trim().toLowerCase() : null;
        const rawPass = driverData?.password ? String(driverData.password).trim() : '';

        if (!cleanName || cleanName.length < 2) {
            throw new AppError('Driver full name is required', 400);
        }
        if (!cleanPhone || cleanPhone.length < 5) {
            throw new AppError('Driver phone number is required', 400);
        }

        const rawDigits = cleanPhone.replace(/\D/g, '');
        const normPhone = (rawDigits.startsWith('880') && rawDigits.length >= 13) ? `0${rawDigits.slice(3)}` : (rawDigits.startsWith('01') && rawDigits.length === 11 ? rawDigits : cleanPhone);
        const phoneCandidates = [...new Set([cleanPhone, rawDigits, normPhone, normPhone.startsWith('01') ? `88${normPhone}` : normPhone, normPhone.startsWith('01') ? `+88${normPhone}` : normPhone].filter(Boolean))];
        const existingDriver = await driversRepo.findByPhone(cleanPhone) || await db.queryOne(
            `SELECT * FROM drivers WHERE phone IN (${phoneCandidates.map(() => '?').join(', ')}) LIMIT 1`,
            phoneCandidates
        );
        if (existingDriver) {
            throw new AppError(`A driver application with phone ${cleanPhone} is already registered.`, 409);
        }

        const phPlaceholders = phoneCandidates.map(() => '?').join(', ');
        const existingUser = await db.queryOne(
            `SELECT id FROM users WHERE phone IN (${phPlaceholders}) OR LOWER(username) = LOWER(?)${cleanEmail ? ' OR LOWER(email) = LOWER(?)' : ''}`,
            cleanEmail ? [...phoneCandidates, cleanPhone, cleanEmail] : [...phoneCandidates, cleanPhone]
        );
        if (existingUser) {
            throw new AppError('An account with this phone number or email already exists. Please sign in instead.', 409);
        }

        const id = `drv-${randomUUID().slice(0, 8)}`;
        const createdAt = new Date().toISOString();
        const username = cleanPhone;
        const passToHash = rawPass.length >= 6 ? rawPass : randomUUID();
        const hashedPass = await bcrypt.hash(passToHash, 10);

        const created = await db.transaction(async (tx) => {
            await tx.execute(
                `INSERT INTO users (id, name, username, email, password, role, status, emailVerified, phone, createdAt)
                 VALUES (?, ?, ?, ?, ?, 'driver', 'pending', 1, ?, ?)`,
                [id, cleanName, username, cleanEmail || null, hashedPass, cleanPhone, createdAt]
            );

            await tx.execute(
                `INSERT INTO drivers (
                    id, name, phone, licenseNumber, nidNumber, vehicleAssigned, status,
                    rating, totalTrips, createdAt, ownerId, organizationId, userId, approvalStatus,
                    registrationCase, photo, permanentAddress, presentAddress, nidFront, nidBack, licensePhoto, licenseExpiry, emergencyPhone
                ) VALUES (?, ?, ?, ?, ?, ?, 'offline', 5.0, 0, ?, NULL, NULL, ?, 'pending', 'solo', ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    id,
                    cleanName,
                    cleanPhone,
                    driverData.licenseNumber ? String(driverData.licenseNumber).trim().toUpperCase() : `DL-DH-${Math.floor(10000 + Math.random() * 90000)}`,
                    driverData.nidNumber ? String(driverData.nidNumber).trim() : null,
                    driverData.vehicleAssigned ? String(driverData.vehicleAssigned).trim() : 'Seeking Assigned Car',
                    createdAt,
                    id,
                    driverData.photo || null,
                    driverData.permanentAddress || null,
                    driverData.presentAddress || null,
                    driverData.nidFront || null,
                    driverData.nidBack || null,
                    driverData.licensePhoto || null,
                    driverData.licenseExpiry || null,
                    driverData.emergencyPhone || null
                ]
            );

            await tx.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, 'admin', ?, ?, 'warning', 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    'New Solo Driver Application',
                    `${cleanName} (${cleanPhone}) submitted a chauffeur application — pending Admin approval.`,
                    createdAt
                ]
            );

            return await tx.queryOne('SELECT * FROM drivers WHERE id = ?', [id]);
        });

        await eventBus.publish('driver:registered', created, { room: 'admin', broadcastWs: true });
        if (this.io) {
            this.io.to('admin').emit('driver_registered', created);
        }

        return {
            driver: this._redactForNonAdmin(created, { role: 'public' }),
            loginUsername: username,
            userId: id
        };
    }

    async registerDriver(driverData, user = null) {
        const { name, phone, licenseNumber, nidNumber, vehicleAssigned, rating = 5.0, status = 'available' } = driverData;

        if (!name || !name.trim()) {
            throw new AppError('Driver name is required', 400);
        }
        if (!phone || !phone.trim()) {
            throw new AppError('Driver phone number is required', 400);
        }

        const existing = await driversRepo.findByPhone(phone.trim());
        if (existing) {
            throw new AppError(`Driver with phone ${phone} is already registered`, 409);
        }

        const id = `drv-${randomUUID().slice(0, 8)}`;
        const createdAt = new Date().toISOString();
        const isAdmin = user?.role === 'admin';
        const scope = await this._resolveOwnerScope(user);

        // Ensure linked driver login account exists and bind drivers.userId
        let linkedUserId = null;
        try {
            const cleanDigits = phone.replace(/\D/g, '').slice(-8);
            const username = `driver_${cleanDigits || randomUUID().slice(0, 6)}`;
            const rawPass = driverData?.password ? String(driverData.password).trim() : '';
            const existingUser = await db.queryOne(
                'SELECT id, role, organizationId FROM users WHERE (LOWER(username) = LOWER(?) OR phone = ?) AND deletedAt IS NULL',
                [username, phone.trim()]
            );
            if (existingUser) {
                if (existingUser.role !== 'driver') {
                    throw new AppError('Phone number already belongs to a non-driver account.', 409);
                }
                if (!isAdmin && scope?.organizationId && existingUser.organizationId && existingUser.organizationId !== scope.organizationId) {
                    throw new AppError('Driver account is already linked to another organization.', 409);
                }
                linkedUserId = existingUser.id;
            } else {
                const passToHash = rawPass.length >= 6 ? rawPass : randomUUID();
                const hashedPass = await bcrypt.hash(passToHash, 10);
                await db.execute(
                    `INSERT INTO users (id, name, username, password, role, status, emailVerified, phone, createdAt)
                     VALUES (?, ?, ?, ?, 'driver', ?, 1, ?, ?)`,
                    [id, name.trim(), username, hashedPass, isAdmin ? 'active' : 'pending', phone.trim(), createdAt]
                );
                linkedUserId = id;
            }
        } catch (e) {
            if (e instanceof AppError) throw e;
            console.warn('[DriversService] Driver user sync warning:', e.message);
        }

        const created = await driversRepo.create({
            id,
            name: name.trim(),
            phone: phone.trim(),
            licenseNumber: licenseNumber ? licenseNumber.trim().toUpperCase() : `DL-DH-${Math.floor(10000 + Math.random() * 90000)}`,
            nidNumber: nidNumber ? nidNumber.trim() : null,
            vehicleAssigned: vehicleAssigned ? vehicleAssigned.trim() : null,
            status,
            rating: parseFloat(rating) || 5.0,
            totalTrips: 0,
            createdAt,
            ownerId: isAdmin ? (driverData.ownerId || null) : (scope?.ownerId || null),
            organizationId: isAdmin ? (driverData.organizationId || null) : (scope?.organizationId || null),
            userId: linkedUserId,
            approvalStatus: isAdmin ? 'approved' : 'pending'
        });

        await eventBus.publish('driver:registered', created, {
            room: 'admin',
            broadcastWs: true
        });

        if (this.io) {
            this.io.to('admin').emit('driver_registered', created);
        }

        return created;
    }

    async updateStatus(id, status, user = null) {
        const validStatuses = ['available', 'on_trip', 'offline', 'suspended'];
        if (!validStatuses.includes(status)) {
            throw new AppError(`Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}`, 400);
        }
        const existing = await driversRepo.findById(id);
        if (!existing) {
            throw new AppError('Driver not found', 404);
        }
        const scope = await this._resolveOwnerScope(user);
        this._assertDriverScope(existing, scope);

        const updated = await driversRepo.updateStatus(id, status);
        if (!updated) {
            throw new AppError('Driver not found', 404);
        }

        if (this.io) {
            this.io.to('admin').emit('driver_status_updated', updated);
            if (updated.ownerId) {
                this.io.to(`owner_${updated.ownerId}`).emit('driver_status_updated', updated);
            }
        }

        return updated;
    }
}

module.exports = new DriversService();
