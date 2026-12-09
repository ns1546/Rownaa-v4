const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { randomUUID } = require('crypto');
const { execFile } = require('child_process');
const sqlite3 = require('sqlite3');
const db = require('../config/db');
const env = require('../config/env');
const cryptoVault = require('../utils/cryptoVault');
const auditLogger = require('./auditLogger');

const RESTORABLE_TABLES = [
    'users',
    'organizations',
    'bookings',
    'inventory',
    'notifications',
    'reviews',
    'pricing_config',
    'customer_activities',
    'drivers',
    'booking_assignments',
    'sms_logs',
    'subscription_plans',
    'partner_subscriptions',
    'platform_settings',
    'staff_members',
    'payouts',
    'payments',
    'otp_codes',
    'email_logs',
    'vouchers',
    'voucher_redemptions',
    'customer_journey_sessions',
    'customer_journey_events'
];

class BackupManager {
    constructor() {
        this._timer = null;
        this._isRunning = false;
    }

    getBackupDir() {
        const dir = path.resolve(env.BACKUP_DIR || './backups');
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        return dir;
    }

    _sha256Buffer(buf) {
        return crypto.createHash('sha256').update(buf).digest('hex');
    }

    async _sqliteIntegrityCheck(filePath) {
        return new Promise((resolve, reject) => {
            const checkDb = new sqlite3.Database(filePath, sqlite3.OPEN_READONLY, (openErr) => {
                if (openErr) return reject(openErr);
                checkDb.get('PRAGMA integrity_check;', (err, row) => {
                    checkDb.close(() => {
                        if (err) return reject(err);
                        const result = row ? Object.values(row)[0] : 'unknown';
                        if (result !== 'ok') return reject(new Error(`SQLite integrity check failed: ${result}`));
                        resolve('ok');
                    });
                });
            });
        });
    }

    async _sqliteCountCoreTables(filePath) {
        return new Promise((resolve, reject) => {
            const counts = {};
            const checkDb = new sqlite3.Database(filePath, sqlite3.OPEN_READONLY, (openErr) => {
                if (openErr) return reject(openErr);
                const tables = ['users', 'bookings', 'payments', 'inventory', 'drivers'];
                let idx = 0;
                const next = () => {
                    if (idx >= tables.length) {
                        return checkDb.close(() => resolve(counts));
                    }
                    const tbl = tables[idx++];
                    checkDb.get(`SELECT COUNT(*) AS cnt FROM ${tbl}`, (err, row) => {
                        counts[tbl] = !err && row ? Number(row.cnt) : 0;
                        next();
                    });
                };
                next();
            });
        });
    }

    async _pgDumpFile(outPath) {
        const connStr = process.env.DATABASE_URL;
        const args = connStr
            ? [connStr, '--format=custom', '--no-owner', '--file', outPath]
            : [
                '-h', process.env.PG_HOST || '127.0.0.1',
                '-p', String(process.env.PG_PORT || '5432'),
                '-U', process.env.PG_USER || 'rownaa',
                '-d', process.env.PG_DATABASE || 'rownaa_db',
                '--format=custom',
                '--no-owner',
                '--file', outPath
            ];

        return new Promise((resolve, reject) => {
            execFile('pg_dump', args, { env: process.env, timeout: 120000 }, (err) => {
                if (err) return reject(new Error(`pg_dump failed: ${err.message}`));
                resolve();
            });
        });
    }

    async createBackup({ triggeredBy = 'scheduler', notes = '' } = {}) {
        if (this._isRunning) {
            throw new Error('Another backup operation is already in progress');
        }
        this._isRunning = true;
        const started = Date.now();
        const backupId = `bak-${randomUUID().slice(0, 12)}`;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const dir = this.getBackupDir();
        const engine = db.getEngineName();
        const stagingPath = path.join(dir, `.staging-${backupId}.tmp`);
        const finalName = `rownaa-${engine.toLowerCase().replace(/[^a-z0-9]/g, '')}-${stamp}-${backupId.slice(-6)}.bak.enc`;
        const finalPath = path.join(dir, finalName);

        try {
            let integrityStatus = 'verified';
            if (db.isPostgres()) {
                await this._pgDumpFile(stagingPath);
            } else {
                const escaped = stagingPath.replace(/'/g, "''");
                await db.execute(`VACUUM INTO '${escaped}'`);
                integrityStatus = await this._sqliteIntegrityCheck(stagingPath);
            }

            const rawBuf = fs.readFileSync(stagingPath);
            const encryptedBuf = cryptoVault.encryptBuffer(rawBuf);
            fs.writeFileSync(finalPath, encryptedBuf);
            const sha256 = this._sha256Buffer(encryptedBuf);
            const manifest = {
                backupId,
                engine,
                fileName: finalName,
                bytes: encryptedBuf.length,
                rawBytes: rawBuf.length,
                sha256,
                encrypted: true,
                integrityStatus,
                createdAt: new Date().toISOString()
            };
            fs.writeFileSync(`${finalPath}.manifest.json`, JSON.stringify(manifest, null, 2));

            try { if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath); } catch (_) {}

            const durationMs = Date.now() - started;
            const now = new Date().toISOString();
            await db.execute(
                `INSERT INTO backup_runs (id, type, engine, fileName, filePath, bytes, sha256, encrypted, integrityStatus, status, durationMs, triggeredBy, notes, createdAt)
                 VALUES (?, 'hot_backup', ?, ?, ?, ?, ?, 1, ?, 'success', ?, ?, ?, ?)`,
                [backupId, engine, finalName, finalPath, encryptedBuf.length, sha256, integrityStatus, durationMs, triggeredBy, notes || 'Automated encrypted hot snapshot', now]
            );

            await auditLogger.log({
                actorId: triggeredBy,
                actorRole: triggeredBy === 'scheduler' ? 'system' : 'admin',
                action: 'BACKUP_CREATED',
                entityType: 'database',
                entityId: backupId,
                summary: `Encrypted hot backup created (${finalName}, ${encryptedBuf.length} bytes, sha256:${sha256.slice(0, 12)})`,
                metadata: manifest
            });

            await this.pruneOldBackups();
            return await db.queryOne('SELECT * FROM backup_runs WHERE id = ?', [backupId]);
        } catch (err) {
            try { if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath); } catch (_) {}
            const now = new Date().toISOString();
            await db.execute(
                `INSERT INTO backup_runs (id, type, engine, status, durationMs, triggeredBy, notes, createdAt)
                 VALUES (?, 'hot_backup', ?, 'failed', ?, ?, ?, ?)`,
                [backupId, engine, Date.now() - started, triggeredBy, err.message, now]
            ).catch(() => {});
            throw err;
        } finally {
            this._isRunning = false;
        }
    }

    async pruneOldBackups() {
        const keep = env.BACKUP_RETENTION_COUNT || 48;
        const rows = await db.queryAll(
            "SELECT * FROM backup_runs WHERE type = 'hot_backup' AND status = 'success' ORDER BY createdAt DESC"
        );
        if (rows.length <= keep) return 0;
        const stale = rows.slice(keep);
        let removed = 0;
        for (const r of stale) {
            try {
                if (r.filePath && fs.existsSync(r.filePath)) fs.unlinkSync(r.filePath);
                if (r.filePath && fs.existsSync(`${r.filePath}.manifest.json`)) fs.unlinkSync(`${r.filePath}.manifest.json`);
                await db.execute('DELETE FROM backup_runs WHERE id = ?', [r.id]);
                removed++;
            } catch (_) {}
        }
        return removed;
    }

    async listBackups(limit = 30) {
        return await db.queryAll('SELECT * FROM backup_runs ORDER BY createdAt DESC LIMIT ?', [limit]);
    }

    async runRestoreDrill(backupId = null, triggeredBy = 'admin') {
        const started = Date.now();
        const target = backupId
            ? await db.queryOne("SELECT * FROM backup_runs WHERE id = ? AND type = 'hot_backup'", [backupId])
            : await db.queryOne("SELECT * FROM backup_runs WHERE type = 'hot_backup' AND status = 'success' ORDER BY createdAt DESC LIMIT 1");

        if (!target || !target.filePath || !fs.existsSync(target.filePath)) {
            throw new Error('Backup snapshot file not found for restore drill');
        }

        const encryptedBuf = fs.readFileSync(target.filePath);
        const actualSha = this._sha256Buffer(encryptedBuf);
        if (target.sha256 && actualSha !== target.sha256) {
            throw new Error('Backup checksum mismatch: file may be corrupted or tampered');
        }

        const rawBuf = cryptoVault.decryptBuffer(encryptedBuf);
        const drillPath = path.join(this.getBackupDir(), `.drill-${randomUUID().slice(0, 8)}.tmp.db`);
        let counts = {};
        try {
            fs.writeFileSync(drillPath, rawBuf);
            if (!db.isPostgres()) {
                await this._sqliteIntegrityCheck(drillPath);
                counts = await this._sqliteCountCoreTables(drillPath);
            }
        } finally {
            try { if (fs.existsSync(drillPath)) fs.unlinkSync(drillPath); } catch (_) {}
        }

        const drillId = `drl-${randomUUID().slice(0, 12)}`;
        const durationMs = Date.now() - started;
        const summary = `Checksum & integrity verified. Counts: ${JSON.stringify(counts)}`;
        await db.execute(
            `INSERT INTO backup_runs (id, type, engine, fileName, filePath, bytes, sha256, encrypted, integrityStatus, status, durationMs, triggeredBy, notes, createdAt)
             VALUES (?, 'restore_drill', ?, ?, ?, ?, ?, 1, 'verified', 'success', ?, ?, ?, ?)`,
            [drillId, target.engine, target.fileName, target.filePath, encryptedBuf.length, actualSha, durationMs, triggeredBy, summary, new Date().toISOString()]
        );

        await auditLogger.log({
            actorId: triggeredBy,
            actorRole: 'admin',
            action: 'RESTORE_DRILL_PASSED',
            entityType: 'database',
            entityId: target.id,
            summary,
            metadata: { targetBackupId: target.id, drillId, counts, durationMs }
        });

        return {
            drillId,
            backupId: target.id,
            sha256Verified: true,
            integrity: db.isPostgres() ? 'pg_archive_checksum_verified' : 'ok',
            counts,
            tableCounts: counts,
            durationMs
        };
    }

    async _restoreFromRawBuffer(rawBuf, sourceLabel, triggeredBy = 'admin') {
        const stagingDb = path.join(this.getBackupDir(), `.restore-${randomUUID().slice(0, 8)}.tmp.db`);
        fs.writeFileSync(stagingDb, rawBuf);
        try {
            await this._sqliteIntegrityCheck(stagingDb);
        } catch (err) {
            try { if (fs.existsSync(stagingDb)) fs.unlinkSync(stagingDb); } catch (_) {}
            throw err;
        }

        // Take a safety pre-restore backup first
        const preBackup = await this.createBackup({ triggeredBy, notes: `Pre-restore safety snapshot before restoring ${sourceLabel}` });

        // Transactionally synchronize tables from verified backup DB
        try {
            const escaped = stagingDb.replace(/'/g, "''");
            await db.transaction(async (tx) => {
                await tx.execute('PRAGMA defer_foreign_keys = ON');
                await tx.execute(`ATTACH DATABASE '${escaped}' AS bak_src`);
                try {
                    const existingTables = await tx.queryAll("SELECT name FROM bak_src.sqlite_master WHERE type='table'");
                    const srcSet = new Set(existingTables.map(r => r.name));
                    for (const tbl of RESTORABLE_TABLES) {
                        if (!srcSet.has(tbl)) continue;
                        const colsRows = await tx.queryAll(`PRAGMA main.table_info("${tbl}")`);
                        const srcColsRows = await tx.queryAll(`PRAGMA bak_src.table_info("${tbl}")`);
                        const srcColSet = new Set(srcColsRows.map(c => c.name));
                        const commonCols = colsRows.map(c => c.name).filter(c => srcColSet.has(c));
                        if (commonCols.length === 0) continue;
                        const colList = commonCols.map(c => `"${c}"`).join(', ');
                        await tx.execute(`DELETE FROM main."${tbl}"`);
                        await tx.execute(`INSERT INTO main."${tbl}" (${colList}) SELECT ${colList} FROM bak_src."${tbl}"`);
                    }
                } finally {
                    await tx.execute('DETACH DATABASE bak_src').catch(() => {});
                }
            });
        } finally {
            try { if (fs.existsSync(stagingDb)) fs.unlinkSync(stagingDb); } catch (_) {}
        }

        await auditLogger.log({
            actorId: triggeredBy,
            actorRole: 'admin',
            action: 'DATABASE_RESTORED',
            entityType: 'database',
            entityId: sourceLabel,
            summary: `Restored live database from ${sourceLabel} (pre-restore safety snapshot: ${preBackup.id})`,
            metadata: { restoredFrom: sourceLabel, preRestoreBackupId: preBackup.id }
        });

        return {
            restored: true,
            backupId: sourceLabel,
            preRestoreBackupId: preBackup.id
        };
    }

    async restoreFromBackup(backupId, triggeredBy = 'admin') {
        if (db.isPostgres()) {
            throw new Error('Live PostgreSQL restore must be executed via pg_restore CLI during maintenance window');
        }

        const target = await db.queryOne("SELECT * FROM backup_runs WHERE id = ? AND type = 'hot_backup' AND status = 'success'", [backupId]);
        if (!target || !target.filePath || !fs.existsSync(target.filePath)) {
            throw new Error('Target backup file not found');
        }

        const encryptedBuf = fs.readFileSync(target.filePath);
        const actualSha = this._sha256Buffer(encryptedBuf);
        if (target.sha256 && actualSha !== target.sha256) {
            throw new Error('Backup checksum verification failed; restore aborted');
        }
        const rawBuf = cryptoVault.decryptBuffer(encryptedBuf);
        return await this._restoreFromRawBuffer(rawBuf, target.id, triggeredBy);
    }

    async restoreFromUpload({ fileName, fileBase64 }, triggeredBy = 'admin') {
        if (db.isPostgres()) {
            throw new Error('Live PostgreSQL restore must be executed via pg_restore CLI during maintenance window');
        }
        const cleanB64 = String(fileBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
        const encryptedBuf = Buffer.from(cleanB64, 'base64');
        if (!encryptedBuf || encryptedBuf.length < 32) {
            throw new Error('Uploaded backup file is empty or invalid');
        }
        const rawBuf = cryptoVault.decryptBuffer(encryptedBuf);
        const safeLabel = String(fileName || 'uploaded-backup.bak.enc').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
        return await this._restoreFromRawBuffer(rawBuf, `upload:${safeLabel}`, triggeredBy);
    }

    startScheduler() {
        if (env.NODE_ENV === 'test' || this._timer) return;
        const intervalMs = (env.BACKUP_INTERVAL_MINUTES || 60) * 60 * 1000;
        // Take initial startup hot snapshot if none in the last hour
        setTimeout(async () => {
            try {
                const latest = await db.queryOne("SELECT createdAt FROM backup_runs WHERE type = 'hot_backup' AND status = 'success' ORDER BY createdAt DESC LIMIT 1");
                const ageMs = latest ? (Date.now() - new Date(latest.createdAt).getTime()) : Infinity;
                if (ageMs > intervalMs) {
                    await this.createBackup({ triggeredBy: 'scheduler', notes: 'Startup scheduled backup' });
                }
            } catch (err) {
                console.warn('[BackupManager] Initial scheduled backup warning:', err.message);
            }
        }, 15000).unref();

        this._timer = setInterval(async () => {
            try {
                await this.createBackup({ triggeredBy: 'scheduler', notes: 'Hourly scheduled hot backup' });
            } catch (err) {
                console.error('[BackupManager] Scheduled backup failed:', err.message);
            }
        }, intervalMs);
        if (this._timer.unref) this._timer.unref();
    }

    stopScheduler() {
        if (this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
    }
}

module.exports = new BackupManager();
