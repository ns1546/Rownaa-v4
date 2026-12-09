const crypto = require('crypto');
const emailRepo = require('./email.repository');
const emailService = require('../../infrastructure/emailService');
const { renderEmailTemplate } = require('./emailTemplates.renderer');
const env = require('../../config/env');
const { AppError } = require('../../middlewares/errorHandler');
const { encryptField, decryptField } = require('../../utils/cryptoVault');

const EMAIL_ENGINE_KEY = 'email_engine';

const DEFAULT_EMAIL_CONFIG = {
    enabled: true,
    loginCodeEnabled: true,
    requireLoginCodeGate: false,
    welcomeEmailEnabled: true,
    passwordResetEmailEnabled: true,
    marketingAutoEnabled: true,
    marketingIntervalDays: 7,
    marketingTemplateId: 'recurring_promo',
    marketingAudience: 'all',
    brandName: 'Rownaa Mobility',
    senderName: 'Rownaa Official',
    senderEmail: '',
    smtpHost: '',
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: '',
    smtpPassEncrypted: '',
    lastAutoRunAt: null
};

class EmailEngineService {
    constructor() {
        this._schedulerTimer = null;
        this._runningCycle = false;
    }

    _signUnsubscribeToken(userId, email) {
        const payloadB64 = Buffer.from(JSON.stringify({
            uid: userId || '',
            email: String(email || '').trim().toLowerCase(),
            iat: Date.now()
        })).toString('base64url');
        const sig = crypto.createHmac('sha256', env.JWT_SECRET).update(payloadB64).digest('base64url');
        return `${payloadB64}.${sig}`;
    }

    _verifyUnsubscribeToken(token) {
        const raw = String(token || '');
        const dot = raw.indexOf('.');
        if (dot <= 0) throw new AppError('Invalid unsubscribe token.', 400);
        const payloadB64 = raw.slice(0, dot);
        const sig = raw.slice(dot + 1);
        const expectedSig = crypto.createHmac('sha256', env.JWT_SECRET).update(payloadB64).digest('base64url');
        const a = Buffer.from(sig);
        const b = Buffer.from(expectedSig);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            throw new AppError('Invalid or expired unsubscribe signature.', 403);
        }
        return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    }

    async _getRawConfig() {
        const stored = await emailRepo.getSettingValue(EMAIL_ENGINE_KEY);
        const cfg = { ...DEFAULT_EMAIL_CONFIG, ...(stored || {}) };
        if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPassEncrypted) {
            try {
                const plainPass = decryptField(cfg.smtpPassEncrypted, 'email_engine:smtp');
                if (plainPass) {
                    emailService.configureRuntimeTransport({
                        host: cfg.smtpHost,
                        port: cfg.smtpPort,
                        secure: cfg.smtpSecure,
                        user: cfg.smtpUser,
                        pass: plainPass
                    });
                }
            } catch (_) { }
        } else {
            emailService.configureRuntimeTransport(null);
        }
        return cfg;
    }

    async getConfigForAdmin() {
        const cfg = await this._getRawConfig();
        const stats = await emailRepo.getStats();
        return {
            config: {
                enabled: cfg.enabled !== false,
                loginCodeEnabled: cfg.loginCodeEnabled !== false,
                requireLoginCodeGate: Boolean(cfg.requireLoginCodeGate),
                welcomeEmailEnabled: cfg.welcomeEmailEnabled !== false,
                passwordResetEmailEnabled: cfg.passwordResetEmailEnabled !== false,
                marketingAutoEnabled: cfg.marketingAutoEnabled !== false,
                marketingIntervalDays: Math.max(1, Math.min(365, parseInt(cfg.marketingIntervalDays, 10) || 7)),
                marketingTemplateId: cfg.marketingTemplateId || 'recurring_promo',
                marketingAudience: cfg.marketingAudience || 'all',
                brandName: cfg.brandName || 'Rownaa Mobility',
                senderName: cfg.senderName || 'Rownaa Official',
                senderEmail: cfg.senderEmail || env.EMAIL.user || '',
                smtpHost: cfg.smtpHost || '',
                smtpPort: cfg.smtpPort || 587,
                smtpSecure: Boolean(cfg.smtpSecure),
                smtpUser: cfg.smtpUser || '',
                hasSmtpPassOverride: Boolean(cfg.smtpPassEncrypted),
                envSmtpHost: env.EMAIL.host ? `${env.EMAIL.host}:${env.EMAIL.port}` : '',
                smtpConfigured: emailService.isConfigured(),
                lastAutoRunAt: cfg.lastAutoRunAt || null
            },
            stats
        };
    }

    async getAuthBehaviorFlags() {
        const cfg = await this._getRawConfig();
        return {
            enabled: cfg.enabled !== false,
            loginCodeEnabled: cfg.enabled !== false && cfg.loginCodeEnabled !== false,
            requireLoginCodeGate: cfg.enabled !== false && Boolean(cfg.requireLoginCodeGate),
            welcomeEmailEnabled: cfg.enabled !== false && cfg.welcomeEmailEnabled !== false,
            passwordResetEmailEnabled: cfg.enabled !== false && cfg.passwordResetEmailEnabled !== false
        };
    }

    async updateConfig(payload, adminId = 'admin') {
        const curr = await this._getRawConfig();
        const next = { ...curr };
        const boolKeys = [
            'enabled',
            'loginCodeEnabled',
            'requireLoginCodeGate',
            'welcomeEmailEnabled',
            'passwordResetEmailEnabled',
            'marketingAutoEnabled',
            'smtpSecure'
        ];
        for (const k of boolKeys) {
            if (payload[k] !== undefined) next[k] = Boolean(payload[k]);
        }
        if (payload.marketingIntervalDays !== undefined) {
            next.marketingIntervalDays = Math.max(1, Math.min(365, parseInt(payload.marketingIntervalDays, 10) || 7));
        }
        if (payload.marketingTemplateId !== undefined) next.marketingTemplateId = String(payload.marketingTemplateId).trim();
        if (payload.marketingAudience !== undefined) next.marketingAudience = String(payload.marketingAudience).trim();
        if (payload.brandName !== undefined) next.brandName = String(payload.brandName).trim() || 'Rownaa Mobility';
        if (payload.senderName !== undefined) next.senderName = String(payload.senderName).trim() || 'Rownaa Official';
        if (payload.senderEmail !== undefined) next.senderEmail = String(payload.senderEmail).trim();
        if (payload.smtpHost !== undefined) next.smtpHost = String(payload.smtpHost).trim();
        if (payload.smtpPort !== undefined) next.smtpPort = Math.max(1, Math.min(65535, parseInt(payload.smtpPort, 10) || 587));
        if (payload.smtpUser !== undefined) next.smtpUser = String(payload.smtpUser).trim();
        if (payload.smtpPass !== undefined && String(payload.smtpPass).trim() !== '') {
            next.smtpPassEncrypted = encryptField(String(payload.smtpPass), 'email_engine:smtp');
        } else if (payload.clearSmtpOverride) {
            next.smtpHost = '';
            next.smtpUser = '';
            next.smtpPassEncrypted = '';
        }

        await emailRepo.saveSettingValue(EMAIL_ENGINE_KEY, next, adminId);
        return await this.getConfigForAdmin();
    }

    async listTemplates() {
        return await emailRepo.listTemplates();
    }

    async updateTemplate(id, updates) {
        const updated = await emailRepo.updateTemplate(id, updates);
        if (!updated) throw new AppError('Email template not found.', 404);
        return updated;
    }

    async previewTemplate(id, sampleVars = {}, tplOverrides = null) {
        const stored = await emailRepo.getTemplateById(id);
        if (!stored) throw new AppError('Email template not found.', 404);
        const allowedKeys = ['name', 'designStyle', 'subject', 'preheader', 'badgeText', 'headline', 'subheadline', 'bodyText', 'promoCode', 'ctaText', 'ctaUrl', 'heroImageUrl', 'accentColor', 'customHtml'];
        const tpl = { ...stored };
        if (tplOverrides && typeof tplOverrides === 'object') {
            for (const k of allowedKeys) {
                if (tplOverrides[k] !== undefined) tpl[k] = tplOverrides[k];
            }
        }
        const cfg = await this._getRawConfig();
        const appUrl = String(sampleVars.appUrl || env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
        return renderEmailTemplate(tpl, {
            appUrl,
            brandName: cfg.brandName || 'Rownaa Mobility',
            supportEmail: cfg.senderEmail || env.EMAIL.user || 'rownaatravel@gmail.com',
            name: sampleVars.name || 'Faisal Ahmed',
            email: sampleVars.email || 'faisal@rownaa.com',
            code: sampleVars.code || '492817',
            viewInBrowserUrl: `${appUrl}/api/email/view/${encodeURIComponent(id)}`,
            unsubscribeUrl: `${appUrl}/api/email/unsubscribe?token=${encodeURIComponent(this._signUnsubscribeToken('preview', sampleVars.email || 'faisal@rownaa.com'))}`
        });
    }

    _resolveFromHeader(cfg) {
        const senderAddr = (cfg.senderEmail && cfg.senderEmail.includes('@'))
            ? cfg.senderEmail
            : (cfg.smtpUser && cfg.smtpUser.includes('@') ? cfg.smtpUser : null);
        if (senderAddr) {
            const safeSenderName = String(cfg.senderName || 'Rownaa Official').replace(/[<>"]/g, '').trim();
            return `${safeSenderName} <${senderAddr}>`;
        }
        return env.EMAIL.from;
    }

    async dispatchTemplateEmail({ templateId, to, userId = null, name = '', variables = {}, purpose = null, bypassEnabledCheck = false }) {
        const cfg = await this._getRawConfig();
        if (!bypassEnabledCheck && cfg.enabled === false) {
            return { sent: false, reason: 'email_engine_disabled' };
        }
        const tpl = await emailRepo.getTemplateById(templateId);
        if (!tpl) throw new AppError(`Email template "${templateId}" not found.`, 404);
        if (!bypassEnabledCheck && (tpl.isEnabled === 0 || tpl.isEnabled === false)) {
            return { sent: false, reason: 'template_disabled' };
        }

        const recipient = String(to || '').trim();
        if (!recipient || !recipient.includes('@')) {
            return { sent: false, reason: 'invalid_recipient' };
        }

        const appUrl = (env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
        const token = this._signUnsubscribeToken(userId, recipient);
        const rendered = renderEmailTemplate(tpl, {
            appUrl,
            brandName: cfg.brandName || 'Rownaa Mobility',
            supportEmail: cfg.senderEmail || env.EMAIL.user || 'rownaatravel@gmail.com',
            name: name || 'Valued Member',
            email: recipient,
            viewInBrowserUrl: `${appUrl}/api/email/view/${encodeURIComponent(tpl.id)}`,
            unsubscribeUrl: `${appUrl}/api/email/unsubscribe?token=${encodeURIComponent(token)}`,
            ...variables
        });

        return await emailService.sendMail({
            to: recipient,
            from: this._resolveFromHeader(cfg),
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            purpose: purpose || (tpl.category === 'marketing' ? `marketing_${tpl.id}` : tpl.id),
            templateId: tpl.id,
            userId
        });
    }

    async sendSignInCodeEmail({ user, code }) {
        const email = user?.email || (String(user?.username || '').includes('@') ? user.username : '');
        if (!email || !email.includes('@')) return { sent: false, reason: 'no_user_email' };
        return await this.dispatchTemplateEmail({
            templateId: 'login_otp',
            to: email,
            userId: user.id,
            name: user.name || user.username || 'Member',
            variables: { code },
            purpose: 'login_otp'
        });
    }

    async sendPasswordResetTemplate({ user, code }) {
        const email = user?.email || (String(user?.username || '').includes('@') ? user.username : '');
        if (!email || !email.includes('@')) return { sent: false, reason: 'no_user_email' };
        const cfg = await this._getRawConfig();
        if (cfg.enabled === false || cfg.passwordResetEmailEnabled === false) {
            return { sent: false, reason: 'password_reset_email_disabled' };
        }
        return await this.dispatchTemplateEmail({
            templateId: 'password_reset',
            to: email,
            userId: user.id,
            name: user.name || 'Member',
            variables: { code },
            purpose: 'password_reset'
        });
    }

    async sendFirstTimeWelcomeIfNeeded(user) {
        if (!user || !user.id) return { sent: false, reason: 'no_user' };
        const cfg = await this._getRawConfig();
        if (cfg.enabled === false || cfg.welcomeEmailEnabled === false) {
            return { sent: false, reason: 'welcome_email_disabled' };
        }
        const email = user.email || (String(user.username || '').includes('@') ? user.username : '');
        if (!email || !email.includes('@')) {
            return { sent: false, reason: 'no_user_email' };
        }
        const claimed = await emailRepo.claimFirstTimeWelcome(user.id);
        if (!claimed) {
            return { sent: false, reason: 'already_welcomed' };
        }
        return await this.dispatchTemplateEmail({
            templateId: 'welcome',
            to: email,
            userId: user.id,
            name: user.name || 'Valued Member',
            purpose: 'welcome'
        });
    }

    async sendTestTemplate({ templateId, to, variables = {} }) {
        return await this.dispatchTemplateEmail({
            templateId,
            to,
            name: variables.name || 'Admin Preview User',
            variables: {
                code: variables.code || '829410',
                ...variables
            },
            purpose: `test_${templateId}`,
            bypassEnabledCheck: true
        });
    }

    async runRecurringMarketingCycle({ forceAll = false, templateId = null, audience = null } = {}) {
        if (this._runningCycle) return { skipped: true, reason: 'cycle_already_running' };
        this._runningCycle = true;
        try {
            const cfg = await this._getRawConfig();
            if (!forceAll && (cfg.enabled === false || cfg.marketingAutoEnabled === false)) {
                return { skipped: true, reason: 'auto_marketing_disabled', totalTargeted: 0, dispatched: 0 };
            }

            const days = Math.max(1, Math.min(365, parseInt(cfg.marketingIntervalDays, 10) || 7));
            const cutoffIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
            const targetTpl = templateId || cfg.marketingTemplateId || 'recurring_promo';
            const targetAudience = audience || cfg.marketingAudience || 'all';

            const recipients = await emailRepo.findMarketingEligibleUsers({
                audience: targetAudience,
                cutoffIso,
                forceAll
            });

            const nowIso = new Date().toISOString();
            let dispatched = 0;
            let delivered = 0;
            for (let i = 0; i < recipients.length; i++) {
                const u = recipients[i];
                const res = await this.dispatchTemplateEmail({
                    templateId: targetTpl,
                    to: u.email,
                    userId: u.id,
                    name: u.name || u.username || 'Valued Member',
                    purpose: forceAll ? `marketing_campaign_${targetTpl}` : `marketing_auto_${targetTpl}`,
                    bypassEnabledCheck: forceAll
                }).catch(() => ({ sent: false }));

                dispatched++;
                if (res && res.sent) delivered++;
                await emailRepo.markUserMarketingSent(u.id, nowIso);
                // Yield event loop every 10 dispatches so high-volume blasts don't block live bookings
                if ((i + 1) % 10 === 0) {
                    await new Promise(resolve => setImmediate(resolve));
                }
            }

            const nextCfg = { ...cfg, lastAutoRunAt: nowIso };
            await emailRepo.saveSettingValue(EMAIL_ENGINE_KEY, nextCfg, forceAll ? 'admin_campaign' : 'auto_scheduler');

            return {
                success: true,
                templateId: targetTpl,
                audience: targetAudience,
                intervalDays: days,
                totalTargeted: recipients.length,
                dispatched,
                delivered,
                ranAt: nowIso
            };
        } finally {
            this._runningCycle = false;
        }
    }

    async handleUnsubscribe(token) {
        const decoded = this._verifyUnsubscribeToken(token);
        if (decoded.uid !== 'preview') {
            await emailRepo.optOutUserByIdOrEmail(decoded.uid || null, decoded.email || null);
        }
        return { email: decoded.email || '' };
    }

    async listLogs(query) {
        return await emailRepo.listLogs(query);
    }

    async verifySmtpConnection(overrides = null) {
        await this._getRawConfig();
        return await emailService.verifyConnection(overrides);
    }

    async getLogDetail(id) {
        const row = await emailRepo.getLogById(id);
        if (!row) throw new AppError('Email log entry not found.', 404);
        return row;
    }

    startScheduler() {
        if (env.NODE_ENV === 'test' || this._schedulerTimer) return;
        const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
        setTimeout(() => {
            this.runRecurringMarketingCycle({ forceAll: false }).catch(() => { });
        }, 45 * 1000).unref();
        this._schedulerTimer = setInterval(() => {
            this.runRecurringMarketingCycle({ forceAll: false }).catch(() => { });
        }, SIX_HOURS_MS);
        if (this._schedulerTimer.unref) this._schedulerTimer.unref();
    }

    stopScheduler() {
        if (this._schedulerTimer) {
            clearInterval(this._schedulerTimer);
            this._schedulerTimer = null;
        }
    }
}

module.exports = new EmailEngineService();
