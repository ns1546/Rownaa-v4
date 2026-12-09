const express = require('express');
const adsController = require('./ads.controller');
const { authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const { adsConfigSchema } = require('../../../shared/validations');

const router = express.Router();

// Safe storefront tracking IDs only (ZERO secrets/tokens/internal IDs ever included)
router.get('/public', (req, res, next) => adsController.getPublicTags(req, res, next));

// Strictly Admin-Only Ads Management & Encrypted Credential Vault
router.get('/config', authGuard, requireRole('admin'), (req, res, next) => adsController.getAdminConfig(req, res, next));
router.put('/config', authGuard, requireRole('admin'), validate(adsConfigSchema), (req, res, next) => adsController.updateAdminConfig(req, res, next));
router.post('/meta/test-capi', authGuard, requireRole('admin'), (req, res, next) => adsController.sendMetaTestCapi(req, res, next));
router.post('/google/validate', authGuard, requireRole('admin'), (req, res, next) => adsController.validateGoogleAds(req, res, next));
router.get('/security-audit', authGuard, requireRole('admin'), (req, res, next) => adsController.getSecurityAudit(req, res, next));

module.exports = router;
