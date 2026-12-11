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
                isFlashProfile: false,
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

    test('enforces Flash Profile KYC gate: hides incomplete Flash cars from customers, blocks dispatch, and unlocks after partner completes KYC', async () => {
        const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        const flashPhone = `018${String(Date.now()).slice(-8)}`;
        const flashPass = 'FlashPass123!';
        const flashRes = await request(app)
            .post('/api/inventory/admin/partner-profile')
            .set('Cookie', adminCookie)
            .send({
                mode: 'owner_driver',
                isFlashProfile: true,
                name: 'Flash Driver One',
                phone: flashPhone,
                password: flashPass,
                zones: 'Dhaka',
                vehicle: {
                    name: 'Toyota Premio Flash',
                    categoryId: 'sedan_standard',
                    registration: 'Dhaka Metro-Ga 99-1122',
                    seats: 4,
                    baseRate: 2000
                }
            });
        expect(flashRes.status).toBe(201);
        expect(flashRes.body.isFlashProfile).toBe(true);
        expect(flashRes.body.kycCompleted).toBe(false);
        const fUserId = flashRes.body.user.id;
        const fDrvId = flashRes.body.driver.id;
        const fVehId = flashRes.body.vehicle.id;

        const now = new Date().toISOString();
        const bkId = `bk-flash-gate-${Date.now()}`;
        await db.execute(
            `INSERT INTO bookings (id, service, customerName, customerPhone, vehicle, pickupLocation, dropoffLocation, dateTime, price, status, createdAt)
             VALUES (?, 'Hourly', 'Gate Customer', '01799001122', 'Sedan (Standard)', 'Gulshan 2', 'Banani', '2026-12-22 10:00', '৳2000', 'Pending', ?)`,
            [bkId, now]
        );

        try {
            // 1. Public/customer inventory must NOT expose incomplete Flash vehicle
            const pubInv = await request(app).get('/api/inventory');
            expect(pubInv.status).toBe(200);
            expect((pubInv.body.data || []).some(v => v.id === fVehId)).toBe(false);

            // 2. Dispatch assignment must FAIL while Flash KYC is incomplete
            const badAssign = await request(app)
                .patch(`/api/bookings/${bkId}/assign`)
                .set('Cookie', adminCookie)
                .send({ vehicleId: fVehId, driverId: fDrvId });
            expect(badAssign.status).toBe(400);
            expect(badAssign.body.error).toMatch(/Flash Profile is incomplete/i);

            // 3. Partner logs in, checks status, and completes full KYC & BRTA docs
            const pLogin = await request(app).post('/api/login').send({ username: flashPhone, password: flashPass });
            expect(pLogin.status).toBe(200);
            const pCookie = pLogin.headers['set-cookie'];

            const statusBefore = await request(app).get('/api/fleet-registry/my-profile-status').set('Cookie', pCookie);
            expect(statusBefore.status).toBe(200);
            expect(statusBefore.body.kycCompleted).toBe(false);

            const completeRes = await request(app)
                .post('/api/fleet-registry/complete-flash-profile')
                .set('Cookie', pCookie)
                .send({
                    emergencyPhone: '01911223344',
                    nidNumber: '19922694580099',
                    nidFront: TINY_PNG,
                    nidBack: TINY_PNG,
                    photo: TINY_PNG,
                    permanentAddress: 'Mirpur 10, Dhaka',
                    presentAddress: 'Gulshan 1, Dhaka',
                    licenseNumber: 'DL-DH-889900',
                    licenseExpiry: '2029-12-31',
                    licensePhoto: TINY_PNG,
                    payoutMethod: 'bKash',
                    payoutAccount: flashPhone,
                    vehicleId: fVehId,
                    vehicleCategoryId: 'sedan_standard',
                    vehicleName: 'Toyota Premio Flash',
                    vehicleRegistration: 'Dhaka Metro-Ga 99-1122',
                    registrationPaper: TINY_PNG,
                    fitnessCert: TINY_PNG,
                    taxToken: TINY_PNG
                });
            expect(completeRes.status).toBe(200);
            expect(completeRes.body.kycCompleted).toBe(true);

            // 4. Vehicle is now visible in public inventory & eligible for customer dispatch
            const pubInvAfter = await request(app).get('/api/inventory');
            expect((pubInvAfter.body.data || []).some(v => v.id === fVehId)).toBe(true);

            const goodAssign = await request(app)
                .patch(`/api/bookings/${bkId}/assign`)
                .set('Cookie', adminCookie)
                .send({ vehicleId: fVehId, driverId: fDrvId });
            expect(goodAssign.status).toBe(200);
        } finally {
            await db.execute('DELETE FROM booking_assignments WHERE bookingId = ?', [bkId]).catch(() => {});
            await db.execute('DELETE FROM bookings WHERE id = ?', [bkId]).catch(() => {});
            await db.execute('DELETE FROM inventory WHERE id = ?', [fVehId]).catch(() => {});
            await db.execute('DELETE FROM drivers WHERE id = ?', [fDrvId]).catch(() => {});
            await db.execute('DELETE FROM users WHERE id = ?', [fUserId]).catch(() => {});
        }
    });

    test('admin can 1-click verify/unlock a Flash Profile via /api/inventory/admin/verify-flash', async () => {

        const phone = `019${String(Date.now()).slice(-8)}`;
        const flashRes = await request(app)
            .post('/api/inventory/admin/partner-profile')
            .set('Cookie', adminCookie)
            .send({
                mode: 'owner_driver',
                isFlashProfile: true,
                name: 'Admin Unlock Target',
                phone,
                vehicle: { name: 'Prado Admin Unlock', categoryId: 'luxury_prado' }
            });
        expect(flashRes.status).toBe(201);
        const { user, driver, vehicle } = flashRes.body;

        try {
            const verifyRes = await request(app)
                .post('/api/inventory/admin/verify-flash')
                .set('Cookie', adminCookie)
                .send({ vehicleId: vehicle.id, kycCompleted: true });
            expect(verifyRes.status).toBe(200);
            expect(verifyRes.body.kycCompleted).toBe(true);

            const pubInv = await request(app).get('/api/inventory');
            expect((pubInv.body.data || []).some(v => v.id === vehicle.id)).toBe(true);
        } finally {
            await db.execute('DELETE FROM notifications WHERE targetUserId = ?', [user.id]).catch(() => {});
            await db.execute('DELETE FROM inventory WHERE id = ?', [vehicle.id]).catch(() => {});
            await db.execute('DELETE FROM drivers WHERE id = ?', [driver.id]).catch(() => {});
            await db.execute('DELETE FROM users WHERE id = ?', [user.id]).catch(() => {});
        }
    });

    test('admin official Case 2 onboarding creates Separate Owner + Driver + Car with official KYC & vehicle documents', async () => {
        const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        const ts = String(Date.now()).slice(-7);
        const res = await request(app)
            .post('/api/inventory/admin/partner-profile')
            .set('Cookie', adminCookie)
            .send({
                registrationCase: 'case_2',
                serviceDomain: 'car',
                isFlashProfile: false,
                name: 'Case2 Chauffeur',
                phone: `0171${ts}`,
                nidNumber: '1991234567890',
                emergencyName: 'Karim Bhai',
                emergencyPhone: '01811223344',
                permanentAddress: 'Comilla Sadar',
                presentAddress: 'Banani, Dhaka',
                licenseNumber: 'DK-CASE2-99',
                licenseType: 'Professional (PSV / Light)',
                licenseExpiry: '2029-12-31',
                owner: {
                    name: 'Case2 Car Owner',
                    phone: `0191${ts}`,
                    nidNumber: '1980123456789'
                },
                documents: {
                    photo: TINY_PNG,
                    nidFront: TINY_PNG,
                    nidBack: TINY_PNG,
                    licensePhoto: TINY_PNG,
                    ownerPhoto: TINY_PNG,
                    ownerNidFront: TINY_PNG
                },
                vehicle: {
                    name: 'Toyota Premio Case2',
                    categoryId: 'sedan_standard',
                    registration: 'Dhaka Metro-Ga 55-9900',
                    year: '2022',
                    color: 'Pearl White',
                    photos: [TINY_PNG],
                    documents: {
                        blueBook: { photo: TINY_PNG, status: 'verified' },
                        fitness: { photo: TINY_PNG, status: 'verified' },
                        taxToken: { photo: TINY_PNG, status: 'verified' }
                    }
                }
            });
        expect(res.status).toBe(201);
        expect(res.body.registrationCase).toBe('case_2');
        expect(res.body.owner).toBeTruthy();
        expect(res.body.driver).toBeTruthy();
        expect(res.body.vehicle).toBeTruthy();

        const drvRow = await db.queryOne('SELECT registrationCase, nidFront, licensePhoto, emergencyContact FROM drivers WHERE id = ?', [res.body.driver.id]);
        const vehRow = await db.queryOne('SELECT registrationCase, documentsJson, photosJson, ownerId, primaryDriverId FROM inventory WHERE id = ?', [res.body.vehicle.id]);

        try {
            expect(drvRow.registrationCase).toBe('case_2');
            expect(drvRow.nidFront).toBe(TINY_PNG);
            expect(drvRow.licensePhoto).toBe(TINY_PNG);
            expect(drvRow.emergencyContact).toBe('Karim Bhai');
            expect(vehRow.registrationCase).toBe('case_2');
            expect(vehRow.ownerId).toBe(res.body.owner.id);
            expect(vehRow.primaryDriverId).toBe(res.body.driver.id);
            expect(JSON.parse(vehRow.documentsJson).blueBook.photo).toBe(TINY_PNG);
        } finally {
            await db.execute('DELETE FROM inventory WHERE id = ?', [res.body.vehicle.id]).catch(() => {});
            await db.execute('DELETE FROM drivers WHERE id = ?', [res.body.driver.id]).catch(() => {});
            await db.execute('DELETE FROM users WHERE phone IN (?, ?)', [`0171${ts}`, `0191${ts}`]).catch(() => {});
        }
    });
});
