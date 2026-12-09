const analyticsService = require('./analytics.service');
const { analyticsTrackSchema } = require('../../../shared/validations');

class AnalyticsController {
    async track(req, res, next) {
        try {
            let rawBody = req.body;
            if (typeof rawBody === 'string') {
                try {
                    rawBody = JSON.parse(rawBody);
                } catch (_) {
                    return res.status(400).json({ success: false, error: 'Invalid JSON payload' });
                }
            }
            const parsed = analyticsTrackSchema.safeParse(rawBody);
            if (!parsed.success) {
                return res.status(400).json({
                    success: false,
                    error: 'Payload validation failed',
                    details: parsed.error.errors
                });
            }
            const result = await analyticsService.trackBatch(parsed.data, req.user || null);
            res.status(200).json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async getCustomerDashboard(req, res, next) {
        try {
            const filters = {
                outcome: req.query.outcome || 'all',
                section: req.query.section || 'all',
                incompleteType: req.query.incompleteType || 'all',
                hasContact: req.query.hasContact,
                search: req.query.search || ''
            };
            const analytics = await analyticsService.getCustomerAnalyticsDashboard(filters);
            res.json({ success: true, analytics });
        } catch (err) {
            next(err);
        }
    }

    async getSessionDetail(req, res, next) {
        try {
            const detail = await analyticsService.getSessionDetail(req.params.sessionId);
            res.json({ success: true, ...detail });
        } catch (err) {
            next(err);
        }
    }

    async updateOutreach(req, res, next) {
        try {
            const session = await analyticsService.updateOutreach(req.params.sessionId, req.body || {}, req.user);
            res.json({ success: true, session });
        } catch (err) {
            next(err);
        }
    }

    async contactCustomer(req, res, next) {
        try {
            const result = await analyticsService.contactCustomer(req.params.id, req.body || {}, req.user);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new AnalyticsController();
