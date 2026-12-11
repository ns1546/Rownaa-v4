/**
 * Rownaa Admin — Unified Trash & Recovery Vault + Multi-Select Bulk Delete + Undo Toast
 */
(function () {
  'use strict';

  const TBODY_ENTITY_MAP = {
    'admin-live-bookings': 'booking',
    'admin-inventory-list': 'vehicle',
    'admin-registry-vehicles-list': 'vehicle',
    'admin-registry-drivers-list': 'driver',
    'admin-registry-orgs-list': 'organization',
    'admin-business-list': 'user',
    'admin-customer-list': 'user',
    'admin-all-users-list': 'user',
    'admin-cust-payments-list': 'payment',
    'admin-vouchers-list': 'voucher',
    'admin-experience-list': 'review',
    'admin-notif-archive-tbody': 'notification',
    'ca-table-body': 'analytics_session'
  };

  const ENTITY_LABELS = {
    all: 'All Items',
    booking: 'Bookings',
    vehicle: 'Vehicles',
    driver: 'Drivers',
    organization: 'Organizations',
    user: 'Users',
    payment: 'Payments',
    voucher: 'Vouchers',
    poster: 'Posters',
    review: 'Reviews',
    notification: 'Notifications',
    analytics_session: 'Analytics'
  };

  const state = {
    selected: new Map(), // key: "entityType::id" -> { entityType, id, label }
    trashItems: [],
    trashSelected: new Set(),
    trashCounts: {},
    trashTotal: 0,
    trashFilter: 'all',
    trashSearch: '',
    undoTimer: null,
    observerInstalled: false,
    decorateTimer: null
  };

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, t => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
  }

  function authHeaders() {
    return typeof window.getAdminAuthHeaders === 'function'
      ? window.getAdminAuthHeaders()
      : { 'Content-Type': 'application/json' };
  }

  function formatDateShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function itemKey(entityType, id) {
    return `${entityType}::${id}`;
  }

  function extractIdFromRow(tr, entityType) {
    if (!tr || tr.nodeType !== 1) return null;
    if (tr.dataset && tr.dataset.trashId) return tr.dataset.trashId;
    if (tr.getAttribute('data-id')) return tr.getAttribute('data-id');

    // Ignore empty-state / colspan placeholder rows
    const tds = tr.querySelectorAll('td');
    if (tds.length <= 1 && tr.querySelector('td[colspan]')) return null;

    const attrCandidates = [
      'data-booking-id', 'data-vehicle-id', 'data-driver-id', 'data-org-id',
      'data-user-id', 'data-payment-id', 'data-voucher-id', 'data-review-id',
      'data-session-id', 'data-notif-id', 'data-id', 'data-ca-session'
    ];
    for (const attr of attrCandidates) {
      const el = tr.querySelector(`[${attr}]`);
      if (el) {
        const val = el.getAttribute(attr);
        if (val && val.trim()) return val.trim();
      }
    }

    // Parse inline onclick / onchange IDs from buttons or links inside the row
    const actionEls = tr.querySelectorAll('[onclick], [onchange]');
    const idPrefixRe = /['"`]((?:bk|pay|drv|org|veh|car|usr|adm|cust|own|vch|rev|ntf|sess|pst|poster|admin|owner|driver)[-_A-Za-z0-9]{2,})['"`]/i;
    for (const el of actionEls) {
      const code = el.getAttribute('onclick') || el.getAttribute('onchange') || '';
      const m = code.match(idPrefixRe);
      if (m && m[1]) return m[1];
    }

    // Fallback: look for first <code> tag or first cell ID token (e.g. bk-1234, car-12, etc.)
    const codeEl = tr.querySelector('code');
    if (codeEl && codeEl.textContent.trim().length >= 3) {
      return codeEl.textContent.trim();
    }

    const firstText = (tds[0]?.textContent || '').trim();
    const tokenMatch = firstText.match(/\b((?:bk|pay|drv|org|veh|car|usr|vch|rev|ntf|sess|pst)[-_A-Za-z0-9]{2,})\b/i);
    if (tokenMatch && tokenMatch[1]) return tokenMatch[1];

    // Special case: analytics session IDs sometimes use uuid/session strings in row attributes
    if (entityType === 'analytics_session') {
      const btn = tr.querySelector('button[onclick]');
      if (btn) {
        const m2 = (btn.getAttribute('onclick') || '').match(/['"`]([A-Za-z0-9_-]{6,})['"`]/);
        if (m2 && m2[1]) return m2[1];
      }
    }
    return null;
  }

  function extractLabelFromRow(tr, id) {
    if (!tr) return id;
    const cells = Array.from(tr.querySelectorAll('td')).filter(td => !td.classList.contains('rownaa-bulk-td'));
    const txt = (cells[0]?.innerText || cells[1]?.innerText || '').replace(/\s+/g, ' ').trim();
    return txt ? txt.slice(0, 60) : id;
  }

  function ensureStyles() {
    if (document.getElementById('rownaa-trash-vault-styles')) return;
    const style = document.createElement('style');
    style.id = 'rownaa-trash-vault-styles';
    style.textContent = `
      .rownaa-bulk-th, .rownaa-bulk-td {
        width: 38px !important;
        min-width: 38px !important;
        text-align: center !important;
        padding-left: 10px !important;
        padding-right: 6px !important;
        vertical-align: middle !important;
      }
      .rownaa-bulk-cb {
        width: 16px;
        height: 16px;
        accent-color: #10b981;
        cursor: pointer;
        vertical-align: middle;
      }
      .rownaa-row-trash-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 7px;
        border: 1px solid rgba(239, 68, 68, 0.28);
        background: rgba(239, 68, 68, 0.08);
        color: #f87171;
        cursor: pointer;
        margin-left: 4px;
        vertical-align: middle;
        transition: all 0.15s ease;
      }
      .rownaa-row-trash-btn:hover {
        background: rgba(239, 68, 68, 0.2);
        border-color: rgba(239, 68, 68, 0.55);
      }
      #rownaa-bulk-bar {
        position: fixed;
        bottom: 22px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 9950;
        display: none;
        align-items: center;
        gap: 12px;
        padding: 10px 18px;
        border-radius: 999px;
        background: var(--bg-panel, #111319);
        color: var(--text-primary, #f8fafc);
        border: 1px solid var(--border-strong, rgba(255,255,255,0.18));
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
        font-size: 0.85rem;
        font-weight: 600;
        max-width: 94vw;
        flex-wrap: wrap;
      }
      #rownaa-undo-toast {
        position: fixed;
        bottom: 78px;
        right: 22px;
        z-index: 9960;
        display: none;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 12px;
        background: var(--bg-panel, #111319);
        color: var(--text-primary, #f8fafc);
        border: 1px solid rgba(16, 185, 129, 0.45);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.4);
        font-size: 0.84rem;
        max-width: 420px;
      }
      .rownaa-poster-cb-wrap {
        position: absolute;
        bottom: 10px;
        left: 10px;
        z-index: 4;
        background: rgba(15, 23, 42, 0.82);
        padding: 4px 8px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: #fff;
        font-size: 0.72rem;
        font-weight: 700;
        border: 1px solid rgba(255,255,255,0.2);
      }
      @media (max-width: 768px) {
        table.mobile-card-table tr.m-app-list-tr td.rownaa-bulk-td,
        table.mobile-card-table th.rownaa-bulk-th {
          display: none !important;
        }
        #rownaa-bulk-bar {
          bottom: 76px;
          border-radius: 14px;
        }
        #rownaa-undo-toast {
          bottom: 132px;
          right: 12px;
          left: 12px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function updateFloatingBulkBar() {
    ensureStyles();
    let bar = document.getElementById('rownaa-bulk-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'rownaa-bulk-bar';
      document.body.appendChild(bar);
    }
    const count = state.selected.size;
    if (count === 0) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';
    bar.innerHTML = `
      <span style="display:inline-flex;align-items:center;gap:6px;">
        <span style="background:#ef4444;color:#fff;border-radius:999px;padding:2px 9px;font-size:0.78rem;font-weight:800;">${count}</span>
        <span>selected</span>
      </span>
      <button type="button" class="btn btn-sm" style="background:#dc2626;color:#fff;border:none;border-radius:999px;padding:6px 14px;font-weight:700;cursor:pointer;" onclick="window.moveSelectedToTrash(this)">
        <i class="ph ph-trash"></i> Delete Selected to Trash
      </button>
      <button type="button" class="btn btn-outline btn-sm" style="border-radius:999px;padding:6px 12px;" onclick="window.RownaaBulkDelete.clear()">
        Clear
      </button>
    `;
  }

  function decorateTable(tbodyId, entityType) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    const table = tbody.closest('table');
    if (!table) return;

    const headRow = table.querySelector('thead tr');
    if (headRow && !headRow.querySelector('.rownaa-bulk-th')) {
      const th = document.createElement('th');
      th.className = 'rownaa-bulk-th';
      th.innerHTML = `<input type="checkbox" class="rownaa-bulk-cb" title="Select all visible rows" aria-label="Select all visible rows in table" />`;
      const masterCb = th.querySelector('input');
      masterCb.addEventListener('change', () => {
        const checked = masterCb.checked;
        tbody.querySelectorAll('input.rownaa-row-cb').forEach(cb => {
          cb.checked = checked;
          const et = cb.dataset.entityType;
          const id = cb.dataset.recordId;
          const lbl = cb.dataset.recordLabel || id;
          if (!et || !id) return;
          if (checked) state.selected.set(itemKey(et, id), { entityType: et, id, label: lbl });
          else state.selected.delete(itemKey(et, id));
        });
        updateFloatingBulkBar();
      });
      headRow.insertBefore(th, headRow.firstChild);
    }

    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.forEach(tr => {
      if (tr.querySelector('.rownaa-bulk-td')) return;
      const recId = extractIdFromRow(tr, entityType);
      const td = document.createElement('td');
      td.className = 'rownaa-bulk-td';
      if (!recId) {
        // Placeholder or empty row — keep column alignment clean if not colspan
        if (!tr.querySelector('td[colspan]')) tr.insertBefore(td, tr.firstChild);
        return;
      }

      tr.dataset.trashEntity = entityType;
      tr.dataset.trashId = recId;
      const label = extractLabelFromRow(tr, recId);
      const key = itemKey(entityType, recId);

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'rownaa-bulk-cb rownaa-row-cb';
      cb.dataset.entityType = entityType;
      cb.dataset.recordId = recId;
      cb.dataset.recordLabel = label;
      cb.checked = state.selected.has(key);
      cb.setAttribute('aria-label', `Select ${label}`);
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.set(key, { entityType, id: recId, label });
        else state.selected.delete(key);
        updateFloatingBulkBar();
      });
      td.appendChild(cb);
      tr.insertBefore(td, tr.firstChild);

      // Add a compact 1-click Trash icon in the last cell if no soft-delete trash button already exists
      const lastTd = tr.querySelector('td:last-child');
      if (lastTd && !lastTd.querySelector('.rownaa-row-trash-btn') && !lastTd.querySelector('[onclick*="moveSingleToTrash"]')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rownaa-row-trash-btn';
        btn.title = 'Move to Trash (Undoable)';
        btn.setAttribute('aria-label', `Move ${label} to Trash`);
        btn.innerHTML = '<i class="ph ph-trash"></i>';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.moveSingleToTrash(entityType, recId, label);
        });
        lastTd.appendChild(btn);
      }
    });
  }

  function decoratePostersGrid() {
    const grid = document.getElementById('admin-customer-posters-grid');
    if (!grid) return;
    Array.from(grid.children).forEach(card => {
      if (card.querySelector('.rownaa-poster-cb-wrap')) return;
      const editBtn = card.querySelector('[onclick*="openPosterEditorModal"]');
      if (!editBtn) return;
      const m = (editBtn.getAttribute('onclick') || '').match(/openPosterEditorModal\(['"]([^'"]+)['"]\)/);
      if (!m || !m[1]) return;
      const posterId = m[1];
      const imgWrap = card.querySelector('div[style*="position:relative"]');
      if (!imgWrap) return;

      const wrap = document.createElement('label');
      wrap.className = 'rownaa-poster-cb-wrap';
      wrap.addEventListener('click', e => e.stopPropagation());
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'rownaa-bulk-cb';
      const key = itemKey('poster', posterId);
      cb.checked = state.selected.has(key);
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.set(key, { entityType: 'poster', id: posterId, label: posterId });
        else state.selected.delete(key);
        updateFloatingBulkBar();
      });
      wrap.appendChild(cb);
      wrap.appendChild(document.createTextNode('Select'));
      imgWrap.appendChild(wrap);
    });
  }

  let decorating = false;

  function decorateAll() {
    if (decorating) return;
    decorating = true;
    try {
      ensureStyles();
      for (const [tbodyId, entityType] of Object.entries(TBODY_ENTITY_MAP)) {
        decorateTable(tbodyId, entityType);
      }
      decoratePostersGrid();
    } finally {
      decorating = false;
    }
  }

  function installObserver() {
    if (state.observerInstalled) return;
    state.observerInstalled = true;
    const root = document.querySelector('.main-content') || document.body;
    const obs = new MutationObserver((mutations) => {
      if (decorating) return;
      let touchesTable = false;
      for (const m of mutations) {
        const t = m.target;
        if (t && ((t.id && TBODY_ENTITY_MAP[t.id]) || t.id === 'admin-customer-posters-grid' || (t.closest && t.closest('tbody[id]')))) {
          touchesTable = true;
          break;
        }
      }
      if (touchesTable) {
        decorateAll();
      } else {
        if (state.decorateTimer) clearTimeout(state.decorateTimer);
        state.decorateTimer = setTimeout(decorateAll, 20);
      }
    });
    obs.observe(root, { childList: true, subtree: true });
    decorateAll();
  }

  function refreshAllAdminSections() {
    const fns = [
      'renderAdminDashboardKPIs', 'renderAdminBookings', 'renderInventory',
      'renderAdminBusiness', 'renderAdminFleetRegistry', 'renderAdminCustomers',
      'renderAllSystemUsers', 'renderAdminPayments', 'renderAdminVouchers',
      'renderAdminExperience', 'renderAdminCustomerAnalytics', 'renderAdminPostersManager',
      'renderAdminNotificationsArchive', 'refreshLiveDispatchMetrics'
    ];
    for (const fn of fns) {
      try {
        if (typeof window[fn] === 'function') window[fn]();
      } catch (_) {}
    }
    if (document.getElementById('pnl-trash')?.classList.contains('active')) {
      renderAdminTrashVault();
    }
    refreshTrashBadge();
  }

  function showUndoToast(movedItems, messageOverride = null) {
    ensureStyles();
    let toast = document.getElementById('rownaa-undo-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'rownaa-undo-toast';
      document.body.appendChild(toast);
    }
    if (state.undoTimer) clearTimeout(state.undoTimer);

    const count = Array.isArray(movedItems) ? movedItems.length : 1;
    const msg = messageOverride || `Moved ${count} item${count === 1 ? '' : 's'} to Trash.`;

    toast.innerHTML = '';
    const icon = document.createElement('i');
    icon.className = 'ph ph-trash';
    icon.style.color = '#10b981';
    icon.style.fontSize = '1.15rem';
    toast.appendChild(icon);

    const txt = document.createElement('span');
    txt.style.flex = '1';
    txt.textContent = msg;
    toast.appendChild(txt);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-sm';
    undoBtn.style.cssText = 'background:#10b981;color:#052e16;border:none;font-weight:800;border-radius:8px;padding:5px 12px;cursor:pointer;';
    undoBtn.textContent = 'Undo';
    undoBtn.addEventListener('click', async () => {
      toast.style.display = 'none';
      await restoreItemsApi(movedItems);
    });
    toast.appendChild(undoBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.style.cssText = 'background:transparent;border:none;color:var(--text-tertiary);cursor:pointer;font-size:1rem;';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', () => { toast.style.display = 'none'; });
    toast.appendChild(closeBtn);

    toast.style.display = 'flex';
    state.undoTimer = setTimeout(() => { toast.style.display = 'none'; }, 9000);
  }

  async function softDeleteItemsApi(items) {
    const res = await fetch('/api/trash/soft-delete', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ items: items.map(i => ({ entityType: i.entityType, id: i.id })) })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Failed moving items to Trash (HTTP ${res.status})`);
    }
    return data;
  }

  async function restoreItemsApi(items) {
    try {
      const res = await fetch('/api/trash/restore', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ items: items.map(i => ({ entityType: i.entityType, id: i.id })) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Failed restoring item(s) from Trash.');
        return false;
      }
      refreshAllAdminSections();
      return true;
    } catch (_) {
      alert('Network error restoring item(s) from Trash.');
      return false;
    }
  }

  async function purgeItemsApi(items) {
    const res = await fetch('/api/trash/purge', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ items: items.map(i => ({ entityType: i.entityType, id: i.id })) })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed permanently deleting item(s).');
    }
    return data;
  }

  window.moveSingleToTrash = async function (entityType, id, label = '') {
    try {
      const data = await softDeleteItemsApi([{ entityType, id }]);
      state.selected.delete(itemKey(entityType, id));
      updateFloatingBulkBar();
      refreshAllAdminSections();
      showUndoToast(data.items || [{ entityType, id }], `Moved "${label || id}" to Trash.`);
    } catch (err) {
      alert(err.message);
    }
  };

  window.moveSelectedToTrash = async function (btn) {
    const items = Array.from(state.selected.values());
    if (!items.length) return;
    if (!confirm(`Move ${items.length} selected item(s) to Trash? You can undo or restore them anytime from Trash & Recovery.`)) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Moving...'; }
    try {
      const data = await softDeleteItemsApi(items);
      state.selected.clear();
      updateFloatingBulkBar();
      refreshAllAdminSections();
      showUndoToast(data.items || items);
    } catch (err) {
      alert(err.message);
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ph ph-trash"></i> Delete Selected to Trash'; }
    }
  };

  async function refreshTrashBadge() {
    try {
      const res = await fetch('/api/trash?entityType=all', {
        credentials: 'include',
        headers: authHeaders()
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const count = Number(data.totalCount || 0);
      state.trashTotal = count;
      const badge = document.getElementById('admin-badge-trash');
      if (badge) {
        badge.textContent = String(count);
        badge.style.display = count > 0 ? 'inline-flex' : 'none';
      }
    } catch (_) {}
  }

  async function renderAdminTrashVault() {
    const container = document.getElementById('pnl-trash');
    if (!container) return;

    container.innerHTML = `<div class="card"><div class="card-body" style="text-align:center;padding:32px;color:var(--text-tertiary);">Loading Trash &amp; Recovery Vault...</div></div>`;

    try {
      const qs = new URLSearchParams({
        entityType: state.trashFilter || 'all',
        search: state.trashSearch || ''
      });
      const res = await fetch(`/api/trash?${qs.toString()}`, {
        credentials: 'include',
        headers: authHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);

      state.trashItems = Array.isArray(data.items) ? data.items : [];
      state.trashCounts = data.countsByType || {};
      state.trashTotal = Number(data.totalCount || 0);
      const badge = document.getElementById('admin-badge-trash');
      if (badge) {
        badge.textContent = String(state.trashTotal);
        badge.style.display = state.trashTotal > 0 ? 'inline-flex' : 'none';
      }

      const validKeys = new Set(state.trashItems.map(it => itemKey(it.entityType, it.id)));
      for (const k of Array.from(state.trashSelected)) {
        if (!validKeys.has(k)) state.trashSelected.delete(k);
      }

      const pillsHtml = Object.entries(ENTITY_LABELS).map(([key, label]) => {
        const cnt = key === 'all' ? state.trashTotal : Number(state.trashCounts[key] || 0);
        const active = state.trashFilter === key;
        return `
          <button type="button" class="btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}"
                  data-trash-filter="${esc(key)}"
                  onclick="window.setTrashFilter(this.dataset.trashFilter)">
            ${esc(label)} <span style="opacity:0.8;margin-left:4px;">(${cnt})</span>
          </button>
        `;
      }).join('');

      const rowsHtml = state.trashItems.length === 0
        ? `<tr><td colspan="6" style="text-align:center;padding:34px;color:var(--text-tertiary);">Trash is clean — no deleted items in this view.</td></tr>`
        : state.trashItems.map(it => {
          const key = itemKey(it.entityType, it.id);
          const checked = state.trashSelected.has(key);
          return `
            <tr>
              <td class="rownaa-bulk-td">
                <input type="checkbox" class="rownaa-bulk-cb" ${checked ? 'checked' : ''}
                       data-entity-type="${esc(it.entityType)}" data-record-id="${esc(it.id)}"
                       onchange="window.toggleTrashSelection(this.dataset.entityType, this.dataset.recordId, this.checked)" />
              </td>
              <td>
                <span class="status-badge st-pending" style="font-size:0.72rem;">${esc(it.entityLabel)}</span>
              </td>
              <td>
                <div style="font-weight:700;color:var(--text-primary);">${esc(it.title)}</div>
                <div style="font-size:0.74rem;color:var(--text-tertiary);"><code>${esc(it.id)}</code>${it.subtitle ? ' · ' + esc(it.subtitle) : ''}</div>
              </td>
              <td style="font-size:0.8rem;color:var(--text-secondary);">${esc(formatDateShort(it.deletedAt))}</td>
              <td style="font-size:0.8rem;color:var(--text-tertiary);">${esc(it.deletedBy || 'admin')}</td>
              <td style="white-space:nowrap;">
                <button type="button" class="btn btn-sm btn-primary"
                        data-entity-type="${esc(it.entityType)}" data-record-id="${esc(it.id)}"
                        onclick="window.restoreSingleFromTrash(this.dataset.entityType, this.dataset.recordId)">
                  <i class="ph ph-arrow-counter-clockwise"></i> Undo / Restore
                </button>
                <button type="button" class="btn btn-sm btn-outline"
                        style="color:#f87171;border-color:rgba(248,113,113,0.35);margin-left:6px;"
                        data-entity-type="${esc(it.entityType)}" data-record-id="${esc(it.id)}"
                        onclick="window.purgeSingleFromTrash(this.dataset.entityType, this.dataset.recordId)">
                  <i class="ph ph-x-circle"></i> Purge
                </button>
              </td>
            </tr>
          `;
        }).join('');

      container.innerHTML = `
        <div class="card">
          <div class="card-header" style="flex-wrap:wrap;gap:12px;">
            <div>
              <div class="card-title"><i class="ph ph-trash" style="margin-right:6px;"></i> Trash &amp; Recovery Vault</div>
              <div class="card-subtitle">Soft-deleted items stay recoverable until permanently purged. Restore any item with one click.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <input type="search" id="trash-vault-search" class="f-input" style="min-width:210px;"
                     placeholder="Search deleted items..." value="${esc(state.trashSearch)}"
                     oninput="window.onTrashSearchInput(this.value)" />
              <button type="button" class="btn btn-outline btn-sm" onclick="window.renderAdminTrashVault()">
                <i class="ph ph-arrows-clockwise"></i> Refresh
              </button>
              ${state.trashTotal > 0 ? `
                <button type="button" class="btn btn-sm" style="background:#dc2626;color:#fff;border:none;" onclick="window.emptyTrashVault()">
                  <i class="ph ph-fire"></i> Empty Trash (${state.trashTotal})
                </button>
              ` : ''}
            </div>
          </div>

          <div style="padding:14px 20px;border-bottom:1px solid var(--border-subtle);display:flex;flex-wrap:wrap;gap:8px;">
            ${pillsHtml}
          </div>

          ${state.trashSelected.size > 0 ? `
            <div style="padding:12px 20px;background:rgba(16,185,129,0.08);border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
              <span style="font-size:0.84rem;font-weight:700;color:var(--text-primary);">${state.trashSelected.size} trashed item(s) selected</span>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-primary btn-sm" onclick="window.restoreSelectedTrash()">
                  <i class="ph ph-arrow-counter-clockwise"></i> Restore Selected
                </button>
                <button type="button" class="btn btn-sm" style="background:#dc2626;color:#fff;border:none;" onclick="window.purgeSelectedTrash()">
                  <i class="ph ph-trash"></i> Purge Permanently
                </button>
              </div>
            </div>
          ` : ''}

          <div class="table-wrapper">
            <table class="table">
              <thead>
                <tr>
                  <th class="rownaa-bulk-th">
                    <input type="checkbox" class="rownaa-bulk-cb"
                           ${state.trashItems.length > 0 && state.trashSelected.size === state.trashItems.length ? 'checked' : ''}
                           onchange="window.toggleSelectAllTrash(this.checked)" />
                  </th>
                  <th>Module</th>
                  <th>Item / ID</th>
                  <th>Deleted At</th>
                  <th>Deleted By</th>
                  <th>Recovery Actions</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = `<div class="card"><div class="card-body" style="color:var(--danger);padding:24px;">Failed loading Trash Vault: ${esc(err.message)}</div></div>`;
    }
  }

  window.setTrashFilter = function (filter) {
    state.trashFilter = filter || 'all';
    renderAdminTrashVault();
  };

  let searchTimer = null;
  window.onTrashSearchInput = function (val) {
    state.trashSearch = val || '';
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(renderAdminTrashVault, 220);
  };

  window.toggleTrashSelection = function (entityType, id, checked) {
    const key = itemKey(entityType, id);
    if (checked) state.trashSelected.add(key);
    else state.trashSelected.delete(key);
    renderAdminTrashVault();
  };

  window.toggleSelectAllTrash = function (checked) {
    state.trashSelected.clear();
    if (checked) {
      for (const it of state.trashItems) state.trashSelected.add(itemKey(it.entityType, it.id));
    }
    renderAdminTrashVault();
  };

  window.restoreSingleFromTrash = async function (entityType, id) {
    await restoreItemsApi([{ entityType, id }]);
  };

  window.purgeSingleFromTrash = async function (entityType, id) {
    if (!confirm('Permanently erase this item from the database? This cannot be undone.')) return;
    try {
      await purgeItemsApi([{ entityType, id }]);
      refreshAllAdminSections();
    } catch (err) {
      alert(err.message);
    }
  };

  window.restoreSelectedTrash = async function () {
    const items = Array.from(state.trashSelected).map(k => {
      const [entityType, ...rest] = k.split('::');
      return { entityType, id: rest.join('::') };
    });
    if (!items.length) return;
    if (await restoreItemsApi(items)) {
      state.trashSelected.clear();
    }
  };

  window.purgeSelectedTrash = async function () {
    const items = Array.from(state.trashSelected).map(k => {
      const [entityType, ...rest] = k.split('::');
      return { entityType, id: rest.join('::') };
    });
    if (!items.length) return;
    if (!confirm(`Permanently destroy ${items.length} selected item(s)? This cannot be undone.`)) return;
    try {
      await purgeItemsApi(items);
      state.trashSelected.clear();
      refreshAllAdminSections();
    } catch (err) {
      alert(err.message);
    }
  };

  window.emptyTrashVault = async function () {
    const filter = state.trashFilter && state.trashFilter !== 'all' ? state.trashFilter : null;
    const label = filter ? (ENTITY_LABELS[filter] || filter) : 'ALL trashed items';
    if (!confirm(`Permanently purge ${label} in Trash? This cannot be undone.`)) return;
    try {
      const res = await fetch('/api/trash/empty', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify(filter ? { entityType: filter } : {})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Failed emptying Trash.');
        return;
      }
      state.trashSelected.clear();
      refreshAllAdminSections();
    } catch (_) {
      alert('Network error emptying Trash.');
    }
  };

  window.RownaaBulkDelete = {
    clear() {
      state.selected.clear();
      document.querySelectorAll('.rownaa-bulk-cb').forEach(cb => { cb.checked = false; });
      updateFloatingBulkBar();
    },
    decorateAll,
    refreshTrashBadge,
    showUndoToast
  };
  window.renderAdminTrashVault = renderAdminTrashVault;
  window.refreshTrashBadge = refreshTrashBadge;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      installObserver();
      refreshTrashBadge();
    });
  } else {
    installObserver();
    refreshTrashBadge();
  }
})();
