const request = require('supertest');
const app = require('../src/app');

describe('Production Security & Static Hardening', () => {
    test('blocks scanner probes and sensitive files with 403', async () => {
        const sensitivePaths = [
            '/api_key.json',
            '/api.env',
            '/api.py',
            '/.env',
            '/rownaa.db',
            '/server.js',
            '/package.json',
            '/database.js'
        ];
        for (const p of sensitivePaths) {
            const res = await request(app).get(p);
            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        }
    });

    test('protects admin-only endpoints against unauthenticated access', async () => {
        const protectedRoutes = [
            '/api/email/config',
            '/api/ads/config',
            '/api/analytics/customers',
            '/api/users/all'
        ];
        for (const route of protectedRoutes) {
            const res = await request(app).get(route);
            expect(res.status).toBe(401);
        }
    });

    test('public ads config never exposes private tokens or secrets', async () => {
        const res = await request(app).get('/api/ads/public');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        const bodyStr = JSON.stringify(res.body);
        expect(bodyStr).not.toContain('metaAccessToken');
        expect(bodyStr).not.toContain('metaTestEventCode');
        expect(bodyStr).not.toContain('googleConversionLabel');
        expect(bodyStr).not.toContain('smtpPass');
    });

    test('sets proper Cache-Control headers for HTML vs JS assets', async () => {
        const htmlRes = await request(app).get('/index.html');
        expect(htmlRes.status).toBe(200);
        expect(String(htmlRes.headers['cache-control'] || '')).toContain('no-cache');

        const jsRes = await request(app).get('/js/auth.js');
        expect(jsRes.status).toBe(200);
        expect(String(jsRes.headers['cache-control'] || '')).toContain('must-revalidate');
    });
});
