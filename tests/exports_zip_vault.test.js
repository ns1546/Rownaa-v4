const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const cryptoVault = require('../src/utils/cryptoVault');

const TINY_PNG_B64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function binaryParser(res, callback) {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => callback(null, Buffer.concat(chunks)));
}

/**
 * Parses PKZIP Central Directory + Local File Headers from a ZIP Buffer
 * to inspect every archive entry name, encryption bit (bit 0), and compression method.
 */
function parseZipEntries(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 30) {
        throw new Error('Invalid or empty ZIP buffer');
    }
    // Check PK\x03\x04 magic bytes at offset 0
    if (buf.readUInt32LE(0) !== 0x04034b50) {
        throw new Error(`Invalid ZIP magic header: 0x${buf.readUInt32LE(0).toString(16)}`);
    }

    const entries = [];
    let offset = 0;
    while (offset + 46 <= buf.length) {
        const idx = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), offset);
        if (idx === -1 || idx + 46 > buf.length) break;
        const flags = buf.readUInt16LE(idx + 8);
        const method = buf.readUInt16LE(idx + 10);
        const fnLen = buf.readUInt16LE(idx + 28);
        const exLen = buf.readUInt16LE(idx + 30);
        const cmLen = buf.readUInt16LE(idx + 32);
        const name = buf.subarray(idx + 46, idx + 46 + fnLen).toString('utf8');
        entries.push({
            name,
            flags,
            encrypted: (flags & 0x0001) === 0x0001,
            method
        });
        offset = idx + 46 + fnLen + exLen + cmLen;
    }
    return entries;
}

describe('Admin Password-Protected Driver & Owner KYC ZIP Vault', () => {
    let adminCookie = [];
    let customerCookie = [];

    const testIds = {
        orgId: 'org-zip-test-1',
        drvId: 'drv-zip-test-1',
        vehId: 'veh-zip-test-1',
        drvPhone: '01799887701',
        ownerPhone: '01799887702',
        secretNid: '987654321099'
    };

    beforeAll(async () => {
        const adminRes = await request(app).post('/api/login').send({ username: 'admin', password: 'admin123' });
        expect(adminRes.status).toBe(200);
        adminCookie = adminRes.headers['set-cookie'];

        const custRes = await request(app).post('/api/login').send({ username: 'customer', password: 'customer123' });
        expect(custRes.status).toBe(200);
        customerCookie = custRes.headers['set-cookie'];

        const now = new Date().toISOString();
        const encDriverNid = cryptoVault.encryptField(testIds.secretNid);
        const encOwnerNid = cryptoVault.encryptField('112233445566');

        await db.execute(
            `INSERT OR REPLACE INTO organizations (
                id, name, ownerName, phone, altPhone, address,
                tradeLicenseNumber, tradeLicenseExpiry, tradeLicensePhoto,
                ownerPhoto, ownerNidNumber, ownerNidFront, ownerNidBack, ownerTin,
                ownerPermanentAddress, ownerPresentAddress,
                payoutMethod, payoutDetailsJson, registrationCase, serviceDomain,
                approvalStatus, otpVerified, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                testIds.orgId, 'Zip Vault Fleet Ltd', 'Tariqul Islam', testIds.ownerPhone, '01899887702', 'Gulshan 2, Dhaka',
                'TRAD-DHAKA-7788', '2028-12-31', TINY_PNG_B64,
                TINY_PNG_B64, encOwnerNid, TINY_PNG_B64, TINY_PNG_B64, 'TIN-55443322',
                'Mirpur 10, Dhaka', 'Banani, Dhaka',
                'bkash', JSON.stringify({ account: '01799887702' }), 'case_3', 'car',
                'approved', 1, now
            ]
        );

        await db.execute(
            `INSERT OR REPLACE INTO inventory (
                id, name, category, vehicleType, registration, model, year, color,
                seats, bags, baseRate, image, isActive,
                ownerId, organizationId, ownerName, ownerPhone, ownerPhoto,
                ownerNidNumber, ownerNidFront, ownerNidBack, approvalStatus,
                photosJson, documentsJson, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                testIds.vehId, 'Toyota Noah Hybrid ZIP', 'noah', 'car', 'DHAKA-METRO-GA-9988', 'Noah X', '2022', 'Pearl White',
                7, 4, 4500, TINY_PNG_B64, 1,
                testIds.orgId, testIds.orgId, 'Tariqul Islam', testIds.ownerPhone, TINY_PNG_B64,
                encOwnerNid, TINY_PNG_B64, TINY_PNG_B64, 'approved',
                JSON.stringify([TINY_PNG_B64]),
                JSON.stringify({ fitness: TINY_PNG_B64, taxToken: TINY_PNG_B64 }),
                now
            ]
        );

        await db.execute(
            `INSERT OR REPLACE INTO drivers (
                id, name, phone, licenseNumber, licenseExpiry, nidNumber,
                permanentAddress, presentAddress, emergencyPhone,
                photo, nidFront, nidBack, licensePhoto,
                status, approvalStatus, registrationCase, isOwnerDriver,
                organizationId, ownerId, vehicleId, vehicleAssigned, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                testIds.drvId, 'Kamal Hossain ZIP', testIds.drvPhone, 'DL-BD-998877', '2029-05-01', encDriverNid,
                'Uttara Sector 7', 'Dhanmondi 27', '01911223344',
                TINY_PNG_B64, TINY_PNG_B64, TINY_PNG_B64, TINY_PNG_B64,
                'available', 'approved', 'case_3', 0,
                testIds.orgId, testIds.orgId, testIds.vehId, 'Toyota Noah Hybrid ZIP', now
            ]
        );
    });

    afterAll(async () => {
        await db.execute('DELETE FROM drivers WHERE id = ?', [testIds.drvId]).catch(() => {});
        await db.execute('DELETE FROM inventory WHERE id = ?', [testIds.vehId]).catch(() => {});
        await db.execute('DELETE FROM organizations WHERE id = ?', [testIds.orgId]).catch(() => {});
        await db.execute("DELETE FROM audit_logs WHERE action = 'EXPORT_ENCRYPTED_KYC_ZIP'").catch(() => {});
    });

    it('blocks unauthenticated and non-admin callers on ZIP export endpoints', async () => {
        const unauthDir = await request(app).get('/api/exports/directory');
        expect(unauthDir.status).toBe(401);

        const custDir = await request(app).get('/api/exports/directory').set('Cookie', customerCookie);
        expect(custDir.status).toBe(403);

        const custArchive = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', customerCookie)
            .send({ scope: 'all', zipPassword: 'AdminVault#99', encryptionMethod: 'zip20' });
        expect(custArchive.status).toBe(403);
    });

    it('lists Drivers & Owners in directory with computed KYC document counts', async () => {
        const res = await request(app)
            .get('/api/exports/directory')
            .set('Cookie', adminCookie);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const drv = res.body.drivers.find(d => d.id === testIds.drvId);
        expect(drv).toBeTruthy();
        expect(drv.phone).toBe(testIds.drvPhone);
        expect(drv.docsCount).toBeGreaterThanOrEqual(4);

        const owner = res.body.owners.find(o => o.id === testIds.orgId || o.organizationId === testIds.orgId);
        expect(owner).toBeTruthy();
        expect(owner.docsCount).toBeGreaterThanOrEqual(4);
        expect(owner.vehiclesCount).toBeGreaterThanOrEqual(1);
    });

    it('validates custom ZIP password & selection requirements', async () => {
        const shortPw = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({ scope: 'all', zipPassword: '12', encryptionMethod: 'zip20' });
        expect(shortPw.status).toBe(400);

        const emptyCustom = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({ scope: 'custom', zipPassword: 'MySecretZipPass!', encryptionMethod: 'zip20', driverIds: [], ownerIds: [] });
        expect(emptyCustom.status).toBe(400);

        const emptyLookup = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({ scope: 'lookup', zipPassword: 'MySecretZipPass!', lookupQuery: 'a' });
        expect(emptyLookup.status).toBe(400);
    });

    it('exports Custom multi-pick encrypted ZIP with organized folders, index CSV, and encrypted entries', async () => {
        const zipPass = 'RownaaAdminSecret#2026';
        const res = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({
                scope: 'custom',
                driverIds: [testIds.drvId],
                ownerIds: [testIds.orgId],
                zipPassword: zipPass,
                encryptionMethod: 'zip20'
            })
            .buffer(true)
            .parse(binaryParser);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('application/zip');
        expect(res.headers['x-export-drivers-count']).toBe('1');
        expect(res.headers['x-export-owners-count']).toBe('1');

        const entries = parseZipEntries(res.body);
        const names = entries.map(e => e.name);
        expect(names).toContain('00_INDEX_MASTER.csv');
        expect(names).toContain('00_ARCHIVE_MANIFEST.json');
        expect(names).toContain('README.txt');
        expect(names.some(n => n.startsWith(`Drivers/${testIds.drvId}_`) && n.endsWith('/Profile_Summary.txt'))).toBe(true);
        expect(names.some(n => n.startsWith(`Drivers/${testIds.drvId}_`) && n.endsWith('/Documents_KYC/02_NID_Front.png'))).toBe(true);
        expect(names.some(n => n.startsWith(`Owners/${testIds.orgId}_`) && n.endsWith('/Owner_Profile_Summary.txt'))).toBe(true);
        expect(names.some(n => n.startsWith(`Owners/${testIds.orgId}_`) && n.endsWith('/Documents_KYC/04_Trade_License.png'))).toBe(true);

        // Every single file entry must have PKZIP bit 0 encryption flag set
        expect(entries.length).toBeGreaterThanOrEqual(10);
        entries.forEach(entry => {
            expect(entry.encrypted).toBe(true);
        });

        // Encrypted contents must NOT expose decrypted NID plaintext in raw buffer
        expect(res.body.includes(Buffer.from(testIds.secretNid))).toBe(false);

        // Audit log must record export event WITHOUT ever persisting plaintext zipPassword
        const auditRow = await db.queryOne(
            "SELECT * FROM audit_logs WHERE action = 'EXPORT_ENCRYPTED_KYC_ZIP' ORDER BY createdAt DESC LIMIT 1"
        );
        expect(auditRow).toBeTruthy();
        expect(String(auditRow.metadataJson || '')).not.toContain(zipPass);
        expect(String(auditRow.summary || '')).not.toContain(zipPass);
    });

    it('supports Full All, Drivers Only, Owners Only, ID/Phone Lookup, and AES-256 encryption', async () => {
        const exportsService = require('../src/modules/exports/exports.service');

        // 1. Lookup by normalized international phone (+880...) over AES-256
        const lookupOwnerRes = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({
                scope: 'lookup',
                lookupQuery: '+88' + testIds.ownerPhone,
                zipPassword: 'OwnerLookupPass#99',
                encryptionMethod: 'aes256'
            })
            .buffer(true)
            .parse(binaryParser);

        expect(lookupOwnerRes.status).toBe(200);
        expect(lookupOwnerRes.headers['x-export-owners-count']).toBe('1');
        const aesEntries = parseZipEntries(lookupOwnerRes.body);
        expect(aesEntries.some(e => e.name.startsWith(`Owners/${testIds.orgId}_`))).toBe(true);
        expect(aesEntries.every(e => e.encrypted && e.method === 99)).toBe(true); // method 99 = WinZip AES

        // 2. Lookup by Driver ID
        const lookupDriverRes = await request(app)
            .post('/api/exports/archive')
            .set('Cookie', adminCookie)
            .send({
                scope: 'lookup',
                lookupQuery: testIds.drvId,
                zipPassword: 'DriverLookupPass#99',
                encryptionMethod: 'zip20'
            })
            .buffer(true)
            .parse(binaryParser);

        expect(lookupDriverRes.status).toBe(200);
        expect(lookupDriverRes.headers['x-export-drivers-count']).toBe('1');
        const drvEntries = parseZipEntries(lookupDriverRes.body);
        expect(drvEntries.some(e => e.name.startsWith(`Drivers/${testIds.drvId}_`))).toBe(true);

        // 3. Full All, Drivers Only, & Owners Only on isolated dataset slice
        const fullData = await exportsService._loadNormalizedDatasets();
        const miniDrivers = fullData.drivers.filter(d => d.id === testIds.drvId);
        const miniOwners = fullData.owners.filter(o => o.id === testIds.orgId || o.organizationId === testIds.orgId);
        const spy = jest.spyOn(exportsService, '_loadNormalizedDatasets').mockResolvedValue({
            drivers: miniDrivers,
            owners: miniOwners
        });

        try {
            const allZip = await exportsService.generateEncryptedZipBuffer({
                scope: 'all', zipPassword: 'FullAllPass#11', encryptionMethod: 'zip20', exportedBy: 'admin'
            });
            expect(allZip.driversCount).toBe(1);
            expect(allZip.ownersCount).toBe(1);
            const allEntries = parseZipEntries(allZip.buffer);
            expect(allEntries.some(e => e.name.startsWith(`Drivers/${testIds.drvId}_`))).toBe(true);
            expect(allEntries.some(e => e.name.startsWith(`Owners/${testIds.orgId}_`))).toBe(true);

            const drvOnlyZip = await exportsService.generateEncryptedZipBuffer({
                scope: 'drivers', zipPassword: 'DrvOnlyPass#11', encryptionMethod: 'zip20', exportedBy: 'admin'
            });
            expect(drvOnlyZip.driversCount).toBe(1);
            expect(drvOnlyZip.ownersCount).toBe(0);

            const ownOnlyZip = await exportsService.generateEncryptedZipBuffer({
                scope: 'owners', zipPassword: 'OwnOnlyPass#11', encryptionMethod: 'zip20', exportedBy: 'admin'
            });
            expect(ownOnlyZip.driversCount).toBe(0);
            expect(ownOnlyZip.ownersCount).toBe(1);
        } finally {
            spy.mockRestore();
        }
    }, 15000);
});
