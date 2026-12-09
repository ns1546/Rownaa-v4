// ============================================================================
// ROWNAA ENTERPRISE LOCATION, GEOCODING, UBER-STYLE ROUTE ENGINE & RBAC POLICY
// Provides POI/street autocomplete, OSRM road routing, Google Streets /
// Satellite / OSM / Dark layers, live route polylines, & Admin map governance.
// ============================================================================
(function () {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const LAYER_PRESETS = {
        google_night: {
            id: 'google_night',
            label: 'Google Night',
            icon: 'ph-moon-stars',
            url: 'https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}',
            subdomains: '0123',
            attribution: '&copy; Google Maps &amp; Rownaa Geo',
            maxZoom: 21,
            isNight: true
        },
        google_streets: {
            id: 'google_streets',
            label: 'Google Streets',
            icon: 'ph-map-trifold',
            url: 'https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}',
            subdomains: '0123',
            attribution: '&copy; Google Maps &amp; Rownaa Geo',
            maxZoom: 21
        },
        google_hybrid: {
            id: 'google_hybrid',
            label: 'Satellite',
            icon: 'ph-globe-hemisphere-east',
            url: 'https://mt{s}.google.com/vt/lyrs=y&hl=en&x={x}&y={y}&z={z}',
            subdomains: '0123',
            attribution: '&copy; Google Satellite &amp; Rownaa Geo',
            maxZoom: 21
        },
        osm_detail: {
            id: 'osm_detail',
            label: 'OSM Detail',
            icon: 'ph-compass',
            url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            subdomains: 'abc',
            attribution: '&copy; OpenStreetMap contributors',
            maxZoom: 19
        },
        dark: {
            id: 'dark',
            label: 'Dark',
            icon: 'ph-moon',
            url: 'https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png',
            subdomains: 'abcd',
            attribution: '&copy; OpenStreetMap &copy; CARTO',
            maxZoom: 20
        }
    };

    const CURATED_LOCATIONS = [
        { name: 'Hazrat Shahjalal International Airport (Terminal 1 & 2)', area: 'Kurmitola, Dhaka', category: 'Airport', lat: 23.8433, lng: 90.4048, zone: 'Dhaka Airport' },
        { name: 'Hazrat Shahjalal International Airport (Terminal 3)', area: 'Ashkona, Kurmitola, Dhaka', category: 'Airport', lat: 23.8512, lng: 90.4036, zone: 'Dhaka Airport' },
        { name: 'Gulshan 2 Circle', area: 'Gulshan Avenue, Dhaka', category: 'Hub', lat: 23.7936, lng: 90.4137, zone: 'Gulshan 2' },
        { name: 'Gulshan 1 Circle', area: 'Gulshan South Avenue, Dhaka', category: 'Hub', lat: 23.7785, lng: 90.4158, zone: 'Gulshan 2' },
        { name: 'Banani Road 11', area: 'Block D, Banani, Dhaka', category: 'Street', lat: 23.7937, lng: 90.4043, zone: 'Banani' },
        { name: 'Kemal Ataturk Avenue', area: 'Banani Commercial Area, Dhaka', category: 'Street', lat: 23.7930, lng: 90.4060, zone: 'Banani' },
        { name: 'Uttara Sector 7 (Rajlakshmi)', area: 'Uttara, Dhaka', category: 'Hub', lat: 23.8692, lng: 90.4000, zone: 'Uttara' },
        { name: 'Uttara North Metro Station', area: 'Diabari, Uttara, Dhaka', category: 'Metro', lat: 23.8691, lng: 90.3676, zone: 'Uttara' },
        { name: 'Uttara Sector 11 (Sonargaon Janapath)', area: 'Uttara, Dhaka', category: 'Residential', lat: 23.8794, lng: 90.3886, zone: 'Uttara' },
        { name: 'Dhanmondi 27 (Mirpur Road)', area: 'Dhanmondi, Dhaka', category: 'Hub', lat: 23.7534, lng: 90.3770, zone: 'Dhanmondi' },
        { name: 'Dhanmondi 32 (Lakeside)', area: 'Mirpur Road, Dhanmondi, Dhaka', category: 'Landmark', lat: 23.7513, lng: 90.3774, zone: 'Dhanmondi' },
        { name: 'Square Hospital Limited', area: 'Panthapath, Dhaka', category: 'Hospital', lat: 23.7529, lng: 90.3816, zone: 'Dhanmondi' },
        { name: 'Labaid Specialized Hospital', area: 'Road 4, Dhanmondi, Dhaka', category: 'Hospital', lat: 23.7418, lng: 90.3831, zone: 'Dhanmondi' },
        { name: 'Evercare Hospital Dhaka', area: 'Bashundhara R/A, Dhaka', category: 'Hospital', lat: 23.8101, lng: 90.4312, zone: 'Bashundhara' },
        { name: 'United Hospital Limited', area: 'Road 71, Gulshan 2, Dhaka', category: 'Hospital', lat: 23.8049, lng: 90.4157, zone: 'Gulshan 2' },
        { name: 'Jamuna Future Park', area: 'Kuril, Progoti Sarani, Dhaka', category: 'Mall', lat: 23.8133, lng: 90.4245, zone: 'Bashundhara' },
        { name: 'North South University (NSU)', area: 'Bashundhara R/A, Dhaka', category: 'University', lat: 23.8151, lng: 90.4255, zone: 'Bashundhara' },
        { name: 'Bashundhara City Shopping Complex', area: 'Panthapath, Karwan Bazar, Dhaka', category: 'Mall', lat: 23.7509, lng: 90.3905, zone: 'Tejgaon' },
        { name: 'Farmgate Metro Station', area: 'Tejgaon, Dhaka', category: 'Metro', lat: 23.7561, lng: 90.3895, zone: 'Tejgaon' },
        { name: 'Karwan Bazar Metro & CA Bhaban', area: 'Kazi Nazrul Islam Ave, Dhaka', category: 'Commercial', lat: 23.7510, lng: 90.3930, zone: 'Tejgaon' },
        { name: 'Mirpur 10 Circle & Metro Station', area: 'Mirpur, Dhaka', category: 'Metro', lat: 23.8071, lng: 90.3686, zone: 'Mirpur' },
        { name: 'Mirpur DOHS', area: 'Pallabi, Mirpur, Dhaka', category: 'Residential', lat: 23.8340, lng: 90.3690, zone: 'Mirpur' },
        { name: 'Motijheel Shapla Chattar', area: 'Motijheel C/A, Dhaka', category: 'Commercial', lat: 23.7290, lng: 90.4180, zone: 'Motijheel' },
        { name: 'Kamalapur Railway Station', area: 'Motijheel, Dhaka', category: 'Transit', lat: 23.7314, lng: 90.4253, zone: 'Motijheel' },
        { name: 'Dhaka Medical College Hospital (DMCH)', area: 'Shahbagh, Dhaka', category: 'Hospital', lat: 23.7259, lng: 90.3976, zone: 'Motijheel' },
        { name: 'University of Dhaka (TSC)', area: 'Shahbagh, Dhaka', category: 'University', lat: 23.7337, lng: 90.3956, zone: 'Motijheel' },
        { name: 'Mohakhali DOHS', area: 'Mohakhali, Dhaka', category: 'Residential', lat: 23.7829, lng: 90.3941, zone: 'Mohakhali' },
        { name: 'Mohakhali Inter-District Bus Terminal', area: 'Mohakhali, Dhaka', category: 'Transit', lat: 23.7764, lng: 90.4002, zone: 'Mohakhali' },
        { name: 'Baridhara Diplomatic Zone', area: 'Baridhara, Dhaka', category: 'Diplomatic', lat: 23.8027, lng: 90.4215, zone: 'Baridhara' },
        { name: 'Badda Link Road', area: 'Progoti Sarani, Badda, Dhaka', category: 'Hub', lat: 23.7805, lng: 90.4260, zone: 'Badda' },
        { name: 'Mohammadpur Town Hall', area: 'Asad Avenue, Mohammadpur, Dhaka', category: 'Hub', lat: 23.7658, lng: 90.3584, zone: 'Mohammadpur' },
        { name: 'Gabtoli Inter-District Bus Terminal', area: 'Gabtoli, Dhaka', category: 'Transit', lat: 23.7834, lng: 90.3446, zone: 'Mohammadpur' },
        { name: 'Jatrabari Flyover Plaza', area: 'Jatrabari, Dhaka', category: 'Transit', lat: 23.7104, lng: 90.4354, zone: 'Old Dhaka' },
        { name: 'Sadarghat River Launch Terminal', area: 'Old Dhaka', category: 'Transit', lat: 23.7050, lng: 90.4110, zone: 'Old Dhaka' },
        { name: 'Purbachal 300 Feet Highway', area: 'Purbachal, Dhaka', category: 'Hub', lat: 23.8358, lng: 90.4785, zone: 'Bashundhara' },
        { name: 'Savar City Centre & EPZ', area: 'Savar, Dhaka', category: 'Outskirts', lat: 23.8583, lng: 90.2667, zone: 'Savar' },
        { name: 'Gazipur Chowrasta', area: 'Gazipur', category: 'Outskirts', lat: 23.9888, lng: 90.3826, zone: 'Gazipur' },
        { name: 'Narayanganj Chashara', area: 'Narayanganj', category: 'Outskirts', lat: 23.6238, lng: 90.4995, zone: 'Narayanganj' },
        { name: 'Chattogram GEC Circle', area: 'Nasirabad, Chattogram', category: 'Intercity', lat: 22.3587, lng: 91.8215, zone: 'Chittagong' },
        { name: 'Sylhet Zindabazar Point', area: 'Sylhet Sadar, Sylhet', category: 'Intercity', lat: 24.8949, lng: 91.8687, zone: 'Sylhet' },
        { name: 'Sreemangal Tea Resort', area: 'Sreemangal, Moulvibazar', category: 'Tour', lat: 24.3065, lng: 91.7296, zone: 'Sylhet' },
        { name: "Cox's Bazar Kolatoli Beach", area: "Marine Drive, Cox's Bazar", category: 'Tour', lat: 21.4270, lng: 91.9800, zone: "Cox's Bazar" },
        { name: 'Sajek Valley (Ruilui Para)', area: 'Rangamati Hill District', category: 'Tour', lat: 23.3820, lng: 92.2938, zone: 'Chittagong' },
        { name: 'Bandarban Nilgiri & Town', area: 'Bandarban', category: 'Tour', lat: 22.1953, lng: 92.2184, zone: 'Chittagong' },
        { name: 'Rajshahi Zero Point', area: 'Rajshahi City', category: 'Intercity', lat: 24.3636, lng: 88.6001, zone: 'Rajshahi' },
        { name: 'Khulna Shibbari More', area: 'Khulna City', category: 'Intercity', lat: 22.8200, lng: 89.5535, zone: 'Khulna' },
        { name: 'Cumilla Kandirpar', area: 'Cumilla Sadar', category: 'Intercity', lat: 23.4607, lng: 91.1809, zone: 'Cumilla' },
        { name: 'Barishal Launch Terminal', area: 'Barishal City', category: 'Intercity', lat: 22.7010, lng: 90.3535, zone: 'Barisal' },
        { name: 'Bogura Satmatha Zero Point', area: 'Bogura City', category: 'Intercity', lat: 24.8481, lng: 89.3730, zone: 'Rajshahi' },
        { name: 'Rangpur Jahaj Company More', area: 'Rangpur City', category: 'Intercity', lat: 25.7439, lng: 89.2752, zone: 'Rangpur' }
    ];

    const DEFAULT_MAP_POLICY = {
        enabled: true,
        defaultLayer: 'google_streets',
        roles: { public: true, customer: true, driver: true, owner: true, admin: true },
        features: {
            autocompleteSearch: true,
            routeDistanceCalc: true,
            tapToPinOnMap: true,
            gpsCurrentLocation: true,
            liveCarMarkers: true,
            satelliteHybridView: true
        },
        dailySearchLimit: 100
    };

    let _cachedMapPolicy = { ...DEFAULT_MAP_POLICY };
    let _policyLoaded = false;
    let _policyPromise = null;
    let _lastPolicyMessage = '';

    function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c] || c));
    }

    function getAuthHeaders(json = false) {
        const h = {};
        if (json) h['Content-Type'] = 'application/json';
        try {
            const t = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
            if (t && !t.startsWith('demo-token-')) h['Authorization'] = `Bearer ${t}`;
        } catch (_) {}
        return h;
    }

    function detectCurrentRole() {
        const u = (window.AppState && window.AppState.user) || window.rownaaSession;
        if (u && u.role) return String(u.role).toLowerCase();
        try {
            const stored = JSON.parse(localStorage.getItem('rownaa_user') || 'null');
            if (stored && stored.role) return String(stored.role).toLowerCase();
        } catch (_) {}
        return 'public';
    }

    function normalizePolicy(rawMaps) {
        const m = rawMaps && typeof rawMaps === 'object' ? rawMaps : {};
        return {
            enabled: m.enabled !== undefined ? Boolean(m.enabled) : true,
            defaultLayer: LAYER_PRESETS[m.defaultLayer] ? m.defaultLayer : 'google_streets',
            roles: { ...DEFAULT_MAP_POLICY.roles, ...(m.roles || {}) },
            features: { ...DEFAULT_MAP_POLICY.features, ...(m.features || {}) },
            dailySearchLimit: m.dailySearchLimit !== undefined ? Math.max(0, Number(m.dailySearchLimit) || 0) : 100
        };
    }

    async function loadMapPolicy(force = false) {
        if (_policyLoaded && !force) return _cachedMapPolicy;
        if (_policyPromise && !force) return _policyPromise;
        _policyPromise = (async () => {
            if (window.location.protocol !== 'file:') {
                try {
                    const res = await fetch('/api/settings', { credentials: 'include' });
                    if (res.ok) {
                        const data = await res.json();
                        if (data && data.settings && data.settings.maps) {
                            _cachedMapPolicy = normalizePolicy(data.settings.maps);
                        }
                    }
                } catch (_) {}
            }
            _policyLoaded = true;
            _policyPromise = null;
            try {
                window.dispatchEvent(new CustomEvent('rownaa:mapPolicyLoaded', { detail: { policy: _cachedMapPolicy, role: detectCurrentRole() } }));
            } catch (_) {}
            return _cachedMapPolicy;
        })();
        return _policyPromise;
    }

    function setCachedMapPolicy(rawMaps) {
        _cachedMapPolicy = normalizePolicy(rawMaps);
        _policyLoaded = true;
        try {
            window.dispatchEvent(new CustomEvent('rownaa:mapPolicyLoaded', { detail: { policy: _cachedMapPolicy, role: detectCurrentRole() } }));
        } catch (_) {}
    }

    function getMapPolicy() {
        return _cachedMapPolicy;
    }

    function isMapEnabledForRole(roleOverride) {
        const role = (roleOverride || detectCurrentRole() || 'public').toLowerCase();
        if (_cachedMapPolicy.enabled === false && role !== 'admin') return false;
        if (_cachedMapPolicy.roles && _cachedMapPolicy.roles[role] === false) return false;
        return true;
    }

    function hasFeature(featureKey, roleOverride) {
        const role = (roleOverride || detectCurrentRole() || 'public').toLowerCase();
        if (!isMapEnabledForRole(role)) return false;
        if (role === 'admin') return true;
        if (_cachedMapPolicy.features && _cachedMapPolicy.features[featureKey] === false) return false;
        return true;
    }

    function getAvailableLayerPresets(roleOverride) {
        const allowSat = hasFeature('satelliteHybridView', roleOverride);
        const out = {};
        Object.entries(LAYER_PRESETS).forEach(([k, v]) => {
            if (!allowSat && k === 'google_hybrid') return;
            out[k] = v;
        });
        return out;
    }

    function getQuotaState() {
        const limit = Number(_cachedMapPolicy.dailySearchLimit || 0);
        const day = new Date().toISOString().slice(0, 10);
        const key = `rownaa_geo_q_${day}`;
        let used = 0;
        try { used = parseInt(localStorage.getItem(key) || '0', 10) || 0; } catch (_) {}
        return { limit, used, remaining: limit > 0 ? Math.max(0, limit - used) : Infinity, key };
    }

    function incrementClientQuota() {
        const q = getQuotaState();
        if (q.limit <= 0) return;
        try { localStorage.setItem(q.key, String(q.used + 1)); } catch (_) {}
    }

    function haversineKm(lat1, lng1, lat2, lng2) {
        const toRad = d => (d * Math.PI) / 180;
        const dLat = toRad(lat2 - lat1);
        const dLng = toRad(lng2 - lng1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
        return parseFloat((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
    }

    function normalizeSearchAliases(q) {
        let s = String(q || '').toLowerCase().trim();
        const reps = [
            [/chittagong|ctg/g, 'chattogram'],
            [/bogra/g, 'bogura'],
            [/comilla/g, 'cumilla'],
            [/barisal/g, 'barishal'],
            [/coxs\s*bazar|cox\s+bazar/g, "cox's bazar"],
            [/uttora/g, 'uttara'],
            [/gulsan/g, 'gulshan'],
            [/dhanmandi/g, 'dhanmondi'],
            [/hsia|\bdac\b|shahjalal/g, 'hazrat shahjalal international airport']
        ];
        for (const [rx, r] of reps) s = s.replace(rx, r);
        return s;
    }

    function matchLocalLocations(query) {
        const raw = String(query || '').trim().toLowerCase();
        if (!raw) return CURATED_LOCATIONS.slice(0, 8);
        const norm = normalizeSearchAliases(raw);
        return CURATED_LOCATIONS.filter(l => {
            const hay = `${l.name} ${l.area} ${l.zone} ${l.category || ''}`.toLowerCase();
            if (hay.includes(raw) || hay.includes(norm)) return true;
            const toks = norm.split(/[\s,.-]+/).filter(t => t.length >= 2);
            return toks.length > 0 && toks.every(t => hay.includes(t));
        }).slice(0, 8);
    }

    function ensureGeoStyles() {
        if (document.getElementById('rownaa-geo-style')) return;
        const style = document.createElement('style');
        style.id = 'rownaa-geo-style';
        style.textContent = `
            .rownaa-ac-wrap { position: relative; }
            .rownaa-ac-menu {
                position: absolute; top: calc(100% + 4px); left: 0; right: 0;
                background: #121621; border: 1px solid rgba(255,255,255,0.16);
                border-radius: 12px; box-shadow: 0 18px 44px rgba(0,0,0,0.72);
                z-index: 9990; max-height: 310px; overflow-y: auto; display: none;
            }
            .rownaa-ac-menu.is-open { display: block; }
            .rownaa-ac-item {
                padding: 10px 12px; display: flex; align-items: center; gap: 10px;
                cursor: pointer; border-bottom: 1px solid rgba(255,255,255,0.06);
                color: #f8fafc; font-size: 0.83rem; text-align: left;
            }
            .rownaa-ac-item:last-child { border-bottom: none; }
            .rownaa-ac-item:hover, .rownaa-ac-item.is-active { background: rgba(204,255,0,0.12); }
            .rownaa-ac-cat {
                font-size: 0.65rem; font-weight: 700; text-transform: uppercase;
                background: rgba(255,255,255,0.08); color: #94a3b8;
                padding: 2px 6px; border-radius: 5px; flex-shrink: 0;
            }
            .rownaa-car-marker {
                background: #0b0d12; color: #ccff00; border: 2px solid #ccff00;
                border-radius: 999px; width: 32px; height: 32px;
                display: flex; align-items: center; justify-content: center;
                box-shadow: 0 4px 14px rgba(204,255,0,0.45); font-size: 15px;
            }
            .rownaa-car-pill {
                width: 34px; height: 34px; border-radius: 50%;
                background: rgba(11,13,18,0.96); color: #ccff00;
                border: 2.5px solid #ccff00; font-family: system-ui, -apple-system, sans-serif;
                display: inline-flex; align-items: center; justify-content: center;
                position: relative;
                box-shadow: 0 4px 14px rgba(0,0,0,0.72), 0 0 0 3px rgba(204,255,0,0.22);
                pointer-events: auto;
            }
            .rownaa-car-pill.is-standby { border-color: #fbbf24; color: #fbbf24; box-shadow: 0 4px 12px rgba(0,0,0,0.65); }
            .rownaa-car-live-dot {
                position: absolute; top: -2px; right: -2px;
                width: 9px; height: 9px; border-radius: 50%; background: #22c55e;
                border: 1.5px solid #09090b; box-shadow: 0 0 8px #22c55e;
            }
            .rownaa-pin-wrap {
                display: inline-flex; flex-direction: column; align-items: center;
                font-family: system-ui, -apple-system, sans-serif;
                filter: drop-shadow(0 4px 12px rgba(0,0,0,0.72));
                pointer-events: auto;
            }
            .rownaa-pin-wrap.is-below {
                flex-direction: column-reverse;
            }
            .rownaa-pin-badge {
                display: inline-flex; align-items: center; gap: 5px;
                padding: 4px 9px 4px 5px; border-radius: 999px; font-weight: 700;
                font-size: 10.5px; line-height: 1.15; white-space: nowrap;
                background: rgba(15,17,22,0.95); color: #ffffff;
                border: 1.5px solid rgba(255,255,255,0.22);
                max-width: 148px; overflow: hidden; text-overflow: ellipsis;
            }
            .rownaa-pin-letter {
                width: 16px; height: 16px; border-radius: 999px;
                display: inline-flex; align-items: center; justify-content: center;
                font-weight: 900; font-size: 9.5px; flex-shrink: 0;
            }
            .rownaa-pin-role {
                display: none;
            }
            .rownaa-pin-txt {
                font-size: 10.5px; font-weight: 700; color: #ffffff;
                overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 112px;
            }
            .rownaa-pin-a { border-color: #10b981; }
            .rownaa-pin-a .rownaa-pin-letter { background: #10b981; color: #041d15; }
            .rownaa-pin-b { border-color: #f59e0b; }
            .rownaa-pin-b .rownaa-pin-letter { background: #f59e0b; color: #09090b; }
            .rownaa-pin-stem {
                width: 2.5px; height: 7px; margin-top: -1px; border-radius: 0 0 2px 2px;
            }
            .rownaa-pin-wrap.is-below .rownaa-pin-stem {
                margin-top: 0; margin-bottom: -1px; border-radius: 2px 2px 0 0;
            }
            .rownaa-pin-stem.is-a { background: #10b981; }
            .rownaa-pin-stem.is-b { background: #f59e0b; }
            .rownaa-pin-dot {
                width: 11px; height: 11px; border-radius: 50%; margin-top: -2px;
                border: 2.5px solid #fff;
            }
            .rownaa-pin-wrap.is-below .rownaa-pin-dot {
                margin-top: 0; margin-bottom: -2px;
            }
            .rownaa-pin-dot.is-a { background: #10b981; box-shadow: 0 0 0 4px rgba(16,185,129,0.34); }
            .rownaa-pin-dot.is-b { background: #f59e0b; border-radius: 3px; box-shadow: 0 0 0 4px rgba(245,158,11,0.34); }
            .rownaa-cust-badge {
                display: inline-flex; align-items: center; gap: 6px;
                padding: 3px 9px 3px 4px; border-radius: 999px;
                background: rgba(14,165,233,0.96); color: #ffffff;
                border: 2px solid #ffffff; font-family: system-ui, -apple-system, sans-serif;
                font-size: 11px; font-weight: 800; white-space: nowrap;
                box-shadow: 0 0 0 6px rgba(14,165,233,0.28), 0 6px 16px rgba(0,0,0,0.65);
            }
            .rownaa-cust-marker {
                background: #0ea5e9; color: #fff; border: 3px solid #fff;
                border-radius: 50%; width: 20px; height: 20px;
                box-shadow: 0 0 0 8px rgba(14,165,233,0.28);
            }
            .rownaa-night-map { background: #171c26 !important; }
            .rownaa-night-map .leaflet-tile-pane {
                filter: invert(92%) hue-rotate(188deg) brightness(95%) contrast(91%) saturate(78%);
            }
            .rownaa-night-map .leaflet-control-attribution {
                background: rgba(11,13,18,0.72) !important;
                color: #94a3b8 !important;
            }
            .rownaa-night-map .leaflet-control-attribution a {
                color: #cbd5e1 !important;
            }
        `;
        document.head.appendChild(style);
    }

    async function geocode(query, biasLat = 23.7936, biasLng = 90.4137) {
        await loadMapPolicy();
        _lastPolicyMessage = '';
        const q = String(query || '').trim();
        if (!q) return CURATED_LOCATIONS.slice(0, 8);
        if (!hasFeature('autocompleteSearch')) {
            _lastPolicyMessage = 'Location autocomplete is disabled by administrator.';
            return matchLocalLocations(q);
        }

        const role = detectCurrentRole();
        const quota = getQuotaState();
        if (role !== 'admin' && quota.limit > 0 && quota.remaining <= 0) {
            _lastPolicyMessage = `Daily map search limit (${quota.limit}) reached.`;
            return matchLocalLocations(q);
        }

        if (window.location.protocol !== 'file:') {
            try {
                const res = await fetch(`/api/dispatch/geocode?q=${encodeURIComponent(q)}&lat=${encodeURIComponent(biasLat)}&lng=${encodeURIComponent(biasLng)}&limit=8`, {
                    credentials: 'include',
                    headers: getAuthHeaders(false)
                });
                if (res.ok) {
                    incrementClientQuota();
                    const data = await res.json();
                    if (Array.isArray(data.results)) return data.results;
                } else if (res.status === 403 || res.status === 429) {
                    const err = await res.json().catch(() => ({}));
                    _lastPolicyMessage = err.error || 'Search temporarily restricted by map policy.';
                }
            } catch (_) {}
        }
        return matchLocalLocations(q);
    }

    async function reverse(lat, lng) {
        const la = Number(lat);
        const lo = Number(lng);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
        if (window.location.protocol !== 'file:' && hasFeature('tapToPinOnMap')) {
            try {
                const res = await fetch(`/api/dispatch/reverse?lat=${encodeURIComponent(la)}&lng=${encodeURIComponent(lo)}`, {
                    credentials: 'include',
                    headers: getAuthHeaders(false)
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.location) return data.location;
                }
            } catch (_) {}
        }
        let best = CURATED_LOCATIONS[2];
        let minD = Infinity;
        for (const item of CURATED_LOCATIONS) {
            const d = Math.hypot(item.lat - la, item.lng - lo);
            if (d < minD) { minD = d; best = item; }
        }
        return { name: best.name, area: best.area, shortName: best.name, lat: la, lng: lo, zone: best.zone };
    }

    async function computeRoute(pickupLat, pickupLng, dropoffLat, dropoffLng, pickupLocation, dropoffLocation) {
        await loadMapPolicy();
        const hasAllCoords = [pickupLat, pickupLng, dropoffLat, dropoffLng].every(v => v !== null && v !== undefined && Number.isFinite(Number(v)));
        if (window.location.protocol !== 'file:' && hasFeature('routeDistanceCalc')) {
            try {
                const res = await fetch('/api/dispatch/route', {
                    method: 'POST',
                    headers: getAuthHeaders(true),
                    credentials: 'include',
                    body: JSON.stringify({ pickupLat, pickupLng, dropoffLat, dropoffLng, pickupLocation, dropoffLocation })
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.route) return data.route;
                }
            } catch (_) {}
        }
        if (hasAllCoords) {
            const la1 = Number(pickupLat), lo1 = Number(pickupLng), la2 = Number(dropoffLat), lo2 = Number(dropoffLng);
            const straight = haversineKm(la1, lo1, la2, lo2);
            const roadKm = parseFloat(Math.max(1.0, straight * (straight > 35 ? 1.22 : 1.28)).toFixed(2));
            const speed = roadKm > 45 ? 52 : 21;
            return {
                pickup: { lat: la1, lng: lo1, name: pickupLocation || 'Pickup' },
                dropoff: { lat: la2, lng: lo2, name: dropoffLocation || 'Dropoff' },
                distanceKm: roadKm,
                straightLineKm: straight,
                estimatedMinutes: Math.max(8, Math.round((roadKm / speed) * 60 * 1.25)),
                polyline: [[la1, lo1], [la2, lo2]],
                source: 'client_fallback'
            };
        }
        return null;
    }

    async function fetchNearbyCars(lat, lng, pickupLocation, category) {
        await loadMapPolicy();
        if (window.location.protocol === 'file:' || !hasFeature('liveCarMarkers')) return { fleet: [] };
        try {
            const res = await fetch('/api/dispatch/nearby', {
                method: 'POST',
                headers: getAuthHeaders(true),
                credentials: 'include',
                body: JSON.stringify({
                    lat: Number.isFinite(Number(lat)) ? Number(lat) : undefined,
                    lng: Number.isFinite(Number(lng)) ? Number(lng) : undefined,
                    pickupLocation: pickupLocation || undefined,
                    category: category || undefined,
                    limit: 12,
                    maxRadiusKm: 60
                })
            });
            if (res.ok) return await res.json();
        } catch (_) {}
        return { fleet: [] };
    }

    async function fetchLiveMapSnapshot() {
        await loadMapPolicy();
        if (window.location.protocol === 'file:' || !isMapEnabledForRole()) return { vehicles: [], activeBookings: [] };
        try {
            const res = await fetch('/api/dispatch/live-map', {
                credentials: 'include',
                headers: getAuthHeaders(false)
            });
            if (res.ok) return await res.json();
        } catch (_) {}
        return { vehicles: [], activeBookings: [] };
    }

    async function ensureLeafletLoaded() {
        ensureGeoStyles();
        if (typeof window.L !== 'undefined') return true;
        if (!document.querySelector('link[href*="leaflet.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
            document.head.appendChild(link);
        }
        await new Promise((resolve) => {
            const existing = document.querySelector('script[src*="leaflet.js"]');
            if (existing) {
                if (typeof window.L !== 'undefined') return resolve(true);
                existing.addEventListener('load', () => resolve(true));
                return;
            }
            const s = document.createElement('script');
            s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
            s.onload = () => resolve(true);
            s.onerror = () => resolve(false);
            document.head.appendChild(s);
        });
        return typeof window.L !== 'undefined';
    }

    function createTileLayer(L, presetId, mapInst) {
        ensureGeoStyles();
        const avail = getAvailableLayerPresets();
        const cfg = avail[presetId] || avail[_cachedMapPolicy.defaultLayer] || LAYER_PRESETS.google_night;
        if (mapInst && typeof mapInst.getContainer === 'function') {
            try {
                const container = mapInst.getContainer();
                if (container) container.classList.toggle('rownaa-night-map', Boolean(cfg.isNight));
            } catch (_) {}
        }
        const layer = L.tileLayer(cfg.url, {
            subdomains: cfg.subdomains,
            attribution: cfg.attribution,
            maxZoom: cfg.maxZoom
        });
        layer.on('add', (ev) => {
            try {
                const c = ev?.target?._map?.getContainer?.();
                if (c) c.classList.toggle('rownaa-night-map', Boolean(cfg.isNight));
            } catch (_) {}
        });
        return layer;
    }

    function formatLocationName(rawLoc, lat, lng, fallback = 'Pinned Location') {
        const raw = String(rawLoc || '').trim();
        const coordMatch = raw.match(/^Location\s*\(\s*(-?\d+(?:\.\d+)?)\s*°?\s*[NS]?,\s*(-?\d+(?:\.\d+)?)\s*°?\s*[EW]?\s*\)/i)
            || raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
        if (raw && !coordMatch) return raw;

        const pLat = coordMatch ? Number(coordMatch[1]) : Number(lat);
        const pLng = coordMatch ? Number(coordMatch[2]) : Number(lng);
        if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
            let best = null;
            let bestKm = Infinity;
            for (const item of CURATED_LOCATIONS) {
                const km = haversineKm(pLat, pLng, item.lat, item.lng);
                if (km < bestKm) {
                    bestKm = km;
                    best = item;
                }
            }
            if (best && bestKm <= 1.2) return `${best.name}, ${best.area.split(',').slice(-1)[0].trim()}`;
            if (best && bestKm <= 18) return `${best.zone || best.name} Area, ${best.area.split(',').slice(-1)[0].trim()}`;
        }
        return raw || fallback;
    }

    function buildPinIcon(L, letter, labelText, opts = {}) {
        ensureGeoStyles();
        const isA = String(letter || '').toUpperCase() !== 'B';
        const cls = isA ? 'rownaa-pin-a' : 'rownaa-pin-b';
        const stemCls = isA ? 'is-a' : 'is-b';
        const readable = formatLocationName(labelText, opts.lat, opts.lng, isA ? 'Pickup' : 'Dropoff');
        let cleanTxt = readable.split(',')[0].trim();
        if (/hazrat shahjalal|dac\)/i.test(cleanTxt)) cleanTxt = 'Dhaka Airport (DAC)';
        const rawShort = cleanTxt || (isA ? 'Pickup' : 'Dropoff');
        const short = rawShort.length > 22 ? rawShort.slice(0, 21) + '…' : rawShort;
        const isBelow = opts.placement === 'below';
        const sideShift = opts.side === 'left' ? -28 : (opts.side === 'right' ? 28 : 0);
        if (opts.compact) {
            const anchorY = isBelow ? 6 : 34;
            return L.divIcon({
                className: '',
                html: `<div class="rownaa-pin-wrap${isBelow ? ' is-below' : ''}" title="${esc(readable)}"><div class="rownaa-pin-badge ${cls}" style="padding:3px 6px;"><span class="rownaa-pin-letter">${esc(isA ? 'A' : 'B')}</span></div><div class="rownaa-pin-stem ${stemCls}"></div><div class="rownaa-pin-dot ${stemCls}"></div></div>`,
                iconSize: [34, 40],
                iconAnchor: [17 - Math.round(sideShift / 2), anchorY]
            });
        }
        const anchorY = isBelow ? 6 : 38;
        return L.divIcon({
            className: '',
            html: `<div class="rownaa-pin-wrap${isBelow ? ' is-below' : ''}"><div class="rownaa-pin-badge ${cls}" style="max-width:176px;"><span class="rownaa-pin-letter">${esc(isA ? 'A' : 'B')}</span><span class="rownaa-pin-txt" style="max-width:142px;">${esc(short)}</span></div><div class="rownaa-pin-stem ${stemCls}"></div><div class="rownaa-pin-dot ${stemCls}"></div></div>`,
            iconSize: [176, 44],
            iconAnchor: [88 - sideShift, anchorY]
        });
    }

    function buildCarIcon(L, carName, opts = {}) {
        ensureGeoStyles();
        const hasLive = opts.hasLiveGps !== false;
        const shortName = String(carName || 'Fleet Car').trim();
        const carSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 11l1.5-4.5h11L19 11m-1.5 5a1.5 1.5 0 0 1-1.5-1.5 1.5 1.5 0 0 1 1.5-1.5 1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 1-1.5 1.5m-11 0A1.5 1.5 0 0 1 5 14.5 1.5 1.5 0 0 1 6.5 13 1.5 1.5 0 0 1 8 14.5 1.5 1.5 0 0 1 6.5 16M18.92 6c-.2-.58-.76-1-1.42-1h-11c-.66 0-1.22.42-1.42 1L3 12v8a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h12v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-8l-2.08-6z"/></svg>';
        return L.divIcon({
            className: '',
            html: `<div class="rownaa-car-pill ${hasLive ? '' : 'is-standby'}" title="${esc(shortName)}">${carSvg}${hasLive ? '<span class="rownaa-car-live-dot" title="Live GPS"></span>' : ''}</div>`,
            iconSize: [34, 34],
            iconAnchor: [17, 17]
        });
    }

    function buildCustomerIcon(L, riderName) {
        ensureGeoStyles();
        const shortName = String(riderName || 'Customer').trim().slice(0, 14);
        const userSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-4.33 0-8 2.17-8 5v1h16v-1c0-2.83-3.67-5-8-5z"/></svg>';
        return L.divIcon({
            className: '',
            html: `<div class="rownaa-cust-badge"><span style="width:18px;height:18px;border-radius:999px;background:#fff;color:#0284c7;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">${userSvg}</span><span>${esc(shortName)}</span></div>`,
            iconSize: [110, 28],
            iconAnchor: [55, 14]
        });
    }

    function attachAutocomplete(inputEl, onSelect, options = {}) {
        if (!inputEl || inputEl.dataset.rownaaAcBound) return;
        inputEl.dataset.rownaaAcBound = '1';
        ensureGeoStyles();

        const parent = inputEl.parentElement;
        if (parent && getComputedStyle(parent).position === 'static') {
            parent.style.position = 'relative';
        }

        const menu = document.createElement('div');
        menu.className = 'rownaa-ac-menu';
        (parent || document.body).appendChild(menu);

        let timer = null;
        let lastResults = [];
        let activeIdx = -1;

        function selectItem(item) {
            menu.classList.remove('is-open');
            if (!item) return;
            const displayVal = item.area && !String(item.name || '').toLowerCase().includes(String(item.area).split(',')[0].trim().toLowerCase())
                ? `${item.name}, ${item.area}`
                : item.name;
            inputEl.value = displayVal;
            inputEl.dataset.lat = String(item.lat);
            inputEl.dataset.lng = String(item.lng);
            inputEl.dataset.zone = item.zone || '';
            inputEl.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof onSelect === 'function') onSelect({ ...item, name: displayVal });
        }

        function updateKeyboardHighlight() {
            const items = menu.querySelectorAll('[data-ac-idx]');
            items.forEach((el, idx) => {
                el.classList.toggle('is-active', idx === activeIdx);
                if (idx === activeIdx) el.scrollIntoView({ block: 'nearest' });
            });
        }

        function renderMenu(items, { loading = false } = {}) {
            lastResults = items || [];
            activeIdx = -1;
            const allowGps = hasFeature('gpsCurrentLocation') && options.allowGps !== false;
            const allowMapPick = typeof options.onMapPick === 'function' && hasFeature('tapToPinOnMap');

            const gpsRow = allowGps ? `
                <div class="rownaa-ac-item" data-ac-gps="1" style="background:rgba(204,255,0,0.06);">
                    <i class="ph-bold ph-crosshair" style="color:#ccff00;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="font-weight:700;color:#ccff00;">Use Current GPS Location</div>
                        <div style="font-size:0.74rem;color:#94a3b8;">Detect exact street &amp; coordinates</div>
                    </div>
                </div>
            ` : '';

            const pinRow = allowMapPick ? `
                <div class="rownaa-ac-item" data-ac-pin="1" style="background:rgba(14,165,233,0.08);">
                    <i class="ph-bold ph-map-pin" style="color:#38bdf8;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="font-weight:700;color:#38bdf8;">Select Exact Spot on Map</div>
                        <div style="font-size:0.74rem;color:#94a3b8;">Pin street directly on Uber-style map</div>
                    </div>
                </div>
            ` : '';

            const noticeBanner = _lastPolicyMessage ? `
                <div style="padding:8px 12px;font-size:0.74rem;color:#fbbf24;background:rgba(245,158,11,0.1);border-bottom:1px solid rgba(255,255,255,0.06);">
                    ${esc(_lastPolicyMessage)}
                </div>
            ` : '';

            const loadingRow = loading ? `
                <div style="padding:9px 12px;font-size:0.76rem;color:#94a3b8;display:flex;align-items:center;gap:8px;border-bottom:1px solid rgba(255,255,255,0.06);">
                    <i class="ph ph-spinner" style="color:#ccff00;"></i> Searching places &amp; streets...
                </div>
            ` : '';

            const rows = lastResults.length > 0
                ? lastResults.map((it, i) => `
                    <div class="rownaa-ac-item" data-ac-idx="${i}">
                        <i class="ph-fill ph-map-pin" style="color:#38bdf8;"></i>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.name)}</div>
                            <div style="font-size:0.74rem;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.area || 'Bangladesh')}</div>
                        </div>
                        ${it.category ? `<span class="rownaa-ac-cat">${esc(it.category)}</span>` : ''}
                    </div>
                `).join('')
                : (!loading ? `<div style="padding:10px 12px;font-size:0.78rem;color:#94a3b8;">No exact matches — type street + city or choose Pin on Map.</div>` : '');

            menu.innerHTML = noticeBanner + gpsRow + pinRow + loadingRow + rows;
            menu.classList.add('is-open');

            const gpsEl = menu.querySelector('[data-ac-gps]');
            if (gpsEl) {
                gpsEl.addEventListener('mousedown', (ev) => {
                    ev.preventDefault();
                    menu.classList.remove('is-open');
                    if (!navigator.geolocation) return;
                    const oldPh = inputEl.placeholder;
                    inputEl.placeholder = 'Detecting exact GPS location...';
                    navigator.geolocation.getCurrentPosition(async (pos) => {
                        const rev = await reverse(pos.coords.latitude, pos.coords.longitude);
                        const fullName = rev?.name || `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`;
                        inputEl.value = fullName;
                        inputEl.placeholder = oldPh;
                        inputEl.dataset.lat = String(pos.coords.latitude);
                        inputEl.dataset.lng = String(pos.coords.longitude);
                        inputEl.dataset.zone = rev?.zone || '';
                        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
                        if (typeof onSelect === 'function') onSelect({ name: fullName, lat: pos.coords.latitude, lng: pos.coords.longitude, zone: rev?.zone });
                    }, () => { inputEl.placeholder = oldPh; }, { enableHighAccuracy: true, timeout: 6500 });
                });
            }

            const pinEl = menu.querySelector('[data-ac-pin]');
            if (pinEl) {
                pinEl.addEventListener('mousedown', (ev) => {
                    ev.preventDefault();
                    menu.classList.remove('is-open');
                    options.onMapPick();
                });
            }

            menu.querySelectorAll('[data-ac-idx]').forEach(el => {
                el.addEventListener('mousedown', (ev) => {
                    ev.preventDefault();
                    selectItem(lastResults[parseInt(el.dataset.acIdx, 10)]);
                });
            });
        }

        inputEl.addEventListener('focus', async () => {
            await loadMapPolicy();
            if (!hasFeature('autocompleteSearch')) return;
            const list = matchLocalLocations(inputEl.value.trim());
            renderMenu(list);
        });

        inputEl.addEventListener('input', () => {
            delete inputEl.dataset.lat;
            delete inputEl.dataset.lng;
            clearTimeout(timer);
            const q = inputEl.value.trim();
            if (!hasFeature('autocompleteSearch')) return;
            const quick = matchLocalLocations(q);
            if (q.length >= 2) renderMenu(quick, { loading: true });
            timer = setTimeout(async () => {
                const list = await geocode(q);
                renderMenu(list, { loading: false });
            }, 240);
        });

        inputEl.addEventListener('keydown', (ev) => {
            if (!menu.classList.contains('is-open')) return;
            if (ev.key === 'ArrowDown') {
                ev.preventDefault();
                if (lastResults.length > 0) {
                    activeIdx = (activeIdx + 1) % lastResults.length;
                    updateKeyboardHighlight();
                }
            } else if (ev.key === 'ArrowUp') {
                ev.preventDefault();
                if (lastResults.length > 0) {
                    activeIdx = activeIdx <= 0 ? lastResults.length - 1 : activeIdx - 1;
                    updateKeyboardHighlight();
                }
            } else if (ev.key === 'Enter' && activeIdx >= 0 && lastResults[activeIdx]) {
                ev.preventDefault();
                selectItem(lastResults[activeIdx]);
            } else if (ev.key === 'Escape') {
                menu.classList.remove('is-open');
            }
        });

        inputEl.addEventListener('blur', () => {
            setTimeout(() => menu.classList.remove('is-open'), 200);
        });
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', () => { loadMapPolicy(); });
    }

    window.RownaaGeo = {
        LAYER_PRESETS,
        CURATED_LOCATIONS,
        DEFAULT_MAP_POLICY,
        loadMapPolicy,
        getMapPolicy,
        setCachedMapPolicy,
        detectCurrentRole,
        isMapEnabledForRole,
        hasFeature,
        getAvailableLayerPresets,
        getQuotaState,
        haversineKm,
        formatLocationName,
        geocode,
        reverse,
        computeRoute,
        fetchNearbyCars,
        fetchLiveMapSnapshot,
        ensureLeafletLoaded,
        createTileLayer,
        buildPinIcon,
        buildCarIcon,
        buildCustomerIcon,
        attachAutocomplete,
        ensureGeoStyles
    };
})();
