const request = require('supertest');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = require('../src/app');
const db = require('../src/config/db');

describe('Google & Meta Ads Encrypted Vault, Public Leak Guard, SMTP Verify & BMW Sound Engine', () => {
    let adminCookie = [];
    let customerCookie = [];

    beforeAll(async () => {
        const adminRes = await request(app).post('/api/login').send({ username: 'admin', password: 'admin123' });
        expect(adminRes.status).toBe(200);
        adminCookie = adminRes.headers['set-cookie'];

        const custRes = await request(app).post('/api/login').send({ username: 'customer', password: 'customer123' });
        expect(custRes.status).toBe(200);
        customerCookie = custRes.headers['set-cookie'];
    });

    it('enforces Admin RBAC on private Ads & CAPI configuration endpoints', async () => {
        const unauth = await request(app).get('/api/ads/config');
        expect(unauth.status).toBe(401);

        const cust = await request(app).get('/api/ads/config').set('Cookie', customerCookie);
        expect(cust.status).toBe(403);

        const custPut = await request(app)
            .put('/api/ads/config')
            .set('Cookie', customerCookie)
            .send({ metaPixelId: '987654321012345' });
        expect(custPut.status).toBe(403);
    });

    it('encrypts all Google & Meta private keys at rest and keeps GET /api/ads/public strictly leak-free', async () => {
        const sensitiveSecrets = {
            googleAdsDeveloperToken: 'DEV_SECRET_TOKEN_XYZ99',
            googleAdsClientId: '12345-private-client.apps.googleusercontent.com',
            googleAdsClientSecret: 'GOCSPX-superSecretValue88',
            googleAdsRefreshToken: '1//0gRefreshTokenSuperPrivate77',
            metaAppId: '991122334455',
            metaAppSecret: 'meta_app_secret_987654',
            metaAccessToken: 'EAABsbCS1234MetaCapiSecretAccessToken',
            metaTestEventCode: 'TEST99441'
        };

        const saveRes = await request(app)
            .put('/api/ads/config')
            .set('Cookie', adminCookie)
            .send({
                googleAdsEnabled: true,
                googleAdsConversionId: 'AW-1122334455',
                googleAdsPurchaseLabel: 'PurchLbl01',
                googleAdsLeadLabel: 'LeadLbl02',
                googleAdsSignUpLabel: 'RegLbl03',
                ga4MeasurementId: 'G-ROWNAA2026',
                gtmContainerId: 'GTM-ROWNAA1',
                googleSiteVerification: 'google-site-verify-token',
                googleAdsCustomerId: '111-222-3333',
                googleAdsLoginCustomerId: '444-555-6666',
                googleAdsOfflineSyncEnabled: true,

                metaPixelEnabled: true,
                metaPixelId: '984512345678901',
                metaDomainVerification: 'meta-domain-verify-abc',
                metaFixedEvents: { pageView: true, viewContent: true, initiateCheckout: true, lead: true, purchase: true },
                metaAdAccountId: 'act_555666777',
                metaBusinessId: '888999000',
                metaCatalogId: '111000222',
                metaCapiEnabled: true,
                ...sensitiveSecrets
            });

        expect(saveRes.status).toBe(200);
        expect(saveRes.body.success).toBe(true);

        // Admin response must show configured flags & masked hints, NEVER raw plaintext secrets
        const adminJson = JSON.stringify(saveRes.body);
        for (const [k, rawVal] of Object.entries(sensitiveSecrets)) {
            expect(adminJson).not.toContain(rawVal);
        }
        expect(saveRes.body.googleAds.hasDeveloperToken).toBe(true);
        expect(saveRes.body.googleAds.developerTokenHint).toBe('••••YZ99');
        expect(saveRes.body.metaAds.hasAccessToken).toBe(true);
        expect(saveRes.body.metaAds.accessTokenHint).toBe('••••oken');

        // Stored DB JSON must have AES-256-GCM ciphertext prefix enc:v1: and no plaintext secrets
        const row = await db.queryOne("SELECT valueJson FROM platform_settings WHERE settingKey = 'ads_marketing_config'");
        expect(row).toBeTruthy();
        expect(row.valueJson).toContain('enc:v1:');
        for (const rawVal of Object.values(sensitiveSecrets)) {
            expect(row.valueJson).not.toContain(rawVal);
        }

        // Public tags route MUST ONLY expose safe public tracking IDs, NEVER any private key/ID
        const pubRes = await request(app).get('/api/ads/public');
        expect(pubRes.status).toBe(200);
        expect(pubRes.body.tags.google.enabled).toBe(true);
        expect(pubRes.body.tags.google.conversionId).toBe('AW-1122334455');
        expect(pubRes.body.tags.google.ga4MeasurementId).toBe('G-ROWNAA2026');
        expect(pubRes.body.tags.meta.enabled).toBe(true);
        expect(pubRes.body.tags.meta.pixelId).toBe('984512345678901');

        const pubText = JSON.stringify(pubRes.body);
        for (const rawVal of Object.values(sensitiveSecrets)) {
            expect(pubText).not.toContain(rawVal);
        }
        expect(pubText).not.toContain('111-222-3333');
        expect(pubText).not.toContain('act_555666777');
        expect(pubText).not.toContain('enc:v1:');

        // Security audit route confirms zero leaks
        const auditRes = await request(app).get('/api/ads/security-audit').set('Cookie', adminCookie);
        expect(auditRes.status).toBe(200);
        expect(auditRes.body.secure).toBe(true);
        expect(auditRes.body.leakedKeys).toEqual([]);

        // Test Google Ads credential validator & Meta CAPI test dispatch
        const gValRes = await request(app).post('/api/ads/google/validate').set('Cookie', adminCookie).send({});
        expect(gValRes.status).toBe(200);
        expect(gValRes.body.result.oauthCredsPresent).toBe(true);

        const capiRes = await request(app).post('/api/ads/meta/test-capi').set('Cookie', adminCookie).send({ eventName: 'Lead', value: 1500 });
        expect(capiRes.status).toBe(200);
        expect(capiRes.body.result.dispatched).toBe(true);

        // Clear a secret and turn off public tags cleanly
        const clrRes = await request(app)
            .put('/api/ads/config')
            .set('Cookie', adminCookie)
            .send({
                googleAdsEnabled: false,
                metaPixelEnabled: false,
                clearSecretFields: ['metaAccessToken']
            });
        expect(clrRes.status).toBe(200);
        expect(clrRes.body.metaAds.hasAccessToken).toBe(false);

        const pubOffRes = await request(app).get('/api/ads/public');
        expect(pubOffRes.status).toBe(200);
        expect(pubOffRes.body.tags.google).toEqual({ enabled: false });
        expect(pubOffRes.body.tags.meta).toEqual({ enabled: false });
    });

    it('supports SMTP connection verification, mobile responsive XHTML email CSS, and custom HTML override sanitization', async () => {
        const verifyRes = await request(app)
            .post('/api/email/smtp/verify')
            .set('Cookie', adminCookie)
            .send({ smtpHost: '', smtpUser: '', smtpPass: '' });
        expect(verifyRes.status).toBe(200);
        expect(verifyRes.body.ok).toBe(false);

        const welcomeHtmlRes = await request(app).get('/api/email/view/welcome');
        expect(welcomeHtmlRes.status).toBe(200);
        expect(welcomeHtmlRes.text).toContain('table.es-content-body');
        expect(welcomeHtmlRes.text).toContain('.ee-promo-code');

        const loginHtmlRes = await request(app).get('/api/email/view/login_otp');
        expect(loginHtmlRes.status).toBe(200);
        expect(loginHtmlRes.text).toContain('.ee-otp-digits');

        // Custom HTML preview sanitizes scripts while keeping variables cleanly
        const customPrev = await request(app)
            .post('/api/email/templates/flash_sale/preview')
            .set('Cookie', adminCookie)
            .send({ customHtml: '<div>Hello {{firstName}}<script>alert(1)</script></div>' });
        expect(customPrev.status).toBe(200);
        expect(customPrev.body.html).toContain('Hello Faisal');
        expect(customPrev.body.html).not.toContain('<script>');
    });

    it('validates BMW car sound synthesizer and frontend tracking/admin modules cleanly', () => {
        const rootDir = path.join(__dirname, '..');
        ['js/bmw-sound-engine.js', 'js/ads-tracker.js', 'js/admin-ads-engine.js', 'js/admin-email-engine.js'].forEach((rel) => {
            const code = fs.readFileSync(path.join(rootDir, rel), 'utf8');
            expect(() => new vm.Script(code)).not.toThrow();
        });

        const sliding = fs.readFileSync(path.join(rootDir, 'login-sliding.html'), 'utf8');
        expect(sliding).toContain('js/bmw-sound-engine.js');
        expect(sliding).toContain('RownaaBmwSound.playBmwIgnition');

        const loginHtml = fs.readFileSync(path.join(rootDir, 'login.html'), 'utf8');
        expect(loginHtml).toContain('js/bmw-sound-engine.js');
        expect(loginHtml).toContain('RownaaBmwSound.playBmwIgnition');

        const regHtml = fs.readFileSync(path.join(rootDir, 'register.html'), 'utf8');
        expect(regHtml).toContain('js/bmw-sound-engine.js');
        expect(regHtml).toContain('RownaaBmwSound.playBmwIgnition');

        const adminHtml = fs.readFileSync(path.join(rootDir, 'admin-panel.html'), 'utf8');
        expect(adminHtml).toContain('id="pnl-ads"');
        expect(adminHtml).toContain('js/admin-ads-engine.js');
        expect(adminHtml).toContain("switchTab('ads'");
    });
});
