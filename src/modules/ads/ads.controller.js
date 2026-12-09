const adsService = require('./ads.service');

class AdsController {
    async getPublicTags(req, res, next) {
        try {
            res.setHeader('Cache-Control', 'no-store');
            const tags = await adsService.getPublicTags();
            res.json({ success: true, tags });
        } catch (err) {
            next(err);
        }
    }

    async getAdminConfig(req, res, next) {
        try {
            res.setHeader('Cache-Control', 'no-store');
            const payload = await adsService.getAdminConfig();
            res.json({ success: true, ...payload });
        } catch (err) {
            next(err);
        }
    }

    async updateAdminConfig(req, res, next) {
        try {
            const payload = await adsService.updateAdminConfig(req.body || {}, req.user);
            res.json({ success: true, message: 'Google & Meta Ads settings saved cleanly.', ...payload });
        } catch (err) {
            next(err);
        }
    }

    async sendMetaTestCapi(req, res, next) {
        try {
            const { eventName = 'Lead', email = null, value = 0 } = req.body || {};
            const result = await adsService.trackMetaCapiEvent({
                eventName,
                email: email || req.user?.email || 'test@rownaa.com',
                value,
                isTest: true
            });
            res.json({ success: true, result });
        } catch (err) {
            next(err);
        }
    }

    async validateGoogleAds(req, res, next) {
        try {
            const result = await adsService.validateGoogleAdsCredentials();
            res.json({ success: true, result });
        } catch (err) {
            next(err);
        }
    }

    async getSecurityAudit(req, res, next) {
        try {
            const audit = await adsService.runSecurityLeakAudit();
            res.json({ success: true, ...audit });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new AdsController();
