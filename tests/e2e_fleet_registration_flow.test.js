const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const db = require('../src/config/db');
const env = require('../src/config/env');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('End-to-End Connected Fleet, Registration, Category & Dispatch Flow', () => {
    let adminAuth;

    beforeAll(async () => {
        const admin = await db.queryOne("SELECT id, email, role, tokenVersion FROM users WHERE role = 'admin' LIMIT 1");
        expect(admin).toBeTruthy();
        const token = jwt.sign({ userId: admin.id, email: admin.email, role: 'admin', tokenVersion: admin.tokenVersion || 0 }, env.JWT_SECRET, { expiresIn: '1h' });
        adminAuth = `Bearer ${token}`;
    });

    test('Full Real-User Journey: Self-Registration -> Admin Approval & Category Sync -> Flash KYC Gate -> PUT Override -> Dispatch -> Clean DB', async () => {
        const ts = String(Date.now()).slice(-7);
        const selfPhone = `0172${ts}`;
        const flashPhone = `0182${ts}`;
        const bkId = `bk-e2e-${ts}`;
        let selfOwnerId = null;
        let selfDrvId = null;
        let selfVehId = null;
        let flashUserId = null;
        let flashDrvId = null;
        let flashVehId = null;

        try {
            // 1. Seed Categories first & capture baseline sedan_premium vehicleCount
            const catsBeforeRes = await request(app).get('/api/inventory/categories');
            expect(catsBeforeRes.status).toBe(200);
            const premBefore = (catsBeforeRes.body.categories || []).find(c => c.id === 'sedan_premium');
            expect(premBefore).toBeTruthy();
            const baselinePremCount = Number(premBefore.vehicleCount || 0);

            // 2. Real Driver/Owner Self-Registration (Case 1) with official documents
            const regRes = await request(app)
                .post('/api/fleet-registry/register')
                .send({
                    registrationCase: 'case_1',
                    serviceDomain: 'car',
                    password: 'DriverPass123!',
                    owner: {
                        name: 'E2E Self Driver',
                        phone: selfPhone,
                        nidNumber: '1991234567899',
                        permanentAddress: 'Gazipur',
                        presentAddress: 'Uttara, Dhaka',
                        licenseNumber: `DK-E2E-${ts}`,
                        licenseExpiry: '2029-12-31',
                        photo: TINY_PNG,
                        nidFront: TINY_PNG,
                        nidBack: TINY_PNG,
                        licensePhoto: TINY_PNG
                    },
                    vehicle: {
                        name: `Toyota Allion E2E ${ts}`,
                        category: 'sedan_standard',
                        registration: `Dhaka Metro-Ga ${ts.slice(0, 2)}-${ts.slice(2, 6)}`,
                        year: '2021',
                        color: 'Silver',
                        seats: 4,
                        baseRate: 2000,
                        photos: [TINY_PNG],
                        documents: {
                            blueBook: { photo: TINY_PNG },
                            fitness: { photo: TINY_PNG }
                        }
                    }
                });
            expect(regRes.status).toBe(201);
            selfOwnerId = regRes.body.owner?.id || regRes.body.user?.id;
            selfDrvId = regRes.body.drivers?.[0]?.id;
            selfVehId = regRes.body.vehicles?.[0]?.id;
            expect(selfVehId).toBeTruthy();

            // Verify categoryId was auto-resolved even on self-registration
            const selfVehDb = await db.queryOne('SELECT categoryId, approvalStatus FROM inventory WHERE id = ?', [selfVehId]);
            expect(selfVehDb.categoryId).toBe('sedan_standard');

            // Customer must NOT see unapproved self-registered car
            const custBeforeApprove = await request(app).get('/api/inventory');
            expect((custBeforeApprove.body.data || []).some(v => v.id === selfVehId)).toBe(false);

            // 3. Admin approves vehicle & assigns to sedan_premium -> updates categoryId, kycCompleted, vehicleCount & customer visibility
            const approveRes = await request(app)
                .patch(`/api/fleet-registry/vehicles/${selfVehId}/approve`)
                .set('Authorization', adminAuth)
                .send({ approvalStatus: 'approved', category: 'sedan_premium', baseRate: 2800 });
            expect(approveRes.status).toBe(200);

            const catsAfterApprove = await request(app).get('/api/inventory/categories');
            const premAfter = (catsAfterApprove.body.categories || []).find(c => c.id === 'sedan_premium');
            expect(Number(premAfter.vehicleCount)).toBe(baselinePremCount + 1);

            const custAfterApprove = await request(app).get('/api/inventory');
            expect((custAfterApprove.body.data || []).some(v => v.id === selfVehId && v.categoryId === 'sedan_premium')).toBe(true);

            // 4. Admin creates Flash Partner + Car -> hidden from customers & blocked from dispatch until unlocked
            const flashRes = await request(app)
                .post('/api/inventory/admin/partner-profile')
                .set('Authorization', adminAuth)
                .send({
                    registrationCase: 'case_1',
                    isFlashProfile: true,
                    name: 'E2E Flash Driver',
                    phone: flashPhone,
                    vehicle: { name: `Prado Flash E2E ${ts}`, categoryId: 'luxury_prado' }
                });
            expect(flashRes.status).toBe(201);
            flashUserId = flashRes.body.user.id;
            flashDrvId = flashRes.body.driver.id;
            flashVehId = flashRes.body.vehicle.id;

            const custDuringFlash = await request(app).get('/api/inventory');
            expect((custDuringFlash.body.data || []).some(v => v.id === flashVehId)).toBe(false);

            await db.execute(
                `INSERT INTO bookings (id, service, customerName, customerPhone, vehicle, pickupLocation, dropoffLocation, dateTime, price, status, createdAt)
                 VALUES (?, 'Airport', 'E2E Customer', '01700001122', 'Luxury (Prado/Camry)', 'Gulshan 2', 'DAC Airport', '2026-12-25 10:00', '৳4200', 'Pending', ?)`,
                [bkId, new Date().toISOString()]
            );

            const blockedAssign = await request(app)
                .patch(`/api/bookings/${bkId}/assign`)
                .set('Authorization', adminAuth)
                .send({ vehicleId: flashVehId, driverId: flashDrvId });
            expect(blockedAssign.status).toBe(400);

            // 5. Admin overrides KYC via PUT /api/inventory/:id (verifying inventoryRepo.update persists kycCompleted & isFlashProfile!)
            const putOverride = await request(app)
                .put(`/api/inventory/${flashVehId}`)
                .set('Authorization', adminAuth)
                .send({ kycCompleted: true, isFlashProfile: false });
            expect(putOverride.status).toBe(200);

            const custAfterOverride = await request(app).get('/api/inventory');
            expect((custAfterOverride.body.data || []).some(v => v.id === flashVehId)).toBe(true);

            // Unlock driver too and dispatch booking -> 200
            await request(app)
                .post('/api/inventory/admin/verify-flash')
                .set('Authorization', adminAuth)
                .send({ driverId: flashDrvId, vehicleId: flashVehId, kycCompleted: true });

            const goodAssign = await request(app)
                .patch(`/api/bookings/${bkId}/assign`)
                .set('Authorization', adminAuth)
                .send({ vehicleId: flashVehId, driverId: flashDrvId });
            expect(goodAssign.status).toBe(200);
        } finally {
            await db.execute('DELETE FROM booking_assignments WHERE bookingId = ?', [bkId]).catch(() => {});
            await db.execute('DELETE FROM bookings WHERE id = ?', [bkId]).catch(() => {});
            if (selfVehId) await db.execute('DELETE FROM inventory WHERE id = ?', [selfVehId]).catch(() => {});
            if (selfDrvId) await db.execute('DELETE FROM drivers WHERE id = ?', [selfDrvId]).catch(() => {});
            if (selfOwnerId) {
                await db.execute('DELETE FROM notifications WHERE userId = ? OR targetUserId = ?', [selfOwnerId, selfOwnerId]).catch(() => {});
                await db.execute('DELETE FROM users WHERE id = ?', [selfOwnerId]).catch(() => {});
            }
            if (flashVehId) await db.execute('DELETE FROM inventory WHERE id = ?', [flashVehId]).catch(() => {});
            if (flashDrvId) await db.execute('DELETE FROM drivers WHERE id = ?', [flashDrvId]).catch(() => {});
            if (flashUserId) {
                await db.execute('DELETE FROM notifications WHERE userId = ? OR targetUserId = ?', [flashUserId, flashUserId]).catch(() => {});
                await db.execute('DELETE FROM users WHERE id = ?', [flashUserId]).catch(() => {});
            }
        }
    });
});
