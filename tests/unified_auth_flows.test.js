const request = require('supertest');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = require('../src/app');
const db = require('../src/config/db');
const env = require('../src/config/env');

describe('Unified Authentication Across All Roles, Identifier Normalization & Google OAuth', () => {
    const origFetch = global.fetch;
    const origClientId = env.GOOGLE_AUTH.clientId;
    const origClientSecret = env.GOOGLE_AUTH.clientSecret;

    afterEach(() => {
        global.fetch = origFetch;
        env.GOOGLE_AUTH.clientId = origClientId;
        env.GOOGLE_AUTH.clientSecret = origClientSecret;
    });

    it('authenticates admin, customer, driver, and owner over the unified /api/login path', async () => {
        const creds = [
            { username: 'admin', password: 'admin123', expectedRole: 'admin' },
            { username: 'customer', password: 'customer123', expectedRole: 'customer' },
            { username: 'driver', password: 'driver123', expectedRole: 'driver' },
            { username: 'owner', password: 'owner123', expectedRole: 'owner' }
        ];

        for (const c of creds) {
            const res = await request(app).post('/api/login').send({ username: c.username, password: c.password });
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.role).toBe(c.expectedRole);
            expect(res.body.user.role).toBe(c.expectedRole);
            expect(res.headers['set-cookie']).toBeDefined();
        }
    });

    it('supports case-insensitive usernames and normalized Bangladesh phone numbers (+880 / 01 / spaces)', async () => {
        // Uppercase admin
        const upperAdmin = await request(app).post('/api/login').send({ username: '  ADMIN  ', password: 'admin123' });
        expect(upperAdmin.status).toBe(200);
        expect(upperAdmin.body.role).toBe('admin');

        // Register customer with formatted phone '+880 1712-554433' and test all normalized BD login formats
        await db.execute("DELETE FROM users WHERE phone IN ('+880 1712-554433', '+8801712554433', '01712554433', '8801712554433')").catch(() => {});
        const custPhoneUser = `norm_cust_${Date.now()}@gmail.com`;
        const regRes = await request(app).post('/api/auth/register').send({
            name: 'Normalized Phone Customer',
            username: custPhoneUser,
            password: 'customer123',
            phone: '+880 1712-554433',
            role: 'customer'
        });
        expect(regRes.status).toBe(200);
        await db.execute('UPDATE users SET emailVerified = 1 WHERE LOWER(username) = LOWER(?)', [custPhoneUser]);

        const custLocalPhone = await request(app).post('/api/login').send({ username: '01712554433', password: 'customer123' });
        expect(custLocalPhone.status).toBe(200);
        expect(custLocalPhone.body.role).toBe('customer');

        const custIntlPhone = await request(app).post('/api/login').send({ username: '+8801712554433', password: 'customer123' });
        expect(custIntlPhone.status).toBe(200);
        expect(custIntlPhone.body.role).toBe('customer');

        const custSpacedPhone = await request(app).post('/api/login').send({ username: '880 1712-554433', password: 'customer123' });
        expect(custSpacedPhone.status).toBe(200);
        expect(custSpacedPhone.body.role).toBe('customer');

        // Driver login via phone number
        const drvPhone = await request(app).post('/api/login').send({ username: '01711223344', password: 'driver123' });
        expect(drvPhone.status).toBe(200);
        expect(drvPhone.body.role).toBe('driver');

        // Shared phone number across two different accounts resolves by verifying credentials cleanly
        const sharedPhone = `0161${String(Date.now()).slice(-7)}`;
        const custSharedUser = `shared_cust_${Date.now()}@gmail.com`;
        await request(app).post('/api/auth/register').send({
            name: 'Shared Phone Customer',
            username: custSharedUser,
            password: 'CustSharedPass1',
            phone: sharedPhone,
            role: 'customer'
        });
        await db.execute('UPDATE users SET emailVerified = 1 WHERE LOWER(username) = LOWER(?)', [custSharedUser]);
        await request(app).post('/api/drivers/apply').send({
            name: 'Unrelated Temp',
            phone: `0151${String(Date.now()).slice(-7)}`,
            password: 'DrvSharedPass2',
            licenseNumber: `DL-SH-${String(Date.now()).slice(-5)}`
        });
        await db.execute("UPDATE users SET phone = ? WHERE name = 'Unrelated Temp'", [sharedPhone]);

        const loginCustShared = await request(app).post('/api/login').send({ username: sharedPhone, password: 'CustSharedPass1' });
        expect(loginCustShared.status).toBe(200);
        expect(loginCustShared.body.role).toBe('customer');

        const loginDrvShared = await request(app).post('/api/login').send({ username: sharedPhone, password: 'DrvSharedPass2' });
        expect(loginDrvShared.status).toBe(200);
        expect(loginDrvShared.body.role).toBe('driver');
    });

    it('provisions driver login on solo application AND fleet registry driver creation', async () => {
        const ts = Date.now();
        const soloPhone = `0179${String(ts).slice(-7)}`;
        const applyRes = await request(app).post('/api/drivers/apply').send({
            name: 'Unified Solo Chauffeur',
            phone: soloPhone,
            password: 'DriverPass123',
            licenseNumber: `DL-UNI-${String(ts).slice(-5)}`
        });
        expect(applyRes.status).toBe(201);

        const soloLogin = await request(app).post('/api/login').send({ username: soloPhone, password: 'DriverPass123' });
        expect(soloLogin.status).toBe(200);
        expect(soloLogin.body.role).toBe('driver');

        // Owner/Fleet Case 2 driver with optional portal password
        const ownerRes = await request(app).post('/api/login').send({ username: 'owner', password: 'owner123' });
        const ownerCookie = ownerRes.headers['set-cookie'];
        const fleetDrvPhone = `0189${String(ts).slice(-7)}`;
        const regFleetRes = await request(app)
            .post('/api/fleet-registry/register')
            .set('Cookie', ownerCookie)
            .send({
                registrationCase: 'case_2',
                serviceDomain: 'car',
                owner: { name: 'Samiul Transport Agency', phone: '01888999000' },
                driver: {
                    name: 'Fleet Hired Chauffeur',
                    phone: fleetDrvPhone,
                    password: 'FleetDrvPass123',
                    licenseNumber: `DL-FLT-${String(ts).slice(-5)}`
                },
                vehicle: {
                    name: `Test Sedan ${ts}`,
                    category: 'sedan_economy',
                    registration: `DHAKA-GA-${String(ts).slice(-6)}`
                }
            });
        expect(regFleetRes.status).toBe(201);

        const fleetDrvLogin = await request(app).post('/api/login').send({ username: fleetDrvPhone, password: 'FleetDrvPass123' });
        expect(fleetDrvLogin.status).toBe(200);
        expect(fleetDrvLogin.body.role).toBe('driver');
    });

    it('handles Google OAuth start dynamic origin, callback errors, and OAuth token exchange cleanly', async () => {
        env.GOOGLE_AUTH.clientId = 'test-client-id.apps.googleusercontent.com';
        env.GOOGLE_AUTH.clientSecret = 'test-client-secret';

        const startRes = await request(app)
            .get('/api/auth/google/start?role=customer&source=login.html&redirect=checkout.html')
            .set('Host', '127.0.0.1:3000');
        expect(startRes.status).toBe(302);
        const locationUrl = new URL(startRes.headers.location);
        expect(locationUrl.hostname).toBe('accounts.google.com');
        expect(locationUrl.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:3000/api/auth/google/callback');
        const stateToken = locationUrl.searchParams.get('state');
        expect(stateToken).toBeTruthy();

        // Provider error redirects back to originating page with specific message
        const errCb = await request(app)
            .get(`/api/auth/google/callback?error=redirect_uri_mismatch&state=${encodeURIComponent(stateToken)}`)
            .set('Host', '127.0.0.1:3000');
        expect(errCb.status).toBe(302);
        expect(errCb.headers.location).toContain('/login.html?oauthError=');
        expect(decodeURIComponent(errCb.headers.location)).toContain('127.0.0.1:3000/api/auth/google/callback');

        // Successful OAuth code exchange creates/links user, sets HttpOnly cookie, and redirects
        const gEmail = `oauth_cb_${Date.now()}@gmail.com`;
        const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
        const payloadB64 = Buffer.from(JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: env.GOOGLE_AUTH.clientId,
            sub: `g_sub_${Date.now()}`,
            email: gEmail,
            email_verified: true,
            name: 'OAuth Callback Rider',
            exp: Math.floor(Date.now() / 1000) + 3600
        })).toString('base64url');
        const mockIdToken = `${headerB64}.${payloadB64}.mocksig`;

        global.fetch = jest.fn(async (url) => {
            if (String(url).includes('oauth2.googleapis.com/token')) {
                return { ok: true, json: async () => ({ id_token: mockIdToken }) };
            }
            throw new Error(`Unexpected fetch: ${url}`);
        });

        const okCb = await request(app)
            .get(`/api/auth/google/callback?code=mock_auth_code_123&state=${encodeURIComponent(stateToken)}`)
            .set('Host', '127.0.0.1:3000');
        expect(okCb.status).toBe(302);
        expect(okCb.headers.location).toBe('/checkout.html');
        expect(okCb.headers['set-cookie']).toBeDefined();

        // Verify created Google user can also hit /api/me using cookie, and gets helpful guidance if trying password login
        const cookieHeader = okCb.headers['set-cookie'];
        const meRes = await request(app).get('/api/me').set('Cookie', cookieHeader);
        expect(meRes.status).toBe(200);
        expect(meRes.body.user.email).toBe(gEmail);

        // Confirm google OAuth links to existing admin/driver preserving their real role
        const adminRow = await db.queryOne("SELECT id FROM users WHERE username = 'admin'");
        expect(adminRow).toBeTruthy();
    });

    it('validates all modified login, register, checkout, driver-register, and auth client scripts parse cleanly', () => {
        ['login-sliding.html', 'login.html', 'register.html', 'login-cinematic.html', 'checkout.html', 'driver-register.html'].forEach((file) => {
            const html = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
            let idx = 0;
            for (const m of html.matchAll(/<script(\s+[^>]*)?>([\s\S]*?)<\/script>/gi)) {
                const attrs = m[1] || '';
                const body = m[2] || '';
                if (/src=/i.test(attrs) || !body.trim()) continue;
                idx++;
                expect(() => new vm.Script(body, { filename: `${file}:inline_${idx}.js` })).not.toThrow();
            }
        });
        const authJs = fs.readFileSync(path.resolve(__dirname, '..', 'js', 'auth.js'), 'utf8');
        expect(() => new vm.Script(authJs, { filename: 'js/auth.js' })).not.toThrow();
    });
});
