const { randomUUID } = require('crypto');
const inventoryRepo = require('./inventory.repository');
const categoriesService = require('./categories.service');
const { AppError } = require('../../middlewares/errorHandler');
const cache = require('../../infrastructure/cache');

const INVENTORY_SENSITIVE_FIELDS = [
    'ownerNidNumber',
    'ownerNidFront',
    'ownerNidBack',
    'ownerTin',
    'ownerPhone',
    'ownerPhoto',
    'ownerPermanentAddress',
    'ownerPresentAddress',
    'payoutMethod',
    'payoutDetailsJson',
    'documentsJson',
    'documents',
    'registeredByAdminId'
];

function redactInventoryForRole(car, user) {
    if (!car) return car;
    const isAdmin = user?.role === 'admin';
    const isOwningPartner = Boolean(user?.userId && car.ownerId && car.ownerId === user.userId);
    if (isAdmin || isOwningPartner) {
        return car;
    }
    const sanitized = { ...car };
    for (const field of INVENTORY_SENSITIVE_FIELDS) {
        delete sanitized[field];
    }
    return sanitized;
}

class InventoryService {
    async getInventory({ includeDeleted, ownerId, category, search, zone, serviceTag, sortBy, sortOrder, approvalStatus = 'approved', vehicleType, user = null }) {
        const effectiveApproval = approvalStatus || 'approved';
        const cacheKey = `inventory:${ownerId || 'all'}:${category || 'all'}:${search || 'none'}:${zone || 'any'}:${serviceTag || 'any'}:${sortBy || 'name'}:${sortOrder || 'asc'}:${includeDeleted ? String(includeDeleted) : 'active'}:${effectiveApproval}:${vehicleType || 'all'}`;
        const rows = await cache.getOrSet(cacheKey, async () => {
            return await inventoryRepo.findAll({
                includeDeleted,
                ownerId,
                category,
                search,
                zone,
                serviceTag,
                sortBy,
                sortOrder,
                approvalStatus: effectiveApproval,
                vehicleType
            });
        }, 60);
        return rows.map(car => redactInventoryForRole(car, user));
    }

    async getCarById(id, user = null) {
        const cacheKey = `car:${id}`;
        const car = await cache.getOrSet(cacheKey, async () => {
            const found = await inventoryRepo.findById(id);
            if (!found) throw new AppError('Vehicle not found', 404);
            return found;
        }, 120);

        const isAdmin = user?.role === 'admin';
        const isOwningPartner = Boolean(user?.userId && car.ownerId && car.ownerId === user.userId);
        if (!isAdmin && !isOwningPartner) {
            if (car.deletedAt || (car.approvalStatus && car.approvalStatus !== 'approved')) {
                throw new AppError('Vehicle not found', 404);
            }
        }

        return redactInventoryForRole(car, user);
    }

    async addCar(carData, user) {
        const id = carData.id || `veh-${randomUUID().slice(0, 8)}`;
        const isAdmin = user && user.role === 'admin';
        const isPartner = user && (user.role === 'owner' || user.role === 'driver');
        const ownerId = isPartner ? user.userId : (carData.ownerId || null);

        const serializeMaybe = (val) => {
            if (val === undefined || val === null) return null;
            return typeof val === 'string' ? val : JSON.stringify(val);
        };

        const safeData = { ...carData };
        if (!isAdmin) {
            delete safeData.approvalStatus;
            delete safeData.organizationId;
            delete safeData.adminCategoryOverride;
        }

        // Force Admin approval gate in production for owner-submitted vehicles
        const defaultApproval = isAdmin
            ? (carData.approvalStatus || 'approved')
            : (process.env.NODE_ENV === 'production' ? 'pending' : 'approved');

        const catMeta = await categoriesService.resolveCategoryMeta(
            safeData.categoryId || safeData.category,
            safeData.vehicleType || 'car'
        ).catch(() => ({ categoryId: safeData.categoryId || null, categoryName: safeData.category }));

        const created = await inventoryRepo.create({
            ...safeData,
            category: catMeta.categoryName || safeData.category,
            categoryId: safeData.categoryId || catMeta.categoryId || null,
            id,
            ownerId,
            vehicleType: safeData.vehicleType || 'car',
            registrationCase: safeData.registrationCase || 'case_3',
            primaryDriverId: safeData.primaryDriverId || null,
            model: safeData.model || null,
            year: safeData.year !== undefined && safeData.year !== null ? String(safeData.year) : null,
            color: safeData.color || null,
            equipmentChecklist: serializeMaybe(safeData.equipmentChecklist),
            photosJson: safeData.photosJson || serializeMaybe(safeData.photos),
            documentsJson: safeData.documentsJson || serializeMaybe(safeData.documents),
            approvalStatus: defaultApproval
        });

        await cache.delPattern('inventory:*');
        return redactInventoryForRole(created, user);
    }

    async updateCar(id, updates, user) {
        const existing = await inventoryRepo.findById(id);
        if (!existing) throw new AppError('Vehicle not found', 404);

        if (user && (user.role === 'owner' || user.role === 'driver') && existing.ownerId !== user.userId) {
            throw new AppError('Forbidden: You can only edit your own vehicles.', 403);
        }

        const safeUpdates = { ...updates };
        if (user && user.role !== 'admin') {
            delete safeUpdates.approvalStatus;
            delete safeUpdates.adminCategoryOverride;
            delete safeUpdates.ownerId;
            delete safeUpdates.organizationId;
        }

        const updated = await inventoryRepo.update(id, safeUpdates);

        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');
        await cache.delPattern('categories:*');
        return redactInventoryForRole(updated, user);
    }

    async updateLocation(id, { lat, lng, currentZone }) {
        const existing = await inventoryRepo.findById(id);
        if (!existing) throw new AppError('Vehicle not found', 404);

        const updated = await inventoryRepo.update(id, { lat, lng, currentZone });
        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');
        return updated;
    }

    async deleteCar(id, user, hard = false) {
        const existing = await inventoryRepo.findById(id);
        if (!existing) throw new AppError('Vehicle not found', 404);

        if (user && (user.role === 'owner' || user.role === 'driver') && existing.ownerId !== user.userId) {
            throw new AppError('Forbidden: You can only delete your own vehicles.', 403);
        }

        if (hard && user?.role === 'admin') {
            await inventoryRepo.hardDelete(id);
        } else {
            await inventoryRepo.softDelete(id);
        }

        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');
        await cache.delPattern('categories:*');
        return { success: true };
    }

    async restoreCar(id, user) {
        const existing = await inventoryRepo.findById(id);
        if (!existing) throw new AppError('Vehicle not found', 404);
        if (user && user.role !== 'admin' && existing.ownerId !== user.userId) {
            throw new AppError('Forbidden: You can only restore your own vehicles.', 403);
        }
        const restored = await inventoryRepo.restore(id);
        await cache.del(`car:${id}`);
        await cache.delPattern('inventory:*');
        return redactInventoryForRole(restored, user);
    }
}

const inst = new InventoryService();
inst.redactInventoryForRole = redactInventoryForRole;
module.exports = inst;
