const request = require('supertest');
const app = require('../src/app');

describe('Customer Journey, Drop-Off ("Where They Fall") & CRM Outreach Analytics', () => {
    let adminCookie;
    let customerCookie;
    let zeroOrderCustomerId;
    const droppedSessionId = `cj-drop-${Date.now()}`;
    const beaconSessionId = `cj-beacon-${Date.now()}`;
    const convertedSessionId = `cj-conv-${Date.now()}`;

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

        // Register a fresh customer who makes an ID and NEVER places an order
        const regRes = await request(app)
            .post('/api/auth/register')
            .send({
                name: 'No Order Rahim',
                username: `noorder_${Date.now()}`,
                email: `noorder_${Date.now()}@example.com`,
                phone: '01799887766',
                password: 'password123',
                role: 'customer'
            });
        expect(regRes.status).toBe(200);
        zeroOrderCustomerId = regRes.body.user.id;
    });

    it('1. Rejects invalid analytics payload via Zod validation', async () => {
        const res = await request(app)
            .post('/api/analytics/track')
            .send({ sessionId: 'x', stage: 'invalid_stage' });
        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
    });

    it('2. Tracks anonymous visitor progression & exact checkout drop-off ("fell in checkout payment")', async () => {
        const step1 = await request(app)
            .post('/api/analytics/track')
            .send({
                sessionId: droppedSessionId,
                page: 'index.html',
                section: 'hero_console',
                stage: 'visit',
                eventType: 'page_view',
                deviceType: 'mobile',
                events: [
                    { page: 'index.html', section: 'hero_console', stage: 'visit', eventType: 'page_view', label: 'Landing' },
                    { page: 'find-cars.html', section: 'fleet_browse', stage: 'explore', eventType: 'section_focus', label: 'Browsed SUVs' },
                    { page: 'find-cars.html', section: 'find_cars_modal', stage: 'car_select', eventType: 'section_focus', label: 'Picked Toyota Prado' }
                ]
            });
        expect(step1.status).toBe(200);
        expect(step1.body.outcome).toBe('active');

        const step2 = await request(app)
            .post('/api/analytics/track')
            .send({
                sessionId: droppedSessionId,
                page: 'checkout.html',
                section: 'checkout_payment_method',
                stage: 'checkout_payment',
                leadName: 'Dropped Karim',
                leadPhone: '01755443322',
                leadEmail: 'karim.drop@example.com',
                serviceInterest: 'airport',
                vehicleInterest: 'Toyota Prado',
                pickupInterest: 'Gulshan 2, Dhaka',
                dropoffInterest: 'Dhaka Airport Terminal 2',
                estimatedFare: '৳3500',
                lastError: 'Missing MFS Transaction ID (TrxID)',
                durationSeconds: 145,
                events: [
                    { page: 'checkout.html', section: 'checkout_route_pickup', stage: 'checkout_details', eventType: 'field_blur', label: 'Entered route' },
                    { page: 'checkout.html', section: 'checkout_payment_method', stage: 'checkout_payment', eventType: 'error', label: 'Missing TrxID' },
                    { page: 'checkout.html', section: 'checkout_payment_method', stage: 'checkout_payment', eventType: 'exit', label: 'Left checkout at payment' }
                ]
            });
        expect(step2.status).toBe(200);
        expect(step2.body.outcome).toBe('dropped');
    });

    it('3. Supports sendBeacon text/plain JSON payloads for exit tracking', async () => {
        const res = await request(app)
            .post('/api/analytics/track')
            .set('Content-Type', 'text/plain')
            .send(JSON.stringify({
                sessionId: beaconSessionId,
                page: 'checkout.html',
                section: 'checkout_auth_gate',
                stage: 'auth_gate',
                eventType: 'exit',
                leadPhone: '01811223344',
                serviceInterest: 'hourly',
                durationSeconds: 60
            }));
        expect(res.status).toBe(200);
        expect(res.body.tracked).toBe(true);
        expect(res.body.outcome).toBe('dropped');
    });

    it('4. Tracks authenticated customer conversion to order_placed', async () => {
        const res = await request(app)
            .post('/api/analytics/track')
            .set('Cookie', customerCookie)
            .send({
                sessionId: convertedSessionId,
                page: 'checkout.html',
                section: 'checkout_confirmed',
                stage: 'order_placed',
                eventType: 'conversion',
                serviceInterest: 'airport',
                vehicleInterest: 'Toyota Axio',
                pickupInterest: 'Banani',
                dropoffInterest: 'DAC Airport',
                estimatedFare: '৳1500',
                bookingId: 'BK-TEST-9001',
                durationSeconds: 190
            });
        expect(res.status).toBe(200);
        expect(res.body.outcome).toBe('converted');
    });

    it('5. Enforces Zero-Trust RBAC: customers & unauthenticated callers cannot read admin analytics', async () => {
        const unauth = await request(app).get('/api/analytics/customers');
        expect(unauth.status).toBe(401);

        const asCust = await request(app)
            .get('/api/analytics/customers')
            .set('Cookie', customerCookie);
        expect(asCust.status).toBe(403);
    });

    it('6. Admin dashboard returns funnel, exact drop-off sections, abandoned leads & Made-ID-No-Order segment', async () => {
        const res = await request(app)
            .get('/api/analytics/customers')
            .set('Cookie', adminCookie);
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const a = res.body.analytics;
        expect(a.summary.totalSessions).toBeGreaterThanOrEqual(3);
        expect(a.summary.checkoutDroppedCount).toBeGreaterThanOrEqual(2);
        expect(a.summary.customersMadeIdNoOrder).toBeGreaterThanOrEqual(1);
        expect(a.summary.recoverableCheckoutLeads).toBeGreaterThanOrEqual(2);

        // Funnel stages ordered 1..8
        expect(a.funnel.length).toBe(8);
        expect(a.funnel[0].stage).toBe('visit');
        expect(a.funnel[7].stage).toBe('order_placed');

        // Exact drop-off sections include checkout_payment_method and checkout_auth_gate
        const sectionNames = a.dropOffBySection.map(s => s.section);
        expect(sectionNames).toContain('checkout_payment_method');
        expect(sectionNames).toContain('checkout_auth_gate');

        // Zero-order customer appears in madeIdNeverOrdered
        const noOrderIds = a.customerSegments.madeIdNeverOrdered.map(c => c.id);
        expect(noOrderIds).toContain(zeroOrderCustomerId);

        // Abandoned checkout lead with phone appears
        const droppedLead = a.customerSegments.abandonedCheckoutLeads.find(s => s.sessionId === droppedSessionId);
        expect(droppedLead).toBeDefined();
        expect(droppedLead.displayPhone).toBe('01755443322');
        expect(droppedLead.lastSection).toBe('checkout_payment_method');
    });

    it('7. Admin can inspect session breadcrumbs and save outreach reason + contact customer via SMS/notification', async () => {
        const detailRes = await request(app)
            .get(`/api/analytics/sessions/${encodeURIComponent(droppedSessionId)}`)
            .set('Cookie', adminCookie);
        expect(detailRes.status).toBe(200);
        expect(detailRes.body.events.length).toBeGreaterThanOrEqual(5);
        expect(detailRes.body.session.lastError).toMatch(/TrxID/i);

        const outreachRes = await request(app)
            .patch(`/api/analytics/sessions/${encodeURIComponent(droppedSessionId)}/outreach`)
            .set('Cookie', adminCookie)
            .send({
                outreachStatus: 'follow_up_needed',
                dropReason: 'Payment / MFS TrxID friction',
                adminNote: 'Customer did not have bKash balance ready, call back at 4pm'
            });
        expect(outreachRes.status).toBe(200);
        expect(outreachRes.body.session.outreachStatus).toBe('follow_up_needed');
        expect(outreachRes.body.session.dropReason).toBe('Payment / MFS TrxID friction');

        // Contact the zero-order registered customer via SMS & verify activity recorded
        const contactRes = await request(app)
            .post(`/api/analytics/customers/${encodeURIComponent(zeroOrderCustomerId)}/contact`)
            .set('Cookie', adminCookie)
            .send({
                channel: 'sms',
                message: 'Hi Rahim, get 10% off your first Rownaa ride today!',
                outreachStatus: 'contacted',
                dropReason: 'Just checking fare'
            });
        expect(contactRes.status).toBe(200);
        expect(contactRes.body.success).toBe(true);
        expect(contactRes.body.delivery.dispatched).toBe(true);

        // Check Customer 360 profile includes the outreach activity
        const profRes = await request(app)
            .get(`/api/users/customers/${encodeURIComponent(zeroOrderCustomerId)}/profile`)
            .set('Cookie', adminCookie);
        expect(profRes.status).toBe(200);
        expect(profRes.body.profile.activities.some(act => act.activityType === 'ADMIN_OUTREACH')).toBe(true);
    });

    it('8. Unifies incomplete created bookings and abandoned checkout carts in incompleteOrders tracker', async () => {
        // Create an incomplete booking (MFS selected without proof / Pending Payment)
        const bkgRes = await request(app)
            .post('/api/bookings')
            .set('Cookie', customerCookie)
            .send({
                service: 'Airport Transfer',
                serviceType: 'airport',
                vehicle: 'Toyota Noah',
                pickupLocation: 'Banani, Dhaka',
                dropoffLocation: 'Hazrat Shahjalal International Airport',
                dateTime: new Date(Date.now() + 86400000).toISOString().slice(0, 16).replace('T', ' '),
                price: '৳ 4,500',
                customerTotalPrice: 4500,
                paymentMethod: 'bkash_manual',
                customerName: 'Incomplete Booking User',
                customerPhone: '01788112233'
            });
        expect([200, 201]).toContain(bkgRes.status);
        const createdBookingId = bkgRes.body.id || bkgRes.body.booking?.id;
        expect(createdBookingId).toBeTruthy();

        const resAll = await request(app)
            .get('/api/analytics/customers')
            .set('Cookie', adminCookie);
        expect(resAll.status).toBe(200);
        const a = resAll.body.analytics;
        expect(a.summary.totalIncompleteOrders).toBeGreaterThanOrEqual(2);
        expect(a.summary.incompleteBookingsCount).toBeGreaterThanOrEqual(1);
        expect(a.summary.abandonedCheckoutCartsCount).toBeGreaterThanOrEqual(1);
        expect(a.summary.atRiskRevenue).toBeGreaterThan(0);
        expect(Array.isArray(a.incompleteStageBreakdown)).toBe(true);
        expect(a.incompleteStageBreakdown.length).toBeGreaterThanOrEqual(1);

        const createdItem = a.incompleteOrders.find(o => o.bookingId === createdBookingId);
        expect(createdItem).toBeDefined();
        expect(createdItem.recordType).toBe('booking');
        expect(createdItem.customerPhone).toBe('01788112233');
        expect(createdItem.amountAtRisk).toBeGreaterThan(0);

        const cartItem = a.incompleteOrders.find(o => o.sessionId === droppedSessionId);
        expect(cartItem).toBeDefined();
        expect(cartItem.recordType).toBe('abandoned_cart');
        expect(cartItem.incompleteCategory).toBe('abandoned_cart');

        const resCartOnly = await request(app)
            .get('/api/analytics/customers?incompleteType=abandoned_cart')
            .set('Cookie', adminCookie);
        expect(resCartOnly.status).toBe(200);
        expect(resCartOnly.body.analytics.incompleteOrders.every(o => o.incompleteCategory === 'abandoned_cart')).toBe(true);
    });
});
