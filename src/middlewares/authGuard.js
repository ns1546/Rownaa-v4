const jwt = require('jsonwebtoken');
const { JWT_SECRET, NODE_ENV } = require('../config/env');
const db = require('../config/db');
const cache = require('../infrastructure/cache');
const { AppError } = require('./errorHandler');

function extractToken(req) {
    if (req.cookies && req.cookies.token) {
        return req.cookies.token;
    }
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        return req.headers.authorization.split(' ')[1];
    }
    return null;
}

async function resolveVerifiedSession(token) {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const cacheKey = `auth:user:${decoded.userId}`;
    let userSnapshot = await cache.get(cacheKey);
    if (!userSnapshot) {
        try {
            userSnapshot = await db.queryOne(
                'SELECT id, role, status, tokenVersion, deletedAt FROM users WHERE id = ?',
                [decoded.userId]
            );
        } catch (dbErr) {
            throw new AppError('Service temporarily unavailable verifying session.', 503);
        }
        if (userSnapshot) {
            await cache.set(cacheKey, userSnapshot, 60);
        }
    }

    if (userSnapshot) {
        if (userSnapshot.deletedAt) {
            throw new AppError('Unauthorized: Account has been moved to trash or removed.', 401);
        }
        const st = String(userSnapshot.status || '').toLowerCase();
        if (st === 'deactivated' || st === 'suspended' || st === 'rejected' || st === 'deleted') {
            throw new AppError('Unauthorized: Account has been deactivated or suspended.', 401);
        }
        const currentTv = Number(userSnapshot.tokenVersion || 1);
        const tokenTv = Number(decoded.tv || 1);
        if (!Number.isInteger(tokenTv) || currentTv > tokenTv) {
            throw new AppError('Unauthorized: Session has been invalidated. Please sign in again.', 401);
        }
        decoded.role = userSnapshot.role || decoded.role;
        decoded.accountStatus = userSnapshot.status || 'approved';
    } else if (decoded.tv !== undefined || NODE_ENV === 'production') {
        throw new AppError('Unauthorized: Account session no longer exists.', 401);
    }

    return decoded;
}

const authGuard = async (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
        return next(new AppError('Unauthorized: Authentication session required.', 401));
    }

    try {
        req.user = await resolveVerifiedSession(token);
        next();
    } catch (err) {
        if (err instanceof AppError) return next(err);
        return next(new AppError('Unauthorized: Invalid or expired token.', 401));
    }
};

const optionalAuth = async (req, res, next) => {
    const token = extractToken(req);
    if (token) {
        try {
            req.user = await resolveVerifiedSession(token);
        } catch (err) {
            req.user = null;
        }
    }
    next();
};

const requireRole = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return next(new AppError('Unauthorized: Please log in.', 401));
        }
        if (!roles.includes(req.user.role)) {
            return next(new AppError(`Forbidden: Access requires ${roles.join(' or ')} privileges.`, 403));
        }
        next();
    };
};

module.exports = {
    authGuard,
    optionalAuth,
    requireRole,
    resolveVerifiedSession
};
