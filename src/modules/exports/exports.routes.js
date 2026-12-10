const express = require('express');
const exportsController = require('./exports.controller');
const { authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate, exportZipSchema } = require('../../../shared/validations');

const router = express.Router();

router.get('/directory', authGuard, requireRole('admin'), (req, res, next) => exportsController.listDirectory(req, res, next));
router.post('/archive', authGuard, requireRole('admin'), validate(exportZipSchema), (req, res, next) => exportsController.downloadArchive(req, res, next));

module.exports = router;
