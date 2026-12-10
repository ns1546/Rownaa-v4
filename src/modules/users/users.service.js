const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const usersRepo = require('./users.repository');
const db = require('../../config/db');
const auditLogger = require('../../infrastructure/auditLogger');
const cache = require('../../infrastructure/cache');
const eventBus = require('../../infrastructure/eventBus');
const { AppError } = require('../../middlewares/errorHandler');
const { sanitizePlainText } = require('../../utils/sanitize');

const ROLE_PERMISSIONS_MAP = {
    'Dispatch Manager': 'Trip Scheduling & Chauffeur Allocation',
    'Fleet Inspector': 'Document Verification & Fitness QA',
    'Finance Auditor': 'Payout Authorization & Revenue Audits',
    'Super Admin': 'Full System Access'
};

class UsersService {
    async getAllUsers() {
        return await usersRepo.findAll();
    }

    async getCustomers() {
        return await usersRepo.findCustomers();
    }

    async getOwners() {
        return await usersRepo.findOwners();
    }

    async getRegistrations() {
        return await usersRepo.findRegistrations();
    }

    async getProfile(userId) {
        const existing = await usersRepo.findById(userId);
        if (!existing) throw new AppError('User not found', 404);
        let isDefaultPassword = false;
        if (existing.role === 'admin') {
            const authRow = await db.queryOne('SELECT password FROM users WHERE id = ?', [userId]);
            if (authRow?.password) {
                isDefaultPassword = await bcrypt.compare('admin123', authRow.password).catch(() => false);
            }
        }
        return {
            ...existing,
            isDefaultPassword,
            requiresSecuritySetup: Boolean(existing.role === 'admin' && (isDefaultPassword || !existing.email))
        };
    }

    async updateProfile(userId, { name, email, username, phone, zones, avatar, payoutMethods }, actorUser = null) {
        const existing = await usersRepo.findById(userId);
        if (!existing) throw new AppError('User not found', 404);
        if (actorUser && actorUser.userId !== userId) {
            await this._assertSuperAdminPrivilege(actorUser, existing);
        }
        const safeName = name !== undefined ? sanitizePlainText(name, existing.name || 'Customer') : undefined;

        let cleanEmail;
        let nextEmailVerified;
        if (email !== undefined) {
            const trimmed = String(email || '').trim().toLowerCase();
            if (trimmed) {
                const emailOwner = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ? AND deletedAt IS NULL', [trimmed, userId]);
                if (emailOwner) {
                    throw new AppError('Another account is already using this email address.', 409);
                }
                cleanEmail = trimmed;
                if (trimmed !== String(existing.email || '').toLowerCase()) {
                    nextEmailVerified = (actorUser?.role === 'admin' && actorUser?.userId !== userId) ? 1 : 0;
                }
            }
        }

        let cleanUsername;
        if (username !== undefined) {
            const trimmedUser = String(username || '').trim();
            if (trimmedUser) {
                const userOwner = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? AND deletedAt IS NULL', [trimmedUser, userId]);
                if (userOwner) {
                    throw new AppError('Another account is already using this username.', 409);
                }
                cleanUsername = trimmedUser;
            }
        }

        if (phone !== undefined) {
            const { buildPhoneVariants, normalizePhoneTail } = require('../../utils/phoneUtils');
            const pTail = normalizePhoneTail(phone);
            if (pTail) {
                const pVars = buildPhoneVariants(phone);
                if (pVars.length > 0) {
                    const ph = pVars.map(() => '?').join(', ');
                    const phoneOwner = await db.queryOne(
                        `SELECT id FROM users WHERE phone IN (${ph}) AND id != ? AND deletedAt IS NULL LIMIT 1`,
                        [...pVars, userId]
                    ).catch(() => null);
                    if (phoneOwner) {
                        throw new AppError('Another account is already registered with this phone number.', 409);
                    }
                }
            }
        }

        return await usersRepo.updateProfile(userId, {
            name: safeName,
            email: cleanEmail,
            username: cleanUsername,
            emailVerified: nextEmailVerified,
            phone,
            zones,
            avatar,
            payoutMethods
        });
    }

    async savePayoutMethod(userId, { type, account, label }) {
        const existing = await usersRepo.findById(userId);
        if (!existing) throw new AppError('User not found', 404);
        if (!type || !account || !String(account).trim()) {
            throw new AppError('Payout type and account number are required', 400);
        }

        const current = Array.isArray(existing.payoutMethods) ? [...existing.payoutMethods] : [];
        const cleanType = String(type).trim();
        const cleanAcc = String(account).trim();
        const idx = current.findIndex(m => String(m.type).toLowerCase() === cleanType.toLowerCase());
        const entry = {
            type: cleanType,
            account: cleanAcc,
            label: label ? String(label).trim() : (cleanType === 'Bank' ? 'Bank Account' : `${cleanType} (Primary)`),
            updatedAt: new Date().toISOString()
        };
        if (idx >= 0) current[idx] = entry;
        else current.push(entry);

        return await usersRepo.updateProfile(userId, { payoutMethods: current });
    }

    async _assertSuperAdminPrivilege(actorUser, targetUser = null) {
        const actorId = actorUser?.userId;
        if (!actorId || actorUser?.role !== 'admin') {
            throw new AppError('Forbidden: Super Admin privilege required for this security action', 403);
        }
        const actorRow = await db.queryOne('SELECT id, username, email, role, status FROM users WHERE id = ?', [actorId]).catch(() => null);
        if (!actorRow || actorRow.role !== 'admin') {
            throw new AppError('Forbidden: Administrator account not active', 403);
        }
        const actorStaff = await db.queryOne(
            'SELECT role FROM staff_members WHERE userId = ? OR (email IS NOT NULL AND LOWER(email) = LOWER(?)) LIMIT 1',
            [actorId, actorRow.email || '']
        ).catch(() => null);

        if (actorStaff && actorStaff.role !== 'Super Admin') {
            throw new AppError('Forbidden: Super Admin privilege required for this security action', 403);
        }

        const isKnownPrimaryAdmin = actorId === 'usr-admin-1'
            || actorId === 'admin-1'
            || String(actorRow.username || '').toLowerCase() === 'admin'
            || actorStaff?.role === 'Super Admin';
        if (!isKnownPrimaryAdmin) {
            // Only fall back when no explicit Super Admin exists yet in staff_members/users
            const existingSuper = await db.queryOne("SELECT s.id FROM staff_members s INNER JOIN users u ON u.id = s.userId WHERE s.role = 'Super Admin' AND u.deletedAt IS NULL LIMIT 1").catch(() => null);
            if (existingSuper) {
                throw new AppError('Forbidden: Only Super Admin can perform this privilege operation', 403);
            }
        }

        if (targetUser && targetUser.id === 'usr-admin-1' && actorId !== 'usr-admin-1') {
            throw new AppError('Forbidden: Primary Super Admin account cannot be altered by another user', 403);
        }
    }

    async updateStatus(id, status, actorUser = null) {
        const allowed = ['pending', 'approved', 'rejected', 'active', 'suspended', 'deactivated', 'Pending', 'Approved', 'Rejected'];
        if (!status || !allowed.includes(status)) {
            throw new AppError('Invalid user status', 400);
        }
        const existing = await usersRepo.findById(id);
        if (!existing) throw new AppError('User record not found', 404);
        await this._assertSuperAdminPrivilege(actorUser, existing);
        if (existing.id === 'usr-admin-1' && ['deactivated', 'suspended', 'rejected'].includes(String(status).toLowerCase())) {
            throw new AppError('Primary Super Admin account cannot be deactivated', 403);
        }

        const normalized = String(status).toLowerCase();
        const isNegativeStatus = ['deactivated', 'suspended', 'rejected'].includes(normalized);
        const updated = await usersRepo.updateStatus(id, normalized);
        if (isNegativeStatus) {
            await db.execute('UPDATE users SET tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ?', [id]).catch(() => {});
        }
        await cache.del(`auth:user:${id}`);

        // Sync staff_members & linked organization approvalStatus atomically
        const staffStatus = (normalized === 'deactivated' || normalized === 'suspended' || normalized === 'rejected') ? 'Suspended' : 'Active';
        await db.execute('UPDATE staff_members SET status = ? WHERE userId = ?', [staffStatus, id]).catch(() => {});
        if (existing.organizationId && ['approved', 'rejected', 'pending'].includes(normalized)) {
            await db.execute(
                'UPDATE organizations SET approvalStatus = ?, updatedAt = ? WHERE id = ?',
                [normalized, new Date().toISOString(), existing.organizationId]
            ).catch(() => {});
        }
        if (['deactivated', 'suspended', 'rejected'].includes(normalized)) {
            eventBus.publish('session:revoked', { userId: id, reason: 'account_suspended' }, { room: `user_${id}`, broadcastWs: true });
        } else if (existing.role === 'owner') {
            eventBus.publish('owner:updated', { userId: id, status: normalized }, { room: `owner_${id}`, broadcastWs: true });
        }
        return updated;
    }

    async updateUserRole(id, role, actorUser = null) {
        const allowedRoles = ['customer', 'owner', 'driver', 'admin'];
        const cleanRole = String(role || '').trim().toLowerCase();
        if (!allowedRoles.includes(cleanRole)) {
            throw new AppError(`Invalid role. Allowed: ${allowedRoles.join(', ')}`, 400);
        }
        const existing = await usersRepo.findById(id);
        if (!existing) throw new AppError('User record not found', 404);
        await this._assertSuperAdminPrivilege(actorUser, { ...existing, role: existing.role === 'admin' || cleanRole === 'admin' ? 'admin' : existing.role });
        if (existing.id === 'usr-admin-1' && cleanRole !== 'admin') {
            throw new AppError('Primary Super Admin role cannot be downgraded', 403);
        }
        const updated = await usersRepo.updateRole(id, cleanRole);
        await db.execute('UPDATE users SET tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ?', [id]).catch(() => {});
        await cache.del(`auth:user:${id}`);
        eventBus.publish('session:revoked', { userId: id, reason: 'role_changed' }, { room: `user_${id}`, broadcastWs: true });
        return updated;
    }

    async assignUserPassword(id, newPassword, adminUser) {
        if (adminUser?.role !== 'admin') {
            throw new AppError('Forbidden: Admin access required', 403);
        }
        const raw = String(newPassword || '').trim();
        if (raw.length < 6) {
            throw new AppError('New password must be at least 6 characters', 400);
        }
        const existing = await usersRepo.findById(id);
        if (!existing) throw new AppError('User record not found', 404);
        await this._assertSuperAdminPrivilege(adminUser, existing);

        const hashed = await bcrypt.hash(raw, 10);
        await db.execute(
            'UPDATE users SET password = ?, tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ?',
            [hashed, id]
        );
        await cache.del(`auth:user:${id}`);
        eventBus.publish('session:revoked', { userId: id, reason: 'admin_password_reset' }, { room: `user_${id}`, broadcastWs: true });
        await auditLogger.log({
            actorId: adminUser.userId,
            actorRole: adminUser.role,
            action: 'ADMIN_ASSIGNED_PASSWORD',
            entityType: 'user',
            entityId: id,
            summary: `Admin assigned a new login password for ${existing.username || existing.id} (${existing.role})`
        });
        return { success: true, userId: id, username: existing.username };
    }

    // --- Staff Access Control ---
    async listStaff() {
        return await usersRepo.listStaff();
    }

    async createStaff({ name, email, role, hub, password }, actorUser = null) {
        await this._assertSuperAdminPrivilege(actorUser);
        const cleanName = String(name || '').trim();
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanRole = String(role || 'Dispatch Manager').trim();
        const cleanHub = String(hub || 'Dhaka Central Hub').trim();

        if (!cleanName || !cleanEmail) {
            throw new AppError('Staff name and email are required', 400);
        }
        if (cleanRole.toLowerCase() === 'super admin') {
            throw new AppError('Forbidden: Additional Super Admin roles cannot be assigned via staff creation', 403);
        }

        const existing = await usersRepo.findStaffByEmail(cleanEmail);
        if (existing) {
            throw new AppError('A staff member with this email already exists', 409);
        }

        const now = new Date().toISOString();
        const staffId = `stf-${randomUUID().slice(0, 8)}`;
        const userId = `adm-${randomUUID().slice(0, 8)}`;
        const permissions = ROLE_PERMISSIONS_MAP[cleanRole] || 'Standard Operation Access';

        // Sync to users table with hashed password so staff can authenticate securely
        const rawPass = password && String(password).length >= 6 ? String(password) : randomUUID();
        const hashed = await bcrypt.hash(rawPass, 10);
        const existingUser = await db.queryOne('SELECT id, role FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)', [cleanEmail, cleanEmail]);
        if (existingUser && existingUser.role !== 'admin') {
            throw new AppError('A non-admin account already uses this email. Use a dedicated staff email.', 409);
        }
        let linkedUserId = existingUser ? existingUser.id : userId;

        const resStaff = await db.transaction(async (tx) => {
            if (!existingUser) {
                await tx.execute(
                    `INSERT INTO users (id, name, username, email, password, role, status, emailVerified, createdAt)
                     VALUES (?, ?, ?, ?, ?, 'admin', 'approved', 1, ?)`,
                    [userId, cleanName, cleanEmail, cleanEmail, hashed, now]
                );
            }
            await tx.execute(
                `INSERT INTO staff_members (id, userId, name, email, role, permissions, hub, status, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
                [staffId, linkedUserId, cleanName, cleanEmail, cleanRole, permissions, cleanHub, now]
            );
            return await tx.queryOne('SELECT * FROM staff_members WHERE id = ?', [staffId]);
        });
        await cache.del(`auth:user:${linkedUserId}`);
        return resStaff;
    }

    async toggleStaffStatus(id, desiredStatus, actorUser = null) {
        await this._assertSuperAdminPrivilege(actorUser);
        const existing = await usersRepo.findStaffById(id);
        if (!existing) throw new AppError('Staff member not found', 404);
        if (existing.role === 'Super Admin') {
            throw new AppError('Super Admin status cannot be modified', 403);
        }
        const nextStatus = desiredStatus || (existing.status === 'Active' ? 'Suspended' : 'Active');
        const updated = await db.transaction(async (tx) => {
            if (existing.userId) {
                const userStatus = nextStatus === 'Active' ? 'approved' : 'suspended';
                await tx.execute("UPDATE users SET status = ?, tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ?", [userStatus, existing.userId]);
            }
            await tx.execute('UPDATE staff_members SET status = ? WHERE id = ?', [nextStatus, id]);
            return await tx.queryOne('SELECT * FROM staff_members WHERE id = ?', [id]);
        });
        if (existing.userId) {
            await cache.del(`auth:user:${existing.userId}`);
            if (nextStatus !== 'Active') {
                eventBus.publish('session:revoked', { userId: existing.userId, reason: 'staff_suspended' }, { room: `user_${existing.userId}`, broadcastWs: true });
            }
        }
        return updated;
    }

    async deleteStaff(id, actorUser = null) {
        await this._assertSuperAdminPrivilege(actorUser);
        const existing = await usersRepo.findStaffById(id);
        if (!existing) throw new AppError('Staff member not found', 404);
        if (existing.role === 'Super Admin') {
            throw new AppError('Super Admin access cannot be revoked', 403);
        }
        await db.transaction(async (tx) => {
            await tx.execute('DELETE FROM staff_members WHERE id = ?', [id]);
            if (existing.userId) {
                await tx.execute("UPDATE users SET status = 'suspended', tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE id = ? AND role = 'admin'", [existing.userId]);
            }
        });
        if (existing.userId) {
            await cache.del(`auth:user:${existing.userId}`);
            eventBus.publish('session:revoked', { userId: existing.userId, reason: 'staff_revoked' }, { room: `user_${existing.userId}`, broadcastWs: true });
        }
        return { success: true };
    }

    async deleteUser(id, actor) {
        const target = await usersRepo.findById(id);
        if (!target) throw new AppError('User account not found', 404);
        await this._assertSuperAdminPrivilege(actor, target);
        if (actor && actor.userId === id) {
            throw new AppError('You cannot delete your own active admin account.', 400);
        }
        if (String(target.role || '').toLowerCase() === 'admin') {
            const admins = await db.queryAll("SELECT id FROM users WHERE role = 'admin'");
            if (admins.length <= 1) {
                throw new AppError('Cannot delete the last remaining admin account.', 400);
            }
        }

        await db.transaction(async (tx) => {
            await tx.execute('DELETE FROM staff_members WHERE userId = ?', [id]).catch(() => {});
            await tx.execute('DELETE FROM notifications WHERE userId = ?', [id]).catch(() => {});
            await tx.execute('DELETE FROM drivers WHERE userId = ?', [id]).catch(() => {});
            await tx.execute('DELETE FROM users WHERE id = ?', [id]);
        });

        await cache.del(`auth:user:${id}`);
        eventBus.publish('session:revoked', { userId: id, reason: 'account_deleted' }, { room: `user_${id}`, broadcastWs: true });
        return { deletedUserId: id };
    }
}

module.exports = new UsersService();
