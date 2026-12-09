const express = require('express');
const inventoryController = require('./inventory.controller');
const { optionalAuth, authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const { createCarSchema, updateCarSchema } = require('../../../shared/validations');

const router = express.Router();

router.get('/health', (req, res) => res.json({ status: 'ok', service: 'inventory-service' }));
router.get('/', optionalAuth, (req, res, next) => inventoryController.getAll(req, res, next));
router.get('/:id', optionalAuth, (req, res, next) => inventoryController.getById(req, res, next));
router.post('/', authGuard, requireRole('owner', 'driver', 'admin'), validate(createCarSchema), (req, res, next) => inventoryController.create(req, res, next));
router.put('/:id', authGuard, requireRole('owner', 'driver', 'admin'), validate(updateCarSchema), (req, res, next) => inventoryController.update(req, res, next));
router.patch('/:id/restore', authGuard, requireRole('owner', 'driver', 'admin'), (req, res, next) => inventoryController.restore(req, res, next));
router.delete('/:id', authGuard, requireRole('owner', 'driver', 'admin'), (req, res, next) => inventoryController.delete(req, res, next));

module.exports = router;
