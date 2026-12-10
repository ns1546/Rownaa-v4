const express = require('express');
const trashController = require('./trash.controller');
const { authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const { trashBulkActionSchema, trashEmptySchema } = require('../../../shared/validations');

const router = express.Router();

router.get('/', authGuard, requireRole('admin'), (req, res, next) => trashController.list(req, res, next));
router.post('/soft-delete', authGuard, requireRole('admin'), validate(trashBulkActionSchema), (req, res, next) => trashController.softDelete(req, res, next));
router.post('/restore', authGuard, requireRole('admin'), validate(trashBulkActionSchema), (req, res, next) => trashController.restore(req, res, next));
router.post('/purge', authGuard, requireRole('admin'), validate(trashBulkActionSchema), (req, res, next) => trashController.purge(req, res, next));
router.post('/empty', authGuard, requireRole('admin'), validate(trashEmptySchema), (req, res, next) => trashController.empty(req, res, next));

module.exports = router;
