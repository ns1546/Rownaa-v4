const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const db = require('../src/config/db');
const platformService = require('../src/modules/platform/platform.service');

describe('Dashboard Dispatch SLA, Unified Trash/Undo, 5-Gate Factory Reset & Security Hardening', () => {
    let adminCookie = [];
    let customerCookie = [];
    let subStaffCookie = [];

    const now = new Date().toISOString();
    const ids = {
        victimCustomerId: 'usr-sec-victim-1',
        attackerCustomerId: 'usr-sec-attacker-1',
        victimBookingId: 'bk-sec-victim-1',
        trashBookingId: 'bk-trash-test-1',
        trashDriverId: 'drv-trash-test-1',
        trashVoucherId: 'vch-trash-test-1',
        trashUserId: 'usr-trash-test-1',
        subStaffUserId: 'usr-sec-staff-1',
        subStaffId: 'stf-sec-staff-1',
        xssEmailId: 'eml-sec-xss-1'
    };

    beforeAll(async () => {
        const adminRes = await request(app).post('/api/login').send({ username: 'admin', password: 'admin123' });
        expect(adminRes.status).toBe(200);
        adminCookie = adminRes.headers['set-cookie'];

        const custRes = await request(app).post('/api/login').send({ username: 'customer', password: 'customer123' });
        expect(custRes.status).toBe(200);
        customerCookie = custRes.headers['set-cookie'];

        const hash = await bcrypt.hash('TestPass123!', 10);

        // Victim customer & their booking (for F-01 Phone-Claim IDOR check)
        await db.execute(
            `INSERT OR REPLACE INTO users (id, name, username, email, emailVerified, password, role, status, phone, createdAt)
             VALUES (?, ?, ?, ?, 1, ?, 'customer', 'approved', ?, ?)`,
            [ids.victimCustomerId, 'Victim User', 'victim_sec', 'victim_sec@example.com', hash, '01711112222', now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO users (id, name, username, email, emailVerified, password, role, status, phone, createdAt)
             VALUES (?, ?, ?, ?, 1, ?, 'customer', 'approved', ?, ?)`,
            [ids.attackerCustomerId, 'Attacker User', 'attacker_sec', 'attacker_sec@example.com', hash, '01733334444', now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO bookings (id, service, customerName, customerId, customerPhone, vehicle, pickupLocation, dropoffLocation, dateTime, price, status, createdAt)
             VALUES (?, 'Airport Rental', 'Victim User', ?, '01711112222', 'Toyota Axio', 'Gulshan 2', 'DAC Airport', '2026-12-20 10:00', '৳2500', 'Pending', ?)`,
            [ids.victimBookingId, ids.victimCustomerId, now]
        );

        // Subordinate admin staff (Ops Manager) for F-03 privilege escalation checks
        await db.execute(
            `INSERT OR REPLACE INTO users (id, name, username, email, emailVerified, password, role, status, phone, createdAt)
             VALUES (?, ?, ?, ?, 1, ?, 'admin', 'approved', ?, ?)`,
            [ids.subStaffUserId, 'Ops Staff', 'ops_staff_sec', 'ops_staff_sec@example.com', hash, '01755556666', now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO staff_members (id, userId, name, email, role, permissions, hub, status, createdAt)
             VALUES (?, ?, 'Ops Staff', 'ops_staff_sec@example.com', 'Ops Manager', '["bookings"]', 'Dhaka', 'Active', ?)`,
            [ids.subStaffId, ids.subStaffUserId, now]
        );
        const subLogin = await request(app).post('/api/login').send({ username: 'ops_staff_sec', password: 'TestPass123!' });
        expect(subLogin.status).toBe(200);
        subStaffCookie = subLogin.headers['set-cookie'];

        // Seed Trash test entities
        await db.execute(
            `INSERT OR REPLACE INTO bookings (id, service, customerName, customerId, customerPhone, vehicle, pickupLocation, dropoffLocation, dateTime, price, status, createdAt)
             VALUES (?, 'Hourly', 'Trash Tester', ?, '01788889999', 'Honda Grace', 'Banani', 'Dhanmondi', '2026-12-21 12:00', '৳1800', 'Pending', ?)`,
            [ids.trashBookingId, ids.victimCustomerId, now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO drivers (id, name, phone, licenseNumber, status, approvalStatus, createdAt)
             VALUES (?, 'Trash Driver', '01777770000', 'DL-TRASH-1', 'available', 'approved', ?)`,
            [ids.trashDriverId, now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO vouchers (id, code, title, discountType, discountValue, isActive, isPublicInHub, createdAt, updatedAt)
             VALUES (?, 'TRASH50', 'Trash Promo', 'flat', 50, 1, 1, ?, ?)`,
            [ids.trashVoucherId, now, now]
        );
        await db.execute(
            `INSERT OR REPLACE INTO users (id, name, username, email, emailVerified, password, role, status, phone, createdAt)
             VALUES (?, 'Trash Account', 'trash_user_1', 'trash_user_1@example.com', 1, ?, 'customer', 'approved', '01766667777', ?)`,
            [ids.trashUserId, hash, now]
        );

        // Seed XSS email log for F-06 check
        await db.execute(
            `INSERT OR REPLACE INTO email_logs (id, recipient, subject, purpose, status, htmlPreview, createdAt)
             VALUES (?, 'x@example.com', 'Test Email', 'campaign', 'Delivered', ?, ?)`,
            [ids.xssEmailId, '<p>Hello</p><script>alert(1)</script><svg onload="alert(2)"></svg><a href="javascript:alert(3)">click</a>', now]
        );
    });

    afterAll(async () => {
        await db.execute('DELETE FROM bookings WHERE id IN (?, ?)', [ids.victimBookingId, ids.trashBookingId]).catch(() => {});
        await db.execute('DELETE FROM drivers WHERE id = ?', [ids.trashDriverId]).catch(() => {});
        await db.execute('DELETE FROM vouchers WHERE id = ?', [ids.trashVoucherId]).catch(() => {});
        await db.execute('DELETE FROM staff_members WHERE id = ?', [ids.subStaffId]).catch(() => {});
        await db.execute('DELETE FROM users WHERE id IN (?, ?, ?, ?)', [ids.victimCustomerId, ids.attackerCustomerId, ids.trashUserId, ids.subStaffUserId]).catch(() => {});
        await db.execute('DELETE FROM email_logs WHERE id = ?', [ids.xssEmailId]).catch(() => {});
    });

    describe('1. Dispatch Performance SLA Endpoint', () => {
        test('rejects unauthenticated and non-admin callers cleanly', async () => {
            const r1 = await request(app).get('/api/dispatch/metrics');
            expect(r1.status).toBe(401);

            const r2 = await request(app).get('/api/dispatch/metrics').set('Cookie', customerCookie);
            expect(r2.status).toBe(403);
        });

        test('returns live SLA score, counts, breakdown, and dispatch queue for admin', async () => {
            const res = await request(app).get('/api/dispatch/metrics').set('Cookie', adminCookie);
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(typeof res.body.slaScore).toBe('number');
            expect(res.body.slaScore).toBeGreaterThanOrEqual(0);
            expect(res.body.slaScore).toBeLessThanOrEqual(100);
            expect(res.body.counts).toHaveProperty('activeBookings');
            expect(res.body.counts).toHaveProperty('unassignedBookings');
            expect(res.body.counts).toHaveProperty('availableDrivers');
            expect(Array.isArray(res.body.dispatchQueue)).toBe(true);
            expect(Array.isArray(res.body.freeDriversList)).toBe(true);
        });
    });

    describe('2. Security Hardening Regressions (F-01, F-03, F-06, F-10)', () => {
        test('F-10: GET /api/telemetry is restricted to admin only', async () => {
            const unauth = await request(app).get('/api/telemetry');
            expect(unauth.status).toBe(401);

            const cust = await request(app).get('/api/telemetry').set('Cookie', customerCookie);
            expect(cust.status).toBe(403);

            const adm = await request(app).get('/api/telemetry').set('Cookie', adminCookie);
            expect(adm.status).toBe(200);
        });

        test('F-01: Attacker cannot claim victim customer booking by setting victim phone on profile', async () => {
            const attLogin = await request(app).post('/api/login').send({ username: 'attacker_sec', password: 'TestPass123!' });
            expect(attLogin.status).toBe(200);
            const attCookie = attLogin.headers['set-cookie'];

            // Attempt to change attacker phone to victim's already-registered phone -> 409 Conflict
            const dupRes = await request(app)
                .put('/api/users/profile')
                .set('Cookie', attCookie)
                .send({ phone: '01711112222' });
            expect(dupRes.status).toBe(409);

            // Even direct GET of victim's booking is forbidden
            const getBk = await request(app)
                .get(`/api/bookings/${ids.victimBookingId}`)
                .set('Cookie', attCookie);
            expect([403, 404]).toContain(getBk.status);
        });

        test('F-03: Subordinate staff cannot wipe DB, access factory-reset, or create Super Admin', async () => {
            const createSuper = await request(app)
                .post('/api/users/staff')
                .set('Cookie', subStaffCookie)
                .send({ name: 'Fake Super', email: 'fakesuper@example.com', role: 'Super Admin' });
            expect([400, 403]).toContain(createSuper.status);

            const admCreateSuper = await request(app)
                .post('/api/users/staff')
                .set('Cookie', adminCookie)
                .send({ name: 'Fake Super', email: 'fakesuper@example.com', role: 'Super Admin' });
            expect(admCreateSuper.status).toBe(400);

            const subChallenge = await request(app)
                .post('/api/settings/db/factory-reset/challenge')
                .set('Cookie', subStaffCookie)
                .send({ scope: 'operational', currentPassword: 'TestPass123!' });
            expect(subChallenge.status).toBe(403);
        });

        test('F-06: /api/email/view/:id sets sandbox CSP and strips XSS payloads', async () => {
            const res = await request(app)
                .get('/api/email/view/welcome?name=' + encodeURIComponent('<script>alert(1)</script><svg onload="alert(2)"></svg>'))
                .set('Cookie', adminCookie);
            expect(res.status).toBe(200);
            expect(String(res.headers['content-security-policy'] || '')).toContain('sandbox');
            expect(res.text).not.toMatch(/<script/i);
            expect(res.text).not.toMatch(/<svg/i);
        });
    });

    describe('3. Unified Trash, Bulk Soft-Delete, Undo/Restore & Permanent Purge', () => {
        test('moves multiple items to Trash, hides them from live APIs, restores & purges cleanly', async () => {
            // Soft-delete booking, voucher, driver, user in a single multi-select batch
            const softRes = await request(app)
                .post('/api/trash/soft-delete')
                .set('Cookie', adminCookie)
                .send({
                    items: [
                        { entityType: 'booking', id: ids.trashBookingId },
                        { entityType: 'voucher', id: ids.trashVoucherId },
                        { entityType: 'driver', id: ids.trashDriverId },
                        { entityType: 'user', id: ids.trashUserId }
                    ]
                });
            expect(softRes.status).toBe(200);
            expect(softRes.body.movedCount).toBe(4);

            // Trashed user cannot log in while in Trash
            const trashedLogin = await request(app)
                .post('/api/login')
                .send({ username: 'trash_user_1', password: 'TestPass123!' });
            expect([401, 403]).toContain(trashedLogin.status);

            // Trashed voucher absent from active voucher list
            const vList = await request(app).get('/api/vouchers').set('Cookie', adminCookie);
            expect(vList.status).toBe(200);
            expect((vList.body.vouchers || []).some(v => v.id === ids.trashVoucherId)).toBe(false);

            // Trash vault lists all 4 items
            const trashRes = await request(app).get('/api/trash').set('Cookie', adminCookie);
            expect(trashRes.status).toBe(200);
            expect(trashRes.body.totalCount).toBeGreaterThanOrEqual(4);
            expect(trashRes.body.countsByType.booking).toBeGreaterThanOrEqual(1);
            expect(trashRes.body.countsByType.voucher).toBeGreaterThanOrEqual(1);

            // Restore user & voucher (Undo)
            const restoreRes = await request(app)
                .post('/api/trash/restore')
                .set('Cookie', adminCookie)
                .send({
                    items: [
                        { entityType: 'voucher', id: ids.trashVoucherId },
                        { entityType: 'user', id: ids.trashUserId }
                    ]
                });
            expect(restoreRes.status).toBe(200);
            expect(restoreRes.body.restoredCount).toBe(2);

            // Restored user can log in again & voucher is visible
            const restoredLogin = await request(app)
                .post('/api/login')
                .send({ username: 'trash_user_1', password: 'TestPass123!' });
            expect(restoredLogin.status).toBe(200);

            // Purge remaining trashed booking & driver permanently
            const purgeRes = await request(app)
                .post('/api/trash/purge')
                .set('Cookie', adminCookie)
                .send({
                    items: [
                        { entityType: 'booking', id: ids.trashBookingId },
                        { entityType: 'driver', id: ids.trashDriverId }
                    ]
                });
            expect(purgeRes.status).toBe(200);
            expect(purgeRes.body.purgedCount).toBe(2);

            // Primary Super Admin cannot be soft-deleted
            const selfGuard = await request(app)
                .post('/api/trash/soft-delete')
                .set('Cookie', adminCookie)
                .send({ items: [{ entityType: 'user', id: 'usr-admin-1' }] });
            expect([400, 403]).toContain(selfGuard.status);
        });
    });

    describe('4. Hardened 5-Gate Factory Reset Protection', () => {
        test('enforces wrong password check, cooldown delay, and exact confirmation phrase', async () => {
            const badPass = await request(app)
                .post('/api/settings/db/factory-reset/challenge')
                .set('Cookie', adminCookie)
                .send({ scope: 'operational', currentPassword: 'wrong_password' });
            expect(badPass.status).toBe(403);

            // Valid Gate 2 challenge request with 5s default cooldown
            const prevCooldown = process.env.FACTORY_RESET_COOLDOWN_MS;
            process.env.FACTORY_RESET_COOLDOWN_MS = '3000';
            const chRes = await request(app)
                .post('/api/settings/db/factory-reset/challenge')
                .set('Cookie', adminCookie)
                .send({ scope: 'operational', currentPassword: 'admin123' });
            expect(chRes.status).toBe(200);
            expect(chRes.body.challengeCode).toMatch(/^FR-[A-F0-9]{6}$/);

            // Gate 3: Immediate execution rejected due to anti-rush cooldown
            const tooFast = await request(app)
                .post('/api/settings/db/factory-reset/execute')
                .set('Cookie', adminCookie)
                .send({
                    scope: 'operational',
                    challengeId: chRes.body.challengeId,
                    challengeCode: chRes.body.challengeCode,
                    currentPassword: 'admin123',
                    confirmPhrase: 'FACTORY RESET ROWNAA',
                    confirmBackupAck: true
                });
            expect(tooFast.status).toBe(400);
            expect(tooFast.body.error).toMatch(/cooldown/i);

            // Wrong phrase also rejected (test with short cooldown)
            process.env.FACTORY_RESET_COOLDOWN_MS = '0';
            const chRes2 = await request(app)
                .post('/api/settings/db/factory-reset/challenge')
                .set('Cookie', adminCookie)
                .send({ scope: 'operational', currentPassword: 'admin123' });
            expect(chRes2.status).toBe(200);

            const wrongPhrase = await request(app)
                .post('/api/settings/db/factory-reset/execute')
                .set('Cookie', adminCookie)
                .send({
                    scope: 'operational',
                    challengeId: chRes2.body.challengeId,
                    challengeCode: chRes2.body.challengeCode,
                    currentPassword: 'admin123',
                    confirmPhrase: 'DELETE ALL DATA',
                    confirmBackupAck: true
                });
            expect(wrongPhrase.status).toBe(400);
            expect(wrongPhrase.body.error).toMatch(/FACTORY RESET ROWNAA/);

            if (prevCooldown !== undefined) process.env.FACTORY_RESET_COOLDOWN_MS = prevCooldown;
            else delete process.env.FACTORY_RESET_COOLDOWN_MS;
        });
    });
});
