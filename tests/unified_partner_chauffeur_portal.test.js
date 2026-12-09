const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');

const ROOT = path.resolve(__dirname, '..');

describe('Unified Car Owner & Chauffeur Partner Portal', () => {
    let adminCookie;
    let ownerCookie;
    let driverCookie;
    let createdBookingId;
    let createdVehicleId;

    beforeAll(async () => {
        const adm = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'admin123' });
        expect(adm.status).toBe(200);
        adminCookie = adm.headers['set-cookie'];

        const own = await request(app).post('/api/auth/login').send({ username: 'owner', password: 'owner123' });
        expect(own.status).toBe(200);
        ownerCookie = own.headers['set-cookie'];

        const drv = await request(app).post('/api/auth/login').send({ username: 'driver', password: 'driver123' });
        expect(drv.status).toBe(200);
        driverCookie = drv.headers['set-cookie'];
    });

    afterAll(async () => {
        if (createdBookingId) {
            await db.execute('DELETE FROM booking_assignments WHERE bookingId = ?', [createdBookingId]).catch(() => {});
            await db.execute('DELETE FROM bookings WHERE id = ?', [createdBookingId]).catch(() => {});
        }
        if (createdVehicleId) {
            await db.execute('DELETE FROM inventory WHERE id = ?', [createdVehicleId]).catch(() => {});
        }
    });

    it('1. Grants identical API access (bookings, vehicles, drivers, payouts, live-map) to driver and owner roles', async () => {
        for (const cookie of [ownerCookie, driverCookie]) {
            const bRes = await request(app).get('/api/bookings').set('Cookie', cookie);
            expect(bRes.status).toBe(200);
            expect(Array.isArray(bRes.body.data)).toBe(true);

            const vRes = await request(app).get('/api/fleet-registry/vehicles?approvalStatus=all').set('Cookie', cookie);
            expect(vRes.status).toBe(200);
            expect(vRes.body.success).toBe(true);

            const dRes = await request(app).get('/api/fleet-registry/drivers').set('Cookie', cookie);
            expect(dRes.status).toBe(200);
            expect(dRes.body.success).toBe(true);

            const pRes = await request(app).get('/api/payouts').set('Cookie', cookie);
            expect(pRes.status).toBe(200);
            expect(pRes.body.success).toBe(true);

            const mRes = await request(app).get('/api/dispatch/live-map').set('Cookie', cookie);
            expect(mRes.status).toBe(200);
            expect(mRes.body.success).toBe(true);
        }
    });

    it('2. Allows Chauffeur (driver role) to add vehicles & renew documents just like Car Owner', async () => {
        const addRes = await request(app)
            .post('/api/fleet-registry/owner-add-vehicle')
            .set('Cookie', driverCookie)
            .send({
                vehicle: {
                    name: 'Chauffeur Unified Corolla',
                    category: 'Standard Sedan',
                    vehicleType: 'car',
                    seats: 4,
                    baseRate: 2200,
                    registration: 'DM-GA-998811'
                }
            });
        expect(addRes.status).toBe(201);
        expect(addRes.body.success).toBe(true);
        createdVehicleId = addRes.body.vehicle?.id;
        expect(createdVehicleId).toBeTruthy();

        const listRes = await request(app)
            .get('/api/fleet-registry/vehicles?approvalStatus=all')
            .set('Cookie', driverCookie);
        expect(listRes.status).toBe(200);
        expect(listRes.body.vehicles.some(v => v.id === createdVehicleId)).toBe(true);

        const renewRes = await request(app)
            .patch(`/api/fleet-registry/vehicles/${encodeURIComponent(createdVehicleId)}/renew-document`)
            .set('Cookie', driverCookie)
            .send({ docType: 'Fitness Certificate', expiry: '2028-12-31' });
        expect(renewRes.status).toBe(200);
        expect(renewRes.body.success).toBe(true);
    });

    it('3. Allows assigned Chauffeur full trip lifecycle (Confirm, Ongoing, Completed) in unified portal', async () => {
        const custRes = await request(app).post('/api/auth/login').send({ username: 'customer', password: 'customer123' });
        expect(custRes.status).toBe(200);
        const custCookie = custRes.headers['set-cookie'];

        const mkRes = await request(app)
            .post('/api/bookings')
            .set('Cookie', custCookie)
            .send({
                service: 'Hourly Rental',
                pickupLocation: 'Gulshan 2, Dhaka',
                dropoffLocation: 'Banani, Dhaka',
                dateTime: '2026-12-20 10:00',
                vehicle: 'Toyota Axio',
                price: '৳ 1,800',
                customerName: 'Unified Rider',
                customerPhone: '01711000099'
            });
        expect([200, 201]).toContain(mkRes.status);
        createdBookingId = mkRes.body.id || mkRes.body.booking?.id;
        expect(createdBookingId).toBeTruthy();

        // Assign to drv-001 via Admin
        const assignRes = await request(app)
            .patch(`/api/bookings/${encodeURIComponent(createdBookingId)}/assign`)
            .set('Cookie', adminCookie)
            .send({ vehicleId: 'veh-001', driverId: 'drv-001' });
        expect(assignRes.status).toBe(200);

        for (const nextStatus of ['Confirmed', 'Ongoing', 'Completed']) {
            const stRes = await request(app)
                .patch(`/api/bookings/${encodeURIComponent(createdBookingId)}/status`)
                .set('Cookie', driverCookie)
                .send({ status: nextStatus });
            expect(stRes.status).toBe(200);
            expect(stRes.body.success).toBe(true);
        }
    });

    it('4. Routes both owner and driver roles to owner-panel.html and embeds GPS + unified functions', () => {
        const ownerHtml = fs.readFileSync(path.join(ROOT, 'owner-panel.html'), 'utf8');
        expect(ownerHtml).toContain("user.role !== 'owner' && user.role !== 'driver' && user.role !== 'admin'");
        expect(ownerHtml).toContain('id="owner-map-canvas"');
        expect(ownerHtml).toContain('broadcastOwnerGpsPing');
        expect(ownerHtml).toContain('refreshOwnerLiveMap');
        expect(ownerHtml).not.toMatch(/decorationCharge|decorationTier/);

        for (const m of ownerHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
            if (m[1].trim()) new vm.Script(m[1]);
        }

        const domOnly = ownerHtml.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
        expect((domOnly.match(/<div\b/gi) || []).length).toBe((domOnly.match(/<\/div>/gi) || []).length);

        for (const f of ['js/auth.js', 'login.html', 'login-sliding.html', 'login-cinematic.html', 'register.html', 'notifications.html']) {
            const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
            expect(content).not.toMatch(/else if \(role === 'driver'\)\s*window\.location\.href\s*=\s*['"]driver-panel\.html['"]/);
        }

        const driverHtml = fs.readFileSync(path.join(ROOT, 'driver-panel.html'), 'utf8');
        expect(driverHtml).toContain("window.location.replace('owner-panel.html'");
    });
});
