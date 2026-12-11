const express = require('express');
const inventoryController = require('./inventory.controller');
const { optionalAuth, authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    createCarSchema,
    updateCarSchema,
    createCategoryProfileSchema,
    updateCategoryProfileSchema,
    adminCreatePartnerProfileSchema,
    adminVerifyFlashSchema
} = require('../../../shared/validations');

const router = express.Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'inventory-service' }));
router.get('/categories', optionalAuth, (req, res, next) => inventoryController.listCategories(req, res, next));
router.post('/categories', express.json({ limit: '12mb' }), authGuard, requireRole('admin'), validate(createCategoryProfileSchema), (req, res, next) => inventoryController.createCategory(req, res, next));
router.put('/categories/:id', express.json({ limit: '12mb' }), authGuard, requireRole('admin'), validate(updateCategoryProfileSchema), (req, res, next) => inventoryController.updateCategory(req, res, next));
router.delete('/categories/:id', authGuard, requireRole('admin'), (req, res, next) => inventoryController.deleteCategory(req, res, next));
router.post('/admin/partner-profile', authGuard, requireRole('admin'), validate(adminCreatePartnerProfileSchema), (req, res, next) => inventoryController.createPartnerProfile(req, res, next));
router.post('/admin/verify-flash', authGuard, requireRole('admin'), validate(adminVerifyFlashSchema), (req, res, next) => inventoryController.verifyFlashProfile(req, res, next));

router.get('/', optionalAuth, (req, res, next) => inventoryController.getAll(req, res, next));
router.get('/:id', optionalAuth, (req, res, next) => inventoryController.getById(req, res, next));
router.post('/', authGuard, requireRole('owner', 'driver', 'admin'), validate(createCarSchema), (req, res, next) => inventoryController.create(req, res, next));
router.put('/:id', authGuard, requireRole('owner', 'driver', 'admin'), validate(updateCarSchema), (req, res, next) => inventoryController.update(req, res, next));
router.patch('/:id/restore', authGuard, requireRole('owner', 'driver', 'admin'), (req, res, next) => inventoryController.restore(req, res, next));
router.delete('/:id', authGuard, requireRole('owner', 'driver', 'admin'), (req, res, next) => inventoryController.delete(req, res, next));

module.exports = router;
