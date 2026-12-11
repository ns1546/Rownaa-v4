const inventoryService = require('./inventory.service');
const categoriesService = require('./categories.service');

class InventoryController {
    async getAll(req, res, next) {
        try {
            const { includeDeleted, ownerId, category, search, zone, serviceTag, sortBy, sortOrder, includePending, approvalStatus, vehicleType } = req.query;
            const isAdmin = req.user?.role === 'admin';

            let effectiveApproval = 'approved';
            if (isAdmin) {
                if (approvalStatus) {
                    effectiveApproval = approvalStatus;
                } else if (includePending === 'false' || includePending === '0') {
                    effectiveApproval = 'approved';
                } else {
                    effectiveApproval = 'all';
                }
            }

            const cars = await inventoryService.getInventory({
                includeDeleted: isAdmin ? includeDeleted : false,
                ownerId,
                category,
                search,
                zone,
                serviceTag,
                sortBy,
                sortOrder,
                approvalStatus: effectiveApproval,
                vehicleType,
                user: req.user
            });
            const includeCats = req.query.withCategories === '1' || req.query.withCategories === 'true';
            const payload = { success: true, count: cars.length, data: cars };
            if (includeCats) {
                payload.categories = await categoriesService.listCategories({
                    includeInactive: isAdmin && req.query.includeInactive === '1'
                });
            }
            res.json(payload);
        } catch (err) {
            next(err);
        }
    }

    async listCategories(req, res, next) {
        try {
            const isAdmin = req.user?.role === 'admin';
            const includeInactive = isAdmin && (req.query.includeInactive === '1' || req.query.includeInactive === 'true');
            const categories = await categoriesService.listCategories({
                includeInactive,
                domain: req.query.domain || null
            });
            res.json({ success: true, count: categories.length, categories });
        } catch (err) { next(err); }
    }

    async createCategory(req, res, next) {
        try {
            const category = await categoriesService.createCategory(req.body || {}, req.user);
            res.status(201).json({ success: true, category });
        } catch (err) { next(err); }
    }

    async updateCategory(req, res, next) {
        try {
            const category = await categoriesService.updateCategory(req.params.id, req.body || {}, req.user);
            res.json({ success: true, category });
        } catch (err) { next(err); }
    }

    async deleteCategory(req, res, next) {
        try {
            const result = await categoriesService.deleteCategory(req.params.id, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async createPartnerProfile(req, res, next) {
        try {
            const result = await categoriesService.adminCreatePartnerProfile(req.body || {}, req.user);
            res.status(201).json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async verifyFlashProfile(req, res, next) {
        try {
            const result = await categoriesService.adminVerifyFlashProfile(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async getById(req, res, next) {
        try {
            const car = await inventoryService.getCarById(req.params.id, req.user);
            res.json(car);
        } catch (err) {
            next(err);
        }
    }

    async create(req, res, next) {
        try {
            const car = await inventoryService.addCar(req.body, req.user);
            res.status(201).json({ success: true, message: 'Vehicle added to fleet', car, data: car });
        } catch (err) {
            next(err);
        }
    }

    async update(req, res, next) {
        try {
            const car = await inventoryService.updateCar(req.params.id, req.body, req.user);
            res.json({ success: true, message: 'Vehicle updated successfully', car, data: car });
        } catch (err) {
            next(err);
        }
    }

    async delete(req, res, next) {
        try {
            const hard = req.query.hard === 'true' || req.query.hard === '1';
            await inventoryService.deleteCar(req.params.id, req.user, hard);
            res.json({ success: true, message: hard ? 'Vehicle permanently deleted' : 'Vehicle removed from active fleet' });
        } catch (err) {
            next(err);
        }
    }

    async restore(req, res, next) {
        try {
            const car = await inventoryService.restoreCar(req.params.id, req.user);
            res.json({ success: true, message: 'Vehicle restored successfully', car, data: car });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new InventoryController();
