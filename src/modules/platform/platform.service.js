const fs = require('fs');
const path = require('path');
const { randomUUID, randomBytes, createHash } = require('crypto');
const bcrypt = require('bcryptjs');
const platformRepo = require('./platform.repository');
const db = require('../../config/db');
const env = require('../../config/env');
const cache = require('../../infrastructure/cache');
const { AppError } = require('../../middlewares/errorHandler');
const backupManager = require('../../infrastructure/backupManager');
const auditLogger = require('../../infrastructure/auditLogger');
const emailService = require('../../infrastructure/emailService');
const gatewaysAdapter = require('../payments/gateways.adapter');
const smsService = require('../sms/sms.service');
const eventBus = require('../../infrastructure/eventBus');

const factoryResetChallenges = new Map();
const factoryResetLocks = new Map();

function maskEmail(email) {
    const raw = String(email || '').trim();
    const parts = raw.split('@');
    if (parts.length !== 2) return '***';
    const local = parts[0];
    const shown = local.slice(0, Math.min(2, local.length));
    return `${shown}***@${parts[1]}`;
}

const DEFAULT_SETTINGS = {
    services: {
        airport: true,
        hourly: true,
        intercity: true,
        corporate: true,
        tour: true,
        ambulance: true,
        event_wedding: true
    },
    homepage: {
        headline: 'Rent your desired car',
        subtext: 'Anywhere you are headed.',
        bannerImage: ''
    },
    notifications: {
        adminNewBookingEmail: true,
        adminNewRegEmail: true,
        smsCustomerConfirm: true,
        smsTripStarted: true
    },
    payments: {
        cashEnabled: true,
        manualEnabled: true,
        manualBkashEnabled: true,
        manualNagadEnabled: true,
        manualRocketEnabled: false,
        manualBankEnabled: false,
        manualBkashNumber: process.env.MANUAL_BKASH_NUMBER || '',
        manualBkashType: 'Personal (Send Money)',
        manualBkashInstructions: 'Open bKash App -> Send Money -> Enter exact amount & confirm with PIN, then submit your Sender Number & TrxID below.',
        manualNagadNumber: process.env.MANUAL_NAGAD_NUMBER || '',
        manualNagadType: 'Personal (Send Money)',
        manualNagadInstructions: 'Open Nagad App -> Send Money -> Enter exact amount & confirm with PIN, then submit your Sender Number & TrxID below.',
        manualRocketNumber: process.env.MANUAL_ROCKET_NUMBER || '',
        manualRocketType: 'Personal (Send Money)',
        manualBankAccount: process.env.MANUAL_BANK_ACCOUNT || '',
        manualBankInstructions: 'Transfer to our official bank account and enter your Account Title & Bank Reference ID below.',
        defaultMethod: 'mfs',
        automatedEnabled: false,
        sslcommerzEnabled: false,
        bkashGatewayEnabled: false,
        nagadGatewayEnabled: false
    },
    financials: {
        vatPercent: 5,
        vatEnabled: true,
        platformCommissionPercent: 10,
        advanceBookingPercent: 25
    },
    identity: {
        companyName: 'Rownaa Mobility',
        supportEmail: 'rownaatravel@gmail.com',
        supportPhone: '',
        whatsappNumber: ''
    },
    auth: {
        requireEmailVerification: true,
        googleSignInEnabled: true,
        googleAdminSignInEnabled: true,
        maxLoginAttempts: 5,
        loginLockoutMinutes: 15
    },
    sitePhotos: {
        logo: '',
        heroLineup: '',
        doorstepPhoto: '',
        doorstepCutout: '',
        earnDriver: '',
        earnOwner: '',
        nationwideMap: '',
        fleetAxio: '',
        fleetPremio: '',
        fleetNoah: '',
        fleetHiace: '',
        fleetPrado: ''
    },
    maps: {
        enabled: true,
        defaultLayer: 'google_streets',
        roles: {
            public: true,
            customer: true,
            driver: true,
            owner: true,
            admin: true
        },
        features: {
            autocompleteSearch: true,
            routeDistanceCalc: true,
            tapToPinOnMap: true,
            gpsCurrentLocation: true,
            liveCarMarkers: true,
            satelliteHybridView: true
        },
        dailySearchLimit: 100
    },
    customerPosters: [
        {
            id: 'poster-intercity-offer',
            title: 'Intercity Express — Instant Sedan & Noah Booking',
            subtitle: 'Travel Dhaka to Chittagong, Sylhet, or Cox’s Bazar with verified chauffeurs',
            badge: 'INTERCITY',
            imageUrl: '/assets/real/padma-bridge.jpg',
            actionType: 'service',
            actionValue: 'intercity',
            sortOrder: 1,
            isActive: true,
            createdAt: '2026-12-01T00:00:00.000Z'
        },
        {
            id: 'poster-airport-vip',
            title: 'Airport Meet & Greet — Zero Waiting at DAC',
            subtitle: 'Flight-tracked pickup & dropoff across Terminal 1, 2 & Domestic',
            badge: 'AIRPORT VIP',
            imageUrl: '/assets/real/dhaka-airport.jpg',
            actionType: 'service',
            actionValue: 'airport',
            sortOrder: 2,
            isActive: true,
            createdAt: '2026-12-01T00:00:00.000Z'
        },
        {
            id: 'poster-expressway-fleet',
            title: 'Hourly & Corporate Chauffeur Packages',
            subtitle: 'Book 4h / 8h / 10h flexible standby or explore our verified fleet',
            badge: 'FEATURED',
            imageUrl: '/assets/real/dhaka-expressway.jpg',
            actionType: 'service',
            actionValue: 'hourly',
            sortOrder: 3,
            isActive: true,
            createdAt: '2026-12-01T00:00:00.000Z'
        }
    ]
};

class PlatformService {
    // --- Subscription Plans ---
    async listPlans() {
        return await platformRepo.listPlans();
    }

    async createPlan(data) {
        const name = String(data.name || '').trim();
        const price = String(data.price || '').trim();
        if (!name || !price) throw new AppError('Plan name and price are required', 400);

        const now = new Date().toISOString();
        return await platformRepo.createPlan({
            id: `plan-${randomUUID().slice(0, 8)}`,
            name,
            price,
            duration: String(data.duration || '1 Month').trim(),
            carLimit: String(data.carLimit || data.limit || 'Unlimited').trim(),
            priority: String(data.priority || 'Standard (0)').trim(),
            status: data.status || 'Active',
            createdAt: now,
            updatedAt: now
        });
    }

    async updatePlan(id, data) {
        const existing = await platformRepo.findPlanById(id);
        if (!existing) throw new AppError('Subscription plan not found', 404);
        return await platformRepo.updatePlan(id, {
            name: data.name !== undefined ? String(data.name).trim() : existing.name,
            price: data.price !== undefined ? String(data.price).trim() : existing.price,
            duration: data.duration !== undefined ? String(data.duration).trim() : existing.duration,
            carLimit: (data.carLimit ?? data.limit) !== undefined ? String(data.carLimit ?? data.limit).trim() : existing.carLimit,
            priority: data.priority !== undefined ? String(data.priority).trim() : existing.priority,
            status: data.status !== undefined ? String(data.status).trim() : existing.status
        });
    }

    async deletePlan(id) {
        const deleted = await platformRepo.deletePlan(id);
        if (!deleted) throw new AppError('Subscription plan not found', 404);
        return { success: true };
    }

    // --- Partner Subscriptions ---
    async listPartnerSubscriptions() {
        const existing = await platformRepo.listPartnerSubscriptions();
        if (existing.length > 0) return existing;

        // Dynamically derive baseline partner list from real owner accounts if no explicit subscriptions yet
        const owners = await db.queryAll("SELECT id, name, username, status, createdAt FROM users WHERE role = 'owner' ORDER BY createdAt DESC");
        return owners.map(o => ({
            id: `sub-${o.id}`,
            ownerId: o.id,
            ownerName: o.name || o.username || 'Fleet Partner',
            planId: 'plan-1',
            planName: 'Base Tier',
            startedAt: o.createdAt || new Date().toISOString(),
            expiresAt: 'Unlimited',
            status: o.status === 'approved' || o.status === 'active' ? 'Active' : 'Pending',
            lastRemindedAt: null
        }));
    }

    async assignPartnerSubscription(data) {
        const ownerId = data.ownerId || null;
        let ownerName = String(data.ownerName || '').trim();
        if (ownerId && !ownerName) {
            const owner = await db.queryOne('SELECT name, username FROM users WHERE id = ?', [ownerId]);
            ownerName = owner ? (owner.name || owner.username) : 'Fleet Partner';
        }
        if (!ownerName) throw new AppError('Partner name or ownerId is required', 400);

        const plan = data.planId ? await platformRepo.findPlanById(data.planId) : null;
        const planName = plan ? plan.name : String(data.planName || 'Premium Agency');
        const now = new Date();
        const expires = data.expiresAt || new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

        return await platformRepo.upsertPartnerSub({
            id: data.id || `sub-${ownerId || randomUUID().slice(0, 8)}`,
            ownerId,
            ownerName,
            planId: plan ? plan.id : (data.planId || 'plan-2'),
            planName,
            startedAt: data.startedAt || now.toISOString().slice(0, 10),
            expiresAt: expires,
            status: data.status || 'Active',
            lastRemindedAt: null,
            createdAt: now.toISOString()
        });
    }

    async remindPartnerSubscription(subId, fallbackPartnerName = '') {
        const now = new Date().toISOString();
        let sub = await platformRepo.findPartnerSubById(subId);
        let ownerId = sub?.ownerId || null;
        let ownerName = sub?.ownerName || fallbackPartnerName || 'Fleet Partner';
        let ownerPhone = 'Partner Portal';

        if (!sub && subId.startsWith('sub-')) {
            ownerId = subId.slice(4);
        }
        if (ownerId) {
            const owner = await db.queryOne('SELECT id, name, phone FROM users WHERE id = ?', [ownerId]);
            if (owner) {
                ownerName = owner.name || ownerName;
                ownerPhone = owner.phone || ownerPhone;
            }
        }

        if (sub) {
            await platformRepo.markPartnerReminded(sub.id, now);
        }

        // Persist real in-app portal notification for Fleet Owner (SMS disabled for Admin & Fleet Owners)
        if (ownerId) {
            await db.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, 'warning', 0, ?)`,
                [`ntf-${randomUUID().slice(0, 8)}`, ownerId, 'Subscription Renewal Reminder', `Your Rownaa partner subscription (${sub?.planName || 'Partner Plan'}) is due for renewal.`, now]
            );
        }

        return { success: true, ownerName, remindedAt: now };
    }

    // --- Platform Settings / CMS / Notification Triggers ---
    async getSettings() {
        const stored = await platformRepo.getAllSettings();
        return {
            services: { ...DEFAULT_SETTINGS.services, ...(stored.services || {}) },
            homepage: { ...DEFAULT_SETTINGS.homepage, ...(stored.homepage || {}) },
            notifications: { ...DEFAULT_SETTINGS.notifications, ...(stored.notifications || {}) },
            payments: { ...DEFAULT_SETTINGS.payments, ...(stored.payments || {}) },
            financials: { ...DEFAULT_SETTINGS.financials, ...(stored.financials || {}) },
            identity: { ...DEFAULT_SETTINGS.identity, ...(stored.identity || {}) },
            auth: { ...DEFAULT_SETTINGS.auth, ...(stored.auth || {}) },
            sitePhotos: { ...DEFAULT_SETTINGS.sitePhotos, ...(stored.sitePhotos || {}) },
            maps: {
                ...DEFAULT_SETTINGS.maps,
                ...(stored.maps || {}),
                roles: { ...DEFAULT_SETTINGS.maps.roles, ...((stored.maps && stored.maps.roles) || {}) },
                features: { ...DEFAULT_SETTINGS.maps.features, ...((stored.maps && stored.maps.features) || {}) }
            },
            customerPosters: Array.isArray(stored.customerPosters)
                ? stored.customerPosters
                : DEFAULT_SETTINGS.customerPosters
        };
    }

    async updateSettings(payload, adminUser) {
        const current = await this.getSettings();
        const updatedBy = adminUser?.userId || 'admin';

        if (payload.services && typeof payload.services === 'object') {
            const nextServices = { ...current.services };
            for (const k of Object.keys(DEFAULT_SETTINGS.services)) {
                if (payload.services[k] !== undefined) nextServices[k] = Boolean(payload.services[k]);
            }
            await platformRepo.setSetting('services', nextServices, updatedBy);
        }
        if (payload.homepage && typeof payload.homepage === 'object') {
            const rawBanner = payload.homepage.bannerImage !== undefined ? String(payload.homepage.bannerImage).slice(0, 4000000) : current.homepage.bannerImage;
            if (rawBanner && /^data:image\/svg\+xml/i.test(rawBanner.trim())) {
                throw new AppError('SVG banner image uploads are not permitted.', 400);
            }
            const nextHomepage = {
                headline: payload.homepage.headline !== undefined ? String(payload.homepage.headline).slice(0, 200) : current.homepage.headline,
                subtext: payload.homepage.subtext !== undefined ? String(payload.homepage.subtext).slice(0, 400) : current.homepage.subtext,
                bannerImage: rawBanner
            };
            await platformRepo.setSetting('homepage', nextHomepage, updatedBy);
        }
        if (payload.notifications && typeof payload.notifications === 'object') {
            const nextNotif = { ...current.notifications };
            for (const k of Object.keys(DEFAULT_SETTINGS.notifications)) {
                if (payload.notifications[k] !== undefined) nextNotif[k] = Boolean(payload.notifications[k]);
            }
            await platformRepo.setSetting('notifications', nextNotif, updatedBy);
        }
        if (payload.payments && typeof payload.payments === 'object') {
            const nextPay = { ...current.payments };
            const boolKeys = [
                'cashEnabled', 'manualEnabled', 'manualBkashEnabled', 'manualNagadEnabled',
                'manualRocketEnabled', 'manualBankEnabled', 'automatedEnabled',
                'sslcommerzEnabled', 'bkashGatewayEnabled', 'nagadGatewayEnabled'
            ];
            for (const k of boolKeys) {
                if (payload.payments[k] !== undefined) nextPay[k] = Boolean(payload.payments[k]);
            }
            const strKeys = [
                'manualBkashNumber', 'manualBkashType', 'manualBkashInstructions',
                'manualNagadNumber', 'manualNagadType', 'manualNagadInstructions',
                'manualRocketNumber', 'manualRocketType',
                'manualBankAccount', 'manualBankInstructions',
                'defaultMethod'
            ];
            for (const k of strKeys) {
                if (payload.payments[k] !== undefined) nextPay[k] = String(payload.payments[k] || '').trim().slice(0, 400);
            }
            if (!['cash', 'mfs', 'gateway'].includes(nextPay.defaultMethod)) {
                nextPay.defaultMethod = 'mfs';
            }
            await platformRepo.setSetting('payments', nextPay, updatedBy);
        }
        if (payload.financials && typeof payload.financials === 'object') {
            const nextFin = { ...(current.financials || DEFAULT_SETTINGS.financials) };
            if (payload.financials.vatEnabled !== undefined) nextFin.vatEnabled = Boolean(payload.financials.vatEnabled);
            if (payload.financials.vatPercent !== undefined) {
                nextFin.vatPercent = Math.min(30, Math.max(0, Number(payload.financials.vatPercent) || 0));
            }
            if (payload.financials.platformCommissionPercent !== undefined) {
                nextFin.platformCommissionPercent = Math.min(50, Math.max(0, Number(payload.financials.platformCommissionPercent) || 0));
            }
            if (payload.financials.advanceBookingPercent !== undefined) {
                nextFin.advanceBookingPercent = Math.min(100, Math.max(5, Number(payload.financials.advanceBookingPercent) || 25));
            }
            await platformRepo.setSetting('financials', nextFin, updatedBy);
        }
        if (payload.identity && typeof payload.identity === 'object') {
            const nextId = { ...(current.identity || DEFAULT_SETTINGS.identity) };
            for (const k of ['companyName', 'supportEmail', 'supportPhone', 'whatsappNumber']) {
                if (payload.identity[k] !== undefined) {
                    nextId[k] = String(payload.identity[k] || '').trim().slice(0, 120);
                }
            }
            await platformRepo.setSetting('identity', nextId, updatedBy);
        }
        if (payload.auth && typeof payload.auth === 'object') {
            const nextAuth = { ...(current.auth || DEFAULT_SETTINGS.auth) };
            for (const k of ['requireEmailVerification', 'googleSignInEnabled', 'googleAdminSignInEnabled']) {
                if (payload.auth[k] !== undefined) nextAuth[k] = Boolean(payload.auth[k]);
            }
            if (payload.auth.maxLoginAttempts !== undefined) {
                nextAuth.maxLoginAttempts = Math.min(100, Math.max(1, Math.round(Number(payload.auth.maxLoginAttempts) || 5)));
            }
            if (payload.auth.loginLockoutMinutes !== undefined) {
                nextAuth.loginLockoutMinutes = Math.min(1440, Math.max(1, Math.round(Number(payload.auth.loginLockoutMinutes) || 15)));
            }
            await platformRepo.setSetting('auth', nextAuth, updatedBy);
        }
        if (payload.sitePhotos && typeof payload.sitePhotos === 'object') {
            const nextPhotos = { ...(current.sitePhotos || DEFAULT_SETTINGS.sitePhotos) };
            for (const k of Object.keys(DEFAULT_SETTINGS.sitePhotos)) {
                if (payload.sitePhotos[k] !== undefined) {
                    const val = String(payload.sitePhotos[k] || '').trim().slice(0, 500);
                    if (val && /^data:image\/svg\+xml/i.test(val)) {
                        throw new AppError('SVG image uploads are not permitted.', 400);
                    }
                    nextPhotos[k] = val;
                }
            }
            await platformRepo.setSetting('sitePhotos', nextPhotos, updatedBy);
        }
        if (payload.maps && typeof payload.maps === 'object') {
            const curMaps = current.maps || DEFAULT_SETTINGS.maps;
            const validLayers = ['google_streets', 'google_hybrid', 'osm_detail', 'dark'];
            const nextMaps = {
                enabled: payload.maps.enabled !== undefined ? Boolean(payload.maps.enabled) : curMaps.enabled,
                defaultLayer: validLayers.includes(payload.maps.defaultLayer) ? payload.maps.defaultLayer : curMaps.defaultLayer,
                roles: { ...curMaps.roles },
                features: { ...curMaps.features },
                dailySearchLimit: payload.maps.dailySearchLimit !== undefined
                    ? Math.min(10000, Math.max(0, Math.round(Number(payload.maps.dailySearchLimit) || 0)))
                    : curMaps.dailySearchLimit
            };
            if (payload.maps.roles && typeof payload.maps.roles === 'object') {
                for (const rk of Object.keys(DEFAULT_SETTINGS.maps.roles)) {
                    if (payload.maps.roles[rk] !== undefined) nextMaps.roles[rk] = Boolean(payload.maps.roles[rk]);
                }
            }
            if (payload.maps.features && typeof payload.maps.features === 'object') {
                for (const fk of Object.keys(DEFAULT_SETTINGS.maps.features)) {
                    if (payload.maps.features[fk] !== undefined) nextMaps.features[fk] = Boolean(payload.maps.features[fk]);
                }
            }
            await platformRepo.setSetting('maps', nextMaps, updatedBy);
        }
        const updatedSettings = await this.getSettings();
        await cache.del('pricing:master_config');
        eventBus.publish('settings:updated', { updatedAt: new Date().toISOString() }, { broadcastWs: true });
        return updatedSettings;
    }

    // --- Owner Payouts Settlement ---
    async listPayouts(user) {
        const ownerId = (user?.role === 'owner' || user?.role === 'driver') ? user.userId : null;
        return await platformRepo.listPayouts(ownerId);
    }

    async markBookingPaid(bookingId, { method = 'Bank/bKash', reference = '' }, adminUser) {
        const booking = await db.queryOne('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        if (!booking) throw new AppError('Booking not found', 404);

        const carFare = (booking.carFare !== undefined && booking.carFare !== null)
            ? Number(booking.carFare)
            : (parseInt(String(booking.price || '0').replace(/[^0-9]/g, ''), 10) || 0);
        const finSettings = (await this.getSettings()).financials || {};
        const commPct = finSettings.platformCommissionPercent !== undefined ? Number(finSettings.platformCommissionPercent) : 10;
        const commission = Math.round(carFare * (commPct / 100));
        const netAmount = Math.max(0, carFare - commission);
        const now = new Date().toISOString();
        const cleanMethod = String(method || 'Bank/bKash').trim();
        const cleanRef = String(reference || `TXN-${bookingId.slice(0, 8).toUpperCase()}`).trim();

        const payout = await db.transaction(async (tx) => {
            await tx.execute(
                `INSERT INTO payouts (id, bookingId, ownerId, carFare, commission, netAmount, method, reference, status, paidAt, paidBy, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Paid', ?, ?, ?)
                 ON CONFLICT(bookingId) DO UPDATE SET
                   ownerId = excluded.ownerId,
                   carFare = excluded.carFare,
                   commission = excluded.commission,
                   netAmount = excluded.netAmount,
                   status = 'Paid',
                   method = excluded.method,
                   reference = excluded.reference,
                   paidAt = excluded.paidAt,
                   paidBy = excluded.paidBy`,
                [`pay-${randomUUID().slice(0, 8)}`, bookingId, booking.ownerId || null, carFare, commission, netAmount, cleanMethod, cleanRef, now, adminUser?.userId || 'admin', now]
            );

            if (booking.ownerId) {
                await tx.execute(
                    `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                     VALUES (?, ?, ?, ?, 'success', 0, ?)`,
                    [
                        `ntf-${randomUUID().slice(0, 8)}`,
                        booking.ownerId,
                        'Payout Settled',
                        `৳${netAmount.toLocaleString()} net payout for booking #${bookingId.slice(0, 8)} has been settled via ${cleanMethod} (Ref: ${cleanRef}).`,
                        now
                    ]
                );
            }

            await auditLogger.log({
                actorId: adminUser?.userId || 'admin',
                actorRole: 'admin',
                action: 'PAYOUT_SETTLED',
                entityType: 'payout',
                entityId: bookingId,
                summary: `Settled owner payout ৳${netAmount} for booking #${bookingId.slice(0, 8)} via ${cleanMethod}`
            }, tx);

            return await tx.queryOne('SELECT * FROM payouts WHERE bookingId = ?', [bookingId]);
        });

        if (booking.ownerId) {
            eventBus.publish('payout:settled', { bookingId, payout }, { room: `owner_${booking.ownerId}`, broadcastWs: true });
        }
        eventBus.publish('payout:settled', { bookingId, payout }, { room: 'admin', broadcastWs: true });

        return payout;
    }

    async getSystemDiagnostics() {
        const dbDiag = await db.getDiagnostics();
        const backups = await backupManager.listBackups(15);
        const lastBackup = backups.find(b => b.type === 'hot_backup' && b.status === 'success') || null;
        const lastDrill = backups.find(b => b.type === 'restore_drill' && b.status === 'success') || null;
        const settings = await this.getSettings();
        const gwStatus = gatewaysAdapter.getStatus();

        return {
            environment: env.NODE_ENV,
            database: dbDiag,
            security: {
                kycEncryptionKeyConfigured: Boolean(process.env.KYC_ENCRYPTION_KEY && !process.env.KYC_ENCRYPTION_KEY.startsWith('dev_only_')),
                jwtSecretHardened: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32),
                cookieSecretHardened: Boolean(process.env.COOKIE_SECRET && process.env.COOKIE_SECRET.length >= 32),
                trustProxy: env.TRUST_PROXY
            },
            integrations: {
                smtpConfigured: emailService.isConfigured(),
                emailFrom: env.EMAIL.from,
                smsConfigured: smsService.isConfigured(),
                smsProvider: env.SMS.provider,
                smsPolicy: 'customer-otp-only',
                adminAlertPhoneConfigured: false,
                googleOAuthConfigured: Boolean(env.GOOGLE_AUTH.clientId),
                googleOAuthSecretConfigured: Boolean(env.GOOGLE_AUTH.clientSecret),
                sslcommerzConfigured: gwStatus.sslcommerz.configured,
                bkashGatewayConfigured: gwStatus.bkash.configured,
                nagadGatewayConfigured: gwStatus.nagad.configured
            },
            backups: {
                backupDir: backupManager.getBackupDir(),
                retentionCount: env.BACKUP_RETENTION_COUNT,
                intervalMinutes: env.BACKUP_INTERVAL_MINUTES,
                lastBackup,
                lastRestoreDrill: lastDrill,
                recentRuns: backups
            },
            settings
        };
    }

    async triggerDatabaseBackup(adminUser, notes = 'Admin manual hot backup') {
        return await backupManager.createBackup({ triggeredBy: adminUser?.userId || 'admin', notes });
    }

    async listDatabaseBackups() {
        return await backupManager.listBackups(30);
    }

    async runDatabaseRestoreDrill(backupId, adminUser) {
        try {
            return await backupManager.runRestoreDrill(backupId, adminUser?.userId || 'admin');
        } catch (err) {
            throw new AppError(err.message, 400);
        }
    }

    async _assertSuperAdminActive(adminUser) {
        if (!adminUser || adminUser.role !== 'admin') {
            throw new AppError('Forbidden: Super Admin authorization required', 403);
        }
        const adminRow = await db.queryOne('SELECT id, username, email, password, status, deletedAt FROM users WHERE id = ?', [adminUser.userId]);
        if (!adminRow || adminRow.deletedAt) throw new AppError('Administrator account not found.', 404);
        const st = String(adminRow.status || '').toLowerCase();
        if (st === 'deactivated' || st === 'suspended' || st === 'rejected') {
            throw new AppError('Forbidden: Administrator account is inactive.', 403);
        }
        const staffRow = await db.queryOne(
            'SELECT role FROM staff_members WHERE userId = ? OR (email IS NOT NULL AND LOWER(email) = LOWER(?)) LIMIT 1',
            [adminUser.userId, adminRow.email || '']
        ).catch(() => null);
        if (staffRow && staffRow.role !== 'Super Admin') {
            throw new AppError('Forbidden: Only Super Admin can perform destructive database restore or wipe operations.', 403);
        }
        const isKnownPrimaryAdmin = adminUser.userId === 'usr-admin-1'
            || adminUser.userId === 'admin-1'
            || String(adminRow.username || '').toLowerCase() === 'admin'
            || staffRow?.role === 'Super Admin';
        if (!isKnownPrimaryAdmin) {
            const existingSuper = await db.queryOne(
                "SELECT s.id FROM staff_members s INNER JOIN users u ON u.id = s.userId WHERE s.role = 'Super Admin' AND u.deletedAt IS NULL LIMIT 1"
            ).catch(() => null);
            if (existingSuper) {
                throw new AppError('Forbidden: Only Super Admin can perform destructive database operations.', 403);
            }
        }
        return adminRow;
    }

    async _verifyAdminPasswordWithLockout(adminRow, currentPassword, actorId) {
        const now = Date.now();
        const lockKey = actorId || adminRow.id;
        const lockState = factoryResetLocks.get(lockKey);
        if (lockState && lockState.lockedUntil && now < lockState.lockedUntil) {
            const waitMins = Math.max(1, Math.ceil((lockState.lockedUntil - now) / 60000));
            throw new AppError(`Too many incorrect security passwords. Factory reset locked for ${waitMins} minute(s).`, 429);
        }
        if (!adminRow.password) {
            throw new AppError('Administrator account password is not configured.', 404);
        }
        const passOk = await bcrypt.compare(String(currentPassword || ''), adminRow.password);
        if (!passOk) {
            const attempts = (lockState?.attempts || 0) + 1;
            const lockUntil = attempts >= 3 ? (now + 15 * 60 * 1000) : 0;
            factoryResetLocks.set(lockKey, { attempts, lockedUntil: lockUntil });
            if (lockUntil) {
                await auditLogger.log({
                    actorId: lockKey,
                    actorRole: 'admin',
                    action: 'FACTORY_RESET_LOCKED',
                    entityType: 'database',
                    entityId: 'security_lock',
                    summary: 'Factory reset security locked for 15 minutes after 3 consecutive wrong passwords'
                }).catch(() => {});
                throw new AppError('Security lock triggered: 3 failed password attempts. Locked for 15 minutes.', 429);
            }
            throw new AppError(`Admin password is incorrect (${attempts}/3 attempts before 15-min lock).`, 403);
        }
        factoryResetLocks.delete(lockKey);
    }

    async restoreDatabaseBackup(backupId, adminUser) {
        try {
            await this._assertSuperAdminActive(adminUser);
            const out = await backupManager.restoreFromBackup(backupId, adminUser?.userId || 'admin');
            await cache.delPattern('*');
            eventBus.publish('system:reloaded', { action: 'restore', backupId }, { broadcastWs: true });
            return out;
        } catch (err) {
            if (err instanceof AppError) throw err;
            throw new AppError(err.message, 400);
        }
    }

    async restoreDatabaseFromUpload({ fileName, fileBase64 }, adminUser) {
        try {
            await this._assertSuperAdminActive(adminUser);
            const out = await backupManager.restoreFromUpload({ fileName, fileBase64 }, adminUser?.userId || 'admin');
            await cache.delPattern('*');
            eventBus.publish('system:reloaded', { action: 'restore_upload', backupId: out?.backupId || null }, { broadcastWs: true });
            return out;
        } catch (err) {
            if (err instanceof AppError) throw err;
            const msg = String(err.message || '');
            const isSafeClientErr = /valid base64|empty|format|decrypt|checksum|signature|integrity|sqlite|postgres/i.test(msg);
            throw new AppError(isSafeClientErr ? msg.replace(/[A-Za-z]:\\[^\s]+|\/var\/[^\s]+/g, '[redacted-path]') : 'Uploaded backup file is invalid or corrupted.', 400);
        }
    }

    async _executeWipeTransaction({ scope = 'operational', preWipeBackup, adminUser }) {
        const isFactoryReset = scope === 'factory_reset';
        const tablesToWipe = [
            'payments',
            'booking_assignments',
            'customer_activities',
            'reviews',
            'notifications',
            'sms_logs',
            'otp_codes',
            'email_logs',
            'payouts',
            'partner_subscriptions',
            'bookings',
            'drivers',
            'inventory',
            'organizations',
            'vouchers',
            'voucher_redemptions',
            'customer_journey_events',
            'customer_journey_sessions'
        ];
        if (isFactoryReset) {
            tablesToWipe.push('email_campaigns');
        }

        const deletedCounts = {};
        await db.transaction(async (tx) => {
            if (!db.isPostgres()) {
                await tx.execute('PRAGMA defer_foreign_keys = ON');
            }
            for (const tbl of tablesToWipe) {
                if (!db.isPostgres()) {
                    const exists = await tx.queryOne("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [tbl]);
                    if (!exists) continue;
                }
                const cntRow = await tx.queryOne(`SELECT COUNT(*) AS c FROM "${tbl}"`).catch(() => ({ c: 0 }));
                await tx.execute(`DELETE FROM "${tbl}"`);
                deletedCounts[tbl] = Number(cntRow?.c || 0);
            }
            // Delete non-Super-Admin users BEFORE subordinate staff_members so nobody can re-escalate post-wipe
            const nonSuperAdmins = await tx.queryAll(
                `SELECT u.id FROM users u
                 LEFT JOIN staff_members s ON s.userId = u.id
                 WHERE u.id != ?
                   AND (u.role != 'admin' OR COALESCE(s.role, '') != 'Super Admin')
                   AND LOWER(COALESCE(u.username, '')) != 'admin'
                   AND u.id != 'usr-admin-1'`,
                [adminUser.userId]
            ).catch(() => []);
            const nonSuperIds = nonSuperAdmins.map(r => r.id).filter(Boolean);
            if (nonSuperIds.length > 0) {
                const ph = nonSuperIds.map(() => '?').join(', ');
                await tx.execute(`DELETE FROM users WHERE id IN (${ph})`, nonSuperIds);
                deletedCounts.nonSuperAdminUsers = nonSuperIds.length;
            } else {
                const nonAdminRow = await tx.queryOne("SELECT COUNT(*) AS c FROM users WHERE role != 'admin'").catch(() => ({ c: 0 }));
                await tx.execute("DELETE FROM users WHERE role != 'admin'");
                deletedCounts.nonSuperAdminUsers = Number(nonAdminRow?.c || 0);
            }
            await tx.execute("DELETE FROM staff_members WHERE role != 'Super Admin'");
        });

        if (isFactoryReset) {
            await platformRepo.setSetting('customerPosters', [], adminUser.userId);
            const postersDir = path.resolve(__dirname, '../../../assets/posters');
            try {
                if (fs.existsSync(postersDir)) {
                    for (const f of fs.readdirSync(postersDir)) {
                        fs.unlinkSync(path.join(postersDir, f));
                    }
                }
            } catch (_) {}
            eventBus.publish('posters:updated', { posters: [] }, { broadcastWs: true });
        }

        await cache.delPattern('*');
        eventBus.publish('system:reloaded', { action: isFactoryReset ? 'factory_reset' : 'wipe', backupId: preWipeBackup.id }, { broadcastWs: true });
        return deletedCounts;
    }

    async wipeOperationalData({ confirmBackupAck, currentPassword, confirmPhrase, stepToken }, adminUser) {
        const adminRow = await this._assertSuperAdminActive(adminUser);
        if (confirmBackupAck !== true) {
            throw new AppError('Step 1 incomplete: You must acknowledge backup creation before wiping data.', 400);
        }
        await this._verifyAdminPasswordWithLockout(adminRow, currentPassword, adminUser.userId);
        if (String(confirmPhrase || '').trim() !== 'DELETE ALL DATA') {
            throw new AppError('Step 3 failed: You must type DELETE ALL DATA exactly.', 400);
        }
        if (stepToken !== 'STEP4_CONFIRMED') {
            throw new AppError('Step 4 incomplete: Final confirmation is required.', 400);
        }

        const preWipeBackup = await backupManager.createBackup({
            triggeredBy: adminUser.userId,
            notes: 'Auto pre-wipe full backup (saved before Admin Delete All Data)'
        });

        const deletedCounts = await this._executeWipeTransaction({
            scope: 'operational',
            preWipeBackup,
            adminUser
        });

        await auditLogger.log({
            actorId: adminUser.userId,
            actorRole: 'admin',
            action: 'FULL_DATA_WIPED_WITH_BACKUP',
            entityType: 'database',
            entityId: preWipeBackup.id,
            summary: `Admin wiped all operational data after 4-step verification. Pre-wipe backup saved: ${preWipeBackup.fileName}`,
            metadata: { backupId: preWipeBackup.id, deletedCounts }
        });

        return {
            wiped: true,
            backupId: preWipeBackup.id,
            backupFileName: preWipeBackup.fileName,
            deletedCounts
        };
    }

    async requestFactoryResetChallenge({ scope = 'operational', currentPassword }, adminUser) {
        const adminRow = await this._assertSuperAdminActive(adminUser);
        await this._verifyAdminPasswordWithLockout(adminRow, currentPassword, adminUser.userId);

        const now = Date.now();
        const rawCd = process.env.FACTORY_RESET_COOLDOWN_MS;
        const cooldownMs = (rawCd !== undefined && rawCd !== '' && !Number.isNaN(Number(rawCd)))
            ? Math.max(0, Number(rawCd))
            : 5000;
        const challengeId = `frc-${randomUUID()}`;
        const challengeCode = `FR-${randomBytes(3).toString('hex').toUpperCase()}`;

        let emailOtpRequired = false;
        let emailOtpHash = null;
        let emailSentToMasked = null;

        if (emailService.isConfigured() && adminRow.email) {
            const rawOtp = String(Math.floor(100000 + Math.random() * 900000));
            emailOtpHash = createHash('sha256').update(rawOtp).digest('hex');
            emailOtpRequired = true;
            emailSentToMasked = maskEmail(adminRow.email);
            await emailService.sendMail({
                to: adminRow.email,
                subject: `Rownaa Security Alert: Factory Reset Verification Code (${rawOtp})`,
                text: `Your single-use Factory Reset security OTP is ${rawOtp}. Challenge Code: ${challengeCode}. Scope: ${scope}. Expires in 10 minutes.`,
                html: `<div style="font-family:Inter,Arial,sans-serif;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;">
                    <h2 style="margin:0 0 8px;color:#f87171;">High-Security Factory Reset Verification</h2>
                    <p style="margin:0 0 16px;color:#cbd5e1;">A Super Admin initiated a <strong>${scope === 'factory_reset' ? 'Full Factory Reset' : 'Operational Data Wipe'}</strong>.</p>
                    <div style="font-size:28px;font-weight:800;letter-spacing:6px;padding:14px 20px;background:#1e293b;border:1px solid #ef4444;border-radius:8px;display:inline-block;color:#ffffff;">${rawOtp}</div>
                    <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Challenge Code: ${challengeCode} · Expires in 10 minutes. If this was not you, change your admin password immediately.</p>
                </div>`,
                purpose: 'factory_reset_otp',
                userId: adminRow.id
            });
        }

        // Purge expired challenges before inserting new one
        for (const [k, v] of factoryResetChallenges.entries()) {
            if (v.expiresAt < now) factoryResetChallenges.delete(k);
        }

        const record = {
            challengeId,
            adminId: adminUser.userId,
            scope,
            challengeCode,
            emailOtpRequired,
            emailOtpHash,
            minExecuteAfter: now + cooldownMs,
            expiresAt: now + 10 * 60 * 1000,
            used: false
        };
        factoryResetChallenges.set(challengeId, record);

        await auditLogger.log({
            actorId: adminUser.userId,
            actorRole: 'admin',
            action: 'FACTORY_RESET_CHALLENGE_ISSUED',
            entityType: 'database',
            entityId: challengeId,
            summary: `Issued 5-Gate Factory Reset challenge (${scope}) for ${adminRow.username}`
        }).catch(() => {});

        return {
            challengeId,
            challengeCode,
            scope,
            cooldownSeconds: Math.ceil(cooldownMs / 1000),
            minExecuteAfter: new Date(record.minExecuteAfter).toISOString(),
            expiresAt: new Date(record.expiresAt).toISOString(),
            emailOtpRequired,
            emailSentToMasked
        };
    }

    async executeFactoryReset({ scope = 'operational', challengeId, challengeCode, currentPassword, confirmPhrase, confirmBackupAck, emailOtp }, adminUser) {
        const adminRow = await this._assertSuperAdminActive(adminUser);
        if (confirmBackupAck !== true) {
            throw new AppError('Gate 1 failed: Mandatory encrypted pre-reset backup acknowledgment is required.', 400);
        }
        await this._verifyAdminPasswordWithLockout(adminRow, currentPassword, adminUser.userId);

        const challenge = factoryResetChallenges.get(challengeId);
        const now = Date.now();
        if (!challenge || challenge.used || challenge.adminId !== adminUser.userId || challenge.expiresAt < now) {
            throw new AppError('Gate 3 failed: Security challenge is invalid, expired, or already used.', 400);
        }
        if (challenge.scope !== scope) {
            throw new AppError('Gate 3 failed: Scope does not match the issued security challenge.', 400);
        }
        if (now < challenge.minExecuteAfter) {
            const remainSec = Math.max(1, Math.ceil((challenge.minExecuteAfter - now) / 1000));
            throw new AppError(`Security cooldown active: please wait ${remainSec} more second(s) before confirming destructive reset.`, 400);
        }
        if (String(challengeCode || '').trim().toUpperCase() !== challenge.challengeCode) {
            throw new AppError('Gate 3 failed: Dynamic security challenge code does not match.', 403);
        }
        if (challenge.emailOtpRequired) {
            const otpHash = createHash('sha256').update(String(emailOtp || '').trim()).digest('hex');
            if (!emailOtp || otpHash !== challenge.emailOtpHash) {
                throw new AppError('Gate 4 failed: Invalid Email OTP verification code.', 403);
            }
        }
        if (String(confirmPhrase || '').trim() !== 'FACTORY RESET ROWNAA') {
            throw new AppError('Gate 4 failed: Confirmation phrase must match "FACTORY RESET ROWNAA" exactly.', 400);
        }

        challenge.used = true;
        factoryResetChallenges.delete(challengeId);

        // Gate 5: Create encrypted pre-reset snapshot BEFORE clearing tables
        const preWipeBackup = await backupManager.createBackup({
            triggeredBy: adminUser.userId,
            notes: `Mandatory Encrypted Pre-Reset Snapshot (${scope})`
        });

        const deletedCounts = await this._executeWipeTransaction({
            scope,
            preWipeBackup,
            adminUser
        });

        await auditLogger.log({
            actorId: adminUser.userId,
            actorRole: 'admin',
            action: 'FACTORY_RESET_EXECUTED_WITH_BACKUP',
            entityType: 'database',
            entityId: preWipeBackup.id,
            summary: `Executed 5-Gate ${scope === 'factory_reset' ? 'Full Factory Reset' : 'Operational Wipe'}. Backup: ${preWipeBackup.fileName}`,
            metadata: { scope, challengeId, backupId: preWipeBackup.id, deletedCounts }
        });

        return {
            resetExecuted: true,
            scope,
            backupId: preWipeBackup.id,
            backupFileName: preWipeBackup.fileName,
            deletedCounts
        };
    }

    async getDatabaseBackupFile(backupId, adminUser) {
        const fs = require('fs');
        const target = (!backupId || backupId === 'latest')
            ? await db.queryOne("SELECT * FROM backup_runs WHERE type = 'hot_backup' AND status = 'success' ORDER BY createdAt DESC LIMIT 1")
            : await db.queryOne("SELECT * FROM backup_runs WHERE id = ? AND type = 'hot_backup' AND status = 'success'", [backupId]);
        if (!target || !target.filePath || !fs.existsSync(target.filePath)) {
            throw new AppError('Backup snapshot file not found', 404);
        }
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'BACKUP_DOWNLOADED',
            entityType: 'database',
            entityId: target.id,
            summary: `Admin downloaded encrypted backup snapshot ${target.fileName}`
        });
        return { filePath: target.filePath, fileName: target.fileName };
    }

    async listAuditLogs(filters = {}) {
        return await auditLogger.list(filters);
    }

    // --- Live Urgent Operational Alerts (No Hardcoded Fake Plates) ---
    async getUrgentAlerts() {
        const alerts = [];
        const now = Date.now();
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

        // 1. Check expiring / expired vehicle documents in SQLite
        const vehicles = await db.queryAll("SELECT id, name, registration, documentsJson, approvalStatus FROM inventory WHERE deletedAt IS NULL");
        for (const v of vehicles) {
            if (v.approvalStatus === 'pending') {
                alerts.push({
                    type: 'pending_vehicle',
                    severity: 'warning',
                    title: `Vehicle Pending Approval: ${v.name} (${v.registration || 'Plate N/A'})`,
                    message: `Vehicle "${v.name}" is awaiting Admin document verification before dispatch.`,
                    targetTab: 'regs',
                    entityId: v.id
                });
            }
            if (v.documentsJson) {
                try {
                    const docs = JSON.parse(v.documentsJson);
                    for (const [docKey, docVal] of Object.entries(docs || {})) {
                        if (docVal && docVal.expiry) {
                            const expMs = Date.parse(docVal.expiry);
                            if (!isNaN(expMs)) {
                                const diffDays = Math.ceil((expMs - now) / (24 * 60 * 60 * 1000));
                                if (diffDays <= 30) {
                                    const label = docKey.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
                                    alerts.push({
                                        type: 'doc_expiry',
                                        severity: diffDays <= 0 ? 'danger' : 'warning',
                                        title: diffDays <= 0
                                            ? `${label} Expired: ${v.registration || v.name}`
                                            : `${label} Expiring (${diffDays}d): ${v.registration || v.name}`,
                                        message: `${label} for ${v.name} (${v.registration || 'N/A'}) ${diffDays <= 0 ? 'expired on' : 'expires on'} ${docVal.expiry}.`,
                                        targetTab: 'regs',
                                        entityId: v.id
                                    });
                                }
                            }
                        }
                    }
                } catch (_) {}
            }
        }

        // 2. Check pending drivers
        const pendingDrivers = await db.queryAll("SELECT id, name, phone FROM drivers WHERE approvalStatus = 'pending' AND deletedAt IS NULL");
        for (const d of pendingDrivers) {
            alerts.push({
                type: 'pending_driver',
                severity: 'warning',
                title: `Driver Approval Needed: ${d.name}`,
                message: `Chauffeur ${d.name} (${d.phone}) is pending license & NID approval.`,
                targetTab: 'regs',
                entityId: d.id
            });
        }

        // 3. Check expiring partner subscriptions
        const subs = await platformRepo.listPartnerSubscriptions();
        for (const s of subs) {
            if (s.expiresAt && s.expiresAt !== 'Unlimited') {
                const expMs = Date.parse(s.expiresAt);
                if (!isNaN(expMs) && expMs - now <= THIRTY_DAYS_MS) {
                    const diffDays = Math.ceil((expMs - now) / (24 * 60 * 60 * 1000));
                    alerts.push({
                        type: 'sub_expiry',
                        severity: 'warning',
                        title: `Sub Expiring: ${s.ownerName} (${diffDays <= 0 ? 'Expired' : diffDays + ' days'})`,
                        message: `${s.ownerName} (${s.planName}) subscription expires on ${s.expiresAt}.`,
                        targetTab: 'subs',
                        entityId: s.id,
                        ownerName: s.ownerName
                    });
                }
            }
        }

        return alerts.slice(0, 15);
    }

    async uploadSitePhoto({ key, dataUrl }, adminUser) {
        const allowedKeys = Object.keys(DEFAULT_SETTINGS.sitePhotos);
        if (!key || !allowedKeys.includes(key)) {
            throw new AppError('Invalid website photo slot key.', 400);
        }
        const mediaDir = path.resolve(__dirname, '../../../assets/site-media');
        if (!fs.existsSync(mediaDir)) {
            fs.mkdirSync(mediaDir, { recursive: true });
        }

        // Remove any previous custom file for this slot
        for (const f of fs.readdirSync(mediaDir)) {
            if (f.startsWith(`${key}-`)) {
                fs.unlinkSync(path.join(mediaDir, f));
            }
        }

        let publicUrl = '';
        if (dataUrl && String(dataUrl).trim()) {
            const match = String(dataUrl).trim().match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
            if (!match) {
                throw new AppError('Only PNG, JPG, or WebP images are permitted.', 400);
            }
            const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
            const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
            if (!buf.length || buf.length > 10 * 1024 * 1024) {
                throw new AppError('Image size must be between 1 byte and 10 MB.', 400);
            }
            const fileName = `${key}-${Date.now()}.${ext}`;
            fs.writeFileSync(path.join(mediaDir, fileName), buf);
            publicUrl = `/assets/site-media/${fileName}`;
        }

        const settings = await this.updateSettings({ sitePhotos: { [key]: publicUrl } }, adminUser);
        return { key, url: publicUrl, sitePhotos: settings.sitePhotos };
    }

    _savePosterDataUrl(posterId, dataUrl) {
        const match = String(dataUrl || '').trim().match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (!match) {
            throw new AppError('Only PNG, JPG, or WebP poster images are permitted.', 400);
        }
        const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
        const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
        if (!buf.length || buf.length > 8 * 1024 * 1024) {
            throw new AppError('Poster image size must be between 1 byte and 8 MB.', 400);
        }
        const postersDir = path.resolve(__dirname, '../../../assets/posters');
        if (!fs.existsSync(postersDir)) {
            fs.mkdirSync(postersDir, { recursive: true });
        }
        for (const f of fs.readdirSync(postersDir)) {
            if (f.startsWith(`${posterId}-`)) {
                try { fs.unlinkSync(path.join(postersDir, f)); } catch (_) {}
            }
        }
        const fileName = `${posterId}-${Date.now()}.${ext}`;
        fs.writeFileSync(path.join(postersDir, fileName), buf);
        return `/assets/posters/${fileName}`;
    }

    _deletePosterLocalFiles(posterId) {
        try {
            const postersDir = path.resolve(__dirname, '../../../assets/posters');
            if (!fs.existsSync(postersDir)) return;
            for (const f of fs.readdirSync(postersDir)) {
                if (f.startsWith(`${posterId}-`)) {
                    fs.unlinkSync(path.join(postersDir, f));
                }
            }
        } catch (_) {}
    }

    async listCustomerPosters({ includeInactive = false, includeTrashed = false } = {}) {
        const settings = await this.getSettings();
        const raw = Array.isArray(settings.customerPosters) ? [...settings.customerPosters] : [];
        const posters = includeTrashed ? raw : raw.filter(p => !p.deletedAt);
        posters.sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
        return includeInactive ? posters : posters.filter(p => p.isActive !== false);
    }

    async createCustomerPoster(payload, adminUser) {
        const posters = await this.listCustomerPosters({ includeInactive: true });
        const id = `poster-${randomUUID().slice(0, 8)}`;
        const now = new Date().toISOString();

        let imageUrl = '';
        if (payload.imageDataUrl && String(payload.imageDataUrl).trim().startsWith('data:image/')) {
            imageUrl = this._savePosterDataUrl(id, payload.imageDataUrl);
        } else if (payload.imageUrl && String(payload.imageUrl).trim().startsWith('data:image/')) {
            imageUrl = this._savePosterDataUrl(id, payload.imageUrl);
        } else {
            imageUrl = String(payload.imageUrl || '').trim().slice(0, 500);
        }

        if (!imageUrl) {
            throw new AppError('A valid poster image is required.', 400);
        }

        const poster = {
            id,
            title: String(payload.title || '').trim().slice(0, 120),
            subtitle: String(payload.subtitle || '').trim().slice(0, 220),
            badge: String(payload.badge || 'PROMO').trim().slice(0, 40),
            imageUrl,
            actionType: payload.actionType || 'service',
            actionValue: String(payload.actionValue || 'airport').trim().slice(0, 500),
            sortOrder: Number.isFinite(Number(payload.sortOrder)) ? Number(payload.sortOrder) : (posters.length + 1),
            isActive: payload.isActive !== false,
            createdAt: now,
            updatedAt: now
        };

        const nextList = [...posters, poster].sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
        await platformRepo.setSetting('customerPosters', nextList, adminUser?.userId || 'admin');
        eventBus.publish('posters:updated', { posters: nextList }, { broadcastWs: true });
        eventBus.publish('settings:updated', { updatedAt: now }, { broadcastWs: true });
        return poster;
    }

    async updateCustomerPoster(id, payload, adminUser) {
        const posters = await this.listCustomerPosters({ includeInactive: true });
        const idx = posters.findIndex(p => p.id === id);
        if (idx < 0) {
            throw new AppError('Customer poster not found', 404);
        }
        const existing = posters[idx];
        const now = new Date().toISOString();

        let nextImageUrl = existing.imageUrl;
        if (payload.imageDataUrl && String(payload.imageDataUrl).trim().startsWith('data:image/')) {
            nextImageUrl = this._savePosterDataUrl(id, payload.imageDataUrl);
        } else if (payload.imageUrl !== undefined) {
            const rawImg = String(payload.imageUrl || '').trim();
            if (rawImg.startsWith('data:image/')) {
                nextImageUrl = this._savePosterDataUrl(id, rawImg);
            } else if (rawImg) {
                nextImageUrl = rawImg.slice(0, 500);
            }
        }

        const updated = {
            ...existing,
            title: payload.title !== undefined ? String(payload.title).trim().slice(0, 120) : existing.title,
            subtitle: payload.subtitle !== undefined ? String(payload.subtitle).trim().slice(0, 220) : existing.subtitle,
            badge: payload.badge !== undefined ? String(payload.badge).trim().slice(0, 40) : existing.badge,
            imageUrl: nextImageUrl,
            actionType: payload.actionType !== undefined ? payload.actionType : existing.actionType,
            actionValue: payload.actionValue !== undefined ? String(payload.actionValue).trim().slice(0, 500) : existing.actionValue,
            sortOrder: payload.sortOrder !== undefined ? Number(payload.sortOrder) : existing.sortOrder,
            isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive,
            updatedAt: now
        };

        const nextList = posters.map((p, i) => (i === idx ? updated : p))
            .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
        await platformRepo.setSetting('customerPosters', nextList, adminUser?.userId || 'admin');
        eventBus.publish('posters:updated', { posters: nextList }, { broadcastWs: true });
        eventBus.publish('settings:updated', { updatedAt: now }, { broadcastWs: true });
        return updated;
    }

    async deleteCustomerPoster(id, adminUser) {
        const allPosters = await this.listCustomerPosters({ includeInactive: true, includeTrashed: true });
        const targetIdx = allPosters.findIndex(p => p.id === id && !p.deletedAt);
        if (targetIdx < 0) {
            throw new AppError('Customer poster not found', 404);
        }
        const now = new Date().toISOString();
        const nextList = allPosters.map((p, idx) =>
            idx === targetIdx ? { ...p, deletedAt: now, deletedBy: adminUser?.userId || 'admin' } : p
        );
        await platformRepo.setSetting('customerPosters', nextList, adminUser?.userId || 'admin');
        const activeList = nextList.filter(p => !p.deletedAt);
        eventBus.publish('posters:updated', { posters: activeList.filter(p => p.isActive !== false) }, { broadcastWs: true });
        eventBus.publish('settings:updated', { updatedAt: now }, { broadcastWs: true });
        eventBus.publish('trash:updated', { action: 'trashed', entityType: 'poster', id }, { room: 'admin', broadcastWs: true });
        return { deletedPosterId: id, trashed: true, posters: activeList };
    }
}

module.exports = new PlatformService();
