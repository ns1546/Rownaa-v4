const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../config/db');
const { JWT_SECRET, JWT_EXPIRES_IN } = require('../../config/env');
const cache = require('../../infrastructure/cache');
const auditLogger = require('../../infrastructure/auditLogger');
const { AppError } = require('../../middlewares/errorHandler');
const fleetRegistryRepo = require('./fleetRegistry.repository');
const pricingService = require('../pricing/pricing.service');
const eventBus = require('../../infrastructure/eventBus');
const cryptoVault = require('../../utils/cryptoVault');

function safeParseJson(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try { return JSON.parse(val); } catch (_) { return fallback; }
}

const AMBULANCE_CATEGORY_IDS = new Set([
    'general_ambulance',
    'ac_ambulance',
    'icu_oxygen_ambulance',
    'freezer_van'
]);

class FleetRegistryService {
    async _provisionDriverUser(tx, driverData, driverId, organizationId, now) {
        const cleanPhone = String(driverData?.phone || '').trim();
        if (!cleanPhone || cleanPhone.length < 5) return driverData?.userId || null;
        try {
            const cleanDigits = cleanPhone.replace(/\D/g, '').slice(-8);
            const username = `driver_${cleanDigits || driverId.replace(/^drv-/, '')}`;
            const existingUser = await tx.queryOne(
                'SELECT id, role, organizationId FROM users WHERE (phone = ? OR LOWER(username) = LOWER(?)) AND deletedAt IS NULL LIMIT 1',
                [cleanPhone, username]
            );
            if (existingUser) {
                if (existingUser.role !== 'driver') return null;
                if (existingUser.organizationId && organizationId && existingUser.organizationId !== organizationId) {
                    return null;
                }
                return existingUser.id;
            }
            const rawPass = driverData?.password ? String(driverData.password).trim() : '';
            const passToHash = rawPass.length >= 6 ? rawPass : randomUUID();
            const hashedPass = await bcrypt.hash(passToHash, 10);
            await tx.execute(
                `INSERT INTO users (id, name, username, password, role, status, emailVerified, phone, organizationId, createdAt)
                 VALUES (?, ?, ?, ?, 'driver', 'pending', 1, ?, ?, ?)`,
                [driverId, String(driverData?.name || 'Driver').trim(), username, hashedPass, cleanPhone, organizationId || null, now]
            );
            return driverId;
        } catch (_) {
            return driverData?.userId || null;
        }
    }

    async _executeRegistrationCases(tx, payload, { resolvedOwnerId = null, forceOwnerId = false, adminId = null, now }) {
        const { registrationCase, serviceDomain = 'car' } = payload;
        const createdVehicles = [];
        const createdDrivers = [];
        let createdOrg = null;

        if (registrationCase === 'case_1') {
            // Case 1: Owner IS the Driver
            const person = payload.owner || payload.driver || {};
            const vehInput = payload.vehicle || (payload.vehicles && payload.vehicles[0]);
            const ownerId = forceOwnerId ? resolvedOwnerId : (payload.ownerId || person.ownerId || resolvedOwnerId || null);

            const driverId = `drv-${randomUUID().slice(0, 8)}`;
            const vehicleId = `veh-${randomUUID().slice(0, 8)}`;
            const vehicleType = vehInput.vehicleType || (serviceDomain === 'ambulance' ? 'ambulance' : 'car');
            await this._validateCategoryDomain(vehicleType, vehInput.category);

            const drv = await fleetRegistryRepo.createDriver(tx, {
                id: driverId,
                name: person.name,
                phone: person.phone,
                emergencyPhone: person.emergencyPhone || person.altPhone || null,
                licenseNumber: person.licenseNumber || payload.driver?.licenseNumber || null,
                licensePhoto: person.licensePhoto || payload.driver?.licensePhoto || null,
                licenseExpiry: person.licenseExpiry || payload.driver?.licenseExpiry || null,
                nidNumber: person.nidNumber || null,
                nidFront: person.nidFront || null,
                nidBack: person.nidBack || null,
                photo: person.photo || null,
                permanentAddress: person.permanentAddress || null,
                presentAddress: person.presentAddress || null,
                tinNumber: person.tinNumber || null,
                payoutMethod: person.payoutMethod || null,
                payoutDetails: person.payoutDetails || null,
                ownerId,
                userId: ownerId,
                vehicleId,
                vehicleAssigned: vehInput.name,
                registrationCase: 'case_1',
                approvalStatus: 'pending',
                isOwnerDriver: true,
                createdAt: now
            });
            createdDrivers.push(drv);

            const veh = await fleetRegistryRepo.createVehicle(tx, {
                ...vehInput,
                id: vehicleId,
                ownerId,
                vehicleType,
                registrationCase: 'case_1',
                primaryDriverId: driverId,
                approvalStatus: 'pending',
                ownerName: person.name,
                ownerPhone: person.phone,
                ownerPhoto: person.photo || null,
                ownerPermanentAddress: person.permanentAddress || null,
                ownerPresentAddress: person.presentAddress || null,
                ownerNidNumber: person.nidNumber || null,
                ownerNidFront: person.nidFront || null,
                ownerNidBack: person.nidBack || null,
                ownerTin: person.tinNumber || null,
                payoutMethod: person.payoutMethod || null,
                payoutDetails: person.payoutDetails || null,
                registeredByAdminId: adminId,
                createdAt: now
            });
            createdVehicles.push(veh);
        } else if (registrationCase === 'case_2') {
            // Case 2: Owner & Driver are Separate Individuals
            const owner = payload.owner || {};
            const driver = payload.driver || {};
            const vehInput = payload.vehicle || (payload.vehicles && payload.vehicles[0]);
            const ownerId = forceOwnerId ? resolvedOwnerId : (payload.ownerId || owner.ownerId || resolvedOwnerId || null);

            const driverId = `drv-${randomUUID().slice(0, 8)}`;
            const vehicleId = `veh-${randomUUID().slice(0, 8)}`;
            const vehicleType = vehInput.vehicleType || (serviceDomain === 'ambulance' ? 'ambulance' : 'car');
            await this._validateCategoryDomain(vehicleType, vehInput.category);

            const drvUserId = await this._provisionDriverUser(tx, driver, driverId, null, now);
            const drv = await fleetRegistryRepo.createDriver(tx, {
                ...driver,
                id: driverId,
                ownerId,
                userId: drvUserId,
                vehicleId,
                vehicleAssigned: vehInput.name,
                registrationCase: 'case_2',
                approvalStatus: 'pending',
                isOwnerDriver: false,
                createdAt: now
            });
            createdDrivers.push(drv);

            const veh = await fleetRegistryRepo.createVehicle(tx, {
                ...vehInput,
                id: vehicleId,
                ownerId,
                vehicleType,
                registrationCase: 'case_2',
                primaryDriverId: driverId,
                approvalStatus: 'pending',
                ownerName: owner.name,
                ownerPhone: owner.phone,
                ownerPhoto: owner.photo || null,
                ownerPermanentAddress: owner.permanentAddress || null,
                ownerPresentAddress: owner.presentAddress || null,
                ownerNidNumber: owner.nidNumber || null,
                ownerNidFront: owner.nidFront || null,
                ownerNidBack: owner.nidBack || null,
                ownerTin: owner.tinNumber || null,
                payoutMethod: owner.payoutMethod || null,
                payoutDetails: owner.payoutDetails || null,
                registeredByAdminId: adminId,
                createdAt: now
            });
            createdVehicles.push(veh);
        } else if (registrationCase === 'case_3') {
            // Case 3: Organization / Rental Company (1 Org + N Drivers + M Vehicles)
            const orgInput = payload.organization;
            const orgId = `org-${randomUUID().slice(0, 8)}`;
            const ownerId = forceOwnerId ? resolvedOwnerId : (payload.ownerId || orgInput.ownerId || resolvedOwnerId || null);

            createdOrg = await fleetRegistryRepo.createOrganization(tx, {
                ...orgInput,
                id: orgId,
                registrationCase: 'case_3',
                serviceDomain: orgInput.serviceDomain || serviceDomain,
                approvalStatus: 'pending',
                registeredByAdminId: adminId,
                otpVerified: 0,
                createdAt: now,
                updatedAt: now
            });

            const driverTempMap = new Map();
            const driversByIndex = [];
            for (let idx = 0; idx < payload.drivers.length; idx++) {
                const dIn = payload.drivers[idx];
                const driverId = `drv-${randomUUID().slice(0, 8)}`;
                const drvUserId = await this._provisionDriverUser(tx, dIn, driverId, orgId, now);
                const drv = await fleetRegistryRepo.createDriver(tx, {
                    ...dIn,
                    id: driverId,
                    organizationId: orgId,
                    ownerId,
                    userId: drvUserId,
                    registrationCase: 'case_3',
                    approvalStatus: 'pending',
                    isOwnerDriver: false,
                    createdAt: now
                });
                createdDrivers.push(drv);
                driversByIndex.push(drv);
                if (dIn.tempId) driverTempMap.set(dIn.tempId, drv.id);
                driverTempMap.set(String(idx), drv.id);
            }

            for (let vIdx = 0; vIdx < payload.vehicles.length; vIdx++) {
                const vIn = payload.vehicles[vIdx];
                const vehicleId = `veh-${randomUUID().slice(0, 8)}`;
                const vehicleType = vIn.vehicleType || (serviceDomain === 'ambulance' ? 'ambulance' : 'car');
                await this._validateCategoryDomain(vehicleType, vIn.category);

                let resolvedPrimaryDriverId = null;
                if (vIn.primaryDriverIndex === -1 || vIn.primaryDriverIndex === null) {
                    resolvedPrimaryDriverId = null;
                } else if (vIn.primaryDriverIndex !== undefined && driversByIndex[vIn.primaryDriverIndex]) {
                    resolvedPrimaryDriverId = driversByIndex[vIn.primaryDriverIndex].id;
                } else if (vIn.primaryDriverId && driverTempMap.has(vIn.primaryDriverId)) {
                    resolvedPrimaryDriverId = driverTempMap.get(vIn.primaryDriverId);
                } else if (driversByIndex[vIdx]) {
                    resolvedPrimaryDriverId = driversByIndex[vIdx].id;
                } else if (driversByIndex[0]) {
                    resolvedPrimaryDriverId = driversByIndex[0].id;
                }

                const veh = await fleetRegistryRepo.createVehicle(tx, {
                    ...vIn,
                    id: vehicleId,
                    organizationId: orgId,
                    ownerId,
                    vehicleType,
                    registrationCase: 'case_3',
                    primaryDriverId: resolvedPrimaryDriverId,
                    approvalStatus: 'pending',
                    ownerName: orgInput.ownerName,
                    ownerPhone: orgInput.phone,
                    ownerPhoto: orgInput.ownerPhoto || null,
                    ownerPermanentAddress: orgInput.ownerPermanentAddress || null,
                    ownerPresentAddress: orgInput.ownerPresentAddress || null,
                    ownerNidNumber: orgInput.ownerNidNumber || null,
                    ownerNidFront: orgInput.ownerNidFront || null,
                    ownerNidBack: orgInput.ownerNidBack || null,
                    ownerTin: orgInput.ownerTin || null,
                    payoutMethod: orgInput.payoutMethod || null,
                    payoutDetails: orgInput.payoutDetails || null,
                    registeredByAdminId: adminId,
                    createdAt: now
                });
                createdVehicles.push(veh);

                if (resolvedPrimaryDriverId) {
                    const drvObj = driversByIndex.find(d => d.id === resolvedPrimaryDriverId);
                    if (drvObj && !drvObj.vehicleId) {
                        drvObj.vehicleId = vehicleId;
                        await fleetRegistryRepo.linkDriverVehicle(tx, resolvedPrimaryDriverId, vehicleId, veh.name);
                    }
                }
            }
        } else {
            throw new AppError(`Unsupported registrationCase: ${registrationCase}`, 400);
        }

        return {
            registrationCase,
            serviceDomain,
            organization: createdOrg,
            vehicles: createdVehicles,
            drivers: createdDrivers
        };
    }

    async staffRegister(payload, adminUser) {
        const now = new Date().toISOString();
        const adminId = adminUser?.userId || 'admin';

        const result = await db.transaction(async (tx) => {
            return await this._executeRegistrationCases(tx, payload, {
                resolvedOwnerId: null,
                forceOwnerId: false,
                adminId,
                now
            });
        });

        await cache.delPattern('inventory:*');
        return result;
    }

    async publicRegister(payload, requestUser = null) {
        const now = new Date().toISOString();
        const hasPassword = Boolean(payload.password);

        let resolvedOwnerId = null;
        let forceOwnerId = false;
        let shouldCreateUser = false;
        let hashedPassword = null;
        let newUserId = null;
        let ownerPhone = null;
        let ownerDisplayName = null;
        let existingLinkedUser = null;

        if (payload.registrationCase === 'case_1') {
            const person = payload.owner || payload.driver || {};
            ownerPhone = person.phone;
            ownerDisplayName = person.name;
        } else if (payload.registrationCase === 'case_2') {
            const owner = payload.owner || {};
            ownerPhone = owner.phone;
            ownerDisplayName = owner.name;
        } else if (payload.registrationCase === 'case_3') {
            const org = payload.organization || {};
            ownerPhone = org.phone;
            ownerDisplayName = org.ownerName || org.name;
        }

        if (hasPassword) {
            if (!ownerPhone) {
                throw new AppError('Owner mobile number is required to create an account.', 400);
            }
            const existingUser = await fleetRegistryRepo.findUserByPhoneOrUsername(ownerPhone);
            if (existingUser) {
                if (requestUser && requestUser.userId === existingUser.id) {
                    resolvedOwnerId = requestUser.userId;
                    forceOwnerId = true;
                    existingLinkedUser = await fleetRegistryRepo.findUserById(requestUser.userId);
                } else {
                    throw new AppError('An account with this mobile number already exists. Please sign in first.', 409);
                }
            } else {
                shouldCreateUser = true;
                hashedPassword = await bcrypt.hash(payload.password, 10);
                newUserId = `biz-${randomUUID().slice(0, 8)}`;
                resolvedOwnerId = newUserId;
                forceOwnerId = true;
            }
        } else if (requestUser && requestUser.role === 'owner') {
            resolvedOwnerId = requestUser.userId;
            forceOwnerId = true;
        } else if (requestUser?.role !== 'admin') {
            // Unauthenticated / non-admin public submissions cannot spoof another ownerId
            resolvedOwnerId = null;
            forceOwnerId = true;
        }

        const adminId = requestUser?.role === 'admin' ? requestUser.userId : null;

        const result = await db.transaction(async (tx) => {
            const regResult = await this._executeRegistrationCases(tx, payload, {
                resolvedOwnerId,
                forceOwnerId,
                adminId,
                now
            });

            let createdUser = null;
            if (shouldCreateUser) {
                const normalizedEmail = payload.email && String(payload.email).includes('@')
                    ? String(payload.email).trim().toLowerCase()
                    : null;
                const regOwnerSrc = payload.person || payload.owner || {};
                const regPayoutMethod = regOwnerSrc.payoutMethod ? String(regOwnerSrc.payoutMethod).trim() : '';
                const regPayoutDetails = regOwnerSrc.payoutDetails || {};
                const initialPayouts = (regPayoutMethod && regPayoutDetails.accountNumber)
                    ? JSON.stringify([{
                        id: `pm-${randomUUID().slice(0, 8)}`,
                        type: regPayoutMethod,
                        label: regPayoutMethod,
                        accountNumber: String(regPayoutDetails.accountNumber).trim(),
                        details: regPayoutDetails.bankDetails ? String(regPayoutDetails.bankDetails).trim() : '',
                        isDefault: true
                    }])
                    : null;
                createdUser = await fleetRegistryRepo.createOwnerUser(tx, {
                    id: newUserId,
                    name: ownerDisplayName || ownerPhone,
                    username: ownerPhone,
                    email: normalizedEmail,
                    emailVerified: 1,
                    password: hashedPassword,
                    role: 'owner',
                    status: 'pending',
                    phone: ownerPhone,
                    organizationId: regResult.organization ? regResult.organization.id : null,
                    payoutMethodsJson: initialPayouts,
                    createdAt: now
                });
            } else if (existingLinkedUser && regResult.organization) {
                await fleetRegistryRepo.linkUserOrganization(tx, existingLinkedUser.id, regResult.organization.id);
                existingLinkedUser = {
                    ...existingLinkedUser,
                    organizationId: existingLinkedUser.organizationId || regResult.organization.id
                };
            }

            return {
                ...regResult,
                createdUser
            };
        });

        await cache.delPattern('inventory:*');

        await db.execute(
            `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [
                `notif-${randomUUID().slice(0, 8)}`,
                'admin',
                'New Fleet / Partner Registration',
                `${ownerDisplayName || 'New Partner'} (${ownerPhone || 'No phone'}) registered (${payload.registrationCase}) — pending approval.`,
                'warning',
                new Date().toISOString()
            ]
        ).catch(() => {});

        const { createdUser, ...cleanResult } = result;
        if (createdUser) {
            const token = jwt.sign(
                {
                    userId: createdUser.id,
                    username: createdUser.username,
                    role: createdUser.role,
                    name: createdUser.name,
                    tv: Number(createdUser.tokenVersion || 1)
                },
                JWT_SECRET,
                { expiresIn: JWT_EXPIRES_IN }
            );
            return { ...cleanResult, user: createdUser, token };
        }
        if (existingLinkedUser) {
            return { ...cleanResult, user: existingLinkedUser };
        }
        return cleanResult;
    }

    async ownerAddVehicle(payload, user) {
        const now = new Date().toISOString();
        const vehInput = payload.vehicle ? { ...payload, ...payload.vehicle } : payload;
        const isPartner = user && (user.role === 'owner' || user.role === 'driver');
        const ownerId = isPartner ? user.userId : (payload.ownerId || user.userId);

        const ownerUser = await fleetRegistryRepo.findUserById(ownerId);
        const organizationId = (ownerUser && ownerUser.organizationId)
            ? ownerUser.organizationId
            : (user.role === 'admin' ? (payload.organizationId || null) : null);

        const vehicleType = vehInput.vehicleType || 'car';
        await this._validateCategoryDomain(vehicleType, vehInput.category);

        let existingDrv = null;
        if (vehInput.primaryDriverId) {
            existingDrv = await fleetRegistryRepo.findDriverById(vehInput.primaryDriverId);
            if (!existingDrv) {
                throw new AppError('Primary driver not found', 404);
            }
            if (user.role === 'owner' || user.role === 'driver') {
                const ownsDriver = (existingDrv.ownerId && existingDrv.ownerId === ownerId)
                    || (existingDrv.userId && existingDrv.userId === user.userId)
                    || (organizationId && existingDrv.organizationId === organizationId);
                if (!ownsDriver) {
                    throw new AppError('Forbidden: You can only assign your own or your organization drivers.', 403);
                }
            }
        }

        const registrationCase = payload.registrationCase
            || vehInput.registrationCase
            || (organizationId ? 'case_3' : ((payload.driver || vehInput.primaryDriverId) ? 'case_2' : 'case_1'));

        const org = organizationId ? await fleetRegistryRepo.findOrganizationById(organizationId) : null;

        const result = await db.transaction(async (tx) => {
            const vehicleId = `veh-${randomUUID().slice(0, 8)}`;
            let primaryDriverId = vehInput.primaryDriverId || null;
            let createdDriver = null;

            if (!primaryDriverId && payload.driver) {
                const driverId = `drv-${randomUUID().slice(0, 8)}`;
                createdDriver = await fleetRegistryRepo.createDriver(tx, {
                    ...payload.driver,
                    id: driverId,
                    organizationId,
                    ownerId,
                    vehicleId,
                    vehicleAssigned: vehInput.name,
                    registrationCase,
                    approvalStatus: 'pending',
                    isOwnerDriver: registrationCase === 'case_1',
                    createdAt: now
                });
                primaryDriverId = driverId;
            } else if (existingDrv && !existingDrv.vehicleId) {
                await fleetRegistryRepo.linkDriverVehicle(tx, existingDrv.id, vehicleId, vehInput.name);
            }

            const categoriesService = require('../inventory/categories.service');
            const catMeta = await categoriesService.resolveCategoryMeta(
                vehInput.categoryId || vehInput.category,
                vehicleType
            ).catch(() => ({ categoryId: vehInput.categoryId || null, categoryName: vehInput.category }));

            const createdVehicle = await fleetRegistryRepo.createVehicle(tx, {
                ...vehInput,
                category: catMeta.categoryName || vehInput.category,
                categoryId: vehInput.categoryId || catMeta.categoryId || null,
                id: vehicleId,
                organizationId,
                ownerId,
                vehicleType,
                registrationCase,
                primaryDriverId,
                approvalStatus: 'pending',
                ownerName: org?.ownerName || ownerUser?.name || null,
                ownerPhone: org?.phone || ownerUser?.phone || null,
                registeredByAdminId: user.role === 'admin' ? user.userId : null,
                createdAt: now
            });

            return {
                vehicle: createdVehicle,
                driver: createdDriver
            };
        });

        await cache.delPattern('inventory:*');
        return result;
    }

    _sanitizeDriverForNonAdmin(driver) {
        if (!driver) return driver;
        const sanitized = { ...driver };
        delete sanitized.nidNumber;
        delete sanitized.nidFront;
        delete sanitized.nidBack;
        delete sanitized.tinNumber;
        delete sanitized.payoutMethod;
        delete sanitized.payoutDetailsJson;
        delete sanitized.payoutDetails;
        return sanitized;
    }

    _sanitizeVehicleForNonAdmin(vehicle) {
        if (!vehicle) return null;
        const sanitized = { ...vehicle };
        delete sanitized.ownerNidNumber;
        delete sanitized.ownerNidFront;
        delete sanitized.ownerNidBack;
        delete sanitized.ownerTin;
        delete sanitized.ownerPermanentAddress;
        delete sanitized.ownerPresentAddress;
        delete sanitized.payoutMethod;
        delete sanitized.payoutDetailsJson;
        delete sanitized.payoutDetails;
        return sanitized;
    }

    _sanitizeOrganizationForNonAdmin(org) {
        if (!org) return null;
        const sanitized = { ...org };
        delete sanitized.ownerNidNumber;
        delete sanitized.ownerNidFront;
        delete sanitized.ownerNidBack;
        delete sanitized.ownerTin;
        delete sanitized.ownerPermanentAddress;
        delete sanitized.ownerPresentAddress;
        delete sanitized.payoutMethod;
        delete sanitized.payoutDetailsJson;
        return sanitized;
    }

    async getVehicleDetail(id, user) {
        let vehicle = await fleetRegistryRepo.findVehicleById(id);
        if (!vehicle) throw new AppError('Vehicle not found', 404);

        const isAdmin = Boolean(user && user.role === 'admin');
        if (user && (user.role === 'owner' || user.role === 'driver')) {
            const userOrgId = await fleetRegistryRepo.findUserOrgId(user.userId);
            const drvRows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]).catch(() => []);
            const myDrvIds = drvRows.map(r => r.id);
            const ownsDirectly = Boolean(vehicle.ownerId && vehicle.ownerId === user.userId);
            const ownsViaOrg = Boolean(userOrgId && vehicle.organizationId && vehicle.organizationId === userOrgId);
            const isPrimaryDrv = Boolean(vehicle.primaryDriverId && myDrvIds.includes(vehicle.primaryDriverId));
            if (!ownsDirectly && !ownsViaOrg && !isPrimaryDrv) {
                throw new AppError('Forbidden: You can only inspect your own or your organization vehicles.', 403);
            }
        }

        let primaryDriver = vehicle.primaryDriverId
            ? await fleetRegistryRepo.findDriverById(vehicle.primaryDriverId)
            : null;
        let organization = vehicle.organizationId
            ? await fleetRegistryRepo.findOrganizationById(vehicle.organizationId)
            : null;

        if (!isAdmin) {
            vehicle = this._sanitizeVehicleForNonAdmin(vehicle);
            if (primaryDriver) primaryDriver = this._sanitizeDriverForNonAdmin(primaryDriver);
            if (organization) organization = this._sanitizeOrganizationForNonAdmin(organization);
        }

        return {
            vehicle,
            primaryDriver,
            organization
        };
    }

    async listVehicles(query, user) {
        const filters = {
            approvalStatus: query.approvalStatus,
            vehicleType: query.vehicleType,
            registrationCase: query.registrationCase,
            organizationId: query.organizationId
        };
        if (user.role === 'owner' || user.role === 'driver') {
            filters.ownerId = user.userId;
            filters.userOrgId = await fleetRegistryRepo.findUserOrgId(user.userId);
            const drvRows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]).catch(() => []);
            if (drvRows.length > 0) filters.driverIds = drvRows.map(r => r.id);
        }
        const rows = await fleetRegistryRepo.findVehicles(filters);
        if (user?.role === 'admin') return rows;
        return rows.map(v => this._sanitizeVehicleForNonAdmin(v));
    }

    async listDrivers(query, user) {
        const filters = {
            approvalStatus: query.approvalStatus,
            registrationCase: query.registrationCase,
            organizationId: query.organizationId
        };
        if (user.role === 'owner' || user.role === 'driver') {
            filters.ownerId = user.userId;
            filters.userId = user.userId;
            filters.userOrgId = await fleetRegistryRepo.findUserOrgId(user.userId);
        }
        const drivers = await fleetRegistryRepo.findDrivers(filters);
        if (!user || user.role !== 'admin') {
            return drivers.map(d => this._sanitizeDriverForNonAdmin(d));
        }
        return drivers;
    }

    async listOrganizations() {
        return await fleetRegistryRepo.findOrganizations();
    }

    async getOrganizationDetail(id) {
        const org = await fleetRegistryRepo.findOrganizationById(id);
        if (!org) throw new AppError('Organization not found', 404);

        const [vehicles, drivers] = await Promise.all([
            fleetRegistryRepo.findVehicles({ organizationId: id }),
            fleetRegistryRepo.findDrivers({ organizationId: id })
        ]);

        return { organization: org, vehicles, drivers };
    }

    async _validateCategoryDomain(vehicleType, category) {
        if (!category) return;
        const catStr = String(category).trim();
        const catLower = catStr.toLowerCase();

        const config = await pricingService.getConfig();
        const ambCats = config.ambulance?.categories || [];
        const isAmbulanceCategory =
            AMBULANCE_CATEGORY_IDS.has(catStr) ||
            ambCats.some(c => c.id === catStr || c.name.toLowerCase() === catLower) ||
            catLower.includes('ambulance') ||
            catLower.includes('freezer');

        if (vehicleType === 'ambulance' && !isAmbulanceCategory) {
            throw new AppError(`Invalid category '${category}' for ambulance vehicle`, 400);
        }
        if (vehicleType !== 'ambulance' && isAmbulanceCategory) {
            throw new AppError(`Invalid category '${category}' for car vehicle`, 400);
        }
    }

    async approveVehicle(id, { approvalStatus, category, baseRate, approvePrimaryDriver }) {
        if (!['approved', 'rejected', 'pending'].includes(approvalStatus)) {
            throw new AppError('approvalStatus must be approved, rejected, or pending', 400);
        }

        const vehicle = await fleetRegistryRepo.findVehicleById(id);
        if (!vehicle) throw new AppError('Vehicle not found', 404);

        const nextCategory = category || vehicle.category;
        await this._validateCategoryDomain(vehicle.vehicleType || 'car', nextCategory);
        const categoriesService = require('../inventory/categories.service');
        const catMeta = await categoriesService.resolveCategoryMeta(
            nextCategory,
            vehicle.vehicleType || 'car'
        ).catch(() => ({ categoryId: vehicle.categoryId || null, categoryName: nextCategory }));
        const nextCategoryId = catMeta.categoryId || vehicle.categoryId || null;
        const resolvedCatName = catMeta.categoryName || nextCategory;
        const nextOverride = category && category !== vehicle.category ? resolvedCatName : vehicle.adminCategoryOverride;
        const nextBaseRate = baseRate !== undefined ? Number(baseRate) : vehicle.baseRate;

        await db.transaction(async (tx) => {
            await tx.execute(
                `UPDATE inventory SET
                    approvalStatus = ?,
                    category = ?,
                    categoryId = ?,
                    adminCategoryOverride = ?,
                    baseRate = ?,
                    kycCompleted = CASE WHEN ? = 'approved' THEN 1 ELSE kycCompleted END,
                    isFlashProfile = CASE WHEN ? = 'approved' THEN 0 ELSE isFlashProfile END
                 WHERE id = ?`,
                [approvalStatus, resolvedCatName, nextCategoryId, nextOverride || null, nextBaseRate, approvalStatus, approvalStatus, id]
            );

            if (approvalStatus === 'approved' && vehicle.primaryDriverId && approvePrimaryDriver !== false) {
                await tx.execute(
                    "UPDATE drivers SET approvalStatus = 'approved' WHERE id = ? AND (approvalStatus = 'pending' OR approvalStatus IS NULL)",
                    [vehicle.primaryDriverId]
                );
            }

            await auditLogger.log({
                actorId: 'admin',
                actorRole: 'admin',
                action: `VEHICLE_${approvalStatus.toUpperCase()}`,
                entityType: 'inventory',
                entityId: id,
                summary: `Vehicle ${vehicle.name} set to ${approvalStatus} (category: ${nextCategory})`
            }, tx);
        });

        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');

        if (vehicle.ownerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    vehicle.ownerId,
                    `Vehicle ${approvalStatus === 'approved' ? 'Approved' : 'Status Updated'}`,
                    `${vehicle.name} (${vehicle.registration || 'Fleet'}) was marked as ${approvalStatus} (${nextCategory}).`,
                    approvalStatus === 'approved' ? 'success' : 'warning',
                    new Date().toISOString()
                ]
            ).catch(() => {});
            eventBus.publish('inventory:updated', { vehicleId: id, approvalStatus }, { room: `owner_${vehicle.ownerId}`, broadcastWs: true });
        }
        eventBus.publish('inventory:updated', { vehicleId: id, approvalStatus }, { room: 'admin', broadcastWs: true });

        return await fleetRegistryRepo.findVehicleById(id);
    }

    async renewVehicleDocument(id, { docType, expiry, photo }, user) {
        if (!docType || !expiry) {
            throw new AppError('Document type and new expiry date are required', 400);
        }
        const vehicle = await fleetRegistryRepo.findVehicleById(id);
        if (!vehicle) throw new AppError('Vehicle not found', 404);

        if (user && (user.role === 'owner' || user.role === 'driver') && vehicle.ownerId !== user.userId) {
            const userOrgId = await fleetRegistryRepo.findUserOrgId(user.userId);
            const drvRows = await db.queryAll('SELECT id FROM drivers WHERE userId = ?', [user.userId]).catch(() => []);
            const myDrvIds = drvRows.map(r => r.id);
            const isPrimaryDrv = Boolean(vehicle.primaryDriverId && myDrvIds.includes(vehicle.primaryDriverId));
            if ((!userOrgId || vehicle.organizationId !== userOrgId) && !isPrimaryDrv) {
                throw new AppError('Forbidden: You can only renew documents for your own vehicles', 403);
            }
        }

        const keyMap = {
            'Fitness Certificate': 'fitness',
            'fitness': 'fitness',
            'Tax Token': 'taxToken',
            'taxToken': 'taxToken',
            'Reg. Paper': 'blueBook',
            'Blue Book': 'blueBook',
            'blueBook': 'blueBook',
            'Commercial Insurance': 'insurance',
            'Insurance': 'insurance',
            'insurance': 'insurance'
        };
        const docKey = keyMap[docType] || String(docType).toLowerCase().replace(/[^a-z0-9]/g, '');
        const docs = (vehicle.documents && typeof vehicle.documents === 'object') ? { ...vehicle.documents } : {};
        docs[docKey] = {
            ...(docs[docKey] || {}),
            expiry: String(expiry).trim(),
            photo: photo ? String(photo).trim() : (docs[docKey]?.photo || ''),
            renewedAt: new Date().toISOString(),
            status: user?.role === 'admin' ? 'verified' : 'pending_review'
        };

        await db.execute(
            'UPDATE inventory SET documentsJson = ? WHERE id = ?',
            [JSON.stringify(docs), id]
        );

        // Notify Admin about document renewal
        await db.execute(
            `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
             VALUES (?, 'admin', ?, ?, 'info', 0, ?)`,
            [
                `ntf-${randomUUID().slice(0, 8)}`,
                `Document Renewed: ${vehicle.registration || vehicle.name}`,
                `${docType} for ${vehicle.name} (${vehicle.registration || 'N/A'}) updated with expiry ${expiry}.`,
                new Date().toISOString()
            ]
        );

        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');

        if (vehicle.ownerId) {
            eventBus.publish('inventory:updated', { vehicleId: id, docType }, { room: `owner_${vehicle.ownerId}`, broadcastWs: true });
        }
        eventBus.publish('inventory:updated', { vehicleId: id, docType }, { room: 'admin', broadcastWs: true });

        return await fleetRegistryRepo.findVehicleById(id);
    }

    async approveDriver(id, { approvalStatus }) {
        if (!['approved', 'rejected', 'pending'].includes(approvalStatus)) {
            throw new AppError('approvalStatus must be approved, rejected, or pending', 400);
        }
        const driver = await fleetRegistryRepo.findDriverById(id);
        if (!driver) throw new AppError('Driver not found', 404);

        let linkedUserId = driver.userId || null;
        if (!linkedUserId && driver.phone) {
            const matchedUser = await db.queryOne(
                'SELECT id FROM users WHERE id = ? OR phone = ? OR LOWER(username) = LOWER(?)',
                [id, driver.phone, `driver_${String(driver.phone).replace(/\D/g, '').slice(-8)}`]
            );
            if (matchedUser) {
                linkedUserId = matchedUser.id;
            }
        }

        await db.transaction(async (tx) => {
            await tx.execute(
                'UPDATE drivers SET approvalStatus = ?, userId = COALESCE(userId, ?) WHERE id = ?',
                [approvalStatus, linkedUserId, id]
            );
            if (linkedUserId) {
                if (approvalStatus === 'rejected') {
                    await tx.execute(
                        "UPDATE users SET status = ?, tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ? AND role = 'driver'",
                        [approvalStatus, linkedUserId]
                    );
                } else {
                    await tx.execute(
                        "UPDATE users SET status = ? WHERE id = ? AND role = 'driver'",
                        [approvalStatus, linkedUserId]
                    );
                }
            }
        });

        if (linkedUserId) {
            await cache.del(`auth:user:${linkedUserId}`);
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    linkedUserId,
                    `Driver Profile ${approvalStatus === 'approved' ? 'Approved' : 'Updated'}`,
                    `Your chauffeur registration has been marked ${approvalStatus}.`,
                    approvalStatus === 'approved' ? 'success' : 'warning',
                    new Date().toISOString()
                ]
            ).catch(() => {});
            eventBus.publish('driver:updated', { driverId: id, approvalStatus }, { room: `user_${linkedUserId}`, broadcastWs: true });
        }
        if (driver.ownerId) {
            eventBus.publish('driver:updated', { driverId: id, approvalStatus }, { room: `owner_${driver.ownerId}`, broadcastWs: true });
        }
        eventBus.publish('driver:updated', { driverId: id, approvalStatus }, { room: 'admin', broadcastWs: true });

        return await fleetRegistryRepo.findDriverById(id);
    }

    async approveOrganization(id, { approvalStatus, cascade = false }) {
        if (!['approved', 'rejected', 'pending'].includes(approvalStatus)) {
            throw new AppError('approvalStatus must be approved, rejected, or pending', 400);
        }
        const org = await fleetRegistryRepo.findOrganizationById(id);
        if (!org) throw new AppError('Organization not found', 404);

        const now = new Date().toISOString();
        await db.transaction(async (tx) => {
            await tx.execute(
                'UPDATE organizations SET approvalStatus = ?, updatedAt = ? WHERE id = ?',
                [approvalStatus, now, id]
            );
            if (approvalStatus === 'rejected') {
                await tx.execute(
                    "UPDATE users SET status = ?, tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE organizationId = ? AND role = 'owner'",
                    [approvalStatus, id]
                );
            } else {
                await tx.execute(
                    "UPDATE users SET status = ? WHERE organizationId = ? AND role = 'owner'",
                    [approvalStatus, id]
                );
            }

            if (cascade) {
                await tx.execute('UPDATE inventory SET approvalStatus = ? WHERE organizationId = ?', [approvalStatus, id]);
                await tx.execute('UPDATE drivers SET approvalStatus = ? WHERE organizationId = ?', [approvalStatus, id]);
            }

            await auditLogger.log({
                actorId: 'admin',
                actorRole: 'admin',
                action: `ORGANIZATION_${approvalStatus.toUpperCase()}`,
                entityType: 'organization',
                entityId: id,
                summary: `Organization ${org.name} set to ${approvalStatus}${cascade ? ' (cascaded to fleet)' : ''}`
            }, tx);
        });
        if (cascade) {
            await cache.delPattern('car:*');
            await cache.delPattern('inventory:*');
        }
        const linkedOwners = await db.queryAll("SELECT id FROM users WHERE organizationId = ? AND role = 'owner'", [id]).catch(() => []);
        for (const own of linkedOwners) {
            await cache.del(`auth:user:${own.id}`);
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    own.id,
                    `Fleet Organization ${approvalStatus === 'approved' ? 'Approved' : 'Updated'}`,
                    `${org.name} status was updated to ${approvalStatus}${cascade ? ' along with your vehicles & drivers' : ''}.`,
                    approvalStatus === 'approved' ? 'success' : 'warning',
                    now
                ]
            ).catch(() => {});
            eventBus.publish('owner:updated', { organizationId: id, approvalStatus }, { room: `owner_${own.id}`, broadcastWs: true });
        }
        eventBus.publish('owner:updated', { organizationId: id, approvalStatus }, { room: 'admin', broadcastWs: true });

        return await fleetRegistryRepo.findOrganizationById(id);
    }

    async getEligibleDrivers(vehicleId) {
        const vehicle = await fleetRegistryRepo.findVehicleById(vehicleId);
        if (!vehicle) throw new AppError('Vehicle not found', 404);

        const regCase = vehicle.registrationCase || 'case_3';
        const primaryDriver = vehicle.primaryDriverId
            ? await fleetRegistryRepo.findDriverById(vehicle.primaryDriverId)
            : null;

        const safePrimary = primaryDriver ? this._sanitizeDriverForNonAdmin(primaryDriver) : null;
        if (regCase !== 'case_3') {
            return {
                vehicleId: vehicle.id,
                registrationCase: regCase,
                canSwap: false,
                regularDriverId: vehicle.primaryDriverId || null,
                drivers: safePrimary ? [safePrimary] : []
            };
        }

        const orgDrivers = vehicle.organizationId
            ? (await db.queryAll(
                "SELECT * FROM drivers WHERE organizationId = ? AND approvalStatus = 'approved' ORDER BY name ASC",
                [vehicle.organizationId]
            )).map(d => this._sanitizeDriverForNonAdmin(d))
            : (safePrimary ? [safePrimary] : []);

        return {
            vehicleId: vehicle.id,
            registrationCase: 'case_3',
            organizationId: vehicle.organizationId,
            canSwap: true,
            regularDriverId: vehicle.primaryDriverId || null,
            drivers: orgDrivers
        };
    }

    async getMyProfileStatus(user) {
        if (!user?.userId) throw new AppError('Authentication required', 401);
        const uRow = await db.queryOne(
            'SELECT id, name, phone, email, role, status, zones, organizationId, payoutMethodsJson, kycCompleted, isFlashProfile FROM users WHERE id = ? AND deletedAt IS NULL',
            [user.userId]
        );
        if (!uRow) throw new AppError('Account not found', 404);

        const driver = await db.queryOne(
            'SELECT id, name, phone, emergencyPhone, licenseNumber, licenseExpiry, licensePhoto, nidNumber, nidFront, nidBack, photo, permanentAddress, presentAddress, payoutMethod, kycCompleted, isFlashProfile, vehicleId FROM drivers WHERE (userId = ? OR ownerId = ?) AND deletedAt IS NULL LIMIT 1',
            [user.userId, user.userId]
        ).catch(() => null);

        const vehicles = await db.queryAll(
            'SELECT id, name, category, categoryId, registration, image, seats, baseRate, approvalStatus, kycCompleted, isFlashProfile, documentsJson FROM inventory WHERE ownerId = ? AND deletedAt IS NULL ORDER BY createdAt DESC',
            [user.userId]
        ).catch(() => []);

        const kycCompleted = (uRow.kycCompleted === undefined || uRow.kycCompleted === null)
            ? true
            : Boolean(Number(uRow.kycCompleted) === 1);
        const isFlashProfile = Boolean(Number(uRow.isFlashProfile || 0) === 1);

        const missingFields = [];
        if (!kycCompleted) {
            if (!driver?.nidNumber) missingFields.push('NID Number');
            if (!driver?.nidFront) missingFields.push('NID Front Photo');
            if (!driver?.nidBack) missingFields.push('NID Back Photo');
            if (!driver?.presentAddress) missingFields.push('Present Address');
            if ((driver || uRow.role === 'driver') && !driver?.licenseNumber) missingFields.push('Driving License #');
        }

        return {
            kycCompleted,
            isFlashProfile,
            missingFields,
            user: {
                id: uRow.id,
                name: uRow.name,
                phone: uRow.phone,
                email: uRow.email,
                role: uRow.role,
                status: uRow.status,
                zones: uRow.zones || 'Dhaka'
            },
            driver: driver ? {
                id: driver.id,
                name: driver.name,
                phone: driver.phone,
                emergencyPhone: driver.emergencyPhone || '',
                licenseNumber: driver.licenseNumber || '',
                licenseExpiry: driver.licenseExpiry || '',
                nidNumber: driver.nidNumber ? cryptoVault.decryptField(driver.nidNumber) : '',
                permanentAddress: driver.permanentAddress || '',
                presentAddress: driver.presentAddress || '',
                payoutMethod: driver.payoutMethod || ''
            } : null,
            vehicles: vehicles.map(v => ({
                id: v.id,
                name: v.name,
                category: v.category,
                categoryId: v.categoryId,
                registration: v.registration,
                image: v.image,
                seats: v.seats,
                baseRate: v.baseRate,
                kycCompleted: v.kycCompleted === undefined || v.kycCompleted === null ? true : Boolean(Number(v.kycCompleted) === 1)
            }))
        };
    }

    async completeFlashProfile(payload, user) {
        if (!user?.userId) throw new AppError('Authentication required', 401);
        const now = new Date().toISOString();
        const categoriesService = require('../inventory/categories.service');

        const uRow = await db.queryOne('SELECT id, name, phone, role, organizationId FROM users WHERE id = ? AND deletedAt IS NULL', [user.userId]);
        if (!uRow) throw new AppError('Account not found', 404);

        const driver = await db.queryOne(
            'SELECT id, vehicleId FROM drivers WHERE (userId = ? OR ownerId = ?) AND deletedAt IS NULL LIMIT 1',
            [user.userId, user.userId]
        ).catch(() => null);

        if ((driver || uRow.role === 'driver') && (!payload.licenseNumber || !payload.licenseNumber.trim())) {
            throw new AppError('Driving License number is required to complete your driver KYC profile.', 400);
        }

        const payoutJson = JSON.stringify([{
            type: payload.payoutMethod,
            account: payload.payoutAccount,
            label: `${payload.payoutMethod} (Primary)`,
            updatedAt: now
        }]);

        const encNid = cryptoVault.encryptField(payload.nidNumber.trim());

        let resolvedCat = null;
        if (payload.vehicleCategoryId) {
            resolvedCat = await categoriesService.resolveCategoryMeta(payload.vehicleCategoryId);
        }

        await db.transaction(async (tx) => {
            await tx.execute(
                `UPDATE users SET payoutMethodsJson = ?, kycCompleted = 1, isFlashProfile = 0 WHERE id = ?`,
                [payoutJson, user.userId]
            );

            if (driver) {
                await tx.execute(
                    `UPDATE drivers
                     SET emergencyPhone = ?,
                         nidNumber = ?,
                         nidFront = ?,
                         nidBack = ?,
                         photo = COALESCE(?, photo),
                         permanentAddress = ?,
                         presentAddress = ?,
                         licenseNumber = COALESCE(?, licenseNumber),
                         licenseExpiry = COALESCE(?, licenseExpiry),
                         licensePhoto = COALESCE(?, licensePhoto),
                         payoutMethod = ?,
                         payoutDetailsJson = ?,
                         kycCompleted = 1,
                         isFlashProfile = 0
                     WHERE id = ?`,
                    [
                        payload.emergencyPhone.trim(),
                        encNid,
                        payload.nidFront,
                        payload.nidBack,
                        payload.photo || null,
                        payload.permanentAddress.trim(),
                        payload.presentAddress.trim(),
                        payload.licenseNumber || null,
                        payload.licenseExpiry || null,
                        payload.licensePhoto || null,
                        payload.payoutMethod,
                        cryptoVault.encryptField(payoutJson),
                        driver.id
                    ]
                );
            }

            const targetVehId = payload.vehicleId || driver?.vehicleId || null;
            if (targetVehId) {
                const existingVeh = await tx.queryOne('SELECT * FROM inventory WHERE id = ? AND ownerId = ? AND deletedAt IS NULL', [targetVehId, user.userId]);
                if (existingVeh) {
                    const existingDocs = safeParseJson(existingVeh.documentsJson, {});
                    const nextDocs = JSON.stringify({
                        ...existingDocs,
                        registrationPaper: payload.registrationPaper ? { photo: payload.registrationPaper } : existingDocs.registrationPaper,
                        fitnessCert: (payload.fitnessCert || payload.fitnessExpiry) ? { photo: payload.fitnessCert || existingDocs.fitnessCert?.photo, expiry: payload.fitnessExpiry || existingDocs.fitnessCert?.expiry } : existingDocs.fitnessCert,
                        taxToken: (payload.taxToken || payload.taxTokenExpiry) ? { photo: payload.taxToken || existingDocs.taxToken?.photo, expiry: payload.taxTokenExpiry || existingDocs.taxToken?.expiry } : existingDocs.taxToken
                    });
                    await tx.execute(
                        `UPDATE inventory
                         SET name = COALESCE(?, name),
                             category = COALESCE(?, category),
                             categoryId = COALESCE(?, categoryId),
                             registration = COALESCE(?, registration),
                             image = COALESCE(?, image),
                             documentsJson = ?,
                             kycCompleted = 1,
                             isFlashProfile = 0
                         WHERE id = ?`,
                        [
                            payload.vehicleName ? payload.vehicleName.trim() : null,
                            resolvedCat ? resolvedCat.categoryName : null,
                            resolvedCat ? resolvedCat.categoryId : null,
                            payload.vehicleRegistration ? payload.vehicleRegistration.trim() : null,
                            payload.vehicleImage || null,
                            nextDocs,
                            existingVeh.id
                        ]
                    );
                }
            } else {
                await tx.execute('UPDATE inventory SET kycCompleted = 1, isFlashProfile = 0 WHERE ownerId = ? AND deletedAt IS NULL', [user.userId]);
            }
        });

        await cache.delPattern('*');
        const admins = await db.queryAll("SELECT id FROM users WHERE role = 'admin' AND deletedAt IS NULL").catch(() => []);
        for (const adm of admins) {
            await db.execute(
                'INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)',
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    adm.id,
                    'Flash Profile KYC Completed',
                    `${uRow.name} (${uRow.phone}) completed their full KYC & Vehicle documents and is now ready for customer rides.`,
                    'success',
                    now
                ]
            ).catch(() => {});
        }
        eventBus.publish('owner:updated', { userId: user.userId, kycCompleted: true }, { room: 'admin', broadcastWs: true });

        return { kycCompleted: true, isFlashProfile: false };
    }
}

module.exports = new FleetRegistryService();
