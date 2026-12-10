const request = require('supertest');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = require('../src/app');
const db = require('../src/config/db');
const emailService = require('../src/infrastructure/emailService');

describe('Creative Admin-Controlled Email Engine & Auth Code Flows', () => {
    let adminCookie = [];
    let customerCookie = [];

    beforeAll(async () => {
        const adminLogin = await request(app).post('/api/login').send({ username: 'admin', password: 'admin123' });
        expect(adminLogin.status).toBe(200);
        adminCookie = adminLogin.headers['set-cookie'];

        const custLogin = await request(app).post('/api/login').send({ username: 'customer', password: 'customer123' });
        expect(custLogin.status).toBe(200);
        customerCookie = custLogin.headers['set-cookie'];

        await request(app)
            .put('/api/email/config')
            .set('Cookie', adminCookie)
            .send({
                enabled: true,
                loginCodeEnabled: true,
                requireLoginCodeGate: false,
                welcomeEmailEnabled: true,
                passwordResetEmailEnabled: true,
                marketingAutoEnabled: true,
                marketingIntervalDays: 7,
                marketingTemplateId: 'recurring_promo',
                marketingAudience: 'all'
            });
    }, 15000);

    afterAll(async () => {
        if (adminCookie && adminCookie.length) {
            await request(app)
                .put('/api/email/config')
                .set('Cookie', adminCookie)
                .send({ requireLoginCodeGate: false, enabled: true });
        }
    });

    it('enforces Admin RBAC on all /api/email management routes', async () => {
        const unauth = await request(app).get('/api/email/config');
        expect(unauth.status).toBe(401);

        const custCfg = await request(app).get('/api/email/config').set('Cookie', customerCookie);
        expect(custCfg.status).toBe(403);

        const custCamp = await request(app)
            .post('/api/email/campaigns/send')
            .set('Cookie', customerCookie)
            .send({ templateId: 'flash_sale', mode: 'broadcast_now' });
        expect(custCamp.status).toBe(403);
    });

    it('serves all 7 creative XHTML templates, live editor preview, template edits, and test delivery', async () => {
        const listRes = await request(app).get('/api/email/templates').set('Cookie', adminCookie);
        expect(listRes.status).toBe(200);
        expect(listRes.body.templates.length).toBeGreaterThanOrEqual(7);

        const ids = listRes.body.templates.map(t => t.id);
        expect(ids).toEqual(expect.arrayContaining([
            'login_otp', 'password_reset', 'welcome',
            'recurring_promo', 'flash_sale', 'reengagement', 'weekend_getaway'
        ]));

        // Check XHTML Transitional output on Noir Luxury & Editorial Pastel themes
        const noirView = await request(app).get('/api/email/view/flash_sale');
        expect(noirView.status).toBe(200);
        expect(noirView.text).toContain('<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN"');
        expect(noirView.text).toContain('<!--[if gte mso 9]>');
        expect(noirView.text).toContain('/api/email/unsubscribe?token=');

        const pastelView = await request(app).get('/api/email/view/welcome');
        expect(pastelView.status).toBe(200);
        expect(pastelView.text).toContain('WELCOME10');
        expect(pastelView.text).toContain('Airport Transfer');

        // Live unsaved preview endpoint
        const previewPost = await request(app)
            .post('/api/email/templates/flash_sale/preview')
            .set('Cookie', adminCookie)
            .send({ headline: 'EID LUXURY SALE 35% OFF', promoCode: 'EIDVIP35' });
        expect(previewPost.status).toBe(200);
        expect(previewPost.body.html).toContain('EID LUXURY SALE 35% OFF');
        expect(previewPost.body.html).toContain('EIDVIP35');

        // Persist template update & dispatch test email
        const upd = await request(app)
            .put('/api/email/templates/weekend_getaway')
            .set('Cookie', adminCookie)
            .send({ headline: 'COX BAZAR WEEKEND', promoCode: 'COXS20', accentColor: '#ff74c7' });
        expect(upd.status).toBe(200);
        expect(upd.body.template.promoCode).toBe('COXS20');

        const testEmail = `testpreview_${Date.now()}@gmail.com`;
        const sendTest = await request(app)
            .post('/api/email/test')
            .set('Cookie', adminCookie)
            .send({ templateId: 'weekend_getaway', to: testEmail });
        expect(sendTest.status).toBe(200);

        const logRow = await db.queryOne(
            'SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) ORDER BY createdAt DESC LIMIT 1',
            [testEmail]
        );
        expect(logRow).toBeTruthy();
        expect(logRow.templateId).toBe('weekend_getaway');
        expect(logRow.htmlPreview).toContain('COXS20');
    });

    it('sends First-Time Welcome Email exactly once and keeps SMS channel zero-overlap', async () => {
        const ts = Date.now();
        const email = `welcome_user_${ts}@gmail.com`;
        const otpUserEmail = `otp_signin_${ts}@gmail.com`;

        await request(app).post('/api/auth/register').send({
            name: 'Welcome Tester',
            username: email,
            email,
            password: 'UserPass123',
            phone: `0179${String(ts).slice(-7)}`,
            role: 'customer'
        });
        await db.execute('UPDATE users SET emailVerified = 1, welcomeEmailSentAt = NULL WHERE LOWER(email) = LOWER(?)', [email]);

        await request(app).post('/api/auth/register').send({
            name: 'OTP SignIn Tester',
            username: otpUserEmail,
            email: otpUserEmail,
            password: 'OtpUserPass123',
            phone: `0178${String(ts).slice(-7)}`,
            role: 'customer'
        });
        await db.execute('UPDATE users SET emailVerified = 1, welcomeEmailSentAt = NULL WHERE LOWER(email) = LOWER(?)', [otpUserEmail]);

        const smsBefore = await db.queryOne('SELECT COUNT(*) AS cnt FROM sms_logs');

        // First sign-in sends first-time welcome mail ONLY (no unnecessary login OTP when all-time gate is OFF)
        const sendMailSpy = jest.spyOn(emailService, 'sendMail');
        const login1 = await request(app).post('/api/login').send({ username: email, password: 'UserPass123' });
        expect(login1.status).toBe(200);

        const unexpectedOtpOnDefaultLogin = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose = 'login_otp'",
            [email]
        );
        expect(unexpectedOtpOnDefaultLogin.length).toBe(0);

        const welcomeLogs1 = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose = 'welcome'",
            [email]
        );
        expect(welcomeLogs1.length).toBe(1);

        const userAfter1 = await db.queryOne('SELECT welcomeEmailSentAt FROM users WHERE LOWER(email) = LOWER(?)', [email]);
        expect(userAfter1.welcomeEmailSentAt).toBeTruthy();

        // Second sign-in does NOT duplicate welcome email
        const login2 = await request(app).post('/api/login').send({ username: email, password: 'UserPass123' });
        expect(login2.status).toBe(200);
        const welcomeLogs2 = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose = 'welcome'",
            [email]
        );
        expect(welcomeLogs2.length).toBe(1);

        // Fresh user tests direct passwordless Email Sign-In Code flow (zero SMS overlap)
        sendMailSpy.mockClear();
        const reqCode = await request(app).post('/api/auth/request-login-code').send({ identifier: otpUserEmail });
        expect(reqCode.status).toBe(200);
        expect(reqCode.body.success).toBe(true);

        const loginCodeCall = sendMailSpy.mock.calls.find(
            c => c[0] && String(c[0].to).toLowerCase() === otpUserEmail && c[0].purpose === 'login_otp'
        );
        expect(loginCodeCall).toBeTruthy();
        const otpMatch = String(loginCodeCall[0].subject || '').match(/\b(\d{6})\b/) || String(loginCodeCall[0].text || '').match(/\b(\d{6})\b/);
        expect(otpMatch).toBeTruthy();
        const plainCode = otpMatch[1];

        const verifyCode = await request(app)
            .post('/api/auth/verify-login-code')
            .send({ identifier: otpUserEmail, code: plainCode });
        expect(verifyCode.status).toBe(200);
        expect(verifyCode.body.success).toBe(true);
        expect(verifyCode.headers['set-cookie']).toBeDefined();

        // Forgot password routes through email_logs cleanly
        const fpRes = await request(app).post('/api/auth/forgot-password').send({ identifier: email });
        expect(fpRes.status).toBe(200);
        const resetLog = await db.queryOne(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose = 'password_reset' ORDER BY createdAt DESC LIMIT 1",
            [email]
        );
        expect(resetLog).toBeTruthy();
        sendMailSpy.mockRestore();

        // Strictly zero SMS sent during any of these email flows
        const smsAfter = await db.queryOne('SELECT COUNT(*) AS cnt FROM sms_logs');
        expect(Number(smsAfter?.cnt || 0)).toBe(Number(smsBefore?.cnt || 0));
    });

    it('enforces Admin-toggled Email Login Code 2FA gate on password sign-in when activated', async () => {
        const ts = Date.now();
        const email = `gate_user_${ts}@gmail.com`;
        await request(app).post('/api/auth/register').send({
            name: 'Gated User',
            username: email,
            email,
            password: 'GatePass123',
            phone: `0188${String(ts).slice(-7)}`,
            role: 'customer'
        });
        await db.execute('UPDATE users SET emailVerified = 1 WHERE LOWER(email) = LOWER(?)', [email]);

        await request(app)
            .put('/api/email/config')
            .set('Cookie', adminCookie)
            .send({ requireLoginCodeGate: true });

        const sendMailSpy = jest.spyOn(emailService, 'sendMail');
        const gatedLogin = await request(app).post('/api/login').send({ username: email, password: 'GatePass123' });
        expect(gatedLogin.status).toBe(403);
        expect(gatedLogin.body.requiresLoginCode).toBe(true);
        expect(gatedLogin.body.code).toBe('LOGIN_CODE_REQUIRED');

        const gateCall = sendMailSpy.mock.calls.find(
            c => c[0] && String(c[0].to).toLowerCase() === email && c[0].purpose === 'login_otp'
        );
        expect(gateCall).toBeTruthy();
        const codeMatch = String(gateCall[0].subject || '').match(/\b(\d{6})\b/) || String(gateCall[0].text || '').match(/\b(\d{6})\b/);
        expect(codeMatch).toBeTruthy();
        sendMailSpy.mockRestore();

        const completeLogin = await request(app)
            .post('/api/auth/verify-login-code')
            .send({ identifier: email, code: codeMatch[1] });
        expect(completeLogin.status).toBe(200);
        expect(completeLogin.body.success).toBe(true);

        // Turn gate back off for clean state
        await request(app)
            .put('/api/email/config')
            .set('Cookie', adminCookie)
            .send({ requireLoginCodeGate: false });
    });

    it('runs Admin Every-N-Days recurring marketing scheduler and honors signed unsubscribe links', async () => {
        const ts = Date.now();
        const dueEmail = `due_mkt_${ts}@gmail.com`;
        const freshEmail = `fresh_mkt_${ts}@gmail.com`;

        await request(app).post('/api/auth/register').send({
            name: 'Due Customer',
            username: dueEmail,
            email: dueEmail,
            password: 'DuePass123',
            phone: `0191${String(ts).slice(-7)}`,
            role: 'customer'
        });
        await request(app).post('/api/auth/register').send({
            name: 'Fresh Customer',
            username: freshEmail,
            email: freshEmail,
            password: 'FreshPass123',
            phone: `0192${String(ts).slice(-7)}`,
            role: 'customer'
        });

        const tenDaysAgo = new Date(Date.now() - 10 * 86400 * 1000).toISOString();
        const oneDayAgo = new Date(Date.now() - 1 * 86400 * 1000).toISOString();
        await db.execute(
            'UPDATE users SET emailVerified = 1, lastMarketingEmailAt = ?, emailMarketingOptOut = 0 WHERE LOWER(email) = LOWER(?)',
            [tenDaysAgo, dueEmail]
        );
        await db.execute(
            'UPDATE users SET emailVerified = 1, lastMarketingEmailAt = ?, emailMarketingOptOut = 0 WHERE LOWER(email) = LOWER(?)',
            [oneDayAgo, freshEmail]
        );

        await request(app)
            .put('/api/email/config')
            .set('Cookie', adminCookie)
            .send({ marketingIntervalDays: 5, marketingTemplateId: 'recurring_promo', marketingAudience: 'customer' });

        const dueRun = await request(app)
            .post('/api/email/campaigns/send')
            .set('Cookie', adminCookie)
            .send({ templateId: 'recurring_promo', audience: 'customer', mode: 'due_only' });
        expect(dueRun.status).toBe(200);

        const dueLogs = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose LIKE 'marketing_%'",
            [dueEmail]
        );
        const freshLogs = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose LIKE 'marketing_%'",
            [freshEmail]
        );
        expect(dueLogs.length).toBeGreaterThanOrEqual(1);
        expect(freshLogs.length).toBe(0);

        // Extract signed unsubscribe URL from rendered HTML & verify opt-out
        const match = (dueLogs[0].htmlPreview || '').match(/\/api\/email\/unsubscribe\?token=([A-Za-z0-9._%-]+)/);
        expect(match).toBeTruthy();
        const unsubRes = await request(app).get(`/api/email/unsubscribe?token=${match[1]}`);
        expect(unsubRes.status).toBe(200);
        expect(unsubRes.text).toContain('Marketing Emails Paused');

        const optedOutUser = await db.queryOne('SELECT emailMarketingOptOut FROM users WHERE LOWER(email) = LOWER(?)', [dueEmail]);
        expect(Number(optedOutUser.emailMarketingOptOut)).toBe(1);

        // Broadcast now skips the opted-out user cleanly
        const beforeCount = dueLogs.length;
        await request(app)
            .post('/api/email/campaigns/send')
            .set('Cookie', adminCookie)
            .send({ templateId: 'flash_sale', audience: 'customer', mode: 'broadcast_now' });
        const afterLogs = await db.queryAll(
            "SELECT * FROM email_logs WHERE LOWER(recipient) = LOWER(?) AND purpose LIKE 'marketing_%'",
            [dueEmail]
        );
        expect(afterLogs.length).toBe(beforeCount);
    }, 15000);

    it('exposes clean frontend Admin Email Engine module and login OTP flows', () => {
        const rootDir = path.join(__dirname, '..');
        const adminHtml = fs.readFileSync(path.join(rootDir, 'admin-panel.html'), 'utf8');
        expect(adminHtml).toContain('id="pnl-email"');
        expect(adminHtml).toContain('js/admin-email-engine.js');
        expect(adminHtml).toContain("switchTab('email'");

        const engineJs = fs.readFileSync(path.join(rootDir, 'js', 'admin-email-engine.js'), 'utf8');
        expect(() => new vm.Script(engineJs)).not.toThrow();

        const slidingHtml = fs.readFileSync(path.join(rootDir, 'login-sliding.html'), 'utf8');
        expect(slidingHtml).toContain('/api/auth/request-login-code');
        expect(slidingHtml).toContain('/api/auth/verify-login-code');
        expect(slidingHtml).toContain('LOGIN_CODE_REQUIRED');

        const classicLogin = fs.readFileSync(path.join(rootDir, 'login.html'), 'utf8');
        expect(classicLogin).toContain('/api/auth/request-login-code');
        expect(classicLogin).toContain('/api/auth/verify-login-code');
        expect(classicLogin).toContain('LOGIN_CODE_REQUIRED');
    });
});
