/**
 * Rownaa Admin — Customer Panel Promotional Posters CRUD Manager
 */
(function () {
  'use strict';

  const state = {
    posters: [],
    editingId: null,
    pendingDataUrl: ''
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

  async function renderAdminPostersManager() {
    const grid = document.getElementById('admin-customer-posters-grid');
    if (!grid) return;

    try {
      const res = await fetch('/api/settings/posters?includeInactive=1', {
        credentials: 'include',
        headers: authHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);

      state.posters = Array.isArray(data.posters) ? data.posters : [];
      if (!state.posters.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--text-tertiary);padding:24px;border:1px dashed var(--border-strong);border-radius:10px;">No customer posters yet. Click <b>+ Add Poster</b> to create a clickable shifting banner.</div>';
        return;
      }

      grid.innerHTML = state.posters.map(p => `
        <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;">
          <div style="position:relative;height:130px;background:#0b0c10;overflow:hidden;">
            <img src="${esc(p.imageUrl)}" alt="${esc(p.title)}" style="width:100%;height:100%;object-fit:cover;" />
            <span class="status-badge ${p.isActive !== false ? 'st-approved' : 'st-rejected'}" style="position:absolute;top:10px;right:10px;">
              ${p.isActive !== false ? 'Active' : 'Hidden'}
            </span>
            ${p.badge ? `<span style="position:absolute;top:10px;left:10px;background:var(--accent);color:#000;font-size:0.65rem;font-weight:800;padding:2px 8px;border-radius:999px;">${esc(p.badge)}</span>` : ''}
          </div>
          <div style="padding:14px;display:flex;flex-direction:column;gap:8px;flex:1;">
            <div style="font-weight:700;font-size:0.92rem;color:var(--text-primary);">${esc(p.title)}</div>
            ${p.subtitle ? `<div style="font-size:0.78rem;color:var(--text-secondary);">${esc(p.subtitle)}</div>` : ''}
            <div style="font-size:0.74rem;color:var(--text-tertiary);margin-top:auto;">
              Click Target: <b>${esc(p.actionType || 'service')}</b> → <code>${esc(p.actionValue || '')}</code> · Order #${Number(p.sortOrder || 0)}
            </div>
            <div style="display:flex;gap:8px;margin-top:6px;">
              <button type="button" class="btn btn-outline btn-sm" style="flex:1;" onclick="window.openPosterEditorModal('${esc(p.id)}')">
                <i class="ph ph-pencil-simple"></i> Edit / Change
              </button>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.togglePosterActiveStatus('${esc(p.id)}', ${p.isActive !== false ? 'false' : 'true'})">
                ${p.isActive !== false ? 'Hide' : 'Show'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" style="color:#f87171;border-color:rgba(248,113,113,0.3);" onclick="window.deleteAdminPoster('${esc(p.id)}')">
                <i class="ph ph-trash"></i>
              </button>
            </div>
          </div>
        </div>
      `).join('');
    } catch (err) {
      grid.innerHTML = `<div style="grid-column:1/-1;color:var(--danger);padding:16px;">Failed loading posters: ${esc(err.message)}</div>`;
    }
  }

  window.onPosterActionTypeChange = function () {
    const type = document.getElementById('pst-action-type')?.value || 'service';
    const svcGrp = document.getElementById('pst-val-service-wrap');
    const tabGrp = document.getElementById('pst-val-tab-wrap');
    const urlGrp = document.getElementById('pst-val-url-wrap');
    if (svcGrp) svcGrp.style.display = type === 'service' ? 'block' : 'none';
    if (tabGrp) tabGrp.style.display = type === 'tab' ? 'block' : 'none';
    if (urlGrp) urlGrp.style.display = type === 'url' ? 'block' : 'none';
  };

  window.handlePosterFileSelect = function (input) {
    const file = input?.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      alert('Poster image must be smaller than 6 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.pendingDataUrl = String(reader.result || '');
      const prev = document.getElementById('pst-preview-img');
      if (prev) {
        prev.src = state.pendingDataUrl;
        prev.style.display = 'block';
      }
    };
    reader.readAsDataURL(file);
  };

  window.openPosterEditorModal = function (posterId) {
    const modal = document.getElementById('modal-poster-editor');
    if (!modal) return;
    state.editingId = posterId || null;
    state.pendingDataUrl = '';

    const poster = posterId ? state.posters.find(p => p.id === posterId) : null;
    document.getElementById('pst-modal-title').textContent = poster ? 'Edit / Change Customer Poster' : 'Add New Customer Poster';
    document.getElementById('pst-title').value = poster?.title || '';
    document.getElementById('pst-subtitle').value = poster?.subtitle || '';
    document.getElementById('pst-badge').value = poster?.badge || 'PROMO';
    document.getElementById('pst-order').value = poster?.sortOrder !== undefined ? String(poster.sortOrder) : String(state.posters.length + 1);
    document.getElementById('pst-active').checked = poster ? (poster.isActive !== false) : true;
    document.getElementById('pst-image-url').value = poster?.imageUrl || '';
    document.getElementById('pst-file-input').value = '';

    const prev = document.getElementById('pst-preview-img');
    if (prev) {
      if (poster?.imageUrl) {
        prev.src = poster.imageUrl;
        prev.style.display = 'block';
      } else {
        prev.removeAttribute('src');
        prev.style.display = 'none';
      }
    }

    const actionType = poster?.actionType || 'service';
    document.getElementById('pst-action-type').value = actionType;
    if (actionType === 'service') {
      document.getElementById('pst-val-service').value = poster?.actionValue || 'intercity';
    } else if (actionType === 'tab') {
      document.getElementById('pst-val-tab').value = poster?.actionValue || 'fleet';
    } else {
      document.getElementById('pst-val-url').value = poster?.actionValue || '';
    }
    window.onPosterActionTypeChange();

    modal.style.display = 'flex';
  };

  window.closePosterEditorModal = function () {
    const modal = document.getElementById('modal-poster-editor');
    if (modal) modal.style.display = 'none';
  };

  window.saveAdminPoster = async function () {
    const title = document.getElementById('pst-title')?.value?.trim() || '';
    const subtitle = document.getElementById('pst-subtitle')?.value?.trim() || '';
    const badge = document.getElementById('pst-badge')?.value?.trim() || 'PROMO';
    const sortOrder = parseInt(document.getElementById('pst-order')?.value || '1', 10) || 0;
    const isActive = Boolean(document.getElementById('pst-active')?.checked);
    const imageUrl = document.getElementById('pst-image-url')?.value?.trim() || '';
    const actionType = document.getElementById('pst-action-type')?.value || 'service';
    const actionValue = actionType === 'service'
      ? (document.getElementById('pst-val-service')?.value || 'airport')
      : (actionType === 'tab'
        ? (document.getElementById('pst-val-tab')?.value || 'fleet')
        : (document.getElementById('pst-val-url')?.value?.trim() || ''));

    if (!title) { alert('Poster title is required.'); return; }
    if (!actionValue) { alert('Poster click target is required.'); return; }
    if (!state.pendingDataUrl && !imageUrl) {
      alert('Please upload a poster image or provide an image URL.');
      return;
    }

    const body = {
      title,
      subtitle,
      badge,
      actionType,
      actionValue,
      sortOrder,
      isActive
    };
    if (state.pendingDataUrl) {
      body.imageDataUrl = state.pendingDataUrl;
    } else if (imageUrl) {
      body.imageUrl = imageUrl;
    }

    try {
      const endpoint = state.editingId
        ? `/api/settings/posters/${encodeURIComponent(state.editingId)}`
        : '/api/settings/posters';
      const method = state.editingId ? 'PUT' : 'POST';
      const res = await fetch(endpoint, {
        method,
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Failed to save poster.');
        return;
      }
      window.closePosterEditorModal();
      await renderAdminPostersManager();
    } catch (_) {
      alert('Network error saving customer poster.');
    }
  };

  window.togglePosterActiveStatus = async function (id, nextActive) {
    try {
      const res = await fetch(`/api/settings/posters/${encodeURIComponent(id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ isActive: Boolean(nextActive) })
      });
      if (res.ok) await renderAdminPostersManager();
    } catch (_) {}
  };

  window.deleteAdminPoster = async function (id) {
    if (!confirm('Move this promotional poster to Trash? You can restore it anytime from Trash & Recovery.')) return;
    try {
      const res = await fetch(`/api/settings/posters/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Failed to delete poster.');
        return;
      }
      await renderAdminPostersManager();
      if (window.RownaaBulkDelete?.showUndoToast) {
        window.RownaaBulkDelete.showUndoToast([{ entityType: 'poster', id }], 'Moved poster to Trash.');
      }
      if (typeof window.refreshTrashBadge === 'function') window.refreshTrashBadge();
    } catch (_) {
      alert('Network error deleting poster.');
    }
  };

  window.renderAdminPostersManager = renderAdminPostersManager;
})();
