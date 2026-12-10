const platformService = require('./platform.service');

class PlatformController {
    async listPlans(req, res, next) {
        try {
            const plans = await platformService.listPlans();
            res.json({ success: true, count: plans.length, plans });
        } catch (err) { next(err); }
    }

    async createPlan(req, res, next) {
        try {
            const plan = await platformService.createPlan(req.body);
            res.status(201).json({ success: true, plan });
        } catch (err) { next(err); }
    }

    async updatePlan(req, res, next) {
        try {
            const plan = await platformService.updatePlan(req.params.id, req.body);
            res.json({ success: true, plan });
        } catch (err) { next(err); }
    }

    async deletePlan(req, res, next) {
        try {
            await platformService.deletePlan(req.params.id);
            res.json({ success: true, message: 'Plan deleted successfully' });
        } catch (err) { next(err); }
    }

    async listPartnerSubs(req, res, next) {
        try {
            const subscriptions = await platformService.listPartnerSubscriptions();
            res.json({ success: true, count: subscriptions.length, subscriptions });
        } catch (err) { next(err); }
    }

    async assignPartnerSub(req, res, next) {
        try {
            const subscription = await platformService.assignPartnerSubscription(req.body);
            res.status(201).json({ success: true, subscription });
        } catch (err) { next(err); }
    }

    async remindPartnerSub(req, res, next) {
        try {
            const result = await platformService.remindPartnerSubscription(req.params.id, req.body?.ownerName || '');
            res.json(result);
        } catch (err) { next(err); }
    }

    async getSettings(req, res, next) {
        try {
            const settings = await platformService.getSettings();
            res.json({ success: true, settings });
        } catch (err) { next(err); }
    }

    async updateSettings(req, res, next) {
        try {
            const settings = await platformService.updateSettings(req.body, req.user);
            res.json({ success: true, message: 'Platform settings published live', settings });
        } catch (err) { next(err); }
    }

    async listPayouts(req, res, next) {
        try {
            const payouts = await platformService.listPayouts(req.user);
            res.json({ success: true, count: payouts.length, payouts });
        } catch (err) { next(err); }
    }

    async markBookingPaid(req, res, next) {
        try {
            const payout = await platformService.markBookingPaid(req.params.bookingId, req.body || {}, req.user);
            res.json({ success: true, message: 'Owner payout marked as Paid', payout });
        } catch (err) { next(err); }
    }

    async getUrgentAlerts(req, res, next) {
        try {
            const alerts = await platformService.getUrgentAlerts();
            res.json({ success: true, count: alerts.length, alerts });
        } catch (err) { next(err); }
    }

    async getSystemDiagnostics(req, res, next) {
        try {
            const diagnostics = await platformService.getSystemDiagnostics();
            res.json({ success: true, diagnostics });
        } catch (err) { next(err); }
    }

    async listDatabaseBackups(req, res, next) {
        try {
            const backups = await platformService.listDatabaseBackups();
            res.json({ success: true, count: backups.length, backups });
        } catch (err) { next(err); }
    }

    async triggerDatabaseBackup(req, res, next) {
        try {
            const backup = await platformService.triggerDatabaseBackup(req.user, req.body?.notes || 'Admin manual hot backup');
            res.status(201).json({ success: true, backup });
        } catch (err) { next(err); }
    }

    async runDatabaseRestoreDrill(req, res, next) {
        try {
            const drill = await platformService.runDatabaseRestoreDrill(req.params.id, req.user);
            res.json({ success: true, drill });
        } catch (err) { next(err); }
    }

    async restoreDatabaseBackup(req, res, next) {
        try {
            const result = await platformService.restoreDatabaseBackup(req.params.id, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async restoreDatabaseFromUpload(req, res, next) {
        try {
            const result = await platformService.restoreDatabaseFromUpload(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async wipeOperationalData(req, res, next) {
        try {
            const result = await platformService.wipeOperationalData(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async requestFactoryResetChallenge(req, res, next) {
        try {
            const result = await platformService.requestFactoryResetChallenge(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async executeFactoryReset(req, res, next) {
        try {
            const result = await platformService.executeFactoryReset(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async downloadDatabaseBackup(req, res, next) {
        try {
            const { filePath, fileName } = await platformService.getDatabaseBackupFile(req.params.id, req.user);
            res.download(filePath, fileName);
        } catch (err) { next(err); }
    }

    async listAuditLogs(req, res, next) {
        try {
            const logs = await platformService.listAuditLogs(req.query);
            res.json({ success: true, count: logs.length, logs });
        } catch (err) { next(err); }
    }

    async uploadSitePhoto(req, res, next) {
        try {
            const result = await platformService.uploadSitePhoto(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }

    async listCustomerPosters(req, res, next) {
        try {
            const includeInactive = req.query.includeInactive === '1' && req.user?.role === 'admin';
            const posters = await platformService.listCustomerPosters({ includeInactive });
            res.json({ success: true, count: posters.length, posters });
        } catch (err) { next(err); }
    }

    async createCustomerPoster(req, res, next) {
        try {
            const poster = await platformService.createCustomerPoster(req.body || {}, req.user);
            res.status(201).json({ success: true, poster });
        } catch (err) { next(err); }
    }

    async updateCustomerPoster(req, res, next) {
        try {
            const poster = await platformService.updateCustomerPoster(req.params.id, req.body || {}, req.user);
            res.json({ success: true, poster });
        } catch (err) { next(err); }
    }

    async deleteCustomerPoster(req, res, next) {
        try {
            const result = await platformService.deleteCustomerPoster(req.params.id, req.user);
            res.json({ success: true, ...result });
        } catch (err) { next(err); }
    }
}

module.exports = new PlatformController();
