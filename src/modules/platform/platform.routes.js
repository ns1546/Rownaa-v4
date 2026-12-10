const express = require('express');
const platformController = require('./platform.controller');
const { authGuard, optionalAuth, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    wipeOperationalDataSchema,
    factoryResetChallengeSchema,
    factoryResetExecuteSchema,
    uploadRestoreSchema,
    createPlanSchema,
    updatePlanSchema,
    markPaidSchema,
    customerPosterCreateSchema,
    customerPosterUpdateSchema
} = require('../../../shared/validations');

function createSubscriptionsRouter() {
    const router = express.Router();
    router.get('/plans', (req, res, next) => platformController.listPlans(req, res, next));
    router.post('/plans', authGuard, requireRole('admin'), validate(createPlanSchema), (req, res, next) => platformController.createPlan(req, res, next));
    router.put('/plans/:id', authGuard, requireRole('admin'), validate(updatePlanSchema), (req, res, next) => platformController.updatePlan(req, res, next));
    router.delete('/plans/:id', authGuard, requireRole('admin'), (req, res, next) => platformController.deletePlan(req, res, next));

    router.get('/partners', authGuard, requireRole('admin'), (req, res, next) => platformController.listPartnerSubs(req, res, next));
    router.post('/partners/assign', authGuard, requireRole('admin'), (req, res, next) => platformController.assignPartnerSub(req, res, next));
    router.post('/partners/:id/remind', authGuard, requireRole('admin'), (req, res, next) => platformController.remindPartnerSub(req, res, next));
    return router;
}

function createSettingsRouter() {
    const router = express.Router();
    router.get('/', (req, res, next) => platformController.getSettings(req, res, next));
    router.put('/', authGuard, requireRole('admin'), (req, res, next) => platformController.updateSettings(req, res, next));
    router.get('/system/diagnostics', authGuard, requireRole('admin'), (req, res, next) => platformController.getSystemDiagnostics(req, res, next));
    router.get('/db/backups', authGuard, requireRole('admin'), (req, res, next) => platformController.listDatabaseBackups(req, res, next));
    router.post('/db/backup', authGuard, requireRole('admin'), (req, res, next) => platformController.triggerDatabaseBackup(req, res, next));
    router.post('/db/backups/:id/drill', authGuard, requireRole('admin'), (req, res, next) => platformController.runDatabaseRestoreDrill(req, res, next));
    router.post('/db/backups/:id/restore', authGuard, requireRole('admin'), (req, res, next) => platformController.restoreDatabaseBackup(req, res, next));
    router.post('/db/restore-upload', express.json({ limit: '25mb' }), authGuard, requireRole('admin'), validate(uploadRestoreSchema), (req, res, next) => platformController.restoreDatabaseFromUpload(req, res, next));
    router.post('/db/wipe', authGuard, requireRole('admin'), validate(wipeOperationalDataSchema), (req, res, next) => platformController.wipeOperationalData(req, res, next));
    router.post('/db/factory-reset/challenge', authGuard, requireRole('admin'), validate(factoryResetChallengeSchema), (req, res, next) => platformController.requestFactoryResetChallenge(req, res, next));
    router.post('/db/factory-reset/execute', authGuard, requireRole('admin'), validate(factoryResetExecuteSchema), (req, res, next) => platformController.executeFactoryReset(req, res, next));
    router.get('/db/backups/:id/download', authGuard, requireRole('admin'), (req, res, next) => platformController.downloadDatabaseBackup(req, res, next));
    router.get('/audit-logs', authGuard, requireRole('admin'), (req, res, next) => platformController.listAuditLogs(req, res, next));
    router.post('/site-photos', express.json({ limit: '15mb' }), authGuard, requireRole('admin'), (req, res, next) => platformController.uploadSitePhoto(req, res, next));
    router.get('/posters', optionalAuth, (req, res, next) => platformController.listCustomerPosters(req, res, next));
    router.post('/posters', express.json({ limit: '15mb' }), authGuard, requireRole('admin'), validate(customerPosterCreateSchema), (req, res, next) => platformController.createCustomerPoster(req, res, next));
    router.put('/posters/:id', express.json({ limit: '15mb' }), authGuard, requireRole('admin'), validate(customerPosterUpdateSchema), (req, res, next) => platformController.updateCustomerPoster(req, res, next));
    router.delete('/posters/:id', authGuard, requireRole('admin'), (req, res, next) => platformController.deleteCustomerPoster(req, res, next));
    return router;
}

function createPayoutsRouter() {
    const router = express.Router();
    router.get('/', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => platformController.listPayouts(req, res, next));
    router.post('/:bookingId/mark-paid', authGuard, requireRole('admin'), validate(markPaidSchema), (req, res, next) => platformController.markBookingPaid(req, res, next));
    return router;
}

function createAlertsRouter() {
    const router = express.Router();
    router.get('/urgent', authGuard, requireRole('admin'), (req, res, next) => platformController.getUrgentAlerts(req, res, next));
    return router;
}

module.exports = {
    subscriptionsRoutes: createSubscriptionsRouter(),
    settingsRoutes: createSettingsRouter(),
    payoutsRoutes: createPayoutsRouter(),
    alertsRoutes: createAlertsRouter()
};
