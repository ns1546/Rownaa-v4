// =========================================================
// ROWNAA NOTIFICATIONS CLIENT ENGINE
// Connects to /api/notifications with live SQLite persistence
// =========================================================

class NotificationsManager {
    constructor() {
        this.cache = [];
        this.unreadCount = 0;
    }

    _getHeaders(includeJson = false) {
        const headers = {};
        if (includeJson) headers['Content-Type'] = 'application/json';
        try {
            const token = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
            if (token) headers['Authorization'] = `Bearer ${token}`;
        } catch (_) {}
        return headers;
    }

    async fetchAll(userId, filters = {}) {
        if (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:') {
            return this.cache;
        }
        try {
            const params = new URLSearchParams();
            if (userId) params.set('userId', userId);
            if (filters && typeof filters === 'object') {
                if (filters.fromDate) params.set('fromDate', filters.fromDate);
                if (filters.toDate) params.set('toDate', filters.toDate);
                if (filters.type && filters.type !== 'all') params.set('type', filters.type);
                if (filters.status && filters.status !== 'all') params.set('status', filters.status);
                if (filters.search) params.set('search', filters.search);
                if (filters.limit) params.set('limit', String(filters.limit));
            }
            const qs = params.toString();
            const url = qs ? `/api/notifications?${qs}` : '/api/notifications';
            const res = await fetch(url, { credentials: 'include', headers: this._getHeaders(false) });
            if (res.ok) {
                const data = await res.json();
                const list = data.notifications || [];
                const hasFilter = Boolean(filters && (filters.fromDate || filters.toDate || (filters.type && filters.type !== 'all') || (filters.status && filters.status !== 'all') || filters.search));
                if (!hasFilter) {
                    this.cache = list;
                    this.unreadCount = Number(data.unreadCount || 0);
                }
                return list;
            }
        } catch (e) {
            console.warn('Notifications fetch error:', e);
        }
        return this.cache;
    }

    getAll(userId) {
        if (userId) {
            return this.cache.filter(n => n.userId === userId);
        }
        return this.cache;
    }

    getUnreadCount(userId) {
        return this.unreadCount;
    }

    async addNotification(userId, title, message, type = 'info') {
        try {
            const res = await fetch('/api/notifications', {
                method: 'POST',
                headers: this._getHeaders(true),
                credentials: 'include',
                body: JSON.stringify({ userId, title, message, type })
            });
            if (res.ok) {
                const data = await res.json();
                if (data.notification) {
                    this.cache.unshift(data.notification);
                    this.unreadCount++;
                }
                return data.notification;
            }
        } catch (e) {
            console.warn('Add notification failed:', e);
        }
        return null;
    }

    async markAsRead(userId, notifId) {
        const item = this.cache.find(n => n.id === notifId);
        const wasUnread = Boolean(item && !item.isRead);
        if (item) item.isRead = true;
        if (wasUnread && this.unreadCount > 0) this.unreadCount--;

        try {
            const res = await fetch(`/api/notifications/${encodeURIComponent(notifId)}/read`, {
                method: 'PATCH',
                headers: this._getHeaders(true),
                credentials: 'include',
                body: JSON.stringify({ userId })
            });
            if (!res.ok) {
                if (item && wasUnread) { item.isRead = false; this.unreadCount++; }
                return false;
            }
            return true;
        } catch (e) {
            if (item && wasUnread) { item.isRead = false; this.unreadCount++; }
            return false;
        }
    }

    async markAllAsRead(userId) {
        const prevReadStates = this.cache.map(n => Boolean(n.isRead));
        const prevUnread = this.unreadCount;
        this.cache.forEach(n => { n.isRead = true; });
        this.unreadCount = 0;

        try {
            const res = await fetch('/api/notifications/read-all', {
                method: 'PATCH',
                headers: this._getHeaders(true),
                credentials: 'include',
                body: JSON.stringify({ userId })
            });
            if (!res.ok) {
                this.cache.forEach((n, idx) => { n.isRead = prevReadStates[idx]; });
                this.unreadCount = prevUnread;
                return false;
            }
            return true;
        } catch (e) {
            this.cache.forEach((n, idx) => { n.isRead = prevReadStates[idx]; });
            this.unreadCount = prevUnread;
            return false;
        }
    }

    async deleteOne(userId, notifId) {
        const idx = this.cache.findIndex(n => n.id === notifId);
        const removed = idx >= 0 ? this.cache[idx] : null;
        if (idx >= 0) {
            this.cache.splice(idx, 1);
            if (removed && !removed.isRead && this.unreadCount > 0) this.unreadCount--;
        }
        try {
            const res = await fetch(`/api/notifications/${encodeURIComponent(notifId)}`, {
                method: 'DELETE',
                headers: this._getHeaders(false),
                credentials: 'include'
            });
            if (!res.ok) {
                if (removed) {
                    this.cache.splice(idx, 0, removed);
                    if (!removed.isRead) this.unreadCount++;
                }
                return false;
            }
            return true;
        } catch (e) {
            if (removed) {
                this.cache.splice(idx, 0, removed);
                if (!removed.isRead) this.unreadCount++;
            }
            return false;
        }
    }

    async clearAll(userId, filters = {}) {
        const hasFilter = Boolean(filters && (filters.fromDate || filters.toDate || (filters.type && filters.type !== 'all') || (filters.status && filters.status !== 'all') || filters.search));
        const prevCache = [...this.cache];
        const prevUnread = this.unreadCount;
        if (!hasFilter) {
            this.cache = [];
            this.unreadCount = 0;
        }

        try {
            const params = new URLSearchParams();
            if (userId) params.set('userId', userId);
            if (filters.fromDate) params.set('fromDate', filters.fromDate);
            if (filters.toDate) params.set('toDate', filters.toDate);
            if (filters.type && filters.type !== 'all') params.set('type', filters.type);
            if (filters.status && filters.status !== 'all') params.set('status', filters.status);
            if (filters.search) params.set('search', filters.search);
            const res = await fetch(`/api/notifications?${params.toString()}`, {
                method: 'DELETE',
                headers: this._getHeaders(false),
                credentials: 'include'
            });
            if (!res.ok) {
                this.cache = prevCache;
                this.unreadCount = prevUnread;
                return false;
            }
            const data = await res.json().catch(() => ({}));
            if (hasFilter) {
                await this.fetchAll(userId);
            }
            return data.deletedCount !== undefined ? data.deletedCount : true;
        } catch (e) {
            this.cache = prevCache;
            this.unreadCount = prevUnread;
            return false;
        }
    }
}

window.NotificationsManager = new NotificationsManager();

function escNotifHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[t] || t));
}

function ensureNotifBlinkStyles() {
    if (typeof document === 'undefined' || document.getElementById('rownaa-notif-blink-style')) return;
    const style = document.createElement('style');
    style.id = 'rownaa-notif-blink-style';
    style.textContent = `
        @keyframes rownaaNotifBlink {
            0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.75); opacity: 1; }
            50% { transform: scale(1.08); box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); opacity: 0.72; }
        }
        .rownaa-notif-blink {
            animation: rownaaNotifBlink 1.15s ease-in-out infinite !important;
        }
        @keyframes rownaaSectionBlink {
            0%, 100% { box-shadow: 0 0 0 0 rgba(204, 255, 0, 0), inset 0 0 0 0 rgba(204, 255, 0, 0); outline: 2px solid transparent; }
            25%, 75% { box-shadow: 0 0 0 6px rgba(204, 255, 0, 0.35), 0 0 28px rgba(204, 255, 0, 0.28); outline: 2px solid #ccff00; }
            50% { box-shadow: 0 0 0 2px rgba(204, 255, 0, 0.15); outline: 2px solid rgba(204, 255, 0, 0.45); }
        }
        .rownaa-section-blink {
            animation: rownaaSectionBlink 0.9s ease-in-out 3 !important;
            border-radius: 14px;
            scroll-margin-top: 88px;
        }
        #rownaa-dynamic-island {
            position: fixed;
            top: 14px;
            left: 50%;
            transform: translateX(-50%) translateY(-130%) scale(0.82);
            z-index: 99999;
            width: min(440px, calc(100vw - 24px));
            background: rgba(11, 13, 18, 0.94);
            backdrop-filter: blur(20px);
            -webkit-backdrop-filter: blur(20px);
            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 28px;
            padding: 12px 16px;
            box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(204, 255, 0, 0.12);
            color: #f8fafc;
            display: flex;
            align-items: center;
            gap: 12px;
            opacity: 0;
            pointer-events: none;
            transition: transform 0.48s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.28s ease, border-radius 0.35s ease;
        }
        #rownaa-dynamic-island.is-visible {
            transform: translateX(-50%) translateY(0) scale(1);
            opacity: 1;
            pointer-events: auto;
        }
        .rdi-icon-wrap {
            width: 38px;
            height: 38px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            font-size: 1.1rem;
        }
        .rdi-body { flex: 1; min-width: 0; }
        .rdi-top { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; }
        .rdi-pill {
            font-size: 0.64rem; font-weight: 800; text-transform: uppercase;
            letter-spacing: 0.05em; padding: 2px 7px; border-radius: 999px;
        }
        .rdi-time { font-size: 0.68rem; color: #94a3b8; }
        .rdi-title { font-weight: 700; font-size: 0.86rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .rdi-msg { font-size: 0.76rem; color: #cbd5e1; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.35; }
        .rdi-close {
            background: rgba(255,255,255,0.08); border: none; color: #cbd5e1;
            width: 28px; height: 28px; border-radius: 50%; cursor: pointer;
            display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
    `;
    document.head.appendChild(style);
}

const _islandQueue = [];
let _islandActive = false;
let _islandTimer = null;

function showDynamicIsland(notif) {
    if (typeof document === 'undefined' || !notif) return;
    ensureNotifBlinkStyles();
    _islandQueue.push(notif);
    if (!_islandActive) drainDynamicIsland();
}

function drainDynamicIsland() {
    if (_islandQueue.length === 0) {
        _islandActive = false;
        return;
    }
    _islandActive = true;
    const n = _islandQueue.shift();
    const cat = classifyRownaaNotif(n);

    let el = document.getElementById('rownaa-dynamic-island');
    if (!el) {
        el = document.createElement('div');
        el.id = 'rownaa-dynamic-island';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }

    el.innerHTML = `
      <div class="rdi-icon-wrap" style="background:${cat.bg};color:${cat.color};">
        <i class="ph-fill ${cat.icon}"></i>
      </div>
      <div class="rdi-body">
        <div class="rdi-top">
          <span class="rdi-pill" style="background:${cat.bg};color:${cat.color};">${escNotifHtml(cat.label)}</span>
          <span class="rdi-time">Just now</span>
        </div>
        <div class="rdi-title">${escNotifHtml(n.title || 'New Alert')}</div>
        <div class="rdi-msg">${escNotifHtml(n.message || '')}</div>
      </div>
      <button type="button" class="rdi-close" aria-label="Dismiss notification">&times;</button>
    `;

    const dismiss = () => {
        clearTimeout(_islandTimer);
        el.classList.remove('is-visible');
        setTimeout(drainDynamicIsland, 350);
    };

    const closeBtn = el.querySelector('.rdi-close');
    if (closeBtn) closeBtn.onclick = (e) => { e.stopPropagation(); dismiss(); };
    el.onclick = async () => {
        dismiss();
        if (window.NotificationsManager && n.id && !n.isRead) {
            window.NotificationsManager.markAsRead(n.userId || '', n.id);
        }
        if (typeof window.navigateToNotificationTarget === 'function') {
            window.navigateToNotificationTarget(n);
        } else {
            const dd = document.getElementById('notif-dropdown');
            if (dd) dd.classList.add('active');
        }
    };

    requestAnimationFrame(() => {
        requestAnimationFrame(() => el.classList.add('is-visible'));
    });

    clearTimeout(_islandTimer);
    _islandTimer = setTimeout(dismiss, 6500);
}

window.showRownaaDynamicIsland = showDynamicIsland;

function classifyRownaaNotif(n) {
    const raw = String(n?.type || '').toLowerCase();
    const hay = `${n?.title || ''} ${n?.message || ''} ${raw}`.toLowerCase();
    if (raw.includes('payment') || /bkash|nagad|rocket|sslcommerz|payment|trx|paid|payout/.test(hay)) {
        return { label: 'Payment', bg: 'rgba(34,197,94,0.16)', color: '#4ade80', icon: 'ph-currency-circle-dollar' };
    }
    if (raw.includes('booking') || /booking|trip|airport|hourly|intercity|ambulance|dispatch|ride/.test(hay)) {
        return { label: 'Booking', bg: 'rgba(56,189,248,0.16)', color: '#38bdf8', icon: 'ph-car-profile' };
    }
    if (raw.includes('driver') || raw.includes('owner') || raw.includes('reg') || /driver|owner|chauffeur|kyc|nid|license|registration|vehicle/.test(hay)) {
        return { label: 'Registration', bg: 'rgba(245,158,11,0.16)', color: '#fbbf24', icon: 'ph-identification-card' };
    }
    if (raw.includes('alert') || raw.includes('error') || raw.includes('warning') || /urgent|alert|sos|failed|tamper|security|wipe/.test(hay)) {
        return { label: 'Alert', bg: 'rgba(239,68,68,0.18)', color: '#f87171', icon: 'ph-warning-octagon' };
    }
    return { label: 'System', bg: 'rgba(167,139,250,0.16)', color: '#c4b5fd', icon: 'ph-bell' };
}

function formatNotifTimestamp(iso) {
    if (!iso) return 'Just now';
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return '';
    const diffMin = Math.floor((Date.now() - ms) / 60000);
    const rel = diffMin < 1 ? 'just now' : (diffMin < 60 ? `${diffMin}m ago` : (diffMin < 1440 ? `${Math.floor(diffMin / 60)}h ago` : `${Math.floor(diffMin / 1440)}d ago`));
    const exact = new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `${exact} · ${rel}`;
}

function blinkRownaaSection(targetEl) {
    if (!targetEl || typeof document === 'undefined') return;
    ensureNotifBlinkStyles();
    targetEl.classList.remove('rownaa-section-blink');
    void targetEl.offsetWidth;
    targetEl.classList.add('rownaa-section-blink');
    try {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (_) {}
    setTimeout(() => {
        targetEl.classList.remove('rownaa-section-blink');
    }, 2900);
}
window.blinkRownaaSection = blinkRownaaSection;

function resolveNotificationTarget(n) {
    const raw = String(n?.type || '').toLowerCase();
    const hay = `${n?.title || ''} ${n?.message || ''} ${raw}`.toLowerCase();
    const path = (typeof window !== 'undefined' && window.location) ? window.location.pathname.toLowerCase() : '';

    if (path.includes('owner-dashboard')) {
        if (/payout|settlement|earning|bkash|nagad|rocket|paid|payment/.test(hay)) return { tab: 'payouts', panelId: 'pnl-payouts' };
        if (/car|vehicle|fleet|garage|inventory/.test(hay)) return { tab: 'inventory', panelId: 'pnl-inventory' };
        if (/booking|trip|ride|dispatch/.test(hay)) return { tab: 'bookings', panelId: 'pnl-bookings' };
        return { tab: 'overview', panelId: 'pnl-overview' };
    }
    if (path.includes('customer-portal')) {
        if (/review|rating/.test(hay)) return { tab: 'reviews', panelId: 'pnl-reviews' };
        return { tab: 'trips', panelId: 'pnl-trips' };
    }
    if (path.includes('driver-portal')) {
        return { tab: 'trips', panelId: 'pnl-trips' };
    }

    // Default: Admin portal mapping
    if (/payment|bkash|nagad|rocket|sslcommerz|trx|payout|verify payment|invoice|refund/.test(hay) || raw.includes('payment')) {
        return { tab: 'pay', panelId: 'pnl-pay' };
    }
    if (/booking|trip|airport|hourly|intercity|ambulance|dispatch|ride|chauffeur/.test(hay) || raw.includes('booking')) {
        return { tab: 'books', panelId: 'pnl-books' };
    }
    if (/driver|owner|kyc|nid|license|registration|vehicle|onboarding|pending approval/.test(hay) || raw.includes('driver') || raw.includes('owner') || raw.includes('reg')) {
        return { tab: 'regs', panelId: 'pnl-regs' };
    }
    if (/locked|unblock|block|role|security|password|login|attempt|account/.test(hay)) {
        return { tab: 'roles', panelId: 'pnl-roles' };
    }
    if (/expense|maintenance|fuel/.test(hay)) {
        return { tab: 'exp', panelId: 'pnl-exp' };
    }
    if (/subscriber|newsletter|promo|offer/.test(hay)) {
        return { tab: 'subs', panelId: 'pnl-subs' };
    }
    return { tab: 'notif', panelId: 'pnl-notif' };
}
window.resolveNotificationTarget = resolveNotificationTarget;

window.navigateToNotificationTarget = function(n) {
    if (typeof document === 'undefined') return;
    const target = resolveNotificationTarget(n);
    const path = (window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : '';

    if (path.includes('admin-notify')) {
        window.location.href = `/admin-panel.html?tab=${encodeURIComponent(target.tab)}`;
        return;
    }

    const dd = document.getElementById('notif-dropdown');
    if (dd) dd.classList.remove('active');

    if (typeof window.switchTab === 'function') {
        try { window.switchTab(target.tab); } catch (_) {}
    } else {
        const navBtn = document.querySelector(`[data-tab="${target.tab}"], [onclick*="switchTab('${target.tab}')"]`);
        if (navBtn) navBtn.click();
    }

    setTimeout(() => {
        const panel = document.getElementById(target.panelId) ||
            document.querySelector(`.panel.active, section[data-tab="${target.tab}"]`);
        if (panel) {
            blinkRownaaSection(panel);
            const highlightCard = panel.querySelector('.table-wrapper, .card, .panel-card') || panel;
            if (highlightCard && highlightCard !== panel) {
                blinkRownaaSection(highlightCard);
            }
        }
    }, 120);
};

let _lastNotifTarget = null;
let _notifEventsWired = false;
let _notifSeenIds = new Set();
let _notifInitialDone = false;
let _notifPollTimer = null;
let _activeDropdownFilter = 'all';

// Helper to render notifications in the dropdown
window.renderNotifications = async function(userId, containerId, badgeId) {
    if (!window.NotificationsManager) return;
    ensureNotifBlinkStyles();
    _lastNotifTarget = { userId, containerId, badgeId };
    if (!_notifEventsWired && typeof window !== 'undefined') {
        _notifEventsWired = true;
        ['bookingCreated', 'bookingUpdated', 'driverRegistered', 'driverUpdated', 'ownerUpdated', 'payoutSettled', 'reviewUpdated', 'paymentSubmitted'].forEach((evt) => {
            window.addEventListener(evt, () => {
                if (_lastNotifTarget) {
                    window.renderNotifications(_lastNotifTarget.userId, _lastNotifTarget.containerId, _lastNotifTarget.badgeId);
                }
            });
        });
        window.addEventListener('rownaaNotification', (ev) => {
            if (ev?.detail) {
                if (ev.detail.id) _notifSeenIds.add(ev.detail.id);
                showDynamicIsland(ev.detail);
            }
            if (_lastNotifTarget) {
                window.renderNotifications(_lastNotifTarget.userId, _lastNotifTarget.containerId, _lastNotifTarget.badgeId);
            }
        });
        _notifPollTimer = setInterval(() => {
            if (_lastNotifTarget && document.visibilityState !== 'hidden') {
                window.renderNotifications(_lastNotifTarget.userId, _lastNotifTarget.containerId, _lastNotifTarget.badgeId);
            }
        }, 8000);
    }

    const container = document.getElementById(containerId);
    const badge = document.getElementById(badgeId);

    const notifs = await window.NotificationsManager.fetchAll(userId);
    const unreadCount = window.NotificationsManager.getUnreadCount(userId);

    if (_notifInitialDone) {
        const fresh = notifs.filter(n => n.id && !_notifSeenIds.has(n.id) && !n.isRead);
        fresh.slice(0, 2).forEach(item => showDynamicIsland(item));
    }
    notifs.forEach(n => { if (n.id) _notifSeenIds.add(n.id); });
    _notifInitialDone = true;

    if (badge) {
        const countNum = Number(unreadCount) || 0;
        badge.setAttribute('data-count', String(countNum));
        if (countNum > 0) {
            badge.textContent = countNum > 99 ? '99+' : String(countNum);
            badge.style.setProperty('display', 'inline-flex', 'important');
        } else {
            badge.textContent = '';
            badge.style.setProperty('display', 'none', 'important');
        }
        badge.classList.toggle('rownaa-notif-blink', countNum > 0);
        const bellBtn = badge.closest('button, .notif-btn, .icon-btn');
        if (bellBtn) bellBtn.classList.toggle('rownaa-notif-blink', countNum > 0);
    }

    if (!container) return;

    const activeNotifs = notifs.filter(n => !n.isRead);

    const filterTabs = [
        { id: 'all', label: `Unread (${activeNotifs.length})` },
        { id: 'payment', label: 'Pay' },
        { id: 'booking', label: 'Book' },
        { id: 'registration', label: 'Reg' },
        { id: 'alert', label: 'Alert' }
    ];

    const filteredNotifs = activeNotifs.filter(n => {
        if (_activeDropdownFilter === 'all' || _activeDropdownFilter === 'unread') return true;
        return classifyRownaaNotif(n).label.toLowerCase() === _activeDropdownFilter;
    });

    let html = `<div style="display:flex;gap:4px;flex-wrap:wrap;padding:8px 10px;border-bottom:1px solid var(--border-subtle);background:var(--bg-surface);">`;
    filterTabs.forEach(ft => {
        const active = _activeDropdownFilter === ft.id || (_activeDropdownFilter === 'unread' && ft.id === 'all');
        html += `<button type="button" class="rownaa-dd-filter" data-dd-filter="${ft.id}" style="border:1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'};background:${active ? 'rgba(204,255,0,0.14)' : 'transparent'};color:${active ? 'var(--accent)' : 'var(--text-secondary)'};font-size:0.7rem;font-weight:700;padding:3px 8px;border-radius:999px;cursor:pointer;">${escNotifHtml(ft.label)}</button>`;
    });
    html += `</div>`;

    if (filteredNotifs.length === 0) {
        html += '<div style="padding:22px 16px;text-align:center;color:var(--text-tertiary);font-size:0.84rem;">All caught up! Past notifications are stored in All History.</div>';
    } else {
        html += '<div style="max-height:360px;overflow-y:auto;">';
        filteredNotifs.slice(0, 50).forEach(n => {
            const cat = classifyRownaaNotif(n);
            const target = resolveNotificationTarget(n);
            const bgStyle = 'background:var(--bg-base); border-left: 3px solid var(--accent);';
            const timeStr = formatNotifTimestamp(n.createdAt);
            html += `
                <div class="rownaa-notif-item" data-notif-id="${escNotifHtml(n.id)}" style="padding:12px; border-bottom:1px solid var(--border-subtle); cursor:pointer; ${bgStyle}">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">
                        <span style="display:inline-flex;align-items:center;gap:4px;font-size:0.68rem;font-weight:800;text-transform:uppercase;padding:2px 7px;border-radius:5px;background:${cat.bg};color:${cat.color};">
                            <i class="ph-bold ${cat.icon}"></i> ${escNotifHtml(cat.label)}
                        </span>
                        <span style="font-size:0.68rem; color:var(--text-tertiary);">${escNotifHtml(timeStr)}</span>
                    </div>
                    <div style="font-weight:700; font-size:0.86rem; margin-bottom:3px;">${escNotifHtml(n.title)}</div>
                    <div style="font-size:0.79rem; color:var(--text-secondary); line-height:1.4;">${escNotifHtml(n.message)}</div>
                    <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;font-size:0.7rem;color:var(--accent);font-weight:700;">
                        <span>Click to jump &amp; highlight →</span>
                        <span style="color:var(--text-tertiary);text-transform:uppercase;">${escNotifHtml(target.tab)}</span>
                    </div>
                </div>
            `;
        });
        html += '</div>';
    }

    html += `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-top:1px solid var(--border-subtle);gap:8px;">
        <button type="button" class="rownaa-notif-mark-all" style="background:none;border:none;font-size:0.82rem;color:var(--accent);cursor:pointer;font-weight:700;padding:0;">Clear Popup</button>
        <button type="button" class="rownaa-notif-view-archive" style="background:rgba(255,255,255,0.06);border:1px solid var(--border-subtle);border-radius:8px;font-size:0.76rem;color:var(--text-primary);cursor:pointer;font-weight:700;padding:4px 10px;">All History &amp; Filters →</button>
    </div>`;
    container.innerHTML = html;

    container.querySelectorAll('.rownaa-dd-filter').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            _activeDropdownFilter = btn.dataset.ddFilter || 'all';
            window.renderNotifications(userId, containerId, badgeId);
        });
    });

    container.querySelectorAll('.rownaa-notif-item').forEach(el => {
        el.addEventListener('click', async () => {
            const nid = el.dataset.notifId;
            const notifObj = notifs.find(item => String(item.id) === String(nid)) || { id: nid };
            await window.NotificationsManager.markAsRead(userId, nid);
            await window.renderNotifications(userId, containerId, badgeId);
            window.navigateToNotificationTarget(notifObj);
        });
    });

    const markAllEl = container.querySelector('.rownaa-notif-mark-all');
    if (markAllEl) {
        markAllEl.addEventListener('click', async (e) => {
            e.stopPropagation();
            await window.NotificationsManager.markAllAsRead(userId);
            await window.renderNotifications(userId, containerId, badgeId);
        });
    }

    const archiveEl = container.querySelector('.rownaa-notif-view-archive');
    if (archiveEl) {
        archiveEl.addEventListener('click', (e) => {
            e.stopPropagation();
            const dd = document.getElementById('notif-dropdown');
            if (dd) dd.classList.remove('active');
            window.location.href = '/notifications.html';
        });
    }
};

window.markAsRead = function(userId, notifId) {
    if (window.NotificationsManager) return window.NotificationsManager.markAsRead(userId, notifId);
};

window.markAllAsRead = function(userId) {
    if (window.NotificationsManager) return window.NotificationsManager.markAllAsRead(userId);
};
