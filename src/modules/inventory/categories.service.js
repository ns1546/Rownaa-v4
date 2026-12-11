const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const db = require('../../config/db');
const cache = require('../../infrastructure/cache');
const pricingService = require('../pricing/pricing.service');
const pricingRepo = require('../pricing/pricing.repository');
const cryptoVault = require('../../utils/cryptoVault');
const auditLogger = require('../../infrastructure/auditLogger');
const { normalizePhoneTail, buildPhoneVariants } = require('../../utils/phoneUtils');
const { AppError } = require('../../middlewares/errorHandler');

const DEFAULT_CATEGORY_IMAGES = {
    sedan_economy: 'assets/real/toyota-axio.jpg',
    sedan_standard: 'assets/real/toyota-premio.jpg',
    sedan_premium: 'assets/real/toyota-premio.jpg',
    noah: 'assets/real/toyota-noah.jpg',
    chander_gari: 'assets/real/toyota-noah.jpg',
    hiace: 'assets/real/toyota-hiace.jpg',
    luxury_prado: 'assets/real/toyota-prado.jpg',
    general_ambulance: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80',
    ac_ambulance: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80',
    icu_oxygen_ambulance: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80',
    icu_ambulance: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80',
    freezer_van: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80',
    freezer_ambulance: 'https://images.unsplash.com/photo-1587745416684-47953f16f02f?auto=format&fit=crop&w=600&q=80'
};

const DEFAULT_CATEGORY_DESCRIPTIONS = {
    sedan_economy: '4-seat Sedan Economy (Toyota Axio / Corolla) · Verified AC Fleet',
    sedan_standard: '4-seat Sedan Standard (Toyota Allion / Premio) · Verified AC Fleet',
    sedan_premium: '4-seat Sedan Premium (Toyota Premio / Camry) · Executive AC Fleet',
    noah: '7-seat Noah / Voxy MPV · Family & Intercity AC Fleet',
    chander_gari: '8-seat 4x4 Chander Gari · Hill & Adventure Fleet',
    hiace: '11-seat Toyota HiAce Super GL · Group & Corporate Shuttle',
    luxury_prado: '6-seat Luxury SUV (Toyota Prado / Land Cruiser) · VIP Fleet',
    general_ambulance: '24/7 General Medical Ambulance · Stretcher & First Aid',
    ac_ambulance: '24/7 AC Ambulance · Climate-Controlled Patient Transfer',
    icu_oxygen_ambulance: '24/7 ICU / Oxygen Ambulance · Critical Care Support',
    freezer_van: '24/7 Freezer Van · Temperature-Controlled Transport'
};

function safeParseTags(raw) {
    if (!raw) return ['hourly', 'airport', 'intercity', 'tour'];
    if (Array.isArray(raw)) return raw;
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}

function slugifyId(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 60) || `cat_${randomUUID().slice(0, 8)}`;
}

function saveCategoryImageDataUrl(catId, dataUrl) {
    const raw = String(dataUrl || '').trim();
    if (!raw.startsWith('data:image/')) return raw;
    if (/^data:image\/svg\+xml/i.test(raw)) {
        throw new AppError('SVG category images are not permitted.', 400);
    }
    const m = raw.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
    if (!m) throw new AppError('Invalid image format. Use PNG, JPEG, or WebP.', 400);
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 6 * 1024 * 1024) throw new AppError('Category image must be smaller than 6 MB.', 400);
    const dir = path.resolve(__dirname, '../../../assets/site-media');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const filename = `cat-${catId}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(dir, filename), buf);
    return `/assets/site-media/${filename}`;
}

function formatCategoryRow(r, pricingMap = new Map(), countsMap = new Map()) {
    const pricing = pricingMap.get(r.id) || {};
    const stats = countsMap.get(r.id) || { total: 0, approved: 0, minRate: null };
    return {
        id: r.id,
        name: r.name,
        domain: r.domain || 'car',
        description: r.description || '',
        image: r.image || DEFAULT_CATEGORY_IMAGES[r.id] || 'assets/real/toyota-premio.jpg',
        seats: Number(r.seats || pricing.seats || 4),
        bags: Number(r.bags ?? 2),
        hasAc: r.hasAc === undefined ? true : Boolean(r.hasAc),
        baseRate: Number(r.baseRate || pricing.rate4h || pricing.baseFare || 2000),
        perKmRate: Number(r.perKmRate || pricing.perKm || 40),
        rate4h: pricing.rate4h !== undefined ? Number(pricing.rate4h) : Number(r.baseRate || 2000),
        rate10h: pricing.rate10h !== undefined ? Number(pricing.rate10h) : Math.round(Number(r.baseRate || 2000) * 1.75),
        intercityBase: pricing.baseFare !== undefined ? Number(pricing.baseFare) : Number(r.baseRate || 3000),
        serviceTags: safeParseTags(r.serviceTags),
        sortOrder: Number(r.sortOrder || 0),
        isActive: r.isActive === undefined ? true : Boolean(r.isActive),
        showInPublic: r.showInPublic === undefined ? true : Boolean(r.showInPublic),
        vehicleCount: stats.approved,
        totalVehicleCount: stats.total,
        lowestCarRate: stats.minRate,
        deletedAt: r.deletedAt || null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt
    };
}

class CategoriesService {
    async syncWithPricingConfig() {
        const cfg = await pricingService.getConfig().catch(() => null);
        if (!cfg) return;
        const now = new Date().toISOString();

        const existingRows = await db.queryAll('SELECT id FROM vehicle_categories').catch(() => []);
        const existingSet = new Set(existingRows.map(r => r.id));

        const hourlyCats = Array.isArray(cfg.hourly?.categories) ? cfg.hourly.categories : [];
        const intercityTiers = new Map((Array.isArray(cfg.intercity?.tiers) ? cfg.intercity.tiers : []).map(t => [t.id, t]));
        const ambCats = Array.isArray(cfg.ambulance?.categories) ? cfg.ambulance.categories : [];

        let idx = 0;
        for (const hc of hourlyCats) {
            idx++;
            if (!hc?.id || existingSet.has(hc.id)) continue;
            const ic = intercityTiers.get(hc.id) || {};
            await db.execute(
                `INSERT OR IGNORE INTO vehicle_categories (
                    id, name, domain, description, image, seats, bags, hasAc,
                    baseRate, perKmRate, serviceTags, sortOrder, isActive, showInPublic, createdAt, updatedAt
                 ) VALUES (?, ?, 'car', ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 1, ?, ?)`,
                [
                    hc.id,
                    hc.name || hc.id,
                    DEFAULT_CATEGORY_DESCRIPTIONS[hc.id] || `${hc.seats || 4}-seat ${hc.name || hc.id} · Verified AC Fleet`,
                    DEFAULT_CATEGORY_IMAGES[hc.id] || 'assets/real/toyota-premio.jpg',
                    Number(hc.seats || 4),
                    Number(hc.seats || 4) >= 7 ? 5 : 2,
                    Number(hc.rate4h || ic.baseFare || 2000),
                    Number(ic.perKm || 40),
                    JSON.stringify(['hourly', 'airport', 'intercity', 'corporate', 'tour']),
                    idx,
                    hc.active === false ? 0 : 1,
                    now,
                    now
                ]
            ).catch(() => {});
            existingSet.add(hc.id);
        }

        for (const ac of ambCats) {
            idx++;
            if (!ac?.id || existingSet.has(ac.id)) continue;
            await db.execute(
                `INSERT OR IGNORE INTO vehicle_categories (
                    id, name, domain, description, image, seats, bags, hasAc,
                    baseRate, perKmRate, serviceTags, sortOrder, isActive, showInPublic, createdAt, updatedAt
                 ) VALUES (?, ?, 'ambulance', ?, ?, 2, 1, 1, 3500, 50, ?, ?, ?, 1, ?, ?)`,
                [
                    ac.id,
                    ac.name || ac.id,
                    DEFAULT_CATEGORY_DESCRIPTIONS[ac.id] || `Medical & Emergency ${ac.name || ac.id}`,
                    DEFAULT_CATEGORY_IMAGES[ac.id] || DEFAULT_CATEGORY_IMAGES.general_ambulance,
                    JSON.stringify(['ambulance']),
                    idx,
                    ac.active === false ? 0 : 1,
                    now,
                    now
                ]
            ).catch(() => {});
            existingSet.add(ac.id);
        }
    }

    async _buildPricingMap() {
        const cfg = await pricingService.getConfig().catch(() => null);
        const map = new Map();
        if (!cfg) return map;
        for (const hc of (cfg.hourly?.categories || [])) {
            map.set(hc.id, { ...hc });
        }
        for (const ic of (cfg.intercity?.tiers || [])) {
            map.set(ic.id, { ...(map.get(ic.id) || {}), ...ic });
        }
        return map;
    }

    async resolveCategoryMeta(rawCategory, fallbackDomain = 'car') {
        await this.syncWithPricingConfig();
        const rows = await db.queryAll('SELECT id, name, domain, seats, baseRate FROM vehicle_categories WHERE deletedAt IS NULL');
        const raw = String(rawCategory || '').trim();
        if (!raw) {
            const def = rows.find(r => r.id === 'sedan_standard') || rows[0];
            return def ? { categoryId: def.id, categoryName: def.name } : { categoryId: 'sedan_standard', categoryName: 'Sedan (Standard)' };
        }
        const norm = raw.toLowerCase().replace(/[_()-]+/g, ' ').replace(/\s+/g, ' ').trim();
        for (const r of rows) {
            if (r.id.toLowerCase() === raw.toLowerCase()) return { categoryId: r.id, categoryName: r.name };
            const rn = r.name.toLowerCase().replace(/[_()-]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (rn === norm) return { categoryId: r.id, categoryName: r.name };
        }
        // Heuristic match via PricingService normalization
        const normPricingId = pricingService._normalizeCategory(raw);
        const matched = rows.find(r => r.id === normPricingId);
        if (matched) return { categoryId: matched.id, categoryName: matched.name };

        if (norm.includes('microbus') && !norm.includes('hiace') && !norm.includes('van')) {
            const noah = rows.find(r => r.id === 'noah');
            if (noah) return { categoryId: noah.id, categoryName: noah.name };
        }
        if (norm.includes('van') || norm.includes('hiace')) {
            const hiace = rows.find(r => r.id === 'hiace');
            if (hiace) return { categoryId: hiace.id, categoryName: hiace.name };
        }
        if (norm.includes('luxury') || norm.includes('suv') || norm.includes('prado')) {
            const lux = rows.find(r => r.id === 'luxury_prado');
            if (lux) return { categoryId: lux.id, categoryName: lux.name };
        }
        return { categoryId: slugifyId(raw), categoryName: raw, domain: fallbackDomain };
    }

    async listCategories({ includeInactive = false, domain = null } = {}) {
        await this.syncWithPricingConfig();
        let sql = 'SELECT * FROM vehicle_categories WHERE deletedAt IS NULL';
        const params = [];
        if (!includeInactive) {
            sql += ' AND isActive = 1 AND showInPublic = 1';
        }
        if (domain && domain !== 'all') {
            sql += ' AND domain = ?';
            params.push(domain);
        }
        sql += ' ORDER BY sortOrder ASC, createdAt ASC';
        const rows = await db.queryAll(sql, params);

        const [pricingMap, vehicles] = await Promise.all([
            this._buildPricingMap(),
            db.queryAll('SELECT id, category, categoryId, baseRate, approvalStatus, isActive, kycCompleted FROM inventory WHERE deletedAt IS NULL')
        ]);

        const countsMap = new Map();
        for (const r of rows) countsMap.set(r.id, { total: 0, approved: 0, minRate: null });

        for (const v of vehicles) {
            let cid = v.categoryId;
            if (!cid || !countsMap.has(cid)) {
                const resolved = await this.resolveCategoryMeta(v.category);
                cid = resolved.categoryId;
            }
            if (!countsMap.has(cid)) continue;
            const st = countsMap.get(cid);
            st.total += 1;
            const isApprovedActive = (!v.approvalStatus || v.approvalStatus === 'approved') && v.isActive !== 0 && (v.kycCompleted === undefined || v.kycCompleted === null || Number(v.kycCompleted) === 1);
            if (isApprovedActive) {
                st.approved += 1;
                const rate = Number(v.baseRate) || 0;
                if (rate > 0 && (st.minRate === null || rate < st.minRate)) {
                    st.minRate = rate;
                }
            }
        }

        return rows.map(r => formatCategoryRow(r, pricingMap, countsMap));
    }

    async _syncCategoryToPricing(catRow) {
        try {
            const cfg = await pricingService.getConfig();
            if (!cfg) return;
            const nextCfg = JSON.parse(JSON.stringify(cfg));

            if (catRow.domain === 'ambulance') {
                nextCfg.ambulance = nextCfg.ambulance || { roundTripUsesIntercityRules: true, categories: [] };
                const list = nextCfg.ambulance.categories || [];
                const idx = list.findIndex(c => c.id === catRow.id);
                const entry = {
                    id: catRow.id,
                    name: catRow.name,
                    active: Boolean(catRow.isActive),
                    defaultEquipment: idx >= 0 && Array.isArray(list[idx].defaultEquipment) ? list[idx].defaultEquipment : []
                };
                if (idx >= 0) list[idx] = entry;
                else list.push(entry);
            } else {
                nextCfg.hourly = nextCfg.hourly || { includedDistance: 40, categories: [] };
                const hList = nextCfg.hourly.categories || [];
                const hIdx = hList.findIndex(c => c.id === catRow.id);
                const base = Number(catRow.baseRate || 2000);
                const hEntry = hIdx >= 0
                    ? { ...hList[hIdx], name: catRow.name, seats: Number(catRow.seats || 4), rate4h: base, active: Boolean(catRow.isActive) }
                    : {
                        id: catRow.id,
                        name: catRow.name,
                        seats: Number(catRow.seats || 4),
                        rate4h: base,
                        rate10h: Math.round(base * 1.75),
                        extraHour: Math.round(base * 0.15),
                        extraKm: 18,
                        active: Boolean(catRow.isActive)
                    };
                if (hIdx >= 0) hList[hIdx] = hEntry;
                else hList.push(hEntry);

                nextCfg.intercity = nextCfg.intercity || { tiers: [] };
                const iList = nextCfg.intercity.tiers || [];
                const iIdx = iList.findIndex(t => t.id === catRow.id);
                const iEntry = iIdx >= 0
                    ? { ...iList[iIdx], name: catRow.name, seats: Number(catRow.seats || 4), perKm: Number(catRow.perKmRate || 40), active: Boolean(catRow.isActive) }
                    : { id: catRow.id, name: catRow.name, seats: Number(catRow.seats || 4), baseFare: Math.max(base, 3000), perKm: Number(catRow.perKmRate || 40), active: Boolean(catRow.isActive) };
                if (iIdx >= 0) iList[iIdx] = iEntry;
                else iList.push(iEntry);
            }

            await pricingRepo.saveConfig(nextCfg);
            await cache.del('pricing:master_config');
        } catch (_) {}
    }

    async createCategory(payload, adminUser) {
        await this.syncWithPricingConfig();
        const now = new Date().toISOString();
        const id = payload.id ? slugifyId(payload.id) : slugifyId(payload.name);
        const existing = await db.queryOne('SELECT id, deletedAt FROM vehicle_categories WHERE id = ?', [id]);
        if (existing && !existing.deletedAt) {
            throw new AppError(`Category profile "${id}" already exists.`, 409);
        }

        const img = payload.image && String(payload.image).startsWith('data:image/')
            ? saveCategoryImageDataUrl(id, payload.image)
            : (payload.image || DEFAULT_CATEGORY_IMAGES[id] || 'assets/real/toyota-premio.jpg');
        const tagsStr = JSON.stringify(safeParseTags(payload.serviceTags));

        if (existing) {
            await db.execute(
                `UPDATE vehicle_categories
                 SET name = ?, domain = ?, description = ?, image = ?, seats = ?, bags = ?, hasAc = ?,
                     baseRate = ?, perKmRate = ?, serviceTags = ?, sortOrder = ?, isActive = ?, showInPublic = ?,
                     deletedAt = NULL, deletedBy = NULL, updatedAt = ?
                 WHERE id = ?`,
                [
                    payload.name, payload.domain || 'car', payload.description || '', img,
                    Number(payload.seats || 4), Number(payload.bags ?? 2), payload.hasAc !== false ? 1 : 0,
                    Number(payload.baseRate || 2000), Number(payload.perKmRate || 40), tagsStr,
                    Number(payload.sortOrder || 0), payload.isActive !== false ? 1 : 0, payload.showInPublic !== false ? 1 : 0,
                    now, id
                ]
            );
        } else {
            await db.execute(
                `INSERT INTO vehicle_categories (
                    id, name, domain, description, image, seats, bags, hasAc,
                    baseRate, perKmRate, serviceTags, sortOrder, isActive, showInPublic, createdAt, updatedAt
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    id, payload.name, payload.domain || 'car', payload.description || '', img,
                    Number(payload.seats || 4), Number(payload.bags ?? 2), payload.hasAc !== false ? 1 : 0,
                    Number(payload.baseRate || 2000), Number(payload.perKmRate || 40), tagsStr,
                    Number(payload.sortOrder || 0), payload.isActive !== false ? 1 : 0, payload.showInPublic !== false ? 1 : 0,
                    now, now
                ]
            );
        }

        const created = await db.queryOne('SELECT * FROM vehicle_categories WHERE id = ?', [id]);
        if (payload.syncPricing !== false) {
            await this._syncCategoryToPricing(created);
        }
        await cache.delPattern('inventory:*');
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'CATEGORY_PROFILE_CREATED',
            entityType: 'vehicle_category',
            entityId: id,
            summary: `Created vehicle category profile "${created.name}" (${id})`
        });
        return formatCategoryRow(created, await this._buildPricingMap(), new Map());
    }

    async updateCategory(id, payload, adminUser) {
        const existing = await db.queryOne('SELECT * FROM vehicle_categories WHERE id = ? AND deletedAt IS NULL', [id]);
        if (!existing) throw new AppError('Vehicle category profile not found', 404);
        const now = new Date().toISOString();

        const nextImg = payload.image && String(payload.image).startsWith('data:image/')
            ? saveCategoryImageDataUrl(id, payload.image)
            : (payload.image !== undefined ? payload.image : existing.image);
        const nextTags = payload.serviceTags !== undefined
            ? JSON.stringify(safeParseTags(payload.serviceTags))
            : existing.serviceTags;

        await db.execute(
            `UPDATE vehicle_categories
             SET name = ?, domain = ?, description = ?, image = ?, seats = ?, bags = ?, hasAc = ?,
                 baseRate = ?, perKmRate = ?, serviceTags = ?, sortOrder = ?, isActive = ?, showInPublic = ?, updatedAt = ?
             WHERE id = ?`,
            [
                payload.name !== undefined ? payload.name : existing.name,
                payload.domain !== undefined ? payload.domain : existing.domain,
                payload.description !== undefined ? payload.description : existing.description,
                nextImg,
                payload.seats !== undefined ? Number(payload.seats) : existing.seats,
                payload.bags !== undefined ? Number(payload.bags) : existing.bags,
                payload.hasAc !== undefined ? (payload.hasAc ? 1 : 0) : existing.hasAc,
                payload.baseRate !== undefined ? Number(payload.baseRate) : existing.baseRate,
                payload.perKmRate !== undefined ? Number(payload.perKmRate) : existing.perKmRate,
                nextTags,
                payload.sortOrder !== undefined ? Number(payload.sortOrder) : existing.sortOrder,
                payload.isActive !== undefined ? (payload.isActive ? 1 : 0) : existing.isActive,
                payload.showInPublic !== undefined ? (payload.showInPublic ? 1 : 0) : existing.showInPublic,
                now,
                id
            ]
        );

        const updated = await db.queryOne('SELECT * FROM vehicle_categories WHERE id = ?', [id]);
        if (payload.syncPricing !== false) {
            await this._syncCategoryToPricing(updated);
        }
        await cache.delPattern('inventory:*');
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: 'CATEGORY_PROFILE_UPDATED',
            entityType: 'vehicle_category',
            entityId: id,
            summary: `Updated vehicle category profile "${updated.name}" (${id})`
        });
        return formatCategoryRow(updated, await this._buildPricingMap(), new Map());
    }

    async deleteCategory(id, adminUser) {
        const existing = await db.queryOne('SELECT id, name FROM vehicle_categories WHERE id = ? AND deletedAt IS NULL', [id]);
        if (!existing) throw new AppError('Vehicle category profile not found', 404);
        const now = new Date().toISOString();
        await db.execute(
            'UPDATE vehicle_categories SET deletedAt = ?, deletedBy = ?, isActive = 0 WHERE id = ?',
            [now, adminUser?.userId || 'admin', id]
        );
        await cache.delPattern('inventory:*');
        return { deletedCategoryId: id };
    }

    async _ensureOfficialPartnerCols() {
        if (this._officialColsReady) return;
        const drvCols = [
            'emergencyContact TEXT',
            'emergencyPhone TEXT',
            'licenseType TEXT',
            'licenseExpiry TEXT',
            'experience TEXT',
            'tinNumber TEXT',
            'photo TEXT',
            'nidFront TEXT',
            'nidBack TEXT',
            'licensePhoto TEXT',
            'permanentAddress TEXT',
            'presentAddress TEXT'
        ];
        const invCols = ['photosJson TEXT', 'documentsJson TEXT'];
        for (const colDef of drvCols) {
            await db.execute(`ALTER TABLE drivers ADD COLUMN ${colDef}`).catch(() => {});
        }
        for (const colDef of invCols) {
            await db.execute(`ALTER TABLE inventory ADD COLUMN ${colDef}`).catch(() => {});
        }
        this._officialColsReady = true;
    }

    async adminCreatePartnerProfile(payload, adminUser) {
        await this._ensureOfficialPartnerCols();
        const now = new Date().toISOString();
        const phoneVariants = buildPhoneVariants(payload.phone);
        if (phoneVariants.length) {
            const ph = phoneVariants.map(() => '?').join(', ');
            const dupPhone = await db.queryOne(`SELECT id, name FROM users WHERE phone IN (${ph}) AND deletedAt IS NULL LIMIT 1`, phoneVariants);
            if (dupPhone) {
                throw new AppError(`Phone number already registered to user "${dupPhone.name}".`, 409);
            }
        }
        const cleanEmail = payload.email ? String(payload.email).trim().toLowerCase() : null;
        if (cleanEmail) {
            const dupEmail = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND deletedAt IS NULL LIMIT 1', [cleanEmail]);
            if (dupEmail) {
                throw new AppError('Email address is already registered to another account.', 409);
            }
        }

        const regCase = payload.registrationCase
            || (payload.mode === 'owner_driver' ? 'case_1' : (payload.organizationName ? 'case_3' : 'case_2'));
        const serviceDomain = payload.serviceDomain || 'car';
        const docsIn = payload.documents || {};
        const role = (regCase === 'case_1' || regCase === 'case_3')
            ? 'owner'
            : (payload.mode === 'driver' && !payload.owner ? 'driver' : 'owner');
        const tail = normalizePhoneTail(payload.phone) || randomUUID().slice(0, 6);
        const baseUsername = cleanEmail || `partner_${tail}`;
        const existingUname = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1', [baseUsername]);
        const username = existingUname ? `partner_${tail}_${randomUUID().slice(0, 4)}` : baseUsername;

        const rawPass = (payload.password && String(payload.password).trim().length >= 6)
            ? String(payload.password).trim()
            : `Rwn@${tail.slice(-4) || '2026'}`;
        const passHash = await bcrypt.hash(rawPass, 10);

        const userId = `usr-${randomUUID().slice(0, 8)}`;
        const approvalStatus = payload.status || 'approved';
        const isFlash = payload.isFlashProfile !== false;
        const kycCompletedVal = isFlash ? 0 : 1;
        const isFlashVal = isFlash ? 1 : 0;
        const payoutMethodsJson = (payload.payoutMethod && payload.payoutAccount)
            ? JSON.stringify([{ type: payload.payoutMethod, account: payload.payoutAccount, label: `${payload.payoutMethod} (Primary)` }])
            : null;
        let driverObj = null;
        let orgObj = null;
        let vehicleObj = null;
        let ownerObj = null;
        let effectiveOwnerName = payload.name.trim();

        let resolvedVehicleCat = null;
        if (payload.vehicle && payload.vehicle.name) {
            resolvedVehicleCat = await this.resolveCategoryMeta(
                payload.vehicle.categoryId || payload.vehicle.category || 'sedan_standard'
            );
        }

        await db.transaction(async (tx) => {
            let orgId = null;
            let effectiveOwnerId = userId;
            effectiveOwnerName = payload.name.trim();
            let effectiveOwnerPhone = payload.phone.trim();

            if (regCase === 'case_3' || (payload.organizationName && payload.organizationName.trim())) {
                orgId = `org-${randomUUID().slice(0, 8)}`;
                const orgDisplayName = (payload.organizationName && payload.organizationName.trim()) || `${payload.name.trim()} Fleet`;
                await tx.execute(
                    `INSERT INTO organizations (
                        id, name, ownerName, phone, officeAddress, tradeLicenseNumber, tradeLicensePhoto, tradeLicenseExpiry,
                        ownerNidNumber, ownerNidFront, ownerNidBack, ownerTin, ownerPhoto,
                        ownerPermanentAddress, ownerPresentAddress,
                        payoutMethod, registrationCase, serviceDomain, approvalStatus, otpVerified, createdAt
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
                    [
                        orgId,
                        orgDisplayName,
                        payload.name.trim(),
                        payload.phone.trim(),
                        payload.officeAddress || payload.presentAddress || null,
                        payload.tradeLicenseNumber || null,
                        docsIn.tradeLicensePhoto || null,
                        payload.tradeLicenseExpiry || null,
                        payload.nidNumber ? cryptoVault.encryptField(payload.nidNumber.trim()) : null,
                        docsIn.ownerNidFront || docsIn.nidFront || null,
                        docsIn.ownerNidBack || docsIn.nidBack || null,
                        payload.tinNumber || null,
                        docsIn.ownerPhoto || docsIn.photo || null,
                        payload.permanentAddress || null,
                        payload.presentAddress || null,
                        payload.payoutMethod || null,
                        regCase,
                        serviceDomain,
                        approvalStatus,
                        now
                    ]
                );
                orgObj = { id: orgId, name: orgDisplayName, approvalStatus };
            }

            // Create primary account user
            await tx.execute(
                `INSERT INTO users (id, name, username, email, emailVerified, password, role, status, phone, zones, organizationId, payoutMethodsJson, kycCompleted, isFlashProfile, createdAt)
                 VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    userId,
                    (regCase === 'case_2' && payload.owner?.name) ? payload.owner.name.trim() : payload.name.trim(),
                    username,
                    cleanEmail,
                    passHash,
                    role,
                    approvalStatus,
                    (regCase === 'case_2' && payload.owner?.phone) ? payload.owner.phone.trim() : payload.phone.trim(),
                    payload.zones || 'Dhaka',
                    orgId,
                    payoutMethodsJson,
                    kycCompletedVal,
                    isFlashVal,
                    now
                ]
            );

            // In Case 2 with separate owner object, payload.name/phone is the Chauffeur Driver & payload.owner is the Owner user
            let driverUserId = userId;
            if (regCase === 'case_2' && payload.owner) {
                effectiveOwnerId = userId;
                effectiveOwnerName = payload.owner.name.trim();
                effectiveOwnerPhone = payload.owner.phone.trim();
                ownerObj = { id: effectiveOwnerId, name: effectiveOwnerName, phone: effectiveOwnerPhone };

                const drvTail = normalizePhoneTail(payload.phone) || randomUUID().slice(0, 6);
                driverUserId = `usr-${randomUUID().slice(0, 8)}`;
                const drvUname = `drv_${drvTail}_${randomUUID().slice(0, 4)}`;
                const drvPassHash = await bcrypt.hash(`Rwn@${drvTail.slice(-4) || '2026'}`, 10);
                await tx.execute(
                    `INSERT INTO users (id, name, username, email, emailVerified, password, role, status, phone, zones, organizationId, kycCompleted, isFlashProfile, createdAt)
                     VALUES (?, ?, ?, NULL, 1, ?, 'driver', ?, ?, ?, ?, ?, ?, ?)`,
                    [driverUserId, payload.name.trim(), drvUname, drvPassHash, approvalStatus, payload.phone.trim(), payload.zones || 'Dhaka', orgId, kycCompletedVal, isFlashVal, now]
                );
            }

            if (regCase === 'case_1' || regCase === 'case_2' || payload.mode === 'driver' || payload.licenseNumber) {
                const drvId = `drv-${randomUUID().slice(0, 8)}`;
                await tx.execute(
                    `INSERT INTO drivers (
                        id, name, phone, emergencyContact, emergencyPhone, licenseNumber, licenseType, licenseExpiry, experience,
                        nidNumber, tinNumber, photo, nidFront, nidBack, licensePhoto,
                        permanentAddress, presentAddress, payoutMethod, vehicleAssigned,
                        status, rating, totalTrips, createdAt, ownerId, organizationId, userId,
                        registrationCase, approvalStatus, isOwnerDriver, kycCompleted, isFlashProfile
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', 5.0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        drvId,
                        payload.name.trim(),
                        payload.phone.trim(),
                        payload.emergencyName || null,
                        payload.emergencyPhone || null,
                        payload.licenseNumber || null,
                        payload.licenseType || null,
                        payload.licenseExpiry || null,
                        payload.experienceYears || null,
                        payload.nidNumber ? cryptoVault.encryptField(payload.nidNumber.trim()) : null,
                        payload.tinNumber || null,
                        docsIn.photo || null,
                        docsIn.nidFront || null,
                        docsIn.nidBack || null,
                        docsIn.licensePhoto || null,
                        payload.permanentAddress || null,
                        payload.presentAddress || null,
                        payload.payoutMethod || null,
                        payload.vehicle?.name || null,
                        now,
                        effectiveOwnerId,
                        orgId,
                        driverUserId,
                        regCase,
                        approvalStatus,
                        regCase === 'case_1' ? 1 : 0,
                        kycCompletedVal,
                        isFlashVal
                    ]
                );
                driverObj = { id: drvId, name: payload.name.trim(), phone: payload.phone.trim(), approvalStatus, kycCompleted: Boolean(kycCompletedVal) };
            }

            if (payload.vehicle && payload.vehicle.name && resolvedVehicleCat) {
                const vehId = `veh-${randomUUID().slice(0, 8)}`;
                const vIn = payload.vehicle;
                const catRow = await tx.queryOne('SELECT id, name, domain, image, seats, bags, baseRate FROM vehicle_categories WHERE id = ?', [resolvedVehicleCat.categoryId]).catch(() => null);
                const photosArr = Array.isArray(vIn.photos) ? vIn.photos.filter(Boolean) : [];
                const vImg = vIn.image || photosArr[0] || catRow?.image || DEFAULT_CATEGORY_IMAGES[resolvedVehicleCat.categoryId] || 'assets/real/toyota-premio.jpg';
                const vSeats = Number(vIn.seats || catRow?.seats || 4);
                const vRate = Number(vIn.baseRate || catRow?.baseRate || 2000);
                const vehDocsJson = vIn.documents && Object.keys(vIn.documents).length > 0 ? JSON.stringify(vIn.documents) : null;
                const vehPhotosJson = photosArr.length > 0 ? JSON.stringify(photosArr) : null;

                await tx.execute(
                    `INSERT INTO inventory (
                        id, name, category, categoryId, image, photosJson, documentsJson, seats, bags, hasAc, serviceTags,
                        baseRate, isActive, ownerId, registration, createdAt, organizationId,
                        vehicleType, registrationCase, primaryDriverId, approvalStatus,
                        model, year, color, ownerName, ownerPhone, registeredByAdminId,
                        kycCompleted, isFlashProfile
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        vehId,
                        vIn.name.trim(),
                        resolvedVehicleCat.categoryName,
                        resolvedVehicleCat.categoryId,
                        vImg,
                        vehPhotosJson,
                        vehDocsJson,
                        vSeats,
                        Number(catRow?.bags ?? 2),
                        JSON.stringify(['hourly', 'airport', 'intercity', 'tour']),
                        vRate,
                        effectiveOwnerId,
                        vIn.registration || 'DHAKA METRO',
                        now,
                        orgId,
                        vIn.vehicleType || catRow?.domain || (serviceDomain === 'ambulance' ? 'ambulance' : 'car'),
                        regCase,
                        driverObj?.id || null,
                        approvalStatus,
                        vIn.model || vIn.name.trim(),
                        vIn.year || null,
                        vIn.color || null,
                        effectiveOwnerName,
                        effectiveOwnerPhone,
                        adminUser?.userId || 'admin',
                        kycCompletedVal,
                        isFlashVal
                    ]
                );
                if (driverObj?.id) {
                    await tx.execute('UPDATE drivers SET vehicleId = ?, vehicleAssigned = ? WHERE id = ?', [vehId, vIn.name.trim(), driverObj.id]);
                }
                vehicleObj = {
                    id: vehId,
                    name: vIn.name.trim(),
                    categoryId: resolvedVehicleCat.categoryId,
                    category: resolvedVehicleCat.categoryName,
                    registrationCase: regCase,
                    kycCompleted: Boolean(kycCompletedVal),
                    isFlashProfile: Boolean(isFlashVal)
                };
            }
        });

        await cache.delPattern('*');
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: isFlash ? 'ADMIN_FLASH_PROFILE_CREATED' : 'ADMIN_PARTNER_PROFILE_CREATED',
            entityType: 'user',
            entityId: userId,
            summary: `Admin created ${isFlash ? 'Flash' : 'Full'} ${regCase} profile for ${payload.name} (${payload.phone})${vehicleObj ? ' + Car ' + vehicleObj.name : ''}`
        });

        return {
            isFlashProfile: isFlash,
            kycCompleted: !isFlash,
            registrationCase: regCase,
            user: { id: userId, name: effectiveOwnerName || payload.name.trim(), username, email: cleanEmail, role, status: approvalStatus, phone: payload.phone.trim(), kycCompleted: !isFlash, isFlashProfile: isFlash },
            owner: ownerObj,
            driver: driverObj,
            organization: orgObj,
            vehicle: vehicleObj
        };
    }

    async adminVerifyFlashProfile({ userId = null, driverId = null, vehicleId = null, kycCompleted = true } = {}, adminUser = null) {
        if (!userId && !driverId && !vehicleId) {
            throw new AppError('Provide at least one of userId, driverId, or vehicleId.', 400);
        }
        const kycVal = kycCompleted ? 1 : 0;
        const flashVal = kycCompleted ? 0 : 1;
        let resolvedUserId = userId || null;

        if (!resolvedUserId && vehicleId) {
            const car = await db.queryOne('SELECT ownerId FROM inventory WHERE id = ?', [vehicleId]);
            if (car?.ownerId) resolvedUserId = car.ownerId;
        }
        if (!resolvedUserId && driverId) {
            const drv = await db.queryOne('SELECT userId, ownerId FROM drivers WHERE id = ?', [driverId]);
            resolvedUserId = drv?.userId || drv?.ownerId || null;
        }

        await db.transaction(async (tx) => {
            if (resolvedUserId) {
                await tx.execute(
                    `UPDATE users SET kycCompleted = ?, isFlashProfile = ?${kycCompleted ? ", status = 'approved'" : ''} WHERE id = ?`,
                    [kycVal, flashVal, resolvedUserId]
                );
                await tx.execute(
                    `UPDATE drivers SET kycCompleted = ?, isFlashProfile = ?${kycCompleted ? ", approvalStatus = 'approved'" : ''} WHERE userId = ? OR ownerId = ?`,
                    [kycVal, flashVal, resolvedUserId, resolvedUserId]
                );
                await tx.execute(
                    `UPDATE inventory SET kycCompleted = ?, isFlashProfile = ?${kycCompleted ? ", approvalStatus = 'approved'" : ''} WHERE ownerId = ?`,
                    [kycVal, flashVal, resolvedUserId]
                );
            }
            if (driverId) {
                await tx.execute(
                    `UPDATE drivers SET kycCompleted = ?, isFlashProfile = ?${kycCompleted ? ", approvalStatus = 'approved'" : ''} WHERE id = ?`,
                    [kycVal, flashVal, driverId]
                );
            }
            if (vehicleId) {
                await tx.execute(
                    `UPDATE inventory SET kycCompleted = ?, isFlashProfile = ?${kycCompleted ? ", approvalStatus = 'approved'" : ''} WHERE id = ?`,
                    [kycVal, flashVal, vehicleId]
                );
            }
        });

        if (resolvedUserId && kycCompleted) {
            try {
                await db.execute(
                    `INSERT INTO notifications (id, targetRole, targetUserId, title, message, type, createdAt)
                     VALUES (?, 'driver', ?, ?, ?, 'success', ?)`,
                    [
                        `notif-${randomUUID().slice(0, 8)}`,
                        resolvedUserId,
                        'Account & Vehicle Verified by Admin',
                        'Your KYC & vehicle profile has been verified by Admin. You are now unlocked for customer bookings.',
                        new Date().toISOString()
                    ]
                );
            } catch (_) { /* ignore non-critical notif error */ }
        }

        await cache.delPattern('*');
        await auditLogger.log({
            actorId: adminUser?.userId || 'admin',
            actorRole: 'admin',
            action: kycCompleted ? 'ADMIN_VERIFY_FLASH_PROFILE' : 'ADMIN_LOCK_FLASH_PROFILE',
            entityType: 'inventory',
            entityId: vehicleId || driverId || resolvedUserId,
            summary: `Admin ${kycCompleted ? 'verified KYC & unlocked' : 'marked KYC pending'} (user=${resolvedUserId || '-'}, driver=${driverId || '-'}, vehicle=${vehicleId || '-'})`
        });

        return {
            kycCompleted: Boolean(kycVal),
            isFlashProfile: Boolean(flashVal),
            userId: resolvedUserId,
            driverId,
            vehicleId
        };
    }
}

module.exports = new CategoriesService();
