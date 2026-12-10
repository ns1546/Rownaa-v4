const emailEngineService = require('./email.service');

class EmailController {
    async getConfig(req, res, next) {
        try {
            const payload = await emailEngineService.getConfigForAdmin();
            res.json({ success: true, ...payload });
        } catch (err) {
            next(err);
        }
    }

    async updateConfig(req, res, next) {
        try {
            const payload = await emailEngineService.updateConfig(req.body || {}, req.user?.userId || 'admin');
            res.json({ success: true, message: 'Email engine settings saved.', ...payload });
        } catch (err) {
            next(err);
        }
    }

    async listTemplates(req, res, next) {
        try {
            const templates = await emailEngineService.listTemplates();
            res.json({ success: true, templates });
        } catch (err) {
            next(err);
        }
    }

    async updateTemplate(req, res, next) {
        try {
            const template = await emailEngineService.updateTemplate(req.params.id, req.body || {});
            res.json({ success: true, message: 'Email template updated.', template });
        } catch (err) {
            next(err);
        }
    }

    async viewTemplate(req, res, next) {
        try {
            const reqOrigin = req.get('host') ? `${req.protocol}://${req.get('host')}` : undefined;
            const rendered = await emailEngineService.previewTemplate(req.params.id, { ...(req.query || {}), appUrl: reqOrigin });
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src https: http: data:;");
            return res.send(rendered.html);
        } catch (err) {
            next(err);
        }
    }

    async previewTemplate(req, res, next) {
        try {
            const reqOrigin = req.get('host') ? `${req.protocol}://${req.get('host')}` : undefined;
            const tplOverrides = (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) ? req.body : null;
            const rendered = await emailEngineService.previewTemplate(req.params.id, { ...(req.query || {}), appUrl: reqOrigin }, tplOverrides);
            if (req.query.format === 'html') {
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                return res.send(rendered.html);
            }
            res.json({ success: true, ...rendered });
        } catch (err) {
            next(err);
        }
    }

    async sendTestEmail(req, res, next) {
        try {
            const { templateId, to, variables } = req.body;
            const result = await emailEngineService.sendTestTemplate({ templateId, to, variables });
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async launchCampaign(req, res, next) {
        try {
            const { templateId, audience, mode } = req.body || {};
            const forceAll = mode !== 'due_only';
            const result = await emailEngineService.runRecurringMarketingCycle({
                forceAll,
                templateId: templateId || null,
                audience: audience || null
            });
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async listLogs(req, res, next) {
        try {
            const logs = await emailEngineService.listLogs({
                limit: req.query.limit,
                status: req.query.status || null,
                purpose: req.query.purpose || null
            });
            res.json({ success: true, logs });
        } catch (err) {
            next(err);
        }
    }

    async getLogDetail(req, res, next) {
        try {
            const log = await emailEngineService.getLogDetail(req.params.id);
            res.json({ success: true, log });
        } catch (err) {
            next(err);
        }
    }

    async verifySmtp(req, res, next) {
        try {
            const result = await emailEngineService.verifySmtpConnection(req.body || null);
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async unsubscribe(req, res, next) {
        try {
            const result = await emailEngineService.handleUnsubscribe(req.query.token);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed — Rownaa Mobility</title></head>
<body style="margin:0;background:#090a0f;color:#f8fafc;font-family:'Plus Jakarta Sans',Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;">
  <div style="max-width:460px;width:100%;background:#12141c;border:1px solid rgba(255,255,255,0.12);border-radius:18px;padding:32px;text-align:center;">
    <div style="display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(212,255,0,0.14);color:#d4ff00;font-weight:800;font-size:12px;letter-spacing:0.12em;">ROWNAA MOBILITY</div>
    <h1 style="margin:18px 0 8px;font-size:22px;">Marketing Emails Paused</h1>
    <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#94a3b8;">${result.email ? `<strong>${result.email.replace(/[&<>'"]/g, '')}</strong> has been` : 'You have been'} unsubscribed from recurring promotional &amp; marketing emails. Essential login security codes and booking confirmations remain active.</p>
    <a href="/" style="display:inline-block;background:#d4ff00;color:#090a0f;font-weight:800;padding:12px 24px;border-radius:999px;text-decoration:none;font-size:14px;">Return to Rownaa</a>
  </div>
</body>
</html>`);
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new EmailController();
