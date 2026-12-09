const { randomUUID } = require('crypto');
const nodemailer = require('nodemailer');
const db = require('../config/db');
const env = require('../config/env');
const { renderEmailTemplate, getDefaultEmailTemplates } = require('../modules/email/emailTemplates.renderer');

function escapeHtml(str) {
    return String(str || '').replace(/[&<>'"]/g, t => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
}

function redactOtpDigits(text) {
    return String(text || '').replace(/\b\d{6}\b/g, '******');
}

class EmailService {
    constructor() {
        this._transporter = null;
        this._runtimeSmtp = null;
    }

    configureRuntimeTransport(smtpCfg = null) {
        if (!smtpCfg || !smtpCfg.host || !smtpCfg.user || !smtpCfg.pass) {
            this._runtimeSmtp = null;
            this._transporter = null;
            return;
        }
        this._runtimeSmtp = {
            host: String(smtpCfg.host).trim(),
            port: parseInt(smtpCfg.port || '587', 10) || 587,
            secure: Boolean(smtpCfg.secure),
            user: String(smtpCfg.user).trim(),
            pass: String(smtpCfg.pass)
        };
        this._transporter = null;
    }

    isConfigured() {
        const active = this._runtimeSmtp || env.EMAIL;
        return Boolean(active.host && active.user && active.pass);
    }

    _getTransporter() {
        if (!this.isConfigured()) return null;
        if (this._transporter) return this._transporter;
        const cfg = this._runtimeSmtp || env.EMAIL;
        this._transporter = nodemailer.createTransport({
            host: cfg.host,
            port: cfg.port || 587,
            secure: Boolean(cfg.secure),
            auth: {
                user: cfg.user,
                pass: cfg.pass
            }
        });
        return this._transporter;
    }

    async verifyConnection(overrides = null) {
        const base = this._runtimeSmtp || env.EMAIL || {};
        const host = overrides && overrides.smtpHost ? String(overrides.smtpHost).trim() : base.host;
        const port = overrides && overrides.smtpPort ? (parseInt(overrides.smtpPort, 10) || 587) : (base.port || 587);
        const secure = overrides && overrides.smtpSecure !== undefined ? Boolean(overrides.smtpSecure) : Boolean(base.secure);
        const user = overrides && overrides.smtpUser ? String(overrides.smtpUser).trim() : base.user;
        const pass = overrides && overrides.smtpPass ? String(overrides.smtpPass) : base.pass;
        if (!host || !user || !pass) {
            return {
                ok: false,
                smtpConfigured: false,
                message: 'SMTP Host, Username, and SMTP Auth Code / Password are required to verify connection.'
            };
        }
        try {
            const probe = nodemailer.createTransport({
                host,
                port,
                secure,
                connectionTimeout: 8000,
                greetingTimeout: 8000,
                auth: { user, pass }
            });
            await probe.verify();
            return {
                ok: true,
                smtpConfigured: true,
                host,
                port,
                message: `Verified SMTP connection cleanly to ${host}:${port}`
            };
        } catch (err) {
            return {
                ok: false,
                smtpConfigured: true,
                host,
                port,
                message: `SMTP verification failed (${host}:${port}): ${err.message}`
            };
        }
    }

    async _logEmail(recipient, subject, purpose, status, { errorMessage = null, templateId = null, userId = null, htmlPreview = null } = {}) {
        try {
            const redactedSubject = redactOtpDigits(subject);
            const safePreview = htmlPreview ? redactOtpDigits(String(htmlPreview).slice(0, 60000)) : null;
            await db.execute(
                `INSERT INTO email_logs (id, recipient, subject, purpose, status, errorMessage, templateId, userId, htmlPreview, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    `eml-${randomUUID().slice(0, 10)}`,
                    recipient,
                    redactedSubject,
                    purpose,
                    status,
                    errorMessage,
                    templateId,
                    userId,
                    safePreview,
                    new Date().toISOString()
                ]
            );
        } catch (err) {
            if (env.NODE_ENV !== 'test') {
                console.warn('[EmailService] Failed to write email_logs:', err.message);
            }
        }
    }

    async sendMail({ to, subject, html, text, from = null, purpose = 'general', templateId = null, userId = null }) {
        const recipient = String(to || '').trim();
        if (!recipient || !recipient.includes('@')) {
            return { sent: false, reason: 'invalid_recipient' };
        }

        const mailFrom = from || env.EMAIL.from;
        const transporter = this._getTransporter();
        if (!transporter) {
            await this._logEmail(recipient, subject, purpose, 'Logged (SMTP Unconfigured)', {
                templateId,
                userId,
                htmlPreview: html
            });
            if (env.NODE_ENV === 'development') {
                console.log(`[EmailService][DEV LOG] To: ${recipient} | Purpose: ${purpose} | Subject: ${subject}`);
            }
            return { sent: false, smtpConfigured: false, reason: 'smtp_not_configured' };
        }

        try {
            await transporter.sendMail({
                from: mailFrom,
                to: recipient,
                subject,
                text,
                html
            });
            await this._logEmail(recipient, subject, purpose, 'Delivered', {
                templateId,
                userId,
                htmlPreview: html
            });
            return { sent: true, smtpConfigured: true };
        } catch (err) {
            await this._logEmail(recipient, subject, purpose, 'Failed', {
                errorMessage: err.message,
                templateId,
                userId,
                htmlPreview: html
            });
            if (env.NODE_ENV !== 'test') {
                console.error('[EmailService] SMTP delivery error:', err.message);
            }
            return { sent: false, smtpConfigured: true, reason: err.message };
        }
    }

    async sendVerificationCode({ email, name, code, userId = null }) {
        const fallbackTpl = getDefaultEmailTemplates().find(t => t.id === 'login_otp') || {
            id: 'login_otp',
            designStyle: 'security_vault',
            subject: '{{code}} is your Rownaa Verification Code',
            badgeText: 'ACCOUNT VERIFICATION',
            headline: 'VERIFY YOUR ACCOUNT',
            subheadline: 'Hello {{firstName}}, confirm your Rownaa Mobility email address.',
            bodyText: 'Use the 6-digit verification code below within 15 minutes to activate your account.',
            ctaText: 'OPEN ROWNAA',
            ctaUrl: '{{appUrl}}/login-sliding.html',
            accentColor: '#d4ff00',
            customBlocksJson: '{}'
        };
        const rendered = renderEmailTemplate(fallbackTpl, {
            name: name || 'Customer',
            email,
            code
        });
        return await this.sendMail({
            to: email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            purpose: 'email_verification',
            templateId: 'login_otp',
            userId
        });
    }

    async sendPasswordResetCode({ email, name, code, userId = null }) {
        const dbTpl = await db.queryOne("SELECT * FROM email_templates WHERE id = 'password_reset'").catch(() => null);
        const tpl = dbTpl || getDefaultEmailTemplates().find(t => t.id === 'password_reset');
        const rendered = renderEmailTemplate(tpl, {
            name: name || 'Customer',
            email,
            code
        });
        return await this.sendMail({
            to: email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            purpose: 'password_reset',
            templateId: 'password_reset',
            userId
        });
    }
}

module.exports = new EmailService();
