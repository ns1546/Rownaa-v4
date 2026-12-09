const db = require('../src/config/db');
const env = require('../src/config/env');
const authService = require('../src/modules/auth/auth.service');

describe('Google Sign-In Across All User Roles', () => {
    const origClientId = env.GOOGLE_AUTH.clientId;
    const origClientSecret = env.GOOGLE_AUTH.clientSecret;

    beforeAll(async () => {
        env.GOOGLE_AUTH.clientId = 'test-google-client.apps.googleusercontent.com';
        env.GOOGLE_AUTH.clientSecret = 'test-google-secret';
    });

    afterAll(async () => {
        env.GOOGLE_AUTH.clientId = origClientId;
        env.GOOGLE_AUTH.clientSecret = origClientSecret;
        await db.execute("DELETE FROM users WHERE email LIKE '%@gtest.rownaa.com'").catch(() => {});
        await db.execute("DELETE FROM staff_members WHERE email LIKE '%@gtest.rownaa.com'").catch(() => {});
    });

    test('provisions customer, owner, and driver roles accurately via Google', async () => {
        const custRes = await authService._findOrProvisionGoogleUser({
            sub: 'g-sub-cust-1',
            email: 'cust1@gtest.rownaa.com',
            name: 'Google Customer'
        }, 'customer');
        expect(custRes.user.role).toBe('customer');
        expect(custRes.user.status).toBe('approved');

        const ownerRes = await authService._findOrProvisionGoogleUser({
            sub: 'g-sub-owner-1',
            email: 'owner1@gtest.rownaa.com',
            name: 'Google Owner'
        }, 'owner');
        expect(ownerRes.user.role).toBe('owner');
        expect(ownerRes.user.status).toBe('pending');

        const drvRes = await authService._findOrProvisionGoogleUser({
            sub: 'g-sub-drv-1',
            email: 'driver1@gtest.rownaa.com',
            name: 'Google Driver'
        }, 'driver');
        expect(drvRes.user.role).toBe('driver');
        expect(drvRes.user.status).toBe('pending');
    });

    test('auto-recognizes active staff_members on Google sign-in', async () => {
        await db.execute(
            `INSERT INTO staff_members (id, name, email, role, status, createdAt) VALUES (?, ?, ?, ?, ?, ?)`,
            ['stf-gtest-1', 'Ops Staff', 'staff1@gtest.rownaa.com', 'Operations Manager', 'Active', new Date().toISOString()]
        );
        const staffLogin = await authService._findOrProvisionGoogleUser({
            sub: 'g-sub-staff-1',
            email: 'staff1@gtest.rownaa.com',
            name: 'Ops Staff'
        }, 'customer');
        expect(staffLogin.user.role).toBe('admin');
        expect(staffLogin.user.status).toBe('approved');
    });

    test('resolves bare IPv4 origin to APP_URL for Google OAuth callback', () => {
        const resolved = authService._resolveAppOrigin('http://188.166.208.14');
        expect(resolved).not.toMatch(/^http:\/\/188\.166\.208\.14/);
    });
});
