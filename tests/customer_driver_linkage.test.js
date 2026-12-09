const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const app = require('../src/app');

describe('Bi-Directional Customer <-> Driver Profile Linkage', () => {
    let adminCookie;
    let customerCookie;
    let bookingId;
    let driverId;
    let customerId;

    beforeAll(async () => {
        const adminLogin = await request(app)
            .post('/api/auth/login')
            .send({ username: 'admin', password: 'admin123' });
        expect(adminLogin.status).toBe(200);
        adminCookie = adminLogin.headers['set-cookie'];

        const custLogin = await request(app)
            .post('/api/auth/login')
            .send({ username: 'customer', password: 'customer123' });
        expect(custLogin.status).toBe(200);
        customerCookie = custLogin.headers['set-cookie'];
        customerId = custLogin.body.user.id;

        // Ensure a fresh unique driver exists via admin API
        const uniq = String(Date.now()).slice(-7);
        const drvRes = await request(app)
            .post('/api/drivers/register')
            .set('Cookie', adminCookie)
            .send({
                name: 'Linked Chauffeur Jamal',
                phone: `0171${uniq}`,
                licenseNumber: `DL-DHAKA-${uniq}`,
                zones: 'Gulshan, Banani',
                experienceYears: '8',
                vehicleType: 'Sedan Premium'
            });
        expect([200, 201]).toContain(drvRes.status);
        driverId = drvRes.body.driver?.id || drvRes.body.id;
        expect(driverId).toBeTruthy();

        // Fetch an approved non-ambulance vehicle from inventory for assignment
        const invRes = await request(app)
            .get('/api/inventory')
            .set('Cookie', adminCookie);
        expect(invRes.status).toBe(200);
        const vehList = (invRes.body.inventory || invRes.body.data || []).filter(v =>
            v.vehicleType !== 'ambulance' &&
            !/ambulance|freezer/i.test(String(v.category || v.name || '')) &&
            (!v.approvalStatus || v.approvalStatus === 'approved') &&
            (!v.status || v.status === 'Available') &&
            !v.organizationId &&
            !v.primaryDriverId
        );
        expect(vehList.length).toBeGreaterThan(0);
        const pickedVeh = vehList[0];
        const vehicleId = pickedVeh.id;

        // Approve the newly registered driver so assignment validation succeeds
        await request(app)
            .patch(`/api/drivers/${encodeURIComponent(driverId)}/status`)
            .set('Cookie', adminCookie)
            .send({ status: 'approved' });

        // Create booking for customer on a fresh future date and assign vehicle + driver
        const futureDt = new Date(Date.now() + (6 + Math.floor(Math.random() * 10)) * 86400000).toISOString().slice(0, 16).replace('T', ' ');
        const bkgRes = await request(app)
            .post('/api/bookings')
            .set('Cookie', customerCookie)
            .send({
                service: 'Airport Transfer',
                serviceType: 'airport',
                vehicle: pickedVeh.name || 'Toyota Premio',
                vehicleId,
                pickupLocation: 'Gulshan 2, Dhaka',
                dropoffLocation: 'Hazrat Shahjalal Airport',
                dateTime: futureDt,
                price: '৳ 2,500',
                paymentMethod: 'bkash_manual',
                customerName: 'Demo Customer',
                customerPhone: '01711223344'
            });
        expect([200, 201]).toContain(bkgRes.status);
        bookingId = bkgRes.body.id || bkgRes.body.booking?.id;
        expect(bookingId).toBeTruthy();

        const assignRes = await request(app)
            .patch(`/api/bookings/${encodeURIComponent(bookingId)}/assign`)
            .set('Cookie', adminCookie)
            .send({
                vehicleId,
                driverId
            });
        expect(assignRes.status).toBe(200);
    });

    it('1. Customer 360 profile exposes linkedDrivers and clickable driverProfileId on bookings', async () => {
        const res = await request(app)
            .get(`/api/users/customers/${encodeURIComponent(customerId)}/profile`)
            .set('Cookie', adminCookie);
        expect(res.status).toBe(200);
        const profile = res.body.profile;
        expect(Array.isArray(profile.linkedDrivers)).toBe(true);
        const drv = profile.linkedDrivers.find(d => d.driverId === driverId);
        expect(drv).toBeDefined();
        expect(drv.name).toBe('Linked Chauffeur Jamal');
        expect(drv.tripCount).toBeGreaterThanOrEqual(1);

        const bkg = profile.bookings.find(b => b.id === bookingId);
        expect(bkg).toBeDefined();
        expect(bkg.driverProfileId).toBe(driverId);
        expect(Array.isArray(bkg.assignedDrivers)).toBe(true);
        expect(bkg.assignedDrivers.some(d => d.driverId === driverId)).toBe(true);
    });

    it('2. Driver 360 profile exposes linkedCustomers and clickable customerProfileId on trips', async () => {
        const res = await request(app)
            .get(`/api/drivers/${encodeURIComponent(driverId)}/profile`)
            .set('Cookie', adminCookie);
        expect(res.status).toBe(200);
        const profile = res.body.profile;
        expect(Array.isArray(profile.linkedCustomers)).toBe(true);
        const cust = profile.linkedCustomers.find(c => c.customerId === customerId);
        expect(cust).toBeDefined();
        expect(cust.tripCount).toBeGreaterThanOrEqual(1);

        const trip = profile.bookings.find(b => b.id === bookingId);
        expect(trip).toBeDefined();
        expect(trip.customerProfileId).toBe(customerId);
    });

    it('3. Admin Customer Analytics includes assigned driver linkage on ordered & incomplete records', async () => {
        const res = await request(app)
            .get(`/api/analytics/customers?search=${encodeURIComponent(bookingId)}`)
            .set('Cookie', adminCookie);
        expect(res.status).toBe(200);
        const a = res.body.analytics;
        const incMatch = a.incompleteOrders.find(o => o.bookingId === bookingId);
        expect(incMatch).toBeDefined();
        expect(incMatch.driverId).toBe(driverId);
        expect(incMatch.driverName).toBe('Linked Chauffeur Jamal');

        const ordMatch = a.customerSegments.orderedCustomers.find(c => c.id === customerId);
        expect(ordMatch).toBeDefined();
        expect(ordMatch.lastDriverId).toBe(driverId);
        expect(ordMatch.lastDriverName).toBe('Linked Chauffeur Jamal');
    });

    it('4. customer-profile.html and driver-profile.html pass script syntax and expose linked profile UI containers', () => {
        const rootDir = path.resolve(__dirname, '..');
        const cpHtml = fs.readFileSync(path.join(rootDir, 'customer-profile.html'), 'utf8');
        const dpHtml = fs.readFileSync(path.join(rootDir, 'driver-profile.html'), 'utf8');

        expect(cpHtml).toContain('id="cp-linked-drivers"');
        expect(cpHtml).toContain('/driver-profile.html?id=');
        expect(dpHtml).toContain('id="dp-linked-customers"');
        expect(dpHtml).toContain('/customer-profile.html?id=');

        for (const html of [cpHtml, dpHtml]) {
            const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
            let m;
            while ((m = re.exec(html))) {
                new vm.Script(m[1]);
            }
        }
    });
});
