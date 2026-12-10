const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const helmet = require('helmet');

const { ALLOWED_ORIGINS, NODE_ENV, COOKIE_SECRET, TRUST_PROXY, APP_URL } = require('./config/env');
const db = require('./config/db');
const { errorHandler } = require('./middlewares/errorHandler');
const authRoutes = require('./modules/auth/auth.routes');
const bookingsRoutes = require('./modules/bookings/bookings.routes');
const inventoryRoutes = require('./modules/inventory/inventory.routes');
const pricingRoutes = require('./modules/pricing/pricing.routes');
const usersRoutes = require('./modules/users/users.routes');
const notificationsRoutes = require('./modules/notifications/notifications.routes');
const reviewsRoutes = require('./modules/reviews/reviews.routes');
const dispatchRoutes = require('./modules/dispatch/dispatch.routes');
const telemetryRoutes = require('./modules/telemetry/telemetry.routes');
const analyticsRoutes = require('./modules/analytics/analytics.routes');
const driversRoutes = require('./modules/drivers/drivers.routes');
const smsRoutes = require('./modules/sms/sms.routes');
const emailRoutes = require('./modules/email/email.routes');
const adsRoutes = require('./modules/ads/ads.routes');
const fleetRegistryRoutes = require('./modules/fleetRegistry/fleetRegistry.routes');
const paymentsRoutes = require('./modules/payments/payments.routes');
const vouchersRoutes = require('./modules/vouchers/vouchers.routes');
const exportsRoutes = require('./modules/exports/exports.routes');
const trashRoutes = require('./modules/trash/trash.routes');
const {
    subscriptionsRoutes,
    settingsRoutes,
    payoutsRoutes,
    alertsRoutes
} = require('./modules/platform/platform.routes');

const app = express();
app.locals.clearAuthBuckets = () => authBuckets.clear();

if (TRUST_PROXY) {
    app.set('trust proxy', 1);
}

// Security Headers (enable HSTS only when served over HTTPS)
const isHttpsApp = String(APP_URL || '').trim().toLowerCase().startsWith('https://');
app.use(helmet({
    contentSecurityPolicy: false, // Allow external fonts, CDNs, and inline scripts
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // Allow fleet images cleanly across email previews, localhost, 127.0.0.1, and webmail clients
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }, // Required for Google Sign-In GSI popup postMessage
    hsts: isHttpsApp ? undefined : false
}));

// Hardened CORS Configuration
const allowedOriginSet = new Set(ALLOWED_ORIGINS.map(o => o.trim()).filter(Boolean));
app.use(cors((req, callback) => {
    if (req.path.startsWith('/api/payments/callback/') || req.path.startsWith('/api/payments/ipn/')) {
        // Gateway form POST redirects & webhooks do not need CORS credentials; never reject them with 500
        return callback(null, { origin: false });
    }
    const origin = req.headers.origin;
    if (!origin || allowedOriginSet.has(origin)) {
        return callback(null, { origin: true, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] });
    }
    if (NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        return callback(null, { origin: true, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] });
    }
    const corsErr = new Error('CORS origin not allowed');
    corsErr.statusCode = 403;
    return callback(corsErr);
}));

// Lightweight In-Memory Rate Limiters (Brute-Force + API Flood Defense — Bounded Eviction)
const authBuckets = new Map();
const apiBuckets = new Map();
const authBucketCleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of authBuckets.entries()) {
        if (now > entry.resetAt) authBuckets.delete(k);
    }
    for (const [k, entry] of apiBuckets.entries()) {
        if (now > entry.resetAt) apiBuckets.delete(k);
    }
}, 5 * 60 * 1000);
if (authBucketCleanup.unref) authBucketCleanup.unref();

function apiRateLimit(req, res, next) {
    if (NODE_ENV === 'test') return next();
    if (req.path.startsWith('/payments/callback/') || req.path.startsWith('/payments/ipn/')) return next();
    const key = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const windowMs = 60 * 1000;
    const maxRequests = NODE_ENV === 'production' ? 240 : 600;
    while (apiBuckets.size >= 15000) {
        const oldestKey = apiBuckets.keys().next().value;
        if (!oldestKey) break;
        apiBuckets.delete(oldestKey);
    }
    const entry = apiBuckets.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
        entry.count = 0;
        entry.resetAt = now + windowMs;
    }
    entry.count += 1;
    apiBuckets.set(key, entry);
    if (entry.count > maxRequests) {
        const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        return res.status(429).json({
            success: false,
            error: 'Rate limit exceeded. Please slow down and try again shortly.'
        });
    }
    next();
}

function authRateLimit(req, res, next) {
    if (NODE_ENV === 'test') return next();
    const key = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const maxAttempts = NODE_ENV === 'production' ? 20 : 60;
    while (authBuckets.size >= 10000) {
        const oldestKey = authBuckets.keys().next().value;
        if (!oldestKey) break;
        authBuckets.delete(oldestKey);
    }
    const entry = authBuckets.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
        entry.count = 0;
        entry.resetAt = now + windowMs;
    }
    entry.count += 1;
    authBuckets.set(key, entry);
    if (entry.count > maxAttempts) {
        const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        return res.status(429).json({
            success: false,
            error: 'Too many authentication requests. Please wait a few minutes and try again.'
        });
    }
    next();
}

// General API Flood Protection + CSRF Origin/Referer Guard for Cookie-Authenticated Mutations
app.use('/api', apiRateLimit);
app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path.startsWith('/payments/callback/') || req.path.startsWith('/payments/ipn/')) return next();
    const originHeader = req.headers.origin;
    const refererHeader = req.headers.referer;
    const checkOrigin = (rawUrl) => {
        try {
            const parsed = new URL(rawUrl);
            const normalizedOrigin = parsed.origin;
            if (allowedOriginSet.has(normalizedOrigin)) return true;
            const host = req.get('host');
            if (host && (parsed.host === host)) return true;
            if (NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin)) return true;
            return false;
        } catch (_) {
            return false;
        }
    };
    if (originHeader && !checkOrigin(originHeader)) {
        return res.status(403).json({ success: false, error: 'Forbidden: Cross-site request blocked.' });
    }
    if (!originHeader && refererHeader && !checkOrigin(refererHeader)) {
        return res.status(403).json({ success: false, error: 'Forbidden: Invalid request referer.' });
    }
    next();
});

// Body & Cookie Parsers (allow up to 32MB JSON specifically for encrypted backup upload restore)
const jsonDefaultParser = express.json({ limit: '10mb' });
const jsonRestoreParser = express.json({ limit: '32mb' });
app.use((req, res, next) => {
    if (req.path === '/api/settings/db/restore-upload') {
        return jsonRestoreParser(req, res, next);
    }
    return jsonDefaultParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser(COOKIE_SECRET));

// Request logging in development
if (process.env.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
        const start = Date.now();
        res.on('finish', () => {
            if (req.url.startsWith('/api')) {
                console.log(`[API] ${req.method} ${req.url} ${res.statusCode} - ${Date.now() - start}ms`);
            }
        });
        next();
    });
}

// ========================================================
// API DOMAIN MODULE ROUTING
// ========================================================
app.use('/api/auth/login', authRateLimit);
app.use('/api/auth/request-login-code', authRateLimit);
app.use('/api/auth/verify-login-code', authRateLimit);
app.use('/api/auth/register', authRateLimit);
app.use('/api/auth/verify-email', authRateLimit);
app.use('/api/auth/resend-verification', authRateLimit);
app.use('/api/auth/forgot-password', authRateLimit);
app.use('/api/auth/reset-password', authRateLimit);
app.use('/api/auth/google', authRateLimit);
app.use('/api/auth/password', authRateLimit);
app.use('/api/login', authRateLimit);
app.use('/api/register', authRateLimit);
app.use('/api/forgot-password', authRateLimit);
app.use('/api/fleet-registry/register', authRateLimit);
app.use('/api/drivers/apply', authRateLimit);
app.use('/api/settings/db/wipe', authRateLimit);
app.use('/api/settings/db/factory-reset', authRateLimit);
app.use('/api/settings/db/restore-upload', authRateLimit);
app.use('/api/users/:id/password', authRateLimit);

app.use('/api/auth', authRoutes);
// Legacy compatibility aliases for auth endpoints
app.use('/api', (req, res, next) => {
    if (['/login', '/register', '/logout', '/me', '/forgot-password'].includes(req.path)) {
        return authRoutes(req, res, next);
    }
    next();
});

app.use('/api/bookings', bookingsRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/pricing', pricingRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/reviews', reviewsRoutes);
app.use('/api/dispatch', dispatchRoutes);
app.use('/api/telemetry', telemetryRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/drivers', driversRoutes);
app.use('/api/fleet-registry', fleetRegistryRoutes);
app.use('/api/sms-logs', smsRoutes);
app.use('/api/sms', smsRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/ads', adsRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/payouts', payoutsRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/vouchers', vouchersRoutes);
app.use('/api/exports', exportsRoutes);
app.use('/api/trash', trashRoutes);

// System Health Endpoint (verifies DB reachability)
app.get('/api/health', async (req, res) => {
    try {
        await db.queryOne('SELECT 1 AS ok');
        res.json({
            status: 'ok',
            db: 'ok',
            dbEngine: db.getEngineName(),
            version: '2.0.0',
            uptime: process.uptime(),
            timestamp: new Date().toISOString(),
            engine: 'Rownaa Enterprise Full-Stack Core'
        });
    } catch (err) {
        res.status(503).json({
            status: 'degraded',
            db: 'error',
            error: 'Database connectivity check failed',
            timestamp: new Date().toISOString()
        });
    }
});

// ========================================================
// FRONTEND STATIC ASSET SERVING (WITH ZERO-TRUST DENY-LIST)
// ========================================================
const BLOCKED_STATIC_PREFIXES = [
    '/src',
    '/tests',
    '/services',
    '/scripts',
    '/plans',
    '/requirements',
    '/node_modules',
    '/uploads',
    '/backups',
    '/db',
    '/shared',
    '/lib',
    '/docs',
    '/scratch',
    '/netlify-driver-portal',
    '/prisma',
    '/components',
    '/rownaa-web',
    '/rownaa-frontend-netlify',
    '/.git',
    '/.env',
    '/.github'
];
const BLOCKED_STATIC_PATTERNS = [
    /\.(db|db-wal|db-shm|sqlite|sqlite3|env|log|bak|enc|sql|md|lock|yml|yaml|ts|tsx|py|sh|ps1|bat|pem|key|ini|conf|toml)$/i,
    /\.manifest\.json$/i,
    /^\/(server|database|migrate|seed|dev-server|package|package-lock|vite\.config|jest\.config|jsconfig|prisma\.config|dockerfile|nginx\.conf|agents|api_key|api\.env|api\.py|wp-login|wp-admin|xmlrpc|phpmyadmin)/i
];

app.use((req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    let decodedPath = '';
    try {
        decodedPath = decodeURIComponent(req.path || '');
    } catch (_) {
        return res.status(400).json({ success: false, error: 'Invalid URL path' });
    }
    if (decodedPath.includes('..') || decodedPath.includes('\\')) {
        return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const lowerPath = path.posix.normalize(decodedPath.replace(/\/+/g, '/')).toLowerCase();
    if (
        BLOCKED_STATIC_PREFIXES.some(p => lowerPath === p || lowerPath.startsWith(p + '/')) ||
        BLOCKED_STATIC_PATTERNS.some(rx => rx.test(lowerPath))
    ) {
        return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    next();
});

const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, 'dist');

// Serve the official Rownaa logo as /favicon.ico so browser tabs always display the real brand mark
app.get('/favicon.ico', (req, res) => {
    const logoPath = path.join(rootDir, 'assets', 'rownaa-logo.png');
    if (fs.existsSync(logoPath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(logoPath);
    }
    return res.status(204).end();
});

// Serve workspace root assets directly with mobile-friendly Cache-Control headers
const staticCacheOpts = {
    dotfiles: 'deny',
    extensions: ['html'],
    setHeaders: (res, filePath) => {
        const lower = String(filePath || '').toLowerCase();
        if (/\.(png|jpg|jpeg|webp|gif|svg|woff2?|ttf|ico)$/i.test(lower)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
        } else if (/\.(css|js)$/i.test(lower)) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        } else if (/\.html$/i.test(lower)) {
            res.setHeader('Cache-Control', 'no-cache');
        }
    }
};
app.use(express.static(rootDir, staticCacheOpts));
if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, staticCacheOpts));
}

// 404 for unhandled API routes
app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: `API route '${req.method} ${req.url}' not found` });
});

// Centralized Global Error Handler
app.use(errorHandler);

module.exports = app;
