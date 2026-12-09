const db = require('../../config/db');
const { getDefaultEmailTemplates } = require('./emailTemplates.renderer');

class EmailRepository {
    async ensureDefaultTemplates() {
        const defaults = getDefaultEmailTemplates();
        for (const tpl of defaults) {
            const exists = await db.queryOne('SELECT id FROM email_templates WHERE id = ?', [tpl.id]);
            if (!exists) {
                await db.execute(
                    `INSERT INTO email_templates (
                        id, name, category, designStyle, subject, preheader, badgeText,
                        headline, subheadline, bodyText, promoCode, ctaText, ctaUrl,
                        heroImageUrl, accentColor, isEnabled, customBlocksJson, updatedAt
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        tpl.id,
                        tpl.name,
                        tpl.category,
                        tpl.designStyle,
                        tpl.subject,
                        tpl.preheader,
                        tpl.badgeText,
                        tpl.headline,
                        tpl.subheadline,
                        tpl.bodyText,
                        tpl.promoCode,
                        tpl.ctaText,
                        tpl.ctaUrl,
                        tpl.heroImageUrl,
                        tpl.accentColor,
                        tpl.isEnabled,
                        tpl.customBlocksJson,
                        tpl.updatedAt
                    ]
                );
            } else {
                if (tpl.id === 'flash_sale' || tpl.id === 'reengagement') {
                    await db.execute(
                        "UPDATE email_templates SET headline = ?, subheadline = ? WHERE id = ? AND (headline LIKE '%   %' OR subheadline LIKE '%   %')",
                        [tpl.headline, tpl.subheadline, tpl.id]
                    );
                }
                if (tpl.id === 'login_otp' || tpl.id === 'welcome') {
                    await db.execute(
                        "UPDATE email_templates SET heroImageUrl = ? WHERE id = ? AND heroImageUrl LIKE '%/assets/real/hero-cars-lineup.png%'",
                        [tpl.heroImageUrl, tpl.id]
                    );
                }
                if (tpl.id === 'recurring_promo') {
                    await db.execute(
                        "UPDATE email_templates SET customBlocksJson = REPLACE(customBlocksJson, '/assets/real/rownaa-earn-driver.jpg', '/assets/rownaa-earn-driver.jpg') WHERE id = 'recurring_promo' AND customBlocksJson LIKE '%/assets/real/rownaa-earn-driver.jpg%'",
                        []
                    );
                }
            }
        }
    }

    async listTemplates() {
        await this.ensureDefaultTemplates();
        return await db.queryAll('SELECT * FROM email_templates ORDER BY CASE category WHEN \'transactional\' THEN 1 WHEN \'lifecycle\' THEN 2 ELSE 3 END, id ASC');
    }

    async getTemplateById(id) {
        await this.ensureDefaultTemplates();
        return await db.queryOne('SELECT * FROM email_templates WHERE id = ?', [id]);
    }

    async updateTemplate(id, updates) {
        await this.ensureDefaultTemplates();
        const existing = await this.getTemplateById(id);
        if (!existing) return null;

        let resolvedBlocksJson = updates.customBlocksJson !== undefined ? updates.customBlocksJson : existing.customBlocksJson;
        if (updates.customHtml !== undefined) {
            let parsed = {};
            try {
                parsed = resolvedBlocksJson ? JSON.parse(resolvedBlocksJson) : {};
            } catch (_) {
                parsed = {};
            }
            if (String(updates.customHtml || '').trim()) {
                parsed.customHtml = String(updates.customHtml);
            } else {
                delete parsed.customHtml;
            }
            resolvedBlocksJson = JSON.stringify(parsed);
        }

        const merged = {
            name: updates.name !== undefined ? updates.name : existing.name,
            designStyle: updates.designStyle !== undefined ? updates.designStyle : existing.designStyle,
            subject: updates.subject !== undefined ? updates.subject : existing.subject,
            preheader: updates.preheader !== undefined ? updates.preheader : existing.preheader,
            badgeText: updates.badgeText !== undefined ? updates.badgeText : existing.badgeText,
            headline: updates.headline !== undefined ? updates.headline : existing.headline,
            subheadline: updates.subheadline !== undefined ? updates.subheadline : existing.subheadline,
            bodyText: updates.bodyText !== undefined ? updates.bodyText : existing.bodyText,
            promoCode: updates.promoCode !== undefined ? updates.promoCode : existing.promoCode,
            ctaText: updates.ctaText !== undefined ? updates.ctaText : existing.ctaText,
            ctaUrl: updates.ctaUrl !== undefined ? updates.ctaUrl : existing.ctaUrl,
            heroImageUrl: updates.heroImageUrl !== undefined ? updates.heroImageUrl : existing.heroImageUrl,
            accentColor: updates.accentColor !== undefined ? updates.accentColor : existing.accentColor,
            isEnabled: updates.isEnabled !== undefined ? (updates.isEnabled ? 1 : 0) : existing.isEnabled,
            customBlocksJson: resolvedBlocksJson,
            updatedAt: new Date().toISOString()
        };

        await db.execute(
            `UPDATE email_templates SET
                name = ?, designStyle = ?, subject = ?, preheader = ?, badgeText = ?,
                headline = ?, subheadline = ?, bodyText = ?, promoCode = ?, ctaText = ?,
                ctaUrl = ?, heroImageUrl = ?, accentColor = ?, isEnabled = ?,
                customBlocksJson = ?, updatedAt = ?
             WHERE id = ?`,
            [
                merged.name,
                merged.designStyle,
                merged.subject,
                merged.preheader,
                merged.badgeText,
                merged.headline,
                merged.subheadline,
                merged.bodyText,
                merged.promoCode,
                merged.ctaText,
                merged.ctaUrl,
                merged.heroImageUrl,
                merged.accentColor,
                merged.isEnabled,
                merged.customBlocksJson,
                merged.updatedAt,
                id
            ]
        );
        return await this.getTemplateById(id);
    }

    async listLogs({ limit = 60, status = null, purpose = null } = {}) {
        let sql = 'SELECT id, recipient, subject, purpose, status, errorMessage, templateId, userId, createdAt FROM email_logs WHERE 1=1';
        const params = [];
        if (status && status !== 'all') {
            sql += ' AND status = ?';
            params.push(status);
        }
        if (purpose && purpose !== 'all') {
            if (purpose === 'marketing' || purpose === 'test') {
                sql += ' AND purpose LIKE ?';
                params.push(`${purpose}%`);
            } else {
                sql += ' AND purpose = ?';
                params.push(purpose);
            }
        }
        sql += ' ORDER BY createdAt DESC LIMIT ?';
        params.push(Math.min(200, Math.max(1, parseInt(limit, 10) || 60)));
        return await db.queryAll(sql, params);
    }

    async getLogById(id) {
        return await db.queryOne('SELECT * FROM email_logs WHERE id = ?', [id]);
    }

    async getStats() {
        const total = await db.queryOne('SELECT COUNT(*) AS cnt FROM email_logs');
        const delivered = await db.queryOne("SELECT COUNT(*) AS cnt FROM email_logs WHERE status = 'Delivered'");
        const welcome = await db.queryOne("SELECT COUNT(*) AS cnt FROM email_logs WHERE purpose = 'welcome'");
        const loginCodes = await db.queryOne("SELECT COUNT(*) AS cnt FROM email_logs WHERE purpose IN ('login_otp', 'email_verification')");
        const marketing = await db.queryOne("SELECT COUNT(*) AS cnt FROM email_logs WHERE purpose LIKE 'marketing%'");
        const optOuts = await db.queryOne('SELECT COUNT(*) AS cnt FROM users WHERE COALESCE(emailMarketingOptOut, 0) = 1');
        return {
            total: Number(total?.cnt || 0),
            delivered: Number(delivered?.cnt || 0),
            welcome: Number(welcome?.cnt || 0),
            loginCodes: Number(loginCodes?.cnt || 0),
            marketing: Number(marketing?.cnt || 0),
            optOuts: Number(optOuts?.cnt || 0)
        };
    }

    async getSettingValue(key) {
        const row = await db.queryOne('SELECT valueJson FROM platform_settings WHERE settingKey = ?', [key]);
        if (!row || !row.valueJson) return null;
        try { return JSON.parse(row.valueJson); } catch (_) { return null; }
    }

    async saveSettingValue(key, obj, updatedBy = 'admin') {
        await db.execute(
            `INSERT INTO platform_settings (settingKey, valueJson, updatedAt, updatedBy)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(settingKey) DO UPDATE SET valueJson = excluded.valueJson, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`,
            [key, JSON.stringify(obj), new Date().toISOString(), updatedBy]
        );
    }

    async claimFirstTimeWelcome(userId) {
        const now = new Date().toISOString();
        const res = await db.execute(
            'UPDATE users SET welcomeEmailSentAt = ? WHERE id = ? AND welcomeEmailSentAt IS NULL',
            [now, userId]
        );
        return Boolean(res && res.changes > 0);
    }

    async findMarketingEligibleUsers({ audience = 'all', cutoffIso = null, forceAll = false } = {}) {
        let sql = `
            SELECT id, name, username, email, role, createdAt, welcomeEmailSentAt, lastMarketingEmailAt, emailMarketingOptOut
            FROM users
            WHERE email IS NOT NULL AND TRIM(email) <> '' AND email LIKE '%@%'
              AND COALESCE(emailMarketingOptOut, 0) = 0
              AND COALESCE(status, 'approved') NOT IN ('deactivated', 'suspended', 'rejected')
        `;
        const params = [];
        if (audience === 'customer') {
            sql += " AND role = 'customer'";
        } else if (audience === 'partner') {
            sql += " AND role IN ('owner', 'driver')";
        } else {
            sql += " AND role IN ('customer', 'owner', 'driver')";
        }
        if (!forceAll && cutoffIso) {
            sql += ' AND ((lastMarketingEmailAt IS NOT NULL AND lastMarketingEmailAt <= ?) OR (lastMarketingEmailAt IS NULL AND COALESCE(welcomeEmailSentAt, createdAt, ?) <= ?))';
            params.push(cutoffIso, cutoffIso, cutoffIso);
        }
        sql += ' ORDER BY createdAt DESC LIMIT 500';
        return await db.queryAll(sql, params);
    }

    async markUserMarketingSent(userId, isoTs) {
        await db.execute('UPDATE users SET lastMarketingEmailAt = ? WHERE id = ?', [isoTs, userId]);
    }

    async optOutUserByIdOrEmail(userId, email) {
        if (userId) {
            await db.execute('UPDATE users SET emailMarketingOptOut = 1 WHERE id = ?', [userId]);
        }
        if (email) {
            await db.execute('UPDATE users SET emailMarketingOptOut = 1 WHERE LOWER(email) = LOWER(?)', [email]);
        }
    }
}

module.exports = new EmailRepository();
