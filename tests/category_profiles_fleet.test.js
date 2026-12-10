const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');

describe('Category-First Fleet Inventory, Category Profiles & Admin Partner Creation', () => {
    let adminCookie = [];
    let customerCookie = [];

    const testTag = String(Date.now()).slice(-6);
    const testCatId = `exec_mpv_test_${testTag}`;
    const testCatName = `Executive MPV ${testTag}`;
    let createdCarId = null;
    let createdUserId = null;
    let createdDriverId = null;

    beforeAll(async () => {
        const adm = await request(app).post('/api/login').send({ username: 'admin', password: 'admin123' });
        expect(adm.status).toBe(200);
        adminCookie = adm.headers['set-cookie'];

        const cust = await request(app).post('/api/login').send({ username: 'customer', password: 'customer123' });
        expect(cust.status).toBe(200);
        customerCookie = cust.headers['set-cookie'];

        await db.execute("DELETE FROM vehicle_categories WHERE id LIKE 'exec_mpv_test%'").catch(() => {});
    });

    afterAll(async () => {
        if (createdCarId) await db.execute('DELETE FROM inventory WHERE id = ?', [createdCarId]).catch(() => {});
        if (createdDriverId) await db.execute('DELETE FROM drivers WHERE id = ?', [createdDriverId]).catch(() => {});
        if (createdUserId) await db.execute('DELETE FROM users WHERE id = ?', [createdUserId]).catch(() => {});
        await db.execute("DELETE FROM vehicle_categories WHERE id LIKE 'exec_mpv_test%'").catch(() => {});
    });

    test('syncs Pricing Engine categories automatically and exposes them via /api/inventory/categories & ?withCategories=1', async () => {
        const res = await request(app).get('/api/inventory/categories');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        const ids = (res.body.categories || []).map(c => c.id);
        expect(ids).toEqual(expect.arrayContaining(['sedan_economy', 'sedan_standard', 'sedan_premium', 'noah', 'hiace', 'luxury_prado']));

        const withCats = await request(app).get('/api/inventory?withCategories=1');
        expect(withCats.status).toBe(200);
        expect(Array.isArray(withCats.body.data)).toBe(true);
        expect(Array.isArray(withCats.body.categories)).toBe(true);
        expect(withCats.body.categories.length).toBeGreaterThanOrEqual(6);
    });

    test('blocks non-admin callers from creating categories or partner profiles', async () => {
        const r1 = await request(app)
            .post('/api/inventory/categories')
            .set('Cookie', customerCookie)
            .send({ name: 'Unauthorized Cat', baseRate: 2500 });
        expect(r1.status).toBe(403);

        const r2 = await request(app)
            .post('/api/inventory/admin/partner-profile')
            .set('Cookie', customerCookie)
            .send({ mode: 'driver', name: 'Bad', phone: '01700001122' });
        expect(r2.status).toBe(403);
    });

    test('allows Admin to create Category Profile, create Driver/Owner profile, and link a new Car inside that Category', async () => {
        // 1. Create Category Profile
        const catRes = await request(app)
            .post('/api/inventory/categories')
            .set('Cookie', adminCookie)
            .send({
                id: testCatId,
                name: testCatName,
                domain: 'car',
                seats: 7,
                bags: 5,
                baseRate: 3400,
                perKmRate: 45,
                description: 'Spacious luxury MPV category',
                showInPublic: true,
                isActive: true,
                syncPricing: false
            });
        expect(catRes.status).toBe(201);
        expect(catRes.body.category.id).toBe(testCatId);

        // 2. Quick-create Verified Driver / Owner Profile
        const uniquePhone = `017${String(Date.now()).slice(-8)}`;
        const partnerRes = await request(app)
            .post('/api/inventory/admin/partner-profile')
            .set('Cookie', adminCookie)
            .send({
                mode: 'owner_driver',
                name: 'Test Fleet Chauffeur',
                phone: uniquePhone,
                licenseNumber: 'DL-TEST-9911',
                zones: 'Dhaka',
                status: 'approved'
            });
        expect(partnerRes.status).toBe(201);
        expect(partnerRes.body.user.role).toBe('owner');
        expect(partnerRes.body.driver.id).toBeTruthy();
        createdUserId = partnerRes.body.user.id;
        createdDriverId = partnerRes.body.driver.id;

        // 3. Create Car linked to Category Profile & Driver/Owner
        const carRes = await request(app)
            .post('/api/inventory')
            .set('Cookie', adminCookie)
            .send({
                name: 'Toyota Alphard Executive',
                category: testCatName,
                categoryId: testCatId,
                baseRate: 3400,
                seats: 7,
                bags: 5,
                registration: 'Dhaka Metro-Gha 19-8800',
                ownerId: createdUserId,
                primaryDriverId: createdDriverId,
                approvalStatus: 'approved',
                isActive: true
            });
        expect(carRes.status).toBe(201);
        createdCarId = carRes.body.car.id;
        expect(carRes.body.car.categoryId).toBe(testCatId);

        // 4. Category listing reflects incremented vehicleCount = 1
        const catsAfter = await request(app).get('/api/inventory/categories');
        const createdCat = (catsAfter.body.categories || []).find(c => c.id === testCatId);
        expect(createdCat).toBeTruthy();
        expect(createdCat.vehicleCount).toBe(1);
    });
});
