const db = require('../../config/db');

function formatAuthUser(r) {
    if (!r) return null;
    let payoutMethods = [];
    if (r.payoutMethodsJson) {
        try { payoutMethods = JSON.parse(r.payoutMethodsJson); } catch (_) { payoutMethods = []; }
    }
    return {
        id: r.id,
        name: r.name,
        username: r.username,
        email: r.email || null,
        emailVerified: r.emailVerified === undefined || r.emailVerified === null ? true : Boolean(r.emailVerified),
        authProvider: r.authProvider || 'local',
        role: r.role,
        status: r.status,
        phone: r.phone,
        zones: r.zones || 'Dhaka',
        payoutMethods,
        createdAt: r.createdAt
    };
}

function buildPhoneVariants(rawPhone) {
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) return [];
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 6) return [];
    const variants = new Set([trimmed, digits]);
    if (digits.startsWith('880') && digits.length >= 13) {
        const local = `0${digits.slice(3)}`;
        variants.add(local);
        variants.add(`+${digits}`);
        variants.add(`+880${digits.slice(3)}`);
        variants.add(digits.slice(3));
    } else if (digits.startsWith('01') && digits.length === 11) {
        variants.add(`88${digits}`);
        variants.add(`+88${digits}`);
        variants.add(digits.slice(1));
    }
    return [...variants];
}

function normalizePhoneDigits(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length < 6) return '';
    if (digits.startsWith('880') && digits.length >= 13) {
        return `0${digits.slice(3)}`;
    }
    return digits;
}

class AuthRepository {
    async findByUsername(username) {
        if (!username) return null;
        return await db.queryOne('SELECT * FROM users WHERE LOWER(username) = LOWER(?)', [String(username).trim()]);
    }

    async findByEmail(email) {
        if (!email) return null;
        return await db.queryOne('SELECT * FROM users WHERE LOWER(email) = LOWER(?)', [String(email).trim()]);
    }

    async findByGoogleId(googleId) {
        if (!googleId) return null;
        return await db.queryOne('SELECT * FROM users WHERE googleId = ?', [googleId]);
    }

    async findAllByPhone(phone, limit = 10) {
        const clean = String(phone || '').trim();
        if (!clean) return [];
        const variants = buildPhoneVariants(clean);
        const normDigits = normalizePhoneDigits(clean);
        const seen = new Map();

        if (variants.length > 0) {
            const placeholders = variants.map(() => '?').join(', ');
            const rows = await db.queryAll(
                `SELECT * FROM users WHERE phone IN (${placeholders}) ORDER BY createdAt DESC LIMIT ?`,
                [...variants, limit]
            );
            rows.forEach(r => seen.set(r.id, r));
        }
        if (normDigits && normDigits.length >= 8 && seen.size < limit) {
            const cleanedSql = "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', '')";
            const intlDigits = normDigits.startsWith('01') && normDigits.length === 11 ? `88${normDigits}` : normDigits;
            const rows = await db.queryAll(
                `SELECT * FROM users WHERE ${cleanedSql} = ? OR ${cleanedSql} = ? OR ${cleanedSql} = ? ORDER BY createdAt DESC LIMIT ?`,
                [normDigits, intlDigits, clean.replace(/\D/g, ''), limit]
            );
            rows.forEach(r => { if (!seen.has(r.id)) seen.set(r.id, r); });
        }
        if (seen.size === 0) {
            const rows = await db.queryAll('SELECT * FROM users WHERE phone = ? LIMIT ?', [clean, limit]);
            rows.forEach(r => seen.set(r.id, r));
        }
        return [...seen.values()];
    }

    async findByPhone(phone) {
        const all = await this.findAllByPhone(phone, 1);
        return all[0] || null;
    }

    async findAllByIdentifier(identifier) {
        const clean = String(identifier || '').trim();
        if (!clean) return [];
        // 1. Exact case-insensitive username or email match first
        const directMatch = await db.queryOne(
            'SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1',
            [clean, clean]
        );
        if (directMatch) return [directMatch];

        // 2. Normalized phone number match (handles +880 17... vs 017... vs 88017... vs hyphens/spaces & shared phones)
        if (/\d{6,}/.test(clean.replace(/\D/g, ''))) {
            return await this.findAllByPhone(clean, 10);
        }
        return [];
    }

    async findByIdentifier(identifier) {
        const all = await this.findAllByIdentifier(identifier);
        return all[0] || null;
    }

    async findById(id) {
        const row = await db.queryOne(
            'SELECT id, name, username, email, emailVerified, authProvider, role, status, phone, zones, payoutMethodsJson, createdAt FROM users WHERE id = ?',
            [id]
        );
        return formatAuthUser(row);
    }

    async create({
        id,
        name,
        username,
        email = null,
        password,
        role,
        status,
        phone,
        emailVerified = 1,
        authProvider = 'local',
        googleId = null,
        createdAt
    }) {
        await db.execute(
            `INSERT INTO users (id, name, username, email, password, role, status, phone, emailVerified, authProvider, googleId, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id,
                name,
                username,
                email ? String(email).trim().toLowerCase() : null,
                password,
                role,
                status,
                phone || null,
                emailVerified ? 1 : 0,
                authProvider,
                googleId || null,
                createdAt
            ]
        );
        return this.findById(id);
    }

    async markEmailVerified(userId, email = null) {
        if (email) {
            await db.execute('UPDATE users SET emailVerified = 1, email = COALESCE(email, ?) WHERE id = ?', [email, userId]);
        } else {
            await db.execute('UPDATE users SET emailVerified = 1 WHERE id = ?', [userId]);
        }
        return this.findById(userId);
    }

    async linkGoogleAccount(userId, googleId, email) {
        await db.execute(
            'UPDATE users SET googleId = COALESCE(googleId, ?), email = COALESCE(email, ?), emailVerified = 1 WHERE id = ?',
            [googleId, email ? String(email).trim().toLowerCase() : null, userId]
        );
        return this.findById(userId);
    }

    // --- OTP Verification & Reset Codes ---
    async createOtp({ id, userId = null, email, purpose, codeHash, expiresAt, createdAt }) {
        await db.execute(
            'UPDATE otp_codes SET usedAt = ? WHERE LOWER(email) = LOWER(?) AND purpose = ? AND usedAt IS NULL',
            [createdAt, email, purpose]
        );
        await db.execute(
            `INSERT INTO otp_codes (id, userId, email, purpose, codeHash, attempts, expiresAt, createdAt)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
            [id, userId, String(email).trim().toLowerCase(), purpose, codeHash, expiresAt, createdAt]
        );
    }

    async findLatestActiveOtp(email, purpose) {
        return await db.queryOne(
            `SELECT * FROM otp_codes
             WHERE LOWER(email) = LOWER(?) AND purpose = ? AND usedAt IS NULL
             ORDER BY createdAt DESC LIMIT 1`,
            [String(email || '').trim().toLowerCase(), purpose]
        );
    }

    async incrementOtpAttempts(id) {
        await db.execute('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', [id]);
    }

    async markOtpUsed(id) {
        await db.execute('UPDATE otp_codes SET usedAt = ? WHERE id = ?', [new Date().toISOString(), id]);
    }
}

module.exports = new AuthRepository();
