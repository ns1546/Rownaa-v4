const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const archiver = require('archiver');
const zipEncryptedPlugin = require('archiver-zip-encrypted');
const db = require('../../config/db');
const cryptoVault = require('../../utils/cryptoVault');
const auditLogger = require('../../infrastructure/auditLogger');

let formatRegistered = false;
function ensureZipEncryptedFormat() {
    if (formatRegistered) return;
    try {
        archiver.registerFormat('zip-encrypted', zipEncryptedPlugin);
        formatRegistered = true;
    } catch (err) {
        if (String(err?.message || '').toLowerCase().includes('already registered')) {
            formatRegistered = true;
        } else {
            throw err;
        }
    }
}

const ROOT_DIR = path.resolve(__dirname, '../../..');
const ALLOWED_ASSET_DIRS = [
    path.resolve(ROOT_DIR, 'uploads'),
    path.resolve(ROOT_DIR, 'assets')
];

const MIME_EXT_MAP = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'application/pdf': '.pdf'
};

function sanitizePathSegment(raw, fallback = 'record') {
    const cleaned = String(raw || '')
        .normalize('NFKD')
        .replace(/[^\w.\-]+/g, '_')
        .replace(/^[._]+|[._]+$/g, '')
        .replace(/_{2,}/g, '_')
        .slice(0, 64);
    return cleaned || fallback;
}

function normalizePhoneDigits(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('8801') && digits.length === 13) return `0${digits.slice(3)}`;
    if (digits.startsWith('1') && digits.length === 10) return `0${digits}`;
    return digits;
}

function safeJsonParse(raw, fallback) {
    if (!raw) return fallback;
    if (typeof raw !== 'string') return raw;
    const decrypted = cryptoVault.decryptField(raw);
    try {
        return JSON.parse(decrypted);
    } catch (_) {
        return fallback;
    }
}

function csvEscape(val) {
    const s = String(val === null || val === undefined ? '' : val);
    if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

function resolveBinaryAsset(rawValue) {
    const val = String(rawValue || '').trim();
    if (!val) return null;

    // Handle Base64 Data URI safely (block SVG/scripts)
    const dataMatch = val.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (dataMatch) {
        const mime = dataMatch[1].toLowerCase();
        if (mime === 'image/svg+xml' || !MIME_EXT_MAP[mime]) {
            return { type: 'skipped', reason: `Unsupported data URI mime: ${mime}` };
        }
        try {
            const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
            if (!buf.length) return null;
            return { type: 'buffer', buffer: buf, ext: MIME_EXT_MAP[mime] };
        } catch (_) {
            return null;
        }
    }

    // Handle remote links as reference entry
    if (/^https?:\/\//i.test(val)) {
        return { type: 'url', url: val };
    }

    // Resolve local relative path safely inside /uploads or /assets only
    const cleanRel = val.replace(/^[/\\]+/, '').split('?')[0].split('#')[0];
    if (!cleanRel || cleanRel.includes('\0')) return null;
    const candidate = path.resolve(ROOT_DIR, cleanRel);
    const isAllowed = ALLOWED_ASSET_DIRS.some(dir =>
        candidate === dir || candidate.startsWith(dir + path.sep)
    );
    if (!isAllowed) {
        return { type: 'reference', value: val };
    }
    try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            const ext = path.extname(candidate).toLowerCase() || '.bin';
            return { type: 'file', filePath: candidate, ext };
        }
    } catch (_) {
        return null;
    }
    return null;
}

function countNonEmptyMedia(items) {
    return items.filter(Boolean).length;
}

function stripBase64ForJson(value) {
    if (typeof value === 'string') {
        if (value.startsWith('data:') && value.includes(';base64,') && value.length > 160) {
            const mime = value.slice(5, value.indexOf(';base64,'));
            return `[Extracted ${mime} binary asset -> see Documents_KYC/ or Vehicles/ folder]`;
        }
        return value;
    }
    if (Array.isArray(value)) {
        return value.map(stripBase64ForJson);
    }
    if (value && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = stripBase64ForJson(v);
        }
        return out;
    }
    return value;
}

class ExportsService {
    async _loadNormalizedDatasets() {
        const [driverRows, ownerUserRows, orgRows, vehicleRows, allUsers] = await Promise.all([
            db.queryAll('SELECT * FROM drivers ORDER BY createdAt DESC'),
            db.queryAll("SELECT * FROM users WHERE role = 'owner' ORDER BY createdAt DESC, name ASC"),
            db.queryAll('SELECT * FROM organizations ORDER BY createdAt DESC'),
            db.queryAll('SELECT * FROM inventory WHERE deletedAt IS NULL ORDER BY createdAt DESC'),
            db.queryAll('SELECT id, name, username, email, role, status, phone, zones, avatar, payoutMethodsJson, organizationId, createdAt FROM users')
        ]);

        const userById = new Map();
        const userByPhone = new Map();
        allUsers.forEach(u => {
            userById.set(u.id, u);
            const np = normalizePhoneDigits(u.phone);
            if (np) userByPhone.set(np, u);
        });

        const orgById = new Map();
        orgRows.forEach(o => orgById.set(o.id, o));

        const formattedVehicles = vehicleRows.map(v => {
            const photos = safeJsonParse(v.photosJson, []);
            const documents = safeJsonParse(v.documentsJson, {});
            return {
                id: v.id,
                name: v.name,
                category: v.category,
                vehicleType: v.vehicleType || 'car',
                registration: v.registration,
                model: v.model,
                year: v.year,
                color: v.color,
                seats: v.seats,
                bags: v.bags,
                baseRate: v.baseRate,
                isActive: Boolean(v.isActive),
                approvalStatus: v.approvalStatus || 'pending',
                registrationCase: v.registrationCase || 'case_3',
                ownerId: v.ownerId || null,
                organizationId: v.organizationId || null,
                primaryDriverId: v.primaryDriverId || null,
                ownerName: v.ownerName || null,
                ownerPhone: v.ownerPhone || null,
                ownerPhoto: v.ownerPhoto || null,
                ownerPermanentAddress: v.ownerPermanentAddress || null,
                ownerPresentAddress: v.ownerPresentAddress || null,
                ownerNidNumber: cryptoVault.decryptField(v.ownerNidNumber),
                ownerNidFront: v.ownerNidFront || null,
                ownerNidBack: v.ownerNidBack || null,
                ownerTin: cryptoVault.decryptField(v.ownerTin),
                payoutMethod: v.payoutMethod || null,
                payoutDetails: safeJsonParse(v.payoutDetailsJson, null),
                equipmentChecklist: safeJsonParse(v.equipmentChecklist, []),
                serviceTags: safeJsonParse(v.serviceTags, []),
                image: v.image || null,
                photos: Array.isArray(photos) ? photos.filter(Boolean) : [],
                documents: (documents && typeof documents === 'object') ? documents : {},
                createdAt: v.createdAt
            };
        });

        // Build full Drivers records
        const drivers = driverRows.map(d => {
            const linkedUser = (d.userId && userById.get(d.userId)) || (d.phone && userByPhone.get(normalizePhoneDigits(d.phone))) || null;
            const linkedOrg = d.organizationId ? orgById.get(d.organizationId) : null;
            const linkedVehicles = formattedVehicles.filter(v => v.id === d.vehicleId || v.primaryDriverId === d.id);
            return {
                recordType: 'driver',
                id: d.id,
                userId: d.userId || linkedUser?.id || null,
                name: d.name,
                phone: d.phone || linkedUser?.phone || '',
                email: linkedUser?.email || '',
                username: linkedUser?.username || '',
                licenseNumber: d.licenseNumber || '',
                licenseExpiry: d.licenseExpiry || '',
                nidNumber: cryptoVault.decryptField(d.nidNumber) || '',
                tinNumber: cryptoVault.decryptField(d.tinNumber) || '',
                permanentAddress: d.permanentAddress || '',
                presentAddress: d.presentAddress || '',
                emergencyPhone: d.emergencyPhone || '',
                status: d.status || 'available',
                approvalStatus: d.approvalStatus || 'pending',
                registrationCase: d.registrationCase || 'case_3',
                isOwnerDriver: Boolean(d.isOwnerDriver),
                rating: d.rating,
                totalTrips: d.totalTrips,
                payoutMethod: d.payoutMethod || '',
                payoutDetails: safeJsonParse(d.payoutDetailsJson, null),
                organizationId: d.organizationId || null,
                organizationName: linkedOrg?.name || '',
                ownerId: d.ownerId || null,
                vehicleId: d.vehicleId || null,
                vehicleAssigned: d.vehicleAssigned || '',
                zones: linkedUser?.zones || '',
                createdAt: d.createdAt,
                media: {
                    photo: d.photo || null,
                    nidFront: d.nidFront || null,
                    nidBack: d.nidBack || null,
                    licensePhoto: d.licensePhoto || null,
                    avatar: linkedUser?.avatar || null
                },
                vehicles: linkedVehicles
            };
        });

        // Merge Owners (users with role='owner' + organizations + standalone vehicle-owner records)
        const ownersMap = new Map();
        const orgIdToOwnerKey = new Map();
        const phoneToOwnerKey = new Map();

        const registerOwnerRecord = (rec) => {
            const key = rec.id;
            ownersMap.set(key, rec);
            if (rec.organizationId) orgIdToOwnerKey.set(rec.organizationId, key);
            const np = normalizePhoneDigits(rec.phone);
            if (np) phoneToOwnerKey.set(np, key);
        };

        // 1. Seed from organizations first (rich KYC + trade license fields)
        orgRows.forEach(o => {
            const linkedUser = allUsers.find(u => u.organizationId === o.id || (o.phone && normalizePhoneDigits(u.phone) === normalizePhoneDigits(o.phone)));
            const np = normalizePhoneDigits(o.phone || linkedUser?.phone);
            const id = linkedUser?.id || o.id;
            registerOwnerRecord({
                recordType: 'owner',
                id,
                userId: linkedUser?.id || null,
                organizationId: o.id,
                organizationName: o.name || '',
                ownerName: o.ownerName || linkedUser?.name || '',
                name: o.name || o.ownerName || linkedUser?.name || 'Organization Partner',
                phone: o.phone || linkedUser?.phone || '',
                altPhone: o.altPhone || '',
                email: linkedUser?.email || '',
                username: linkedUser?.username || '',
                zones: linkedUser?.zones || 'Dhaka',
                address: o.address || '',
                permanentAddress: o.ownerPermanentAddress || '',
                presentAddress: o.ownerPresentAddress || '',
                tradeLicenseNumber: o.tradeLicenseNumber || '',
                tradeLicenseExpiry: o.tradeLicenseExpiry || '',
                nidNumber: cryptoVault.decryptField(o.ownerNidNumber) || '',
                tinNumber: cryptoVault.decryptField(o.ownerTin) || '',
                payoutMethod: o.payoutMethod || '',
                payoutDetails: safeJsonParse(o.payoutDetailsJson, null),
                payoutMethods: safeJsonParse(linkedUser?.payoutMethodsJson, []),
                registrationCase: o.registrationCase || 'case_3',
                serviceDomain: o.serviceDomain || 'car',
                approvalStatus: o.approvalStatus || linkedUser?.status || 'pending',
                otpVerified: Boolean(o.otpVerified),
                createdAt: o.createdAt || linkedUser?.createdAt || '',
                media: {
                    ownerPhoto: o.ownerPhoto || null,
                    avatar: linkedUser?.avatar || null,
                    nidFront: o.ownerNidFront || null,
                    nidBack: o.ownerNidBack || null,
                    tradeLicensePhoto: o.tradeLicensePhoto || null
                },
                vehicles: [],
                drivers: []
            });
            if (np) phoneToOwnerKey.set(np, id);
        });

        // 2. Add/merge owner users who have no organization row
        ownerUserRows.forEach(u => {
            const np = normalizePhoneDigits(u.phone);
            const existingKey = (u.organizationId && orgIdToOwnerKey.get(u.organizationId)) || (np && phoneToOwnerKey.get(np)) || (ownersMap.has(u.id) ? u.id : null);
            if (existingKey && ownersMap.has(existingKey)) {
                const ex = ownersMap.get(existingKey);
                if (!ex.userId) ex.userId = u.id;
                if (!ex.email && u.email) ex.email = u.email;
                if (!ex.username && u.username) ex.username = u.username;
                if (!ex.media.avatar && u.avatar) ex.media.avatar = u.avatar;
                if ((!ex.payoutMethods || !ex.payoutMethods.length) && u.payoutMethodsJson) {
                    ex.payoutMethods = safeJsonParse(u.payoutMethodsJson, []);
                }
                return;
            }
            registerOwnerRecord({
                recordType: 'owner',
                id: u.id,
                userId: u.id,
                organizationId: u.organizationId || null,
                organizationName: '',
                ownerName: u.name || '',
                name: u.name || u.username || 'Owner Partner',
                phone: u.phone || '',
                altPhone: '',
                email: u.email || '',
                username: u.username || '',
                zones: u.zones || 'Dhaka',
                address: '',
                permanentAddress: '',
                presentAddress: '',
                tradeLicenseNumber: '',
                tradeLicenseExpiry: '',
                nidNumber: '',
                tinNumber: '',
                payoutMethod: '',
                payoutDetails: null,
                payoutMethods: safeJsonParse(u.payoutMethodsJson, []),
                registrationCase: 'case_2',
                serviceDomain: 'car',
                approvalStatus: u.status || 'pending',
                otpVerified: Boolean(u.emailVerified),
                createdAt: u.createdAt || '',
                media: {
                    ownerPhoto: null,
                    avatar: u.avatar || null,
                    nidFront: null,
                    nidBack: null,
                    tradeLicensePhoto: null
                },
                vehicles: [],
                drivers: []
            });
        });

        // 3. Attach vehicles & vehicle-level owner KYC to matching owner (or create owner entry if orphan vehicle owner)
        formattedVehicles.forEach(v => {
            const np = normalizePhoneDigits(v.ownerPhone);
            let ownerKey = (v.ownerId && ownersMap.has(v.ownerId) && v.ownerId)
                || (v.organizationId && orgIdToOwnerKey.get(v.organizationId))
                || (np && phoneToOwnerKey.get(np))
                || null;

            if (!ownerKey && (v.ownerId || v.ownerName || v.ownerPhone)) {
                ownerKey = v.ownerId || `owner-veh-${v.id}`;
                registerOwnerRecord({
                    recordType: 'owner',
                    id: ownerKey,
                    userId: v.ownerId || null,
                    organizationId: v.organizationId || null,
                    organizationName: '',
                    ownerName: v.ownerName || '',
                    name: v.ownerName || 'Vehicle Owner',
                    phone: v.ownerPhone || '',
                    altPhone: '',
                    email: '',
                    username: '',
                    zones: 'Dhaka',
                    address: '',
                    permanentAddress: v.ownerPermanentAddress || '',
                    presentAddress: v.ownerPresentAddress || '',
                    tradeLicenseNumber: '',
                    tradeLicenseExpiry: '',
                    nidNumber: v.ownerNidNumber || '',
                    tinNumber: v.ownerTin || '',
                    payoutMethod: v.payoutMethod || '',
                    payoutDetails: v.payoutDetails || null,
                    payoutMethods: [],
                    registrationCase: v.registrationCase || 'case_2',
                    serviceDomain: v.vehicleType || 'car',
                    approvalStatus: v.approvalStatus || 'pending',
                    otpVerified: false,
                    createdAt: v.createdAt || '',
                    media: {
                        ownerPhoto: v.ownerPhoto || null,
                        avatar: null,
                        nidFront: v.ownerNidFront || null,
                        nidBack: v.ownerNidBack || null,
                        tradeLicensePhoto: null
                    },
                    vehicles: [],
                    drivers: []
                });
            }

            if (ownerKey && ownersMap.has(ownerKey)) {
                const own = ownersMap.get(ownerKey);
                own.vehicles.push(v);
                if (!own.permanentAddress && v.ownerPermanentAddress) own.permanentAddress = v.ownerPermanentAddress;
                if (!own.presentAddress && v.ownerPresentAddress) own.presentAddress = v.ownerPresentAddress;
                if (!own.nidNumber && v.ownerNidNumber) own.nidNumber = v.ownerNidNumber;
                if (!own.tinNumber && v.ownerTin) own.tinNumber = v.ownerTin;
                if (!own.payoutMethod && v.payoutMethod) own.payoutMethod = v.payoutMethod;
                if (!own.payoutDetails && v.payoutDetails) own.payoutDetails = v.payoutDetails;
                if (!own.media.ownerPhoto && v.ownerPhoto) own.media.ownerPhoto = v.ownerPhoto;
                if (!own.media.nidFront && v.ownerNidFront) own.media.nidFront = v.ownerNidFront;
                if (!own.media.nidBack && v.ownerNidBack) own.media.nidBack = v.ownerNidBack;
            }
        });

        // Link drivers onto their owner record too
        const owners = Array.from(ownersMap.values());
        owners.forEach(o => {
            o.drivers = drivers.filter(d =>
                (o.id && d.ownerId === o.id)
                || (o.userId && d.ownerId === o.userId)
                || (o.organizationId && d.organizationId === o.organizationId)
            );
        });

        return { drivers, owners };
    }

    async listDirectory() {
        const { drivers, owners } = await this._loadNormalizedDatasets();
        return {
            drivers: drivers.map(d => ({
                id: d.id,
                name: d.name,
                phone: d.phone,
                email: d.email,
                licenseNumber: d.licenseNumber,
                approvalStatus: d.approvalStatus,
                registrationCase: d.registrationCase,
                vehicleAssigned: d.vehicleAssigned || (d.vehicles[0]?.name || ''),
                organizationName: d.organizationName,
                docsCount: countNonEmptyMedia([d.media.photo, d.media.nidFront, d.media.nidBack, d.media.licensePhoto, d.media.avatar]),
                createdAt: d.createdAt
            })),
            owners: owners.map(o => {
                const vehDocs = o.vehicles.reduce((acc, v) => {
                    return acc
                        + (v.image ? 1 : 0)
                        + (Array.isArray(v.photos) ? v.photos.length : 0)
                        + Object.values(v.documents || {}).filter(Boolean).length;
                }, 0);
                return {
                    id: o.id,
                    organizationId: o.organizationId,
                    name: o.name,
                    ownerName: o.ownerName,
                    phone: o.phone,
                    email: o.email,
                    tradeLicenseNumber: o.tradeLicenseNumber,
                    approvalStatus: o.approvalStatus,
                    registrationCase: o.registrationCase,
                    vehiclesCount: o.vehicles.length,
                    driversCount: o.drivers.length,
                    docsCount: countNonEmptyMedia([
                        o.media.ownerPhoto, o.media.avatar, o.media.nidFront, o.media.nidBack, o.media.tradeLicensePhoto
                    ]) + vehDocs,
                    createdAt: o.createdAt
                };
            })
        };
    }

    _filterSelection(drivers, owners, { scope, driverIds = [], ownerIds = [], lookupQuery = '' }) {
        if (scope === 'all') {
            return { selectedDrivers: drivers, selectedOwners: owners };
        }
        if (scope === 'drivers') {
            return { selectedDrivers: drivers, selectedOwners: [] };
        }
        if (scope === 'owners') {
            return { selectedDrivers: [], selectedOwners: owners };
        }
        if (scope === 'custom') {
            const drvSet = new Set((driverIds || []).map(x => String(x).trim()));
            const ownSet = new Set((ownerIds || []).map(x => String(x).trim()));
            return {
                selectedDrivers: drivers.filter(d => drvSet.has(d.id) || (d.userId && drvSet.has(d.userId))),
                selectedOwners: owners.filter(o => ownSet.has(o.id) || (o.organizationId && ownSet.has(o.organizationId)) || (o.userId && ownSet.has(o.userId)))
            };
        }
        if (scope === 'lookup') {
            const q = String(lookupQuery || '').trim().toLowerCase();
            const qDigits = normalizePhoneDigits(q);
            const matchDriver = (d) => {
                if (!q) return false;
                if (String(d.id || '').toLowerCase() === q || String(d.userId || '').toLowerCase() === q) return true;
                if (String(d.id || '').toLowerCase().includes(q) || String(d.name || '').toLowerCase().includes(q)) return true;
                if (String(d.licenseNumber || '').toLowerCase() === q) return true;
                const dDigits = normalizePhoneDigits(d.phone);
                const eDigits = normalizePhoneDigits(d.emergencyPhone);
                return Boolean(qDigits && qDigits.length >= 6 && (dDigits.includes(qDigits) || eDigits.includes(qDigits)));
            };
            const matchOwner = (o) => {
                if (!q) return false;
                if (String(o.id || '').toLowerCase() === q || String(o.organizationId || '').toLowerCase() === q || String(o.userId || '').toLowerCase() === q) return true;
                if (String(o.id || '').toLowerCase().includes(q) || String(o.name || '').toLowerCase().includes(q) || String(o.ownerName || '').toLowerCase().includes(q)) return true;
                const oDigits = normalizePhoneDigits(o.phone);
                const aDigits = normalizePhoneDigits(o.altPhone);
                return Boolean(qDigits && qDigits.length >= 6 && (oDigits.includes(qDigits) || aDigits.includes(qDigits)));
            };
            return {
                selectedDrivers: drivers.filter(matchDriver),
                selectedOwners: owners.filter(matchOwner)
            };
        }
        return { selectedDrivers: [], selectedOwners: [] };
    }

    _appendAssetToArchive(archive, targetPathWithoutExt, rawValue, linksLog) {
        const resolved = resolveBinaryAsset(rawValue);
        if (!resolved) return false;
        if (resolved.type === 'buffer') {
            archive.append(resolved.buffer, { name: `${targetPathWithoutExt}${resolved.ext}` });
            return true;
        }
        if (resolved.type === 'file') {
            archive.file(resolved.filePath, { name: `${targetPathWithoutExt}${resolved.ext}` });
            return true;
        }
        if (resolved.type === 'url') {
            linksLog.push(`${path.basename(targetPathWithoutExt)}: ${resolved.url}`);
            return false;
        }
        if (resolved.type === 'reference') {
            linksLog.push(`${path.basename(targetPathWithoutExt)}: ${resolved.value}`);
            return false;
        }
        return false;
    }

    _buildDriverSummaryText(d) {
        return [
            '================================================================',
            'ROWNAA MOBILITY — DRIVER KYC & PROFILE DOSSIER',
            '================================================================',
            `Driver ID          : ${d.id || 'N/A'}`,
            `User Account ID    : ${d.userId || 'N/A'}`,
            `Full Name          : ${d.name || 'N/A'}`,
            `Phone Number       : ${d.phone || 'N/A'}`,
            `Email Address      : ${d.email || 'N/A'}`,
            `Username           : ${d.username || 'N/A'}`,
            `Registration Case  : ${d.registrationCase || 'N/A'}`,
            `Approval Status    : ${d.approvalStatus || 'N/A'}`,
            `Operational Status : ${d.status || 'N/A'}`,
            `Owner-Driver?      : ${d.isOwnerDriver ? 'Yes' : 'No'}`,
            `Organization       : ${d.organizationName || 'Individual / Independent'} (${d.organizationId || 'N/A'})`,
            `License Number     : ${d.licenseNumber || 'N/A'}`,
            `License Expiry     : ${d.licenseExpiry || 'N/A'}`,
            `NID Number         : ${d.nidNumber || 'N/A'}`,
            `TIN Number         : ${d.tinNumber || 'N/A'}`,
            `Emergency Contact  : ${d.emergencyPhone || 'N/A'}`,
            `Permanent Address  : ${d.permanentAddress || 'N/A'}`,
            `Present Address    : ${d.presentAddress || 'N/A'}`,
            `Assigned Vehicle   : ${d.vehicleAssigned || 'N/A'} (${d.vehicleId || 'N/A'})`,
            `Rating / Trips     : ${d.rating ?? 5.0} ★ (${d.totalTrips ?? 0} trips)`,
            `Payout Method      : ${d.payoutMethod || 'N/A'}`,
            `Payout Details     : ${d.payoutDetails ? JSON.stringify(d.payoutDetails) : 'N/A'}`,
            `Registered At      : ${d.createdAt || 'N/A'}`,
            '================================================================'
        ].join('\r\n');
    }

    _buildOwnerSummaryText(o) {
        return [
            '================================================================',
            'ROWNAA MOBILITY — OWNER / PARTNER KYC & FLEET DOSSIER',
            '================================================================',
            `Owner / User ID    : ${o.id || 'N/A'}`,
            `Organization ID    : ${o.organizationId || 'N/A'}`,
            `Business / Org Name: ${o.organizationName || o.name || 'N/A'}`,
            `Owner Full Name    : ${o.ownerName || o.name || 'N/A'}`,
            `Primary Phone      : ${o.phone || 'N/A'}`,
            `Alternate Phone    : ${o.altPhone || 'N/A'}`,
            `Email Address      : ${o.email || 'N/A'}`,
            `Username           : ${o.username || 'N/A'}`,
            `Service Zone       : ${o.zones || 'Dhaka'}`,
            `Office Address     : ${o.address || 'N/A'}`,
            `Permanent Address  : ${o.permanentAddress || 'N/A'}`,
            `Present Address    : ${o.presentAddress || 'N/A'}`,
            `Trade License No.  : ${o.tradeLicenseNumber || 'N/A'}`,
            `Trade License Exp. : ${o.tradeLicenseExpiry || 'N/A'}`,
            `Owner NID Number   : ${o.nidNumber || 'N/A'}`,
            `Owner TIN Number   : ${o.tinNumber || 'N/A'}`,
            `Registration Case  : ${o.registrationCase || 'N/A'}`,
            `Service Domain     : ${o.serviceDomain || 'N/A'}`,
            `Approval Status    : ${o.approvalStatus || 'N/A'}`,
            `Payout Method      : ${o.payoutMethod || 'N/A'}`,
            `Payout Details     : ${o.payoutDetails ? JSON.stringify(o.payoutDetails) : 'N/A'}`,
            `Saved Payouts List : ${Array.isArray(o.payoutMethods) && o.payoutMethods.length ? JSON.stringify(o.payoutMethods) : 'N/A'}`,
            `Total Vehicles     : ${o.vehicles.length}`,
            `Linked Drivers     : ${o.drivers.length}`,
            `Registered At      : ${o.createdAt || 'N/A'}`,
            '================================================================'
        ].join('\r\n');
    }

    _buildVehicleSummaryText(v) {
        return [
            `Vehicle ID         : ${v.id}`,
            `Name               : ${v.name}`,
            `Category           : ${v.category}`,
            `Vehicle Type       : ${v.vehicleType}`,
            `Registration Plate : ${v.registration}`,
            `Model / Year/Color : ${v.model || 'N/A'} / ${v.year || 'N/A'} / ${v.color || 'N/A'}`,
            `Seats / Bags       : ${v.seats} seats / ${v.bags} bags`,
            `Base Rate          : BDT ${v.baseRate}`,
            `Approval Status    : ${v.approvalStatus}`,
            `Registration Case  : ${v.registrationCase}`,
            `Service Tags       : ${(v.serviceTags || []).join(', ') || 'N/A'}`,
            `Equipment List     : ${(v.equipmentChecklist || []).join(', ') || 'N/A'}`,
            `Created At         : ${v.createdAt || 'N/A'}`
        ].join('\r\n');
    }

    _populateEncryptedArchive(archive, { scope, encryptionMethod, exportedBy, selectedDrivers, selectedOwners }) {
        const csvRows = [
            ['Type', 'RecordID', 'OrganizationID', 'Name', 'Phone', 'Email', 'License_Or_Trade', 'NID_Number', 'Status', 'Vehicles_Count', 'Folder_Path'].map(csvEscape).join(',')
        ];
        const manifest = {
            exportedAt: new Date().toISOString(),
            exportedBy,
            scope,
            encryptionMethod,
            driversCount: selectedDrivers.length,
            ownersCount: selectedOwners.length,
            drivers: [],
            owners: []
        };

        // ---- Append Drivers ----
        for (const d of selectedDrivers) {
            const folderName = `${sanitizePathSegment(d.id, 'driver')}_${sanitizePathSegment(d.name, 'driver')}_${sanitizePathSegment(normalizePhoneDigits(d.phone) || d.phone, 'nophone')}`;
            const baseDir = `Drivers/${folderName}`;
            const linksLog = [];

            archive.append(this._buildDriverSummaryText(d), { name: `${baseDir}/Profile_Summary.txt` });
            archive.append(JSON.stringify(stripBase64ForJson(d), null, 2), { name: `${baseDir}/Full_Record.json` });

            let filesAdded = 0;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/01_Driver_Photo`, d.media.photo, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/02_NID_Front`, d.media.nidFront, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/03_NID_Back`, d.media.nidBack, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/04_Driving_License`, d.media.licensePhoto, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/05_Account_Avatar`, d.media.avatar, linksLog)) filesAdded++;

            for (const v of d.vehicles) {
                const vDir = `${baseDir}/Vehicle_Info/${sanitizePathSegment(v.id, 'veh')}_${sanitizePathSegment(v.name, 'vehicle')}`;
                archive.append(this._buildVehicleSummaryText(v), { name: `${vDir}/Vehicle_Summary.txt` });
                if (this._appendAssetToArchive(archive, `${vDir}/Photos/00_Primary_Image`, v.image, linksLog)) filesAdded++;
                (v.photos || []).forEach((ph, idx) => {
                    if (this._appendAssetToArchive(archive, `${vDir}/Photos/${String(idx + 1).padStart(2, '0')}_Photo`, ph, linksLog)) filesAdded++;
                });
                Object.entries(v.documents || {}).forEach(([docKey, docVal]) => {
                    if (this._appendAssetToArchive(archive, `${vDir}/Documents/${sanitizePathSegment(docKey, 'doc')}`, docVal, linksLog)) filesAdded++;
                });
            }

            if (linksLog.length) {
                archive.append(linksLog.join('\r\n'), { name: `${baseDir}/External_Or_Reference_Links.txt` });
            }

            csvRows.push([
                'Driver', d.id, d.organizationId || '', d.name, d.phone, d.email,
                d.licenseNumber, d.nidNumber, d.approvalStatus, d.vehicles.length, baseDir
            ].map(csvEscape).join(','));

            manifest.drivers.push({
                id: d.id,
                name: d.name,
                phone: d.phone,
                filesAttached: filesAdded,
                folder: baseDir
            });
        }

        // ---- Append Owners / Organizations ----
        for (const o of selectedOwners) {
            const folderName = `${sanitizePathSegment(o.id, 'owner')}_${sanitizePathSegment(o.name, 'owner')}_${sanitizePathSegment(normalizePhoneDigits(o.phone) || o.phone, 'nophone')}`;
            const baseDir = `Owners/${folderName}`;
            const linksLog = [];

            archive.append(this._buildOwnerSummaryText(o), { name: `${baseDir}/Owner_Profile_Summary.txt` });
            archive.append(JSON.stringify(stripBase64ForJson(o), null, 2), { name: `${baseDir}/Full_Record.json` });

            let filesAdded = 0;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/01_Owner_Photo`, o.media.ownerPhoto, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/02_NID_Front`, o.media.nidFront, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/03_NID_Back`, o.media.nidBack, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/04_Trade_License`, o.media.tradeLicensePhoto, linksLog)) filesAdded++;
            if (this._appendAssetToArchive(archive, `${baseDir}/Documents_KYC/05_Account_Avatar`, o.media.avatar, linksLog)) filesAdded++;

            for (const v of o.vehicles) {
                const vDir = `${baseDir}/Vehicles/${sanitizePathSegment(v.id, 'veh')}_${sanitizePathSegment(v.name, 'vehicle')}`;
                archive.append(this._buildVehicleSummaryText(v), { name: `${vDir}/Vehicle_Summary.txt` });
                if (this._appendAssetToArchive(archive, `${vDir}/Photos/00_Primary_Image`, v.image, linksLog)) filesAdded++;
                (v.photos || []).forEach((ph, idx) => {
                    if (this._appendAssetToArchive(archive, `${vDir}/Photos/${String(idx + 1).padStart(2, '0')}_Photo`, ph, linksLog)) filesAdded++;
                });
                Object.entries(v.documents || {}).forEach(([docKey, docVal]) => {
                    if (this._appendAssetToArchive(archive, `${vDir}/Documents/${sanitizePathSegment(docKey, 'doc')}`, docVal, linksLog)) filesAdded++;
                });
            }

            if (linksLog.length) {
                archive.append(linksLog.join('\r\n'), { name: `${baseDir}/External_Or_Reference_Links.txt` });
            }

            csvRows.push([
                'Owner', o.id, o.organizationId || '', o.name, o.phone, o.email,
                o.tradeLicenseNumber, o.nidNumber, o.approvalStatus, o.vehicles.length, baseDir
            ].map(csvEscape).join(','));

            manifest.owners.push({
                id: o.id,
                organizationId: o.organizationId,
                name: o.name,
                phone: o.phone,
                vehiclesCount: o.vehicles.length,
                filesAttached: filesAdded,
                folder: baseDir
            });
        }

        archive.append(Buffer.from('\uFEFF' + csvRows.join('\r\n'), 'utf8'), { name: '00_INDEX_MASTER.csv' });
        archive.append(JSON.stringify(manifest, null, 2), { name: '00_ARCHIVE_MANIFEST.json' });
        archive.append([
            'ROWNAA ENTERPRISE — ENCRYPTED DRIVER & OWNER KYC VAULT',
            `Exported At: ${manifest.exportedAt}`,
            `Exported By: ${exportedBy}`,
            `Scope: ${scope} | Drivers: ${selectedDrivers.length} | Owners: ${selectedOwners.length}`,
            `Encryption: ${encryptionMethod.toUpperCase()} (Admin password required)`,
            '',
            'Folder Structure:',
            '  Drivers/<DriverID>_<Name>_<Phone>/Profile_Summary.txt, Full_Record.json, Documents_KYC/, Vehicle_Info/',
            '  Owners/<OwnerID>_<Name>_<Phone>/Owner_Profile_Summary.txt, Full_Record.json, Documents_KYC/, Vehicles/',
            '  00_INDEX_MASTER.csv & 00_ARCHIVE_MANIFEST.json'
        ].join('\r\n'), { name: 'README.txt' });
    }

    async _recordAuditExport({ exportedBy, scope, encryptionMethod, driversCount, ownersCount, bytes }) {
        await auditLogger.log({
            actorId: String(exportedBy || 'admin'),
            actorRole: 'admin',
            action: 'EXPORT_ENCRYPTED_KYC_ZIP',
            entityType: 'kyc_export',
            entityId: scope,
            summary: `Exported encrypted KYC ZIP (${scope}: ${driversCount} drivers, ${ownersCount} owners, ${encryptionMethod})`,
            metadata: { encryptionMethod, driversCount, ownersCount, bytes }
        });
    }

    async streamEncryptedZipToResponse(options, res) {
        ensureZipEncryptedFormat();
        const { scope, zipPassword, encryptionMethod = 'zip20', driverIds = [], ownerIds = [], lookupQuery = '', exportedBy = 'admin' } = options;

        const { drivers, owners } = await this._loadNormalizedDatasets();
        const { selectedDrivers, selectedOwners } = this._filterSelection(drivers, owners, {
            scope, driverIds, ownerIds, lookupQuery
        });

        if (!selectedDrivers.length && !selectedOwners.length) {
            const err = new Error(
                scope === 'lookup'
                    ? `No Driver or Owner found matching ID or Phone Number "${lookupQuery || ''}".`
                    : 'No matching Driver or Owner records found for the selected export filter.'
            );
            err.statusCode = 404;
            throw err;
        }

        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `Rownaa_${sanitizePathSegment(scope, 'vault')}_KYC_Vault_${stamp}.zip`;

        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.setHeader('X-Export-Drivers-Count', String(selectedDrivers.length));
        res.setHeader('X-Export-Owners-Count', String(selectedOwners.length));

        const archive = archiver.create('zip-encrypted', {
            zlib: { level: 3 },
            encryptionMethod,
            password: zipPassword
        });

        let totalBytes = 0;
        const pass = new PassThrough();
        pass.on('data', chunk => { totalBytes += chunk.length; });

        const passEndPromise = new Promise((resolve, reject) => {
            pass.on('end', resolve);
            pass.on('error', reject);
            archive.on('error', reject);
            res.on('close', resolve);
        });

        archive.pipe(pass);
        pass.pipe(res, { end: false });

        this._populateEncryptedArchive(archive, {
            scope, encryptionMethod, exportedBy, selectedDrivers, selectedOwners
        });

        await archive.finalize();
        await passEndPromise;

        await this._recordAuditExport({
            exportedBy,
            scope,
            encryptionMethod,
            driversCount: selectedDrivers.length,
            ownersCount: selectedOwners.length,
            bytes: totalBytes
        });

        if (!res.writableEnded) {
            await new Promise(resolve => res.end(resolve));
        }

        return {
            filename,
            driversCount: selectedDrivers.length,
            ownersCount: selectedOwners.length,
            bytes: totalBytes
        };
    }

    async generateEncryptedZipBuffer(options) {
        ensureZipEncryptedFormat();
        const { scope, zipPassword, encryptionMethod = 'zip20', driverIds = [], ownerIds = [], lookupQuery = '', exportedBy = 'admin' } = options;

        const { drivers, owners } = await this._loadNormalizedDatasets();
        const { selectedDrivers, selectedOwners } = this._filterSelection(drivers, owners, {
            scope, driverIds, ownerIds, lookupQuery
        });

        if (!selectedDrivers.length && !selectedOwners.length) {
            const err = new Error(
                scope === 'lookup'
                    ? `No Driver or Owner found matching ID or Phone Number "${lookupQuery || ''}".`
                    : 'No matching Driver or Owner records found for the selected export filter.'
            );
            err.statusCode = 404;
            throw err;
        }

        const archive = archiver.create('zip-encrypted', {
            zlib: { level: 3 },
            encryptionMethod,
            password: zipPassword
        });

        const chunks = [];
        const pass = new PassThrough();
        pass.on('data', chunk => chunks.push(chunk));

        const donePromise = new Promise((resolve, reject) => {
            pass.on('end', () => resolve(Buffer.concat(chunks)));
            pass.on('error', reject);
            archive.on('error', reject);
        });

        archive.pipe(pass);

        this._populateEncryptedArchive(archive, {
            scope, encryptionMethod, exportedBy, selectedDrivers, selectedOwners
        });

        await archive.finalize();
        const zipBuffer = await donePromise;

        await this._recordAuditExport({
            exportedBy,
            scope,
            encryptionMethod,
            driversCount: selectedDrivers.length,
            ownersCount: selectedOwners.length,
            bytes: zipBuffer.length
        });

        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `Rownaa_${sanitizePathSegment(scope, 'vault')}_KYC_Vault_${stamp}.zip`;
        return {
            buffer: zipBuffer,
            filename,
            driversCount: selectedDrivers.length,
            ownersCount: selectedOwners.length
        };
    }
}

module.exports = new ExportsService();
