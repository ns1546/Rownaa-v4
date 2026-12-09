const express = require('express');
const emailController = require('./email.controller');
const { authGuard, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    emailEngineConfigSchema,
    emailTemplateUpdateSchema,
    emailTestSendSchema,
    emailCampaignLaunchSchema
} = require('../../../shared/validations');

const router = express.Router();

// Public Browser View & Signed One-Click Unsubscribe
router.get('/view/:id', (req, res, next) => emailController.viewTemplate(req, res, next));
router.get('/unsubscribe', (req, res, next) => emailController.unsubscribe(req, res, next));

// Admin Email Engine Console Routes (100% isolated from SMS module)
router.get('/config', authGuard, requireRole('admin'), (req, res, next) => emailController.getConfig(req, res, next));
router.put('/config', authGuard, requireRole('admin'), validate(emailEngineConfigSchema), (req, res, next) => emailController.updateConfig(req, res, next));
router.post('/smtp/verify', authGuard, requireRole('admin'), (req, res, next) => emailController.verifySmtp(req, res, next));
router.get('/templates', authGuard, requireRole('admin'), (req, res, next) => emailController.listTemplates(req, res, next));
router.put('/templates/:id', authGuard, requireRole('admin'), validate(emailTemplateUpdateSchema), (req, res, next) => emailController.updateTemplate(req, res, next));
router.get('/templates/:id/preview', authGuard, requireRole('admin'), (req, res, next) => emailController.previewTemplate(req, res, next));
router.post('/templates/:id/preview', authGuard, requireRole('admin'), (req, res, next) => emailController.previewTemplate(req, res, next));
router.post('/test', authGuard, requireRole('admin'), validate(emailTestSendSchema), (req, res, next) => emailController.sendTestEmail(req, res, next));
router.post('/campaigns/send', authGuard, requireRole('admin'), validate(emailCampaignLaunchSchema), (req, res, next) => emailController.launchCampaign(req, res, next));
router.get('/logs', authGuard, requireRole('admin'), (req, res, next) => emailController.listLogs(req, res, next));
router.get('/logs/:id', authGuard, requireRole('admin'), (req, res, next) => emailController.getLogDetail(req, res, next));

module.exports = router;
