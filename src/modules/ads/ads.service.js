const crypto = require('crypto');
const db = require('../../config/db');
const env = require('../../config/env');
const { AppError } = require('../../middlewares/errorHandler');
const { encryptField, decryptField } = require('../../utils/cryptoVault');
const auditLogger = require('../../infrastructure/auditLogger');

const ADS_SETTING_KEY = 'ads_marketing_config';
const ADS_LOG_KEY = 'ads_conversion_events_log';
const AAD_CTX = 'ads_marketing:secret';

const SECRET_FIELDS = [
    'googleAdsDeveloperToken',
    'googleAdsClientId',
    'googleAdsClientSecret',
    'googleAdsRefreshToken',
    'metaAppId',
    'metaAppSecret',
    'metaAccessToken',
    'metaTestEventCode'
];

const INTERNAL_ONLY_FIELDS = [
    ...SECRET_FIELDS,
    'googleAdsCustomerId',
    'googleAdsLoginCustomerId',
    'googleAdsOfflineSyncEnabled',
    'metaAdAccountId',
    'metaBusinessId',
    'metaCatalogId',
    'metaCapiEnabled',
    'secrets'
];

const DEFAULT_ADS_CONFIG = {
    // Public Browser Tags (ONLY exposed to storefront when enabled by Admin)
    googleAdsEnabled: false,
    googleAdsConversionId: '',
    googleAdsPurchaseLabel: '',
    googleAdsLeadLabel: '',
    googleAdsSignUpLabel: '',
    ga4MeasurementId: '',
    gtmContainerId: '',
    googleSiteVerification: '',
    // Internal Server-Side Google Ads API Config (NEVER PUBLIC)
    googleAdsCustomerId: '',
    googleAdsLoginCustomerId: '',
    googleAdsOfflineSyncEnabled: false,

    // Fixed Meta / Facebook Pixel Browser Config (ONLY Pixel ID + fixed event toggles are public)
    metaPixelEnabled: false,
    metaPixelId: '',
    metaDomainVerification: '',
    metaFixedEvents: {
        pageView: true,
        viewContent: true,
        initiateCheckout: true,
        lead: true,
        purchase: true
    },
    // Internal Server-Side Meta / Facebook Ads & CAPI Config (NEVER PUBLIC)
    metaAdAccountId: '',
    metaBusinessId: '',
    metaCatalogId: '',
    metaCapiEnabled: false,

    // AES-256-GCM Encrypted Secrets Dictionary
    secrets: {},
    updatedAt: null,
    updatedBy: null
};

function tailMask(plain) {
    const s = String(plain || '').trim();
    if (!s || s === '[Encrypted]') return '';
    if (s.length <= 6) return '••••••';
    return `••••${s.slice(-4)}`;
}

function sha256Lower(val) {
    const s = String(val || '').trim().toLowerCase();
    if (!s) return undefined;
    return crypto.createHash('sha256').update(s).digest('hex');
}

function normalizePhoneHash(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return undefined;
    const intl = (digits.startsWith('01') && digits.length === 11) ? `88${digits}` : digits;
    return crypto.createHash('sha256').update(intl).digest('hex');
}

class AdsService {
    async _readRawConfig() {
        const row = await db.queryOne('SELECT valueJson FROM platform_settings WHERE settingKey = ?', [ADS_SETTING_KEY]);
        if (!row || !row.valueJson) {
            return {
                ...DEFAULT_ADS_CONFIG,
                metaFixedEvents: { ...DEFAULT_ADS_CONFIG.metaFixedEvents },
                secrets: {}
            };
        }
        try {
            const parsed = JSON.parse(row.valueJson);
            return {
                ...DEFAULT_ADS_CONFIG,
                ...parsed,
                metaFixedEvents: {
                    ...DEFAULT_ADS_CONFIG.metaFixedEvents,
                    ...(parsed.metaFixedEvents || {})
                },
                secrets: { ...(parsed.secrets || {}) }
            };
        } catch (_) {
            return {
                ...DEFAULT_ADS_CONFIG,
                metaFixedEvents: { ...DEFAULT_ADS_CONFIG.metaFixedEvents },
                secrets: {}
            };
        }
    }

    async _writeRawConfig(cfg, adminId = 'admin') {
        await db.execute(
            `INSERT INTO platform_settings (settingKey, valueJson, updatedAt, updatedBy)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(settingKey) DO UPDATE SET valueJson = excluded.valueJson, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`,
            [ADS_SETTING_KEY, JSON.stringify(cfg), new Date().toISOString(), adminId]
        );
    }

    async _appendEventLog(entry) {
        try {
            const row = await db.queryOne('SELECT valueJson FROM platform_settings WHERE settingKey = ?', [ADS_LOG_KEY]);
            let list = [];
            if (row && row.valueJson) {
                try { list = JSON.parse(row.valueJson); } catch (_) { list = []; }
            }
            if (!Array.isArray(list)) list = [];
            list.unshift({
                id: `ads-evt-${crypto.randomUUID().slice(0, 8)}`,
                createdAt: new Date().toISOString(),
                ...entry
            });
            list = list.slice(0, 40);
            await db.execute(
                `INSERT INTO platform_settings (settingKey, valueJson, updatedAt, updatedBy)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT(settingKey) DO UPDATE SET valueJson = excluded.valueJson, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`,
                [ADS_LOG_KEY, JSON.stringify(list), new Date().toISOString(), 'ads_engine']
            );
        } catch (_) { }
    }

    async _listEventLogs() {
        const row = await db.queryOne('SELECT valueJson FROM platform_settings WHERE settingKey = ?', [ADS_LOG_KEY]);
        if (!row || !row.valueJson) return [];
        try {
            const parsed = JSON.parse(row.valueJson);
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    _decryptSecret(cfg, fieldName) {
        const enc = cfg?.secrets?.[fieldName];
        if (!enc) return '';
        const dec = decryptField(enc, AAD_CTX);
        return dec === '[Encrypted]' ? '' : String(dec || '');
    }

    async getAdminConfig() {
        const cfg = await this._readRawConfig();
        const secretStatus = {};
        for (const f of SECRET_FIELDS) {
            const dec = this._decryptSecret(cfg, f);
            secretStatus[f] = {
                configured: Boolean(dec),
                maskedHint: dec ? tailMask(dec) : ''
            };
        }
        const recentEvents = await this._listEventLogs();
        return {
            googleAds: {
                enabled: Boolean(cfg.googleAdsEnabled),
                conversionId: cfg.googleAdsConversionId || '',
                purchaseLabel: cfg.googleAdsPurchaseLabel || '',
                leadLabel: cfg.googleAdsLeadLabel || '',
                signUpLabel: cfg.googleAdsSignUpLabel || '',
                ga4MeasurementId: cfg.ga4MeasurementId || '',
                gtmContainerId: cfg.gtmContainerId || '',
                siteVerification: cfg.googleSiteVerification || '',
                customerId: cfg.googleAdsCustomerId || '',
                loginCustomerId: cfg.googleAdsLoginCustomerId || '',
                offlineSyncEnabled: Boolean(cfg.googleAdsOfflineSyncEnabled),
                hasDeveloperToken: secretStatus.googleAdsDeveloperToken.configured,
                developerTokenHint: secretStatus.googleAdsDeveloperToken.maskedHint,
                hasClientId: secretStatus.googleAdsClientId.configured,
                clientIdHint: secretStatus.googleAdsClientId.maskedHint,
                hasClientSecret: secretStatus.googleAdsClientSecret.configured,
                clientSecretHint: secretStatus.googleAdsClientSecret.maskedHint,
                hasRefreshToken: secretStatus.googleAdsRefreshToken.configured,
                refreshTokenHint: secretStatus.googleAdsRefreshToken.maskedHint
            },
            metaAds: {
                pixelEnabled: Boolean(cfg.metaPixelEnabled),
                pixelId: cfg.metaPixelId || '',
                domainVerification: cfg.metaDomainVerification || '',
                fixedEvents: cfg.metaFixedEvents,
                capiEnabled: Boolean(cfg.metaCapiEnabled),
                adAccountId: cfg.metaAdAccountId || '',
                businessId: cfg.metaBusinessId || '',
                catalogId: cfg.metaCatalogId || '',
                hasAppId: secretStatus.metaAppId.configured,
                appIdHint: secretStatus.metaAppId.maskedHint,
                hasAppSecret: secretStatus.metaAppSecret.configured,
                appSecretHint: secretStatus.metaAppSecret.maskedHint,
                hasAccessToken: secretStatus.metaAccessToken.configured,
                accessTokenHint: secretStatus.metaAccessToken.maskedHint,
                hasTestEventCode: secretStatus.metaTestEventCode.configured,
                testEventCodeHint: secretStatus.metaTestEventCode.maskedHint
            },
            updatedAt: cfg.updatedAt,
            updatedBy: cfg.updatedBy,
            recentEvents
        };
    }

    async updateAdminConfig(payload = {}, actor = null) {
        const curr = await this._readRawConfig();
        const next = {
            ...curr,
            metaFixedEvents: { ...curr.metaFixedEvents },
            secrets: { ...curr.secrets }
        };

        const publicDirectKeys = [
            'googleAdsEnabled',
            'googleAdsConversionId',
            'googleAdsPurchaseLabel',
            'googleAdsLeadLabel',
            'googleAdsSignUpLabel',
            'ga4MeasurementId',
            'gtmContainerId',
            'googleSiteVerification',
            'googleAdsCustomerId',
            'googleAdsLoginCustomerId',
            'googleAdsOfflineSyncEnabled',
            'metaPixelEnabled',
            'metaPixelId',
            'metaDomainVerification',
            'metaAdAccountId',
            'metaBusinessId',
            'metaCatalogId',
            'metaCapiEnabled'
        ];
        for (const k of publicDirectKeys) {
            if (payload[k] !== undefined) {
                next[k] = typeof payload[k] === 'string' ? payload[k].trim() : Boolean(payload[k]);
            }
        }
        if (payload.metaFixedEvents && typeof payload.metaFixedEvents === 'object') {
            for (const evtKey of ['pageView', 'viewContent', 'initiateCheckout', 'lead', 'purchase']) {
                if (payload.metaFixedEvents[evtKey] !== undefined) {
                    next.metaFixedEvents[evtKey] = Boolean(payload.metaFixedEvents[evtKey]);
                }
            }
        }

        const clearedList = Array.isArray(payload.clearSecretFields) ? payload.clearSecretFields : [];
        for (const f of SECRET_FIELDS) {
            if (clearedList.includes(f)) {
                delete next.secrets[f];
                continue;
            }
            if (payload[f] !== undefined && String(payload[f]).trim() !== '') {
                next.secrets[f] = encryptField(String(payload[f]).trim(), AAD_CTX);
            }
        }

        next.updatedAt = new Date().toISOString();
        next.updatedBy = actor?.username || actor?.userId || 'admin';
        await this._writeRawConfig(next, next.updatedBy);

        await auditLogger.log({
            actorId: actor?.userId || 'admin',
            actorRole: actor?.role || 'admin',
            action: 'ADS_TRACKING_CONFIG_UPDATED',
            entityType: 'platform_settings',
            entityId: ADS_SETTING_KEY,
            summary: `Updated Google Ads (${next.googleAdsEnabled ? 'ON' : 'OFF'}) & Meta Ads (${next.metaPixelEnabled ? 'ON' : 'OFF'}) vault settings`
        });

        return await this.getAdminConfig();
    }

    /**
     * Strictly returns ONLY safe public browser tracking tag IDs.
     * ZERO private tokens, developer keys, OAuth secrets, customer IDs, or ad account IDs are included.
     */
    async getPublicTags() {
        const cfg = await this._readRawConfig();
        const gEnabled = Boolean(cfg.googleAdsEnabled);
        const mEnabled = Boolean(cfg.metaPixelEnabled);
        return {
            google: gEnabled ? {
                enabled: true,
                conversionId: cfg.googleAdsConversionId || '',
                purchaseLabel: cfg.googleAdsPurchaseLabel || '',
                leadLabel: cfg.googleAdsLeadLabel || '',
                signUpLabel: cfg.googleAdsSignUpLabel || '',
                ga4MeasurementId: cfg.ga4MeasurementId || '',
                gtmContainerId: cfg.gtmContainerId || '',
                siteVerification: cfg.googleSiteVerification || ''
            } : { enabled: false },
            meta: mEnabled ? {
                enabled: true,
                pixelId: cfg.metaPixelId || '',
                domainVerification: cfg.metaDomainVerification || '',
                fixedEvents: {
                    pageView: Boolean(cfg.metaFixedEvents?.pageView),
                    viewContent: Boolean(cfg.metaFixedEvents?.viewContent),
                    initiateCheckout: Boolean(cfg.metaFixedEvents?.initiateCheckout),
                    lead: Boolean(cfg.metaFixedEvents?.lead),
                    purchase: Boolean(cfg.metaFixedEvents?.purchase)
                }
            } : { enabled: false }
        };
    }

    async trackMetaCapiEvent({
        eventName = 'Purchase',
        eventId = null,
        email = null,
        phone = null,
        value = null,
        currency = 'BDT',
        sourceUrl = null,
        isTest = false
    } = {}) {
        const cfg = await this._readRawConfig();
        const pixelId = String(cfg.metaPixelId || '').trim();
        const accessToken = this._decryptSecret(cfg, 'metaAccessToken');
        const testCode = this._decryptSecret(cfg, 'metaTestEventCode');

        if (!pixelId || !accessToken) {
            return {
                dispatched: false,
                reason: !pixelId ? 'missing_meta_pixel_id' : 'missing_meta_capi_token'
            };
        }
        if (!isTest && !cfg.metaCapiEnabled) {
            return { dispatched: false, reason: 'meta_capi_disabled' };
        }

        const resolvedEventId = eventId || `srv_${crypto.randomUUID().slice(0, 12)}`;
        const userData = {};
        const emHash = sha256Lower(email);
        const phHash = normalizePhoneHash(phone);
        if (emHash) userData.em = [emHash];
        if (phHash) userData.ph = [phHash];

        const payload = {
            data: [{
                event_name: eventName,
                event_time: Math.floor(Date.now() / 1000),
                event_id: resolvedEventId,
                action_source: 'website',
                event_source_url: sourceUrl || (env.APP_URL || 'http://localhost:3000'),
                user_data: userData,
                ...(value !== null && value !== undefined ? {
                    custom_data: { currency: currency || 'BDT', value: Number(value) || 0 }
                } : {})
            }],
            ...(isTest && testCode ? { test_event_code: testCode } : {})
        };

        if (env.NODE_ENV === 'test') {
            await this._appendEventLog({
                provider: 'meta_capi',
                eventName,
                eventId: resolvedEventId,
                status: 'simulated_test_env',
                pixelId,
                hasHashedUserData: Boolean(emHash || phHash),
                value: value || 0
            });
            return { dispatched: true, simulated: true, eventId: resolvedEventId, status: 'simulated_test_env' };
        }

        try {
            const endpoint = `https://graph.facebook.com/v19.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(8000)
            });
            const data = await res.json().catch(() => ({}));
            const status = res.ok ? 'delivered' : 'graph_api_error';
            await this._appendEventLog({
                provider: 'meta_capi',
                eventName,
                eventId: resolvedEventId,
                status,
                pixelId,
                eventsReceived: data.events_received || 0,
                error: data.error?.message || null
            });
            return { dispatched: res.ok, eventId: resolvedEventId, eventsReceived: data.events_received || 0, error: data.error?.message || null };
        } catch (err) {
            await this._appendEventLog({
                provider: 'meta_capi',
                eventName,
                eventId: resolvedEventId,
                status: 'network_error',
                pixelId,
                error: err.message
            });
            return { dispatched: false, eventId: resolvedEventId, error: err.message };
        }
    }

    async validateGoogleAdsCredentials() {
        const cfg = await this._readRawConfig();
        const devToken = this._decryptSecret(cfg, 'googleAdsDeveloperToken');
        const clientId = this._decryptSecret(cfg, 'googleAdsClientId');
        const clientSecret = this._decryptSecret(cfg, 'googleAdsClientSecret');
        const refreshToken = this._decryptSecret(cfg, 'googleAdsRefreshToken');

        const checks = {
            conversionIdPresent: Boolean(cfg.googleAdsConversionId),
            customerIdPresent: Boolean(cfg.googleAdsCustomerId),
            developerTokenPresent: Boolean(devToken),
            oauthCredsPresent: Boolean(clientId && clientSecret && refreshToken),
            oauthExchangeOk: null,
            message: ''
        };

        if (!checks.oauthCredsPresent) {
            checks.message = 'Add Google Ads Customer ID, Developer Token, Client ID, Client Secret, and Refresh Token first.';
            return checks;
        }
        if (env.NODE_ENV === 'test') {
            checks.oauthExchangeOk = true;
            checks.message = 'Google Ads credentials encrypted & complete (test environment mode).';
            await this._appendEventLog({ provider: 'google_ads', eventName: 'CredentialAudit', status: 'verified_test_env' });
            return checks;
        }
        try {
            const res = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    client_id: clientId,
                    client_secret: clientSecret,
                    refresh_token: refreshToken,
                    grant_type: 'refresh_token'
                }).toString(),
                signal: AbortSignal.timeout(8000)
            });
            const data = await res.json().catch(() => ({}));
            checks.oauthExchangeOk = Boolean(res.ok && data.access_token);
            checks.message = checks.oauthExchangeOk
                ? 'Google Ads OAuth 2.0 credentials verified cleanly (access token issued).'
                : `Google OAuth check failed: ${data.error_description || data.error || res.status}`;
            await this._appendEventLog({
                provider: 'google_ads',
                eventName: 'OAuthTokenVerify',
                status: checks.oauthExchangeOk ? 'delivered' : 'oauth_error',
                error: checks.oauthExchangeOk ? null : checks.message
            });
            return checks;
        } catch (err) {
            checks.oauthExchangeOk = false;
            checks.message = `OAuth verification error: ${err.message}`;
            return checks;
        }
    }

    async runSecurityLeakAudit() {
        const publicPayload = await this.getPublicTags();
        const serialized = JSON.stringify(publicPayload);
        const leakedKeys = [];
        for (const k of INTERNAL_ONLY_FIELDS) {
            if (serialized.includes(`"${k}"`)) leakedKeys.push(k);
        }
        const hasEncryptedBlob = serialized.includes('enc:v1:');
        return {
            secure: leakedKeys.length === 0 && !hasEncryptedBlob,
            leakedKeys,
            hasEncryptedBlob,
            publicPayload
        };
    }
}

module.exports = new AdsService();
module.exports.INTERNAL_ONLY_FIELDS = INTERNAL_ONLY_FIELDS;
module.exports.SECRET_FIELDS = SECRET_FIELDS;
