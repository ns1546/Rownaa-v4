const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = process.env.NODE_ENV === 'test'
    ? path.resolve(__dirname, process.env.TEST_DB_PATH || 'rownaa.test.db')
    : (process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.resolve(__dirname, 'rownaa.db'));
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    // High-Concurrency Enterprise Pragmas (Uber/Pathao Scale SQLite WAL Mode)
    db.run('PRAGMA journal_mode = WAL;');
    db.run('PRAGMA busy_timeout = 10000;');
    db.run(process.env.NODE_ENV === 'production' ? 'PRAGMA synchronous = FULL;' : 'PRAGMA synchronous = NORMAL;');
    db.run('PRAGMA foreign_keys = ON;');
    db.run('PRAGMA temp_store = MEMORY;');
    db.run('PRAGMA cache_size = -16000;');

    // 1. Users Table
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT,
        username TEXT UNIQUE,
        password TEXT,
        role TEXT,
        status TEXT DEFAULT 'pending',
        phone TEXT,
        createdAt TEXT
    )`);
    db.run(`ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'pending'`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN phone TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN createdAt TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN organizationId TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN zones TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN payoutMethodsJson TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN email TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN emailVerified INTEGER DEFAULT 1`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN authProvider TEXT DEFAULT 'local'`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN googleId TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN tokenVersion INTEGER DEFAULT 1`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN avatar TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN welcomeEmailSentAt TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN lastMarketingEmailAt TEXT`, () => {});
    db.run(`ALTER TABLE users ADD COLUMN emailMarketingOptOut INTEGER DEFAULT 0`, () => {});

    // 1b. Organizations Table (Case 3: Organization / Rental Company)
    db.run(`CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT,
        address TEXT,
        ownerName TEXT,
        ownerPhoto TEXT,
        phone TEXT,
        altPhone TEXT,
        ownerPermanentAddress TEXT,
        ownerPresentAddress TEXT,
        tradeLicenseNumber TEXT,
        tradeLicensePhoto TEXT,
        tradeLicenseExpiry TEXT,
        ownerNidNumber TEXT,
        ownerNidFront TEXT,
        ownerNidBack TEXT,
        ownerTin TEXT,
        payoutMethod TEXT,
        payoutDetailsJson TEXT,
        registrationCase TEXT DEFAULT 'case_3',
        serviceDomain TEXT DEFAULT 'car',
        approvalStatus TEXT DEFAULT 'pending',
        registeredByAdminId TEXT,
        otpVerified INTEGER DEFAULT 0,
        createdAt TEXT,
        updatedAt TEXT
    )`);

    // 2. Bookings Table
    db.run(`CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        service TEXT,
        customerName TEXT,
        customerId TEXT,
        ownerId TEXT,
        price TEXT,
        status TEXT,
        dateTime TEXT,
        vehicle TEXT,
        pickupLocation TEXT,
        dropoffLocation TEXT,
        customerPhone TEXT,
        createdAt TEXT,
        deletedAt TEXT
    )`);
    db.run(`ALTER TABLE bookings ADD COLUMN vehicle TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN pickupLocation TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN dropoffLocation TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN customerPhone TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN driverName TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN driverPhone TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN paymentMethod TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN transactionRef TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN paymentStatus TEXT DEFAULT 'unpaid'`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN paymentMode TEXT`, () => {});

    // 3. Inventory Table
    db.run(`CREATE TABLE IF NOT EXISTS inventory (
        id TEXT PRIMARY KEY,
        name TEXT,
        category TEXT,
        image TEXT,
        seats INTEGER,
        bags INTEGER,
        hasAc BOOLEAN,
        serviceTags TEXT,
        baseRate INTEGER,
        isActive BOOLEAN,
        ownerId TEXT,
        registration TEXT,
        createdAt TEXT,
        deletedAt TEXT
    )`);
    db.run(`ALTER TABLE inventory ADD COLUMN registration TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN createdAt TEXT`, () => {});

    // 4. Notifications Table
    db.run(`CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        userId TEXT,
        title TEXT,
        message TEXT,
        type TEXT DEFAULT 'info',
        isRead BOOLEAN DEFAULT 0,
        createdAt TEXT
    )`);

    // 5. Reviews & User Experience Table
    db.run(`CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        bookingId TEXT UNIQUE,
        customerId TEXT,
        rating INTEGER,
        comment TEXT,
        sentiment TEXT DEFAULT 'positive',
        category TEXT DEFAULT 'overall',
        userFeeling TEXT,
        adminResponse TEXT,
        adminRespondedAt TEXT,
        adminRespondedBy TEXT,
        status TEXT DEFAULT 'pending_review',
        actionTaken TEXT,
        createdAt TEXT
    )`);
    db.run(`ALTER TABLE reviews ADD COLUMN sentiment TEXT DEFAULT 'positive'`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN category TEXT DEFAULT 'overall'`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN userFeeling TEXT`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN adminResponse TEXT`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN adminRespondedAt TEXT`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN adminRespondedBy TEXT`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN status TEXT DEFAULT 'pending_review'`, () => {});
    db.run(`ALTER TABLE reviews ADD COLUMN actionTaken TEXT`, () => {});

    // 6. Pricing Config Table
    db.run(`CREATE TABLE IF NOT EXISTS pricing_config (
        id TEXT PRIMARY KEY,
        configKey TEXT UNIQUE,
        configData TEXT,
        updatedAt TEXT
    )`);

    // 7. Customer Activity & Car Booking Audit Log Table
    db.run(`CREATE TABLE IF NOT EXISTS customer_activities (
        id TEXT PRIMARY KEY,
        customerId TEXT NOT NULL,
        bookingId TEXT,
        activityType TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        serviceType TEXT,
        vehicleName TEXT,
        pickupLocation TEXT,
        dropoffLocation TEXT,
        amount TEXT,
        status TEXT,
        actorId TEXT,
        actorRole TEXT,
        metadataJson TEXT,
        createdAt TEXT NOT NULL
    )`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_customer_activities_cust ON customer_activities(customerId, createdAt DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_customer_activities_bkg ON customer_activities(bookingId)`);

    // Geospatial & Telemetry Columns for Uber/Pathao Fleet Routing
    db.run(`ALTER TABLE bookings ADD COLUMN pickupLat REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN pickupLng REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN dropoffLat REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN dropoffLng REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN distanceKm REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN estimatedMinutes INTEGER`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN surgeMultiplier REAL DEFAULT 1.0`, () => {});

    db.run(`ALTER TABLE inventory ADD COLUMN lat REAL`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN lng REAL`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN currentZone TEXT`, () => {});

    // 3-Case Fleet Registry & Approval Extensions on Inventory
    db.run(`ALTER TABLE inventory ADD COLUMN organizationId TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN vehicleType TEXT DEFAULT 'car'`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN registrationCase TEXT DEFAULT 'case_3'`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN primaryDriverId TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN approvalStatus TEXT DEFAULT 'approved'`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN adminCategoryOverride TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN model TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN year TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN color TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN equipmentChecklist TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN photosJson TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN documentsJson TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerName TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerPhone TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerPhoto TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerPermanentAddress TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerPresentAddress TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerNidNumber TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerNidFront TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerNidBack TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN ownerTin TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN payoutMethod TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN payoutDetailsJson TEXT`, () => {});
    db.run(`ALTER TABLE inventory ADD COLUMN registeredByAdminId TEXT`, () => {});

    // Event/Wedding, Ambulance & Multi-Car Extensions on Bookings
    db.run(`ALTER TABLE bookings ADD COLUMN serviceType TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN subType TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN vehicleId TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN driverId TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN organizationId TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN isReplacementDriver INTEGER DEFAULT 0`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN isInsideDhaka INTEGER`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN totalCars INTEGER DEFAULT 1`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN approximateGuestCount INTEGER`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN quoteStatus TEXT DEFAULT 'priced'`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN carFare REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN decorationTier TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN decorationCharge REAL DEFAULT 0`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN advancePercent REAL DEFAULT 0`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN advanceAmount REAL DEFAULT 0`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN driverBalance REAL DEFAULT 0`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN customerTotalPrice REAL`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN linkedBookingId TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN ambulanceCategoryId TEXT`, () => {});
    db.run(`ALTER TABLE bookings ADD COLUMN metadataJson TEXT`, () => {});

    // 7. Drivers Table (Enterprise Chauffeur Registry)
    db.run(`CREATE TABLE IF NOT EXISTS drivers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        licenseNumber TEXT,
        nidNumber TEXT,
        vehicleAssigned TEXT,
        status TEXT DEFAULT 'available',
        rating REAL DEFAULT 5.0,
        totalTrips INTEGER DEFAULT 0,
        createdAt TEXT
    )`);
    db.run(`ALTER TABLE drivers ADD COLUMN organizationId TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN ownerId TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN userId TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN vehicleId TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN registrationCase TEXT DEFAULT 'case_3'`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN approvalStatus TEXT DEFAULT 'approved'`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN isOwnerDriver INTEGER DEFAULT 0`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN photo TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN permanentAddress TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN presentAddress TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN nidFront TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN nidBack TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN licensePhoto TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN licenseExpiry TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN emergencyPhone TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN payoutMethod TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN payoutDetailsJson TEXT`, () => {});
    db.run(`ALTER TABLE drivers ADD COLUMN tinNumber TEXT`, () => {});

    // 7b. Booking Assignments Table (Multi-Car & Driver Assignment Slots)
    db.run(`CREATE TABLE IF NOT EXISTS booking_assignments (
        id TEXT PRIMARY KEY,
        bookingId TEXT NOT NULL,
        rowIndex INTEGER DEFAULT 0,
        slotIndex INTEGER DEFAULT 0,
        requestedCategory TEXT,
        vehicleId TEXT,
        vehicleName TEXT,
        driverId TEXT,
        driverName TEXT,
        driverPhone TEXT,
        organizationId TEXT,
        ownerId TEXT,
        isReplacementDriver INTEGER DEFAULT 0,
        rowCarFare REAL DEFAULT 0,
        status TEXT DEFAULT 'pending',
        createdAt TEXT,
        updatedAt TEXT
    )`);

    // 8. SMS Gateway Dispatch Log Table
    db.run(`CREATE TABLE IF NOT EXISTS sms_logs (
        id TEXT PRIMARY KEY,
        recipient TEXT NOT NULL,
        recipientRole TEXT,
        message TEXT NOT NULL,
        type TEXT DEFAULT 'booking_confirmation',
        bookingId TEXT,
        status TEXT DEFAULT 'Delivered',
        createdAt TEXT
    )`);

    // 9. Subscription Plans Table (Partner Tiers)
    db.run(`CREATE TABLE IF NOT EXISTS subscription_plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price TEXT NOT NULL,
        duration TEXT DEFAULT '1 Month',
        carLimit TEXT DEFAULT 'Unlimited',
        priority TEXT DEFAULT 'Standard (0)',
        status TEXT DEFAULT 'Active',
        createdAt TEXT,
        updatedAt TEXT
    )`);

    // 10. Partner Subscriptions Ledger
    db.run(`CREATE TABLE IF NOT EXISTS partner_subscriptions (
        id TEXT PRIMARY KEY,
        ownerId TEXT,
        ownerName TEXT NOT NULL,
        planId TEXT,
        planName TEXT NOT NULL,
        startedAt TEXT,
        expiresAt TEXT,
        status TEXT DEFAULT 'Active',
        lastRemindedAt TEXT,
        createdAt TEXT
    )`);

    // 11. Platform Settings & CMS Table
    db.run(`CREATE TABLE IF NOT EXISTS platform_settings (
        settingKey TEXT PRIMARY KEY,
        valueJson TEXT NOT NULL,
        updatedAt TEXT,
        updatedBy TEXT
    )`);

    // 12. Enterprise Staff Access Control Table
    db.run(`CREATE TABLE IF NOT EXISTS staff_members (
        id TEXT PRIMARY KEY,
        userId TEXT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL,
        permissions TEXT,
        hub TEXT DEFAULT 'Dhaka Central Hub',
        status TEXT DEFAULT 'Active',
        createdAt TEXT
    )`);

    // 13. Owner Payouts Settlement Ledger
    db.run(`CREATE TABLE IF NOT EXISTS payouts (
        id TEXT PRIMARY KEY,
        bookingId TEXT UNIQUE NOT NULL,
        ownerId TEXT,
        carFare REAL DEFAULT 0,
        commission REAL DEFAULT 0,
        netAmount REAL DEFAULT 0,
        method TEXT DEFAULT 'Bank/bKash',
        reference TEXT,
        status TEXT DEFAULT 'Paid',
        paidAt TEXT,
        paidBy TEXT,
        createdAt TEXT
    )`);

    // 14. Customer Payments Ledger (Manual Verification & Automated Gateways)
    db.run(`CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        bookingId TEXT NOT NULL,
        customerId TEXT,
        amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'BDT',
        mode TEXT NOT NULL DEFAULT 'manual',
        provider TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'initiated',
        senderPhone TEXT,
        transactionId TEXT,
        gatewaySessionKey TEXT,
        gatewayValId TEXT,
        gatewayUrl TEXT,
        proofNote TEXT,
        rawCallbackJson TEXT,
        verifiedBy TEXT,
        verifiedAt TEXT,
        rejectionReason TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
    )`);

    // 15. One-Time Verification & Password Reset Codes (Hashed SHA-256)
    db.run(`CREATE TABLE IF NOT EXISTS otp_codes (
        id TEXT PRIMARY KEY,
        userId TEXT,
        email TEXT NOT NULL,
        purpose TEXT NOT NULL,
        codeHash TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        expiresAt TEXT NOT NULL,
        usedAt TEXT,
        createdAt TEXT NOT NULL
    )`);

    // 16. Official Outbound Email Audit Log
    db.run(`CREATE TABLE IF NOT EXISTS email_logs (
        id TEXT PRIMARY KEY,
        recipient TEXT NOT NULL,
        subject TEXT NOT NULL,
        purpose TEXT NOT NULL,
        status TEXT NOT NULL,
        errorMessage TEXT,
        templateId TEXT,
        userId TEXT,
        htmlPreview TEXT,
        createdAt TEXT NOT NULL
    )`);
    db.run(`ALTER TABLE email_logs ADD COLUMN templateId TEXT`, () => {});
    db.run(`ALTER TABLE email_logs ADD COLUMN userId TEXT`, () => {});
    db.run(`ALTER TABLE email_logs ADD COLUMN htmlPreview TEXT`, () => {});

    // 16b. Editable Email Engine Templates (Admin Studio & Automation)
    db.run(`CREATE TABLE IF NOT EXISTS email_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'marketing',
        designStyle TEXT NOT NULL DEFAULT 'editorial_pastel',
        subject TEXT NOT NULL,
        preheader TEXT,
        badgeText TEXT,
        headline TEXT NOT NULL,
        subheadline TEXT,
        bodyText TEXT,
        promoCode TEXT,
        ctaText TEXT,
        ctaUrl TEXT,
        heroImageUrl TEXT,
        accentColor TEXT,
        isEnabled INTEGER DEFAULT 1,
        customBlocksJson TEXT,
        updatedAt TEXT NOT NULL
    )`);

    // 17. Immutable Administrative & Security Audit Trail
    db.run(`CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actorId TEXT NOT NULL,
        actorRole TEXT NOT NULL,
        action TEXT NOT NULL,
        entityType TEXT NOT NULL,
        entityId TEXT,
        summary TEXT,
        metadataJson TEXT,
        ip TEXT,
        createdAt TEXT NOT NULL
    )`);

    // 18. Automated Hot Backups & Disaster Recovery Drill Ledger
    db.run(`CREATE TABLE IF NOT EXISTS backup_runs (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'hot_backup',
        engine TEXT NOT NULL,
        fileName TEXT,
        filePath TEXT,
        bytes INTEGER DEFAULT 0,
        sha256 TEXT,
        encrypted INTEGER DEFAULT 1,
        integrityStatus TEXT DEFAULT 'verified',
        status TEXT NOT NULL DEFAULT 'success',
        durationMs INTEGER DEFAULT 0,
        triggeredBy TEXT,
        notes TEXT,
        createdAt TEXT NOT NULL
    )`);

    // Indexes for high performance & geospatial queries
    db.run(`CREATE INDEX IF NOT EXISTS idx_payouts_bookingId ON payouts(bookingId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_payouts_ownerId ON payouts(ownerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_payments_bookingId ON payments(bookingId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_payments_customerId ON payments(customerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status)`);
    db.run(`DROP INDEX IF EXISTS idx_payments_provider_trxid`);
    db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_trxid ON payments(provider, transactionId) WHERE transactionId IS NOT NULL AND status <> 'rejected'`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_audit_logs_createdAt ON audit_logs(createdAt DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entityType, entityId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_backup_runs_createdAt ON backup_runs(createdAt DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_codes(email, purpose, createdAt DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_email_logs_recipient ON email_logs(recipient, createdAt DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_partner_subs_ownerId ON partner_subscriptions(ownerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_staff_email ON staff_members(email)`);

    // Seed default subscription plans if fresh
    db.get('SELECT COUNT(*) as count FROM subscription_plans', (err, row) => {
        if (!err && (!row || row.count === 0)) {
            const now = new Date().toISOString();
            const seedPlans = [
                ['plan-1', 'Base Tier', 'Free', 'Unlimited', '3 Cars', 'Standard (0)', 'Active', now, now],
                ['plan-2', 'Premium Agency', '৳ 1,500', '1 Month', 'Unlimited', 'VIP Priority (+10)', 'Active', now, now],
                ['plan-3', 'Corporate Fleet Partner', '৳ 3,500', '3 Months', '25 Cars', 'High (+5)', 'Active', now, now]
            ];
            const stmt = db.prepare('INSERT OR IGNORE INTO subscription_plans (id, name, price, duration, carLimit, priority, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
            seedPlans.forEach(p => stmt.run(p));
            stmt.finalize();
        }
    });

    // Seed default Super Admin staff record if fresh
    db.get('SELECT COUNT(*) as count FROM staff_members', (err, row) => {
        if (!err && (!row || row.count === 0)) {
            const now = new Date().toISOString();
            db.run(
                `INSERT OR IGNORE INTO staff_members (id, userId, name, email, role, permissions, hub, status, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ['stf-001', 'admin-1', 'System Admin', 'admin@rownaa.com', 'Super Admin', 'Full System Access', 'Headquarters', 'Active', now]
            );
        }
    });
    db.run(`CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_organizations_registrationCase ON organizations(registrationCase)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_bookings_customerId ON bookings(customerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_bookings_ownerId ON bookings(ownerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_inventory_ownerId ON inventory(ownerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_inventory_zone ON inventory(currentZone)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_inventory_approvalStatus ON inventory(approvalStatus)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_inventory_organizationId ON inventory(organizationId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_notifications_userId ON notifications(userId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_reviews_bookingId ON reviews(bookingId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers(status)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_drivers_organizationId ON drivers(organizationId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_booking_assignments_bookingId ON booking_assignments(bookingId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_booking_assignments_ownerId ON booking_assignments(ownerId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_sms_logs_createdAt ON sms_logs(createdAt)`);

    // 19. Admin-Managed Vouchers & Redemptions
    db.run(`CREATE TABLE IF NOT EXISTS vouchers (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        badgeText TEXT,
        discountType TEXT NOT NULL DEFAULT 'flat',
        discountValue REAL NOT NULL DEFAULT 0,
        maxDiscount REAL DEFAULT 0,
        minFare REAL DEFAULT 0,
        applicableServices TEXT DEFAULT 'all',
        firstRideOnly INTEGER DEFAULT 0,
        usageLimitTotal INTEGER DEFAULT 0,
        usageLimitPerUser INTEGER DEFAULT 0,
        usedCount INTEGER DEFAULT 0,
        startsAt TEXT,
        expiresAt TEXT,
        isActive INTEGER DEFAULT 1,
        isPublicInHub INTEGER DEFAULT 1,
        createdBy TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT
    )`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_vouchers_code ON vouchers(code)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_vouchers_active ON vouchers(isActive)`);

    db.run(`CREATE TABLE IF NOT EXISTS voucher_redemptions (
        id TEXT PRIMARY KEY,
        voucherId TEXT NOT NULL,
        code TEXT NOT NULL,
        userId TEXT,
        bookingId TEXT,
        discountAmount REAL DEFAULT 0,
        createdAt TEXT NOT NULL
    )`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_vid ON voucher_redemptions(voucherId)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_user ON voucher_redemptions(userId)`);

    // 20. Customer Journey, Funnel & Drop-Off Analytics Tables
    db.run(`CREATE TABLE IF NOT EXISTS customer_journey_sessions (
        session_id TEXT PRIMARY KEY,
        customer_id TEXT,
        lead_name TEXT,
        lead_phone TEXT,
        lead_email TEXT,
        entry_page TEXT,
        current_page TEXT,
        last_section TEXT,
        furthest_stage TEXT DEFAULT 'visit',
        furthest_stage_rank INTEGER DEFAULT 1,
        service_interest TEXT,
        vehicle_interest TEXT,
        pickup_interest TEXT,
        dropoff_interest TEXT,
        estimated_fare TEXT,
        last_error TEXT,
        outcome TEXT DEFAULT 'active',
        outreach_status TEXT DEFAULT 'uncontacted',
        drop_reason TEXT,
        admin_note TEXT,
        contacted_by TEXT,
        contacted_at TEXT,
        device_type TEXT DEFAULT 'desktop',
        referrer TEXT,
        page_views INTEGER DEFAULT 1,
        events_count INTEGER DEFAULT 1,
        duration_seconds INTEGER DEFAULT 0,
        booking_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cjs_customer ON customer_journey_sessions(customer_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cjs_outcome ON customer_journey_sessions(outcome, updated_at DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cjs_section ON customer_journey_sessions(last_section)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cjs_stage_rank ON customer_journey_sessions(furthest_stage_rank)`);

    db.run(`CREATE TABLE IF NOT EXISTS customer_journey_events (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        customer_id TEXT,
        page TEXT NOT NULL,
        section TEXT NOT NULL,
        stage TEXT NOT NULL,
        event_type TEXT NOT NULL,
        label TEXT,
        metadata_json TEXT,
        created_at TEXT NOT NULL
    )`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cje_session ON customer_journey_events(session_id, created_at ASC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_cje_customer ON customer_journey_events(customer_id, created_at DESC)`);

    // 21. System-Wide Soft-Delete & Trash Recovery Columns (deletedAt, deletedBy)
    const softDeleteTables = [
        'bookings',
        'inventory',
        'drivers',
        'organizations',
        'users',
        'payments',
        'vouchers',
        'reviews',
        'notifications',
        'customer_journey_sessions'
    ];
    softDeleteTables.forEach((tbl) => {
        db.run(`ALTER TABLE ${tbl} ADD COLUMN deletedAt TEXT`, () => {});
        db.run(`ALTER TABLE ${tbl} ADD COLUMN deletedBy TEXT`, () => {});
    });

    // Vehicle Category Profiles (unified with Pricing Engine & Fleet Inventory)
    db.run(`CREATE TABLE IF NOT EXISTS vehicle_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        domain TEXT DEFAULT 'car',
        description TEXT,
        image TEXT,
        seats INTEGER DEFAULT 4,
        bags INTEGER DEFAULT 2,
        hasAc INTEGER DEFAULT 1,
        baseRate REAL DEFAULT 2000,
        perKmRate REAL DEFAULT 40,
        serviceTags TEXT DEFAULT '["hourly","airport","intercity","corporate","tour"]',
        sortOrder INTEGER DEFAULT 0,
        isActive INTEGER DEFAULT 1,
        showInPublic INTEGER DEFAULT 1,
        deletedAt TEXT,
        deletedBy TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT
    )`);
    db.run(`ALTER TABLE inventory ADD COLUMN categoryId TEXT`, () => {});
    ['users', 'drivers', 'inventory'].forEach((tbl) => {
        db.run(`ALTER TABLE ${tbl} ADD COLUMN kycCompleted INTEGER DEFAULT 1`, () => {});
        db.run(`ALTER TABLE ${tbl} ADD COLUMN isFlashProfile INTEGER DEFAULT 0`, () => {});
    });

    // Seed initial active drivers ONLY outside production so live fleet stays authentic
    if (process.env.NODE_ENV !== 'production') {
        db.get('SELECT COUNT(*) as count FROM drivers', (err, row) => {
            if (!err && (!row || row.count === 0)) {
                const seedDrivers = [
                    ['drv-001', 'Kamal Hossain', '+880 1711 223344', 'DL-DH-44821', '19882694580001', 'Toyota Axio', 'available', 4.9, 142, new Date().toISOString()],
                    ['drv-002', 'Rafiq Islam', '+880 1822 334455', 'DL-DH-55912', '19852694580002', 'Toyota Premio', 'available', 4.8, 98, new Date().toISOString()],
                    ['drv-003', 'Sultan Mahmud', '+880 1933 445566', 'DL-DH-66723', '19902694580003', 'Toyota Noah', 'available', 5.0, 215, new Date().toISOString()],
                    ['drv-004', 'Abdul Gafur', '+880 1644 556677', 'DL-DH-77834', '19872694580004', 'Toyota HiAce', 'available', 4.9, 87, new Date().toISOString()]
                ];
                const stmt = db.prepare('INSERT INTO drivers (id, name, phone, licenseNumber, nidNumber, vehicleAssigned, status, rating, totalTrips, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
                seedDrivers.forEach(d => stmt.run(d));
                stmt.finalize();
            }
        });
    }
});

// Async helper extensions for clean repository architecture
db.queryOne = function(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
            if (err) reject(err);
            else resolve(row || null);
        });
    });
};

db.queryAll = function(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows || []);
        });
    });
};

db.execute = function(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function(err) {
            if (err) reject(err);
            else resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
};

db.transaction = async function(callback) {
    await db.execute('BEGIN IMMEDIATE');
    try {
        const result = await callback(db);
        await db.execute('COMMIT');
        return result;
    } catch (err) {
        try { await db.execute('ROLLBACK'); } catch (_) {}
        throw err;
    }
};

db.getDbPath = function() {
    return dbPath;
};

db.checkpointAndClose = function() {
    return new Promise((resolve) => {
        db.run('PRAGMA wal_checkpoint(TRUNCATE);', () => {
            db.close(() => resolve());
        });
    });
};

db.getPoolStats = function() {
    return {
        engine: 'SQLite-WAL',
        journalMode: 'WAL',
        synchronous: process.env.NODE_ENV === 'production' ? 'FULL' : 'NORMAL',
        dbPath,
        busyTimeoutMs: 10000,
        isConnected: true,
        concurrency: 'Multi-Reader-Single-Writer-NonBlocking'
    };
};

module.exports = db;

