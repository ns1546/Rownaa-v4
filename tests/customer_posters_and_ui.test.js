const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../src/app');

const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Customer Panel Promotional Posters CRUD & Garibook UI Structure', () => {
    let adminCookie;
    let customerCookie;
    let createdPosterId;
    let createdImagePath;

    beforeAll(async () => {
        const adminRes = await request(app)
            .post('/api/auth/login')
            .send({ username: 'admin', password: 'admin123' });
        expect(adminRes.status).toBe(200);
        adminCookie = adminRes.headers['set-cookie'];

        const custRes = await request(app)
            .post('/api/auth/login')
            .send({ username: 'customer', password: 'customer123' });
        expect(custRes.status).toBe(200);
        customerCookie = custRes.headers['set-cookie'];
    });

    it('1. GET /api/settings/posters returns active default posters', async () => {
        const res = await request(app).get('/api/settings/posters');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.posters)).toBe(true);
        expect(res.body.posters.length).toBeGreaterThanOrEqual(1);
    });

    it('2. Blocks unauthenticated and customer-role callers from creating/editing/deleting posters', async () => {
        const unauth = await request(app)
            .post('/api/settings/posters')
            .send({ title: 'Hack', imageUrl: '/assets/real/padma-bridge.jpg', actionValue: 'intercity' });
        expect(unauth.status).toBe(401);

        const asCust = await request(app)
            .post('/api/settings/posters')
            .set('Cookie', customerCookie)
            .send({ title: 'Cust Hack', imageUrl: '/assets/real/padma-bridge.jpg', actionValue: 'intercity' });
        expect(asCust.status).toBe(403);
    });

    it('3. Rejects SVG poster uploads and javascript: URLs via Zod security guard', async () => {
        const svgRes = await request(app)
            .post('/api/settings/posters')
            .set('Cookie', adminCookie)
            .send({
                title: 'SVG Poster',
                imageDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
                actionType: 'service',
                actionValue: 'intercity'
            });
        expect(svgRes.status).toBe(400);

        const xssRes = await request(app)
            .post('/api/settings/posters')
            .set('Cookie', adminCookie)
            .send({
                title: 'XSS Link',
                imageUrl: '/assets/real/padma-bridge.jpg',
                actionType: 'url',
                actionValue: 'javascript:alert(1)'
            });
        expect(xssRes.status).toBe(400);
    });

    it('4. Admin can create, update, toggle hide/show, and delete a customer poster', async () => {
        // Create
        const createRes = await request(app)
            .post('/api/settings/posters')
            .set('Cookie', adminCookie)
            .send({
                title: 'Intercity ৳500 Cashback',
                subtitle: 'Valid on Dhaka to Sylhet trips',
                badge: 'CASHBACK',
                imageDataUrl: TINY_PNG_DATA_URL,
                actionType: 'service',
                actionValue: 'intercity',
                sortOrder: 0,
                isActive: true
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.success).toBe(true);
        createdPosterId = createRes.body.poster.id;
        createdImagePath = createRes.body.poster.imageUrl;
        expect(createdImagePath).toMatch(/^\/assets\/posters\/poster-/);

        const absFile = path.resolve(__dirname, '..', createdImagePath.replace(/^\//, ''));
        expect(fs.existsSync(absFile)).toBe(true);

        // Update & Hide
        const updateRes = await request(app)
            .put(`/api/settings/posters/${encodeURIComponent(createdPosterId)}`)
            .set('Cookie', adminCookie)
            .send({
                title: 'Updated Intercity Offer',
                badge: 'VIP',
                actionType: 'tab',
                actionValue: 'fleet',
                isActive: false
            });
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.poster.title).toBe('Updated Intercity Offer');
        expect(updateRes.body.poster.isActive).toBe(false);

        // Hidden poster omitted from public feed, present in admin includeInactive=1 feed
        const pubRes = await request(app).get('/api/settings/posters');
        expect(pubRes.body.posters.some(p => p.id === createdPosterId)).toBe(false);

        const admRes = await request(app)
            .get('/api/settings/posters?includeInactive=1')
            .set('Cookie', adminCookie);
        expect(admRes.body.posters.some(p => p.id === createdPosterId)).toBe(true);

        // Delete
        const delRes = await request(app)
            .delete(`/api/settings/posters/${encodeURIComponent(createdPosterId)}`)
            .set('Cookie', adminCookie);
        expect(delRes.status).toBe(200);
        expect(delRes.body.deletedPosterId).toBe(createdPosterId);
        expect(fs.existsSync(absFile)).toBe(false);
    });

    it('5. Customer Panel & Admin Panel HTML contain Garibook aligned services grid, bottom poster carousel, and Admin CRUD modal', () => {
        const custHtml = fs.readFileSync(path.resolve(__dirname, '..', 'customer-panel.html'), 'utf8');
        expect(custHtml).toContain('gb-services-grid-mobile');
        expect(custHtml).toContain('gb-services-grid-desktop');
        expect(custHtml).toContain('gb-places-row');
        expect(custHtml).toContain('cust-bottom-posters-section');
        expect(custHtml).toContain('gb-poster-track');
        expect(custHtml).toContain('js/customer-home-ui.js');

        const adminHtml = fs.readFileSync(path.resolve(__dirname, '..', 'admin-panel.html'), 'utf8');
        expect(adminHtml).toContain('admin-customer-posters-grid');
        expect(adminHtml).toContain('modal-poster-editor');
        expect(adminHtml).toContain('js/admin-posters.js');
    });
});
