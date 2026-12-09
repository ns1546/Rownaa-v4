const express = require('express');
const driversController = require('./drivers.controller');
const { authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const { publicDriverApplySchema, registerDriverSchema, updateDriverStatusSchema, customerNoteSchema } = require('../../../shared/validations');

const router = express.Router();

router.post('/apply', validate(publicDriverApplySchema), (req, res, next) => driversController.applyPublic(req, res, next));
router.get('/', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => driversController.getAll(req, res, next));
router.get('/:id/profile', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => driversController.getFullProfile(req, res, next));
router.post('/:id/notes', authGuard, requireRole('admin'), validate(customerNoteSchema), (req, res, next) => driversController.addNote(req, res, next));
router.get('/:id', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => driversController.getById(req, res, next));
router.post('/', authGuard, requireRole('admin', 'owner', 'driver'), validate(registerDriverSchema), (req, res, next) => driversController.register(req, res, next));
router.post('/register', authGuard, requireRole('admin', 'owner', 'driver'), validate(registerDriverSchema), (req, res, next) => driversController.register(req, res, next));
router.patch('/:id/status', authGuard, requireRole('admin', 'owner', 'driver'), validate(updateDriverStatusSchema), (req, res, next) => driversController.updateStatus(req, res, next));

module.exports = router;
