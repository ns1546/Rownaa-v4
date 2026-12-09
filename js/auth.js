window.AppState = window.AppState || { user: null, inventory: [] };

(function () {
    function escAuthHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>'"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[t] || t));
    }

    function isDemoModeAllowed() {
        if (typeof window === 'undefined' || !window.location) return false;
        // Strictly disabled on all HTTP/HTTPS servers; only offline local file:// preview uses mock sessions
        return window.location.protocol === 'file:';
    }
    window.isRownaaDemoAllowed = isDemoModeAllowed;

    window.persistRownaaSession = function (data) {
        if (!data || typeof data !== 'object') return;
        // Security: never store JWTs in localStorage; rely on HttpOnly Secure/SameSite cookies
        try {
            localStorage.removeItem('rownaa_token');
            localStorage.removeItem('rownaa_session_token');
        } catch (e) {}
        if (data.user) {
            try { localStorage.setItem('rownaa_user', JSON.stringify(data.user)); } catch (e) {}
            window.rownaaSession = data.user;
            if (window.AppState) window.AppState.user = data.user;
        }
        if (typeof window.initAppSocket === 'function' && window.location && window.location.protocol !== 'file:') {
            window.initAppSocket();
        }
    };

    window.getRownaaAuthHeaders = function (extraHeaders) {
        return Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {});
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (e) => {
            if (e && e.key === 'rownaa_user' && !e.newValue && !isDemoModeAllowed()) {
                window.rownaaSession = null;
                if (window.AppState) window.AppState.user = null;
                const p = (window.location && window.location.pathname) || '';
                if (/(admin-panel|owner-panel|customer-panel|driver-panel)\.html/i.test(p)) {
                    window.location.replace('login-sliding.html');
                }
            }
        });
    }

    window.rownaaSession = null;

    // Load cached session ONLY as optimistic UI state before /api/me resolves
    try {
        const cachedUser = localStorage.getItem('rownaa_user');
        const tok = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token') || '';
        // Never restore fake demo-token-* sessions on live HTTP unless demo mode is explicitly requested
        if (cachedUser && (isDemoModeAllowed() || !tok.startsWith('demo-token-'))) {
            window.rownaaSession = JSON.parse(cachedUser);
            if (window.AppState) window.AppState.user = window.rownaaSession;
        } else if (!isDemoModeAllowed() && tok.startsWith('demo-token-')) {
            localStorage.removeItem('rownaa_user');
            localStorage.removeItem('rownaa_session_token');
        }
    } catch (e) {}

    const _priorHydrate = window.hydrateStatePromise;
    window.hydrateStatePromise = (async function initSession() {
        try {
            if (typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
                if (_priorHydrate) {
                    const preUser = await _priorHydrate.catch(() => null);
                    if (preUser) {
                        window.rownaaSession = preUser;
                        if (window.AppState) window.AppState.user = preUser;
                        if (typeof window.initAppSocket === 'function') window.initAppSocket();
                        return preUser;
                    }
                }

                const res = await fetch('/api/me', { credentials: 'include' });
                if (res.ok) {
                    const data = await res.json();
                    if (data.success && data.user) {
                        window.rownaaSession = data.user;
                        if (window.AppState) window.AppState.user = data.user;
                        try { localStorage.setItem('rownaa_user', JSON.stringify(data.user)); } catch (e) {}
                        if (typeof window.initAppSocket === 'function') window.initAppSocket();
                    }
                } else if (res.status === 401) {
                    if (!isDemoModeAllowed()) {
                        window.rownaaSession = null;
                        if (window.AppState) window.AppState.user = null;
                        try {
                            localStorage.removeItem('rownaa_user');
                            localStorage.removeItem('rownaa_token');
                            localStorage.removeItem('rownaa_session_token');
                        } catch (e) {}
                    }
                }
            }
        } catch (e) {
            console.warn('Session verification error:', e);
        }
        return window.rownaaSession;
    })();

    // Role Switching Helper — ONLY permitted in offline file:// or explicit ?demo=1 preview
    window.switchUserSession = function (role, redirect = false) {
        if (!isDemoModeAllowed()) {
            const target = role === 'admin' ? 'admin-panel.html' : ((role === 'owner' || role === 'driver') ? 'owner-panel.html' : 'customer-panel.html');
            window.location.href = `login-sliding.html?redirect=${encodeURIComponent(target)}`;
            return;
        }
        let userObj = null;
        if (role === 'admin') {
            userObj = { id: 'admin-1', name: 'System Admin', username: 'admin', role: 'admin', status: 'approved' };
        } else if (role === 'owner') {
            userObj = { id: 'biz-001', name: 'Apex Fleet Logistics', username: 'owner', role: 'owner', phone: '01888999000', status: 'approved', zones: 'Dhaka, Chittagong' };
        } else if (role === 'driver') {
            userObj = { id: 'drv-001', name: 'Kamal Hossain', username: 'driver', role: 'driver', phone: '+880 1711 223344', status: 'approved' };
        } else {
            userObj = { id: 'cust-1', name: 'Tanvir Ahmed', username: 'customer', role: 'customer', phone: '01711223344', status: 'approved' };
        }
        window.rownaaSession = userObj;
        if (window.AppState) window.AppState.user = userObj;
        try {
            localStorage.setItem('rownaa_user', JSON.stringify(userObj));
            localStorage.setItem('rownaa_session_token', 'demo-token-' + role);
        } catch (e) {}

        if (redirect) {
            const suffix = window.location.protocol === 'file:' ? '' : '?demo=1';
            if (role === 'admin') window.location.href = 'admin-panel.html' + suffix;
            else if (role === 'owner' || role === 'driver') window.location.href = 'owner-panel.html' + suffix;
            else window.location.href = 'customer-panel.html' + suffix;
        }
    };

    // Header UI updates (Seamlessly merges website & authenticated portals)
    window.addEventListener('DOMContentLoaded', async () => {
        await window.hydrateStatePromise;
        if (window.rownaaSession) {
            const role = window.rownaaSession.role || 'customer';
            const name = window.rownaaSession.name || 'Member';
            const targetPanel = role === 'admin'
                ? 'admin-panel.html'
                : ((role === 'owner' || role === 'driver') ? 'owner-panel.html' : 'customer-panel.html');

            const signInBtns = document.querySelectorAll('a[href="login-sliding.html"], a[href="login-cinematic.html"], a[href="login.html"]');
            const getStartedBtns = document.querySelectorAll('a[href="register.html"], a[href="login-sliding.html?mode=signup"]');

            signInBtns.forEach((btn) => {
                if (btn.closest('#m-nav') || btn.closest('.footer') || btn.closest('footer')) return;
                const isHeroPwh = btn.classList.contains('pwh-btn-ghost') || btn.classList.contains('pwh-btn-text');
                const panelLabel = role === 'customer' ? 'Customer Panel' : ((role === 'driver' || role === 'owner') ? 'Partner & Chauffeur Portal' : 'Dashboard');
                btn.innerHTML = isHeroPwh
                    ? `${panelLabel}`
                    : `<i class="ph-bold ph-squares-four"></i> ${panelLabel}`;
                btn.href = targetPanel;
            });
            getStartedBtns.forEach((btn) => {
                if (btn.closest('.pwh-sheet') || btn.closest('#m-nav') || btn.closest('.footer') || btn.closest('footer')) return;
                const isHeroPwh = btn.classList.contains('pwh-btn-solid');
                btn.innerHTML = isHeroPwh ? 'Sign Out' : `<i class="ph-bold ph-sign-out"></i> Sign Out`;
                btn.href = '#';
                btn.addEventListener('click', async (e) => {
                    e.preventDefault();
                    await window.rownaaLogout();
                });
            });

            // Sync Find-Cars Header (XSS-safe + preserve mobile hamburger button)
            const fcAuthNav = document.getElementById('fc-auth-nav');
            if (fcAuthNav) {
                const safeFirst = escAuthHtml(String(name).split(' ')[0]);
                const safeRole = escAuthHtml(role === 'customer' ? 'Panel' : role);
                const burgerBtn = fcAuthNav.querySelector('#rn-menu-btn');
                const burgerHtml = burgerBtn ? burgerBtn.outerHTML : '';
                fcAuthNav.innerHTML = `
                    <a href="${targetPanel}" class="rn-subnav-ghost" style="color:#0a6847;border-color:rgba(10,104,71,0.3);font-weight:700;display:inline-flex;align-items:center;gap:6px;"><i class="ph-bold ph-user"></i> ${safeFirst} (${safeRole})</a>
                    <a href="javascript:void(0)" onclick="rownaaLogout()" class="rn-subnav-solid" style="background:#111315;color:#ffffff;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;" title="Sign Out"><i class="ph-bold ph-sign-out"></i> Sign Out</a>
                    ${burgerHtml}
                `;
                // Re-bind subnav burger listener if re-inserted
                const reBurger = fcAuthNav.querySelector('#rn-menu-btn');
                const sheet = document.getElementById('rn-subnav-sheet');
                if (reBurger && sheet && !reBurger.dataset.boundAuth) {
                    reBurger.dataset.boundAuth = '1';
                    reBurger.addEventListener('click', () => {
                        sheet.setAttribute('data-open', 'true');
                        reBurger.setAttribute('aria-expanded', 'true');
                    });
                }
            }
        }
    });

    window.rownaaLogin = async function (username, password) {
        try {
            const res = await fetch('/api/login', {
                credentials: 'include',
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await res.json();
            if (res.ok && (data.success || data.token)) {
                try {
                    localStorage.removeItem('rownaa_token');
                    localStorage.removeItem('rownaa_session_token');
                } catch (e) {}
                if (data.user) {
                    try { localStorage.setItem('rownaa_user', JSON.stringify(data.user)); } catch (e) {}
                    window.rownaaSession = data.user;
                    if (window.AppState) window.AppState.user = data.user;
                }
                return data;
            }
            window.lastAuthError = data;
            return null;
        } catch (e) {
            console.error('Login error:', e);
            return null;
        }
    };

    window.rownaaLogout = async function () {
        try {
            try {
                localStorage.removeItem('rownaa_token');
                localStorage.removeItem('rownaa_session_token');
                localStorage.removeItem('rownaa_user');
            } catch (e) {}
            window.rownaaSession = null;
            if (window.AppState) window.AppState.user = null;
            if (typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
                await fetch('/api/logout', { method: 'POST', credentials: 'include' });
            }
        } catch (e) {
            console.error('Logout error:', e);
        }
        window.location.href = 'index.html';
    };

    // Role Switcher Dock — strictly hidden in production HTTP; only mounts for offline file:// or ?demo=1
    function injectRoleDock() {
        if (typeof document === 'undefined' || document.getElementById('rownaa-dev-dock')) return;
        if (window.DISABLE_ROLE_DOCK || !isDemoModeAllowed()) return;

        const currentPath = window.location.pathname.split('/').pop() || 'index.html';
        if (currentPath.includes('driver-register')) return;

        const dock = document.createElement('div');
        dock.id = 'rownaa-dev-dock';
        dock.style.cssText = `
            position: fixed; bottom: 20px; right: 24px;
            background: rgba(16, 16, 20, 0.88); backdrop-filter: blur(20px);
            border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 9999px;
            padding: 6px 14px; display: flex; align-items: center; gap: 8px;
            box-shadow: 0 16px 40px rgba(0, 0, 0, 0.8); z-index: 99999;
            font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; font-size: 0.75rem; color: #fff;
        `;

        const activeRole = (window.rownaaSession && window.rownaaSession.role) || 'guest';

        dock.innerHTML = `
            <div id="rownaa-dock-content" style="display: flex; align-items: center; gap: 8px;">
                <span style="font-weight: 800; color: #d4ff00; letter-spacing: 0.08em; font-size: 0.68rem;">DEMO</span>
                <button type="button" onclick="window.switchUserSession('customer', true)" style="background: ${activeRole === 'customer' ? '#d4ff00' : 'rgba(255,255,255,0.06)'}; color: ${activeRole === 'customer' ? '#000' : '#f4f4f5'}; border: 1px solid rgba(255,255,255,0.1); padding: 5px 12px; border-radius: 9999px; font-weight: 700; font-size: 0.72rem; cursor: pointer;">Passenger</button>
                <button type="button" onclick="window.switchUserSession('owner', true)" style="background: ${activeRole === 'owner' ? '#d4ff00' : 'rgba(255,255,255,0.06)'}; color: ${activeRole === 'owner' ? '#000' : '#f4f4f5'}; border: 1px solid rgba(255,255,255,0.1); padding: 5px 12px; border-radius: 9999px; font-weight: 700; font-size: 0.72rem; cursor: pointer;">Owner</button>
                <button type="button" onclick="window.switchUserSession('admin', true)" style="background: ${activeRole === 'admin' ? '#d4ff00' : 'rgba(255,255,255,0.06)'}; color: ${activeRole === 'admin' ? '#000' : '#f4f4f5'}; border: 1px solid rgba(255,255,255,0.1); padding: 5px 12px; border-radius: 9999px; font-weight: 700; font-size: 0.72rem; cursor: pointer;">Admin</button>
                <button type="button" id="rownaa-dock-min-btn" onclick="toggleDockMinimize()" style="background: transparent; color: #71717a; border: none; padding: 2px 6px; cursor: pointer;">−</button>
            </div>
            <div id="rownaa-dock-minimized" style="display: none; align-items: center; gap: 6px; cursor: pointer;" onclick="toggleDockMinimize()">
                <span style="font-weight: 800; color: #d4ff00; font-size: 0.7rem;">DEMO ↗</span>
            </div>
        `;

        window.toggleDockMinimize = function () {
            const content = document.getElementById('rownaa-dock-content');
            const min = document.getElementById('rownaa-dock-minimized');
            if (content.style.display === 'none') {
                content.style.display = 'flex';
                min.style.display = 'none';
            } else {
                content.style.display = 'none';
                min.style.display = 'flex';
            }
        };

        document.body.appendChild(dock);
    }

    async function initGoogleOneTap() {
        try {
            if (window.location.protocol === 'file:') return;
            // Avoid GSI One-Tap origin mismatch errors on local HTTP dev hosts; explicit Google Sign-In buttons stay active on auth pages
            if (window.location.protocol !== 'https:') return;
            const path = window.location.pathname.toLowerCase();
            if (/login|register|-panel\.html/.test(path)) return;
            const me = window.rownaaSession || (window.RownaaAuth && await window.RownaaAuth.fetchSession?.());
            if (me && me.id && !me.isGuest) return;

            const res = await fetch('/api/auth/providers');
            if (!res.ok) return;
            const data = await res.json();
            if (!data.googleEnabled || !data.googleClientId || data.googleOAuthCodeEnabled) return;

            const startPrompt = () => {
                if (!window.google?.accounts?.id) return;
                window.google.accounts.id.initialize({
                    client_id: data.googleClientId,
                    auto_select: false,
                    cancel_on_tap_outside: true,
                    callback: async (response) => {
                        if (!response || !response.credential) return;
                        try {
                            const authRes = await fetch('/api/auth/google', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                credentials: 'include',
                                body: JSON.stringify({ credential: response.credential, role: 'customer' })
                            });
                            if (authRes.ok) {
                                window.location.reload();
                            }
                        } catch (_) {}
                    }
                });
                window.google.accounts.id.prompt();
            };

            if (window.google?.accounts?.id) {
                startPrompt();
            } else {
                const s = document.createElement('script');
                s.src = 'https://accounts.google.com/gsi/client';
                s.async = true;
                s.defer = true;
                s.onload = startPrompt;
                document.head.appendChild(s);
            }
        } catch (_) {}
    }

    if (typeof window !== 'undefined') {
        const boot = () => {
            injectRoleDock();
            initGoogleOneTap();
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', boot);
        } else {
            boot();
        }
    }
})();
