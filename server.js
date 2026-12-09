const http = require('http');
const jwt = require('jsonwebtoken');
const { Server: SocketIOServer } = require('socket.io');
const app = require('./src/app');
const { PORT, NODE_ENV, JWT_SECRET, ALLOWED_ORIGINS } = require('./src/config/env');
const bookingsService = require('./src/modules/bookings/bookings.service');
const driversService = require('./src/modules/drivers/drivers.service');
const paymentsService = require('./src/modules/payments/payments.service');
const eventBus = require('./src/infrastructure/eventBus');
const db = require('./src/config/db');
const backupManager = require('./src/infrastructure/backupManager');
const emailService = require('./src/infrastructure/emailService');
const emailEngineService = require('./src/modules/email/email.service');
const authService = require('./src/modules/auth/auth.service');
const { resolveVerifiedSession } = require('./src/middlewares/authGuard');

const server = http.createServer(app);

const allowedOrigins = new Set(ALLOWED_ORIGINS.map(o => o.trim()).filter(Boolean));

// Initialize Enterprise Socket.IO Real-Time Engine
const io = new SocketIOServer(server, {
    cors: {
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.has(origin)) return callback(null, true);
            if (NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
                return callback(null, true);
            }
            return callback(new Error('Socket origin not allowed'));
        },
        credentials: true
    }
});

// Parse and verify JWT from Socket.IO cookie or auth handshake against live DB session & tokenVersion
async function extractSocketUser(socket) {
    try {
        let token = socket.handshake?.auth?.token || null;
        if (!token && socket.handshake?.headers?.cookie) {
            const raw = socket.handshake.headers.cookie;
            const match = raw.match(/(?:^|;\s*)(?:token|rownaa_token)=([^;]+)/);
            if (match) token = decodeURIComponent(match[1]);
        }
        if (!token) return null;
        return await resolveVerifiedSession(token);
    } catch (_) {
        return null;
    }
}

io.use(async (socket, next) => {
    socket.user = await extractSocketUser(socket);
    next();
});

// Inject IO into services & EventBus
bookingsService.setSocketIO(io);
driversService.setSocketIO(io);
paymentsService.setSocketIO(io);
eventBus.setSocketIO(io);

io.on('connection', (socket) => {
    if (NODE_ENV !== 'test') {
        console.log(`[WebSocket] Client connected: ${socket.id}`);
    }

    if (socket.user?.userId) {
        socket.join(`user_${socket.user.userId}`);
        if (socket.user.role === 'owner') {
            socket.join(`owner_${socket.user.userId}`);
            socket.join(`driver_${socket.user.userId}`);
        } else if (socket.user.role === 'driver') {
            socket.join(`driver_${socket.user.userId}`);
        } else if (socket.user.role === 'admin') {
            socket.join('admin');
        }
    }

    socket.on('join_user_channel', (userId) => {
        if (!socket.user) return;
        if (socket.user.role === 'admin' || socket.user.userId === userId) {
            socket.join(`user_${userId}`);
        }
    });

    socket.on('join_fleet_channel', (ownerId) => {
        if (!socket.user) return;
        if (socket.user.role === 'admin' || (socket.user.role === 'owner' && socket.user.userId === ownerId)) {
            socket.join(`owner_${ownerId}`);
        }
    });

    socket.on('disconnect', () => {
        if (NODE_ENV !== 'test') {
            console.log(`[WebSocket] Client disconnected: ${socket.id}`);
        }
    });
});

if (require.main === module) {
    (async () => {
        try {
            const dbCheck = await db.verifyConnection();
            backupManager.startScheduler();
            emailEngineService.startScheduler();
            const authStatus = await authService.getAuthProviders();

            server.listen(PORT, () => {
                console.log('================================================================');
                console.log(`🚀 ROWNAA ENTERPRISE ENGINE ACTIVE (${NODE_ENV})`);
                console.log(`📡 HTTP Server & REST API: http://127.0.0.1:${PORT}`);
                console.log(`⚡ WebSocket Server: Ready for real-time fleet events`);
                console.log(`💾 Primary Database: ${dbCheck.engine}`);
                console.log(`🛡️  Hot Backups: Automated scheduler active`);
                console.log(`📧 Official Email (SMTP): ${emailService.isConfigured() ? 'Configured' : 'NOT CONFIGURED (Set SMTP_* in .env)'}`);
                console.log(`🔑 Google OAuth Sign-In: ${authStatus.googleEnabled ? 'Configured' : 'NOT CONFIGURED (Set GOOGLE_CLIENT_ID in .env)'}`);
                console.log('================================================================');
            });
        } catch (err) {
            console.error('[FATAL] Startup failed:', err.message);
            process.exit(1);
        }
    })();

    // Graceful Shutdown Handler (checkpoints SQLite WAL before exit)
    const shutdown = () => {
        console.log('\n[Server] Gracefully shutting down...');
        backupManager.stopScheduler();
        emailEngineService.stopScheduler();
        server.close(async () => {
            try { await db.close(); } catch (_) {}
            console.log('[Server] HTTP, Socket & Database closed cleanly.');
            process.exit(0);
        });
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    process.on('unhandledRejection', (reason) => {
        console.error('[Server] Unhandled Promise Rejection:', reason?.message || reason);
    });
    process.on('uncaughtException', (err) => {
        console.error('[Server] Uncaught Exception:', err?.message || err);
        shutdown();
    });
}

module.exports = server;
module.exports.app = app;
