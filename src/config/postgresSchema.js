// PostgreSQL Production DDL Bootstrapper
// Mirrors all 19 SQLite tables with camelCase quoted identifiers and PostgreSQL types
// so switching DB_ENGINE=postgres works with zero manual table setup.

const POSTGRES_DDL = `
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT,
    username TEXT UNIQUE,
    email TEXT,
    password TEXT,
    role TEXT,
    status TEXT DEFAULT 'pending',
    phone TEXT,
    "organizationId" TEXT,
    zones TEXT,
    "payoutMethodsJson" TEXT,
    "emailVerified" INTEGER DEFAULT 1,
    "authProvider" TEXT DEFAULT 'local',
    "googleId" TEXT,
    "tokenVersion" INTEGER DEFAULT 1,
    avatar TEXT,
    "welcomeEmailSentAt" TEXT,
    "lastMarketingEmailAt" TEXT,
    "emailMarketingOptOut" INTEGER DEFAULT 0,
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT,
    address TEXT,
    "ownerName" TEXT,
    "ownerPhoto" TEXT,
    phone TEXT,
    "altPhone" TEXT,
    "ownerPermanentAddress" TEXT,
    "ownerPresentAddress" TEXT,
    "tradeLicenseNumber" TEXT,
    "tradeLicensePhoto" TEXT,
    "tradeLicenseExpiry" TEXT,
    "ownerNidNumber" TEXT,
    "ownerNidFront" TEXT,
    "ownerNidBack" TEXT,
    "ownerTin" TEXT,
    "payoutMethod" TEXT,
    "payoutDetailsJson" TEXT,
    "registrationCase" TEXT DEFAULT 'case_3',
    "serviceDomain" TEXT DEFAULT 'car',
    "approvalStatus" TEXT DEFAULT 'pending',
    "registeredByAdminId" TEXT,
    "otpVerified" INTEGER DEFAULT 0,
    "createdAt" TEXT,
    "updatedAt" TEXT
);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    service TEXT,
    "customerName" TEXT,
    "customerId" TEXT,
    "ownerId" TEXT,
    price TEXT,
    status TEXT,
    "dateTime" TEXT,
    vehicle TEXT,
    "pickupLocation" TEXT,
    "dropoffLocation" TEXT,
    "customerPhone" TEXT,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "paymentMethod" TEXT,
    "transactionRef" TEXT,
    "paymentStatus" TEXT DEFAULT 'unpaid',
    "paymentMode" TEXT,
    "pickupLat" DOUBLE PRECISION,
    "pickupLng" DOUBLE PRECISION,
    "dropoffLat" DOUBLE PRECISION,
    "dropoffLng" DOUBLE PRECISION,
    "distanceKm" DOUBLE PRECISION,
    "estimatedMinutes" INTEGER,
    "surgeMultiplier" DOUBLE PRECISION DEFAULT 1.0,
    "serviceType" TEXT,
    "subType" TEXT,
    "vehicleId" TEXT,
    "driverId" TEXT,
    "organizationId" TEXT,
    "isReplacementDriver" INTEGER DEFAULT 0,
    "isInsideDhaka" INTEGER,
    "totalCars" INTEGER DEFAULT 1,
    "approximateGuestCount" INTEGER,
    "quoteStatus" TEXT DEFAULT 'priced',
    "carFare" DOUBLE PRECISION,
    "decorationTier" TEXT,
    "decorationCharge" DOUBLE PRECISION DEFAULT 0,
    "advancePercent" DOUBLE PRECISION DEFAULT 0,
    "advanceAmount" DOUBLE PRECISION DEFAULT 0,
    "driverBalance" DOUBLE PRECISION DEFAULT 0,
    "customerTotalPrice" DOUBLE PRECISION,
    "linkedBookingId" TEXT,
    "ambulanceCategoryId" TEXT,
    "metadataJson" TEXT,
    "createdAt" TEXT,
    "deletedAt" TEXT
);

CREATE TABLE IF NOT EXISTS inventory (
    id TEXT PRIMARY KEY,
    name TEXT,
    category TEXT,
    image TEXT,
    seats INTEGER,
    bags INTEGER,
    "hasAc" INTEGER DEFAULT 1,
    "serviceTags" TEXT,
    "baseRate" INTEGER,
    "isActive" INTEGER DEFAULT 1,
    "ownerId" TEXT,
    registration TEXT,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    "currentZone" TEXT,
    "organizationId" TEXT,
    "vehicleType" TEXT DEFAULT 'car',
    "registrationCase" TEXT DEFAULT 'case_3',
    "primaryDriverId" TEXT,
    "approvalStatus" TEXT DEFAULT 'approved',
    "adminCategoryOverride" TEXT,
    model TEXT,
    year TEXT,
    color TEXT,
    "equipmentChecklist" TEXT,
    "photosJson" TEXT,
    "documentsJson" TEXT,
    "ownerName" TEXT,
    "ownerPhone" TEXT,
    "ownerPhoto" TEXT,
    "ownerPermanentAddress" TEXT,
    "ownerPresentAddress" TEXT,
    "ownerNidNumber" TEXT,
    "ownerNidFront" TEXT,
    "ownerNidBack" TEXT,
    "ownerTin" TEXT,
    "payoutMethod" TEXT,
    "payoutDetailsJson" TEXT,
    "registeredByAdminId" TEXT,
    "createdAt" TEXT,
    "deletedAt" TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    "userId" TEXT,
    title TEXT,
    message TEXT,
    type TEXT,
    "isRead" INTEGER DEFAULT 0,
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    "bookingId" TEXT,
    "customerId" TEXT,
    "customerName" TEXT,
    "carName" TEXT,
    rating INTEGER,
    comment TEXT,
    sentiment TEXT,
    "userFeeling" TEXT,
    "adminResponse" TEXT,
    "adminRespondedBy" TEXT,
    "adminRespondedAt" TEXT,
    "actionTaken" TEXT,
    status TEXT DEFAULT 'Pending',
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS pricing_config (
    "configKey" TEXT PRIMARY KEY,
    "configData" TEXT,
    "updatedAt" TEXT
);

CREATE TABLE IF NOT EXISTS customer_activities (
    id TEXT PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "bookingId" TEXT,
    "activityType" TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    "serviceType" TEXT,
    "vehicleName" TEXT,
    "pickupLocation" TEXT,
    "dropoffLocation" TEXT,
    amount TEXT,
    status TEXT,
    "actorId" TEXT,
    "actorRole" TEXT,
    "metadataJson" TEXT,
    "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drivers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    "licenseNumber" TEXT,
    "nidNumber" TEXT,
    "vehicleAssigned" TEXT,
    status TEXT DEFAULT 'available',
    rating DOUBLE PRECISION DEFAULT 5.0,
    "totalTrips" INTEGER DEFAULT 0,
    "organizationId" TEXT,
    "ownerId" TEXT,
    "userId" TEXT,
    "vehicleId" TEXT,
    photo TEXT,
    "permanentAddress" TEXT,
    "presentAddress" TEXT,
    "nidFront" TEXT,
    "nidBack" TEXT,
    "licensePhoto" TEXT,
    "licenseExpiry" TEXT,
    "tinNumber" TEXT,
    "payoutMethod" TEXT,
    "payoutDetailsJson" TEXT,
    "emergencyContact" TEXT,
    "emergencyPhone" TEXT,
    "isOwnerDriver" INTEGER DEFAULT 0,
    "approvalStatus" TEXT DEFAULT 'approved',
    "registrationCase" TEXT DEFAULT 'case_3',
    "registeredByAdminId" TEXT,
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS booking_assignments (
    id TEXT PRIMARY KEY,
    "bookingId" TEXT NOT NULL,
    "rowIndex" INTEGER DEFAULT 0,
    "slotIndex" INTEGER DEFAULT 0,
    "requestedCategory" TEXT,
    "vehicleId" TEXT,
    "vehicleName" TEXT,
    "driverId" TEXT,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "organizationId" TEXT,
    "ownerId" TEXT,
    "isReplacementDriver" INTEGER DEFAULT 0,
    "rowCarFare" DOUBLE PRECISION DEFAULT 0,
    status TEXT DEFAULT 'pending',
    "createdAt" TEXT,
    "updatedAt" TEXT
);

CREATE TABLE IF NOT EXISTS sms_logs (
    id TEXT PRIMARY KEY,
    recipient TEXT NOT NULL,
    "recipientRole" TEXT,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'booking_confirmation',
    "bookingId" TEXT,
    status TEXT DEFAULT 'Delivered',
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS subscription_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price TEXT NOT NULL,
    duration TEXT DEFAULT '1 Month',
    "carLimit" TEXT DEFAULT 'Unlimited',
    priority TEXT DEFAULT 'Standard (0)',
    status TEXT DEFAULT 'Active',
    "createdAt" TEXT,
    "updatedAt" TEXT
);

CREATE TABLE IF NOT EXISTS partner_subscriptions (
    id TEXT PRIMARY KEY,
    "ownerId" TEXT,
    "ownerName" TEXT NOT NULL,
    "planId" TEXT,
    "planName" TEXT NOT NULL,
    "startedAt" TEXT,
    "expiresAt" TEXT,
    status TEXT DEFAULT 'Active',
    "lastRemindedAt" TEXT,
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS platform_settings (
    "settingKey" TEXT PRIMARY KEY,
    "valueJson" TEXT NOT NULL,
    "updatedAt" TEXT,
    "updatedBy" TEXT
);

CREATE TABLE IF NOT EXISTS staff_members (
    id TEXT PRIMARY KEY,
    "userId" TEXT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL,
    permissions TEXT,
    hub TEXT DEFAULT 'Dhaka Central Hub',
    status TEXT DEFAULT 'Active',
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY,
    "bookingId" TEXT UNIQUE NOT NULL,
    "ownerId" TEXT,
    "carFare" DOUBLE PRECISION DEFAULT 0,
    commission DOUBLE PRECISION DEFAULT 0,
    "netAmount" DOUBLE PRECISION DEFAULT 0,
    method TEXT DEFAULT 'Bank/bKash',
    reference TEXT,
    status TEXT DEFAULT 'Paid',
    "paidAt" TEXT,
    "paidBy" TEXT,
    "createdAt" TEXT
);

CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    "bookingId" TEXT NOT NULL,
    "customerId" TEXT,
    amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'BDT',
    mode TEXT NOT NULL DEFAULT 'manual',
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'initiated',
    "senderPhone" TEXT,
    "transactionId" TEXT,
    "gatewaySessionKey" TEXT,
    "gatewayValId" TEXT,
    "gatewayUrl" TEXT,
    "proofNote" TEXT,
    "rawCallbackJson" TEXT,
    "verifiedBy" TEXT,
    "verifiedAt" TEXT,
    "rejectionReason" TEXT,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
    id TEXT PRIMARY KEY,
    "userId" TEXT,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    attempts INTEGER DEFAULT 0,
    "expiresAt" TEXT NOT NULL,
    "usedAt" TEXT,
    "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    purpose TEXT NOT NULL,
    status TEXT NOT NULL,
    "errorMessage" TEXT,
    "templateId" TEXT,
    "userId" TEXT,
    "htmlPreview" TEXT,
    "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'marketing',
    "designStyle" TEXT NOT NULL DEFAULT 'editorial_pastel',
    subject TEXT NOT NULL,
    preheader TEXT,
    "badgeText" TEXT,
    headline TEXT NOT NULL,
    subheadline TEXT,
    "bodyText" TEXT,
    "promoCode" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "heroImageUrl" TEXT,
    "accentColor" TEXT,
    "isEnabled" INTEGER DEFAULT 1,
    "customBlocksJson" TEXT,
    "updatedAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    action TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    summary TEXT,
    "metadataJson" TEXT,
    ip TEXT,
    "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_runs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'hot_backup',
    engine TEXT NOT NULL,
    "fileName" TEXT,
    "filePath" TEXT,
    bytes INTEGER DEFAULT 0,
    sha256 TEXT,
    encrypted INTEGER DEFAULT 1,
    "integrityStatus" TEXT DEFAULT 'verified',
    status TEXT NOT NULL DEFAULT 'success',
    "durationMs" INTEGER DEFAULT 0,
    "triggeredBy" TEXT,
    notes TEXT,
    "createdAt" TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_trxid ON payments(provider, "transactionId") WHERE "transactionId" IS NOT NULL AND status <> 'rejected';

CREATE TABLE IF NOT EXISTS vouchers (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    "badgeText" TEXT,
    "discountType" TEXT NOT NULL DEFAULT 'flat',
    "discountValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxDiscount" DOUBLE PRECISION DEFAULT 0,
    "minFare" DOUBLE PRECISION DEFAULT 0,
    "applicableServices" TEXT DEFAULT 'all',
    "firstRideOnly" INTEGER DEFAULT 0,
    "usageLimitTotal" INTEGER DEFAULT 0,
    "usageLimitPerUser" INTEGER DEFAULT 0,
    "usedCount" INTEGER DEFAULT 0,
    "startsAt" TEXT,
    "expiresAt" TEXT,
    "isActive" INTEGER DEFAULT 1,
    "isPublicInHub" INTEGER DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT
);

CREATE TABLE IF NOT EXISTS voucher_redemptions (
    id TEXT PRIMARY KEY,
    "voucherId" TEXT NOT NULL,
    code TEXT NOT NULL,
    "userId" TEXT,
    "bookingId" TEXT,
    "discountAmount" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_journey_sessions (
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
);

CREATE TABLE IF NOT EXISTS customer_journey_events (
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
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;
ALTER TABLE customer_journey_sessions ADD COLUMN IF NOT EXISTS "deletedAt" TEXT;
ALTER TABLE customer_journey_sessions ADD COLUMN IF NOT EXISTS "deletedBy" TEXT;

CREATE TABLE IF NOT EXISTS vehicle_categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    domain TEXT DEFAULT 'car',
    description TEXT,
    image TEXT,
    seats INTEGER DEFAULT 4,
    bags INTEGER DEFAULT 2,
    "hasAc" INTEGER DEFAULT 1,
    "baseRate" DOUBLE PRECISION DEFAULT 2000,
    "perKmRate" DOUBLE PRECISION DEFAULT 40,
    "serviceTags" TEXT DEFAULT '["hourly","airport","intercity","corporate","tour"]',
    "sortOrder" INTEGER DEFAULT 0,
    "isActive" INTEGER DEFAULT 1,
    "showInPublic" INTEGER DEFAULT 1,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT
);
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS "categoryId" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "kycCompleted" INTEGER DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "isFlashProfile" INTEGER DEFAULT 0;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS "kycCompleted" INTEGER DEFAULT 1;
ALTER TABLE drivers ADD COLUMN IF NOT EXISTS "isFlashProfile" INTEGER DEFAULT 0;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS "kycCompleted" INTEGER DEFAULT 1;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS "isFlashProfile" INTEGER DEFAULT 0;
`;

module.exports = { POSTGRES_DDL };
