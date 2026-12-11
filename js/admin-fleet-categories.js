/**
 * Rownaa Admin — Unified Category Profiles, Vehicle Profile Modal & Quick Driver/Owner Creator
 */
(function () {
  'use strict';

  const state = {
    categories: [],
    partners: [],
    drivers: [],
    editingCategoryId: null,
    selectedCategoryFilterId: null,
    qpCurrentStep: 1,
    pendingCategoryImageDataUrl: '',
    qpDocs: {},
    qpCarFront: '',
    qpCarDocs: {},
    vehDocs: {},
    vehExtraPhotos: []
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

  async function fetchCategories(includeInactive = true) {
    const res = await fetch(`/api/inventory/categories${includeInactive ? '?includeInactive=1' : ''}`, {
      credentials: 'include',
      headers: authHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
    state.categories = Array.isArray(data.categories) ? data.categories : [];
    return state.categories;
  }

  async function fetchOwnersAndDrivers() {
    try {
      const [uRes, dRes] = await Promise.all([
        fetch('/api/users/all', { credentials: 'include', headers: authHeaders() }),
        fetch('/api/drivers', { credentials: 'include', headers: authHeaders() })
      ]);
      const uData = await uRes.json().catch(() => ({}));
      const dData = await dRes.json().catch(() => ({}));
      const usersList = Array.isArray(uData.users) ? uData.users : (Array.isArray(uData) ? uData : []);
      state.partners = usersList.filter(u => u.role === 'owner' || u.role === 'driver');
      state.drivers = Array.isArray(dData.drivers) ? dData.drivers : (Array.isArray(dData) ? dData : []);
    } catch (_) {}
  }

  async function renderAdminCategoryProfiles() {
    const host = document.getElementById('admin-category-profiles-section');
    if (!host) return;

    try {
      const cats = await fetchCategories(true);
      if (!cats.length) {
        host.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-tertiary);border:1px dashed var(--border-strong);border-radius:12px;margin-bottom:20px;">No vehicle categories configured yet. Click <b>+ Create Category Profile</b> to add one.</div>`;
        return;
      }

      const cards = cats.map(c => {
        const safeId = esc(c.id);
        const safeImg = esc(c.image || 'assets/real/toyota-premio.jpg');
        const rateTxt = `৳${Number(c.baseRate || 2000).toLocaleString()}`;
        const carBadge = `${Number(c.vehicleCount || 0)} active car${Number(c.vehicleCount || 0) === 1 ? '' : 's'}`;
        const isSelected = state.selectedCategoryFilterId === c.id;
        return `
          <div data-explorer-cat-id="${safeId}" onclick="if(!event.target.closest('button'))window.filterInventoryByCategory(this.dataset.explorerCatId)"
               style="background:var(--bg-elevated);border:${isSelected ? '2px solid var(--accent)' : '1px solid var(--border-subtle)'};border-radius:12px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;transition:transform 0.15s ease,border-color 0.15s ease;${isSelected ? 'box-shadow:0 8px 24px rgba(212,255,0,0.14);' : ''}">
            <div style="position:relative;height:110px;background:#111319;">
              <img src="${safeImg}" alt="${esc(c.name)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.src='https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=400&q=80'">
              <span class="status-badge ${c.isActive && c.showInPublic ? 'st-approved' : 'st-rejected'}" style="position:absolute;top:8px;right:8px;font-size:0.68rem;">
                ${c.isActive && c.showInPublic ? 'Public' : 'Hidden'}
              </span>
              <span style="position:absolute;top:8px;left:8px;background:rgba(15,23,42,0.84);color:#d4ff00;font-size:0.68rem;font-weight:800;padding:2px 8px;border-radius:999px;border:1px solid rgba(212,255,0,0.3);">
                ${c.domain === 'ambulance' ? 'Ambulance' : 'Car'} · ${carBadge}
              </span>
            </div>
            <div style="padding:12px;display:flex;flex-direction:column;gap:6px;flex:1;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                <div style="font-weight:800;font-size:0.9rem;color:var(--text-primary);">${esc(c.name)}</div>
                <div style="font-weight:800;font-size:0.86rem;color:var(--accent);white-space:nowrap;">${rateTxt}</div>
              </div>
              <div style="font-size:0.74rem;color:var(--text-tertiary);">
                ${Number(c.seats || 4)} Seats · ${Number(c.bags ?? 2)} Bags · ${c.hasAc ? 'AC' : 'Non-AC'} · ৳${Number(c.perKmRate || 40)}/km
              </div>
              <div style="display:flex;gap:6px;margin-top:auto;padding-top:8px;">
                <button type="button" class="btn btn-primary btn-sm" style="flex:1;font-size:0.75rem;"
                        data-cat-id="${safeId}" onclick="window.openVehicleProfileModal(null, this.dataset.catId)">
                  <i class="ph ph-plus"></i> Add Car
                </button>
                <button type="button" class="btn btn-outline btn-sm" style="font-size:0.75rem;"
                        data-cat-id="${safeId}" onclick="window.openCategoryProfileModal(this.dataset.catId)">
                  <i class="ph ph-pencil-simple"></i> Edit
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      const activeCat = state.selectedCategoryFilterId
        ? cats.find(c => c.id === state.selectedCategoryFilterId)
        : null;
      const commandBar = activeCat ? `
        <div id="admin-category-command-bar" style="margin:0 16px 14px;padding:10px 14px;border-radius:10px;border:1px solid rgba(212,255,0,0.35);background:rgba(212,255,0,0.08);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div style="font-size:0.82rem;font-weight:700;color:var(--text-primary);">
            Showing Category: <span style="color:var(--accent);">${esc(activeCat.name)}</span> · Rate ৳${Number(activeCat.baseRate || 2000).toLocaleString()} · ${Number(activeCat.vehicleCount || 0)} car(s)
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" data-cat-id="${esc(activeCat.id)}" onclick="window.openVehicleProfileModal(null, this.dataset.catId)"><i class="ph ph-plus"></i> Add Car Here</button>
            <button type="button" class="btn btn-outline btn-sm" data-cat-id="${esc(activeCat.id)}" onclick="window.openCategoryProfileModal(this.dataset.catId)"><i class="ph ph-pencil-simple"></i> Edit Category</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.filterInventoryByCategory(null)">Show All Categories</button>
          </div>
        </div>
      ` : '';

      host.innerHTML = `
        <div class="card" style="margin-bottom:20px;">
          <div class="card-header" style="flex-wrap:wrap;gap:10px;">
            <div>
              <div class="card-title"><i class="ph ph-squares-four" style="margin-right:6px;"></i> Vehicle Category Profiles (${cats.length})</div>
              <div class="card-subtitle">Click any category card to filter fleet cars below, or click + Add Car / Edit.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" onclick="window.openQuickPartnerModal('owner_driver')">
                <i class="ph ph-user-plus"></i> + Driver / Owner
              </button>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.openCategoryProfileModal()">
                <i class="ph ph-plus"></i> + Category Profile
              </button>
            </div>
          </div>
          <div style="padding:16px;display:grid;grid-template-columns:repeat(auto-fill, minmax(230px, 1fr));gap:14px;">
            ${cards}
          </div>
          ${commandBar}
        </div>
      `;
    } catch (err) {
      host.innerHTML = `<div style="padding:14px;color:var(--danger);margin-bottom:16px;">Could not load category profiles: ${esc(err.message)}</div>`;
    }
  }

  window.openCategoryProfileModal = async function (catId = null) {
    if (!state.categories.length) {
      try { await fetchCategories(true); } catch (_) {}
    }
    const modal = document.getElementById('categoryProfileModal');
    if (!modal) return;

    state.editingCategoryId = catId || null;
    state.pendingCategoryImageDataUrl = '';

    const cat = catId ? state.categories.find(c => c.id === catId) : null;
    document.getElementById('cat-prof-modal-title').textContent = cat ? `Edit Category: ${cat.name}` : 'Create Vehicle Category Profile';
    document.getElementById('cat-prof-id').value = cat ? cat.id : '';
    document.getElementById('cat-prof-id').disabled = Boolean(cat);
    document.getElementById('cat-prof-name').value = cat ? cat.name : '';
    document.getElementById('cat-prof-domain').value = cat ? (cat.domain || 'car') : 'car';
    document.getElementById('cat-prof-rate').value = cat ? Number(cat.baseRate || 2000) : 2500;
    document.getElementById('cat-prof-perkm').value = cat ? Number(cat.perKmRate || 40) : 40;
    document.getElementById('cat-prof-seats').value = cat ? Number(cat.seats || 4) : 4;
    document.getElementById('cat-prof-bags').value = cat ? Number(cat.bags ?? 2) : 2;
    document.getElementById('cat-prof-desc').value = cat ? (cat.description || '') : '';
    document.getElementById('cat-prof-image').value = cat ? (cat.image || '') : '';
    document.getElementById('cat-prof-preview').src = cat?.image || 'assets/real/toyota-premio.jpg';
    document.getElementById('cat-prof-public').checked = cat ? (cat.showInPublic !== false) : true;
    document.getElementById('cat-prof-active').checked = cat ? (cat.isActive !== false) : true;
    modal.style.display = 'flex';
  };

  window.closeCategoryProfileModal = function () {
    const modal = document.getElementById('categoryProfileModal');
    if (modal) modal.style.display = 'none';
  };

  window.handleCategoryPhotoUpload = function (input) {
    const file = input?.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('Category photo must be under 5 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.pendingCategoryImageDataUrl = String(reader.result || '');
      const prev = document.getElementById('cat-prof-preview');
      if (prev) prev.src = state.pendingCategoryImageDataUrl;
    };
    reader.readAsDataURL(file);
  };

  window.saveCategoryProfile = async function (btn) {
    const name = (document.getElementById('cat-prof-name')?.value || '').trim();
    const idVal = (document.getElementById('cat-prof-id')?.value || '').trim();
    if (!name) return alert('Category name is required.');

    const payload = {
      name,
      domain: document.getElementById('cat-prof-domain')?.value || 'car',
      baseRate: Number(document.getElementById('cat-prof-rate')?.value || 2000),
      perKmRate: Number(document.getElementById('cat-prof-perkm')?.value || 40),
      seats: parseInt(document.getElementById('cat-prof-seats')?.value || '4', 10) || 4,
      bags: parseInt(document.getElementById('cat-prof-bags')?.value || '2', 10) || 2,
      description: (document.getElementById('cat-prof-desc')?.value || '').trim(),
      image: state.pendingCategoryImageDataUrl || (document.getElementById('cat-prof-image')?.value || '').trim() || undefined,
      showInPublic: Boolean(document.getElementById('cat-prof-public')?.checked),
      isActive: Boolean(document.getElementById('cat-prof-active')?.checked),
      syncPricing: true
    };
    if (!state.editingCategoryId && idVal) payload.id = idVal;

    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    try {
      const endpoint = state.editingCategoryId
        ? `/api/inventory/categories/${encodeURIComponent(state.editingCategoryId)}`
        : '/api/inventory/categories';
      const res = await fetch(endpoint, {
        method: state.editingCategoryId ? 'PUT' : 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return alert(data.error || 'Failed to save category profile.');
      window.closeCategoryProfileModal();
      await renderAdminCategoryProfiles();
      if (typeof window.renderPricingAdmin === 'function') window.renderPricingAdmin();
      if (typeof window.renderInventory === 'function') window.renderInventory();
    } catch (_) {
      alert('Network error saving category profile.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Category Profile'; }
    }
  };

  window.onQuickPartnerCatChange = function (catId) {
    const cat = state.categories.find(c => c.id === catId || c.name === catId);
    if (!cat) return;
    const seatsEl = document.getElementById('qp-car-seats');
    const rateEl = document.getElementById('qp-car-rate');
    if (seatsEl) seatsEl.value = Number(cat.seats || 4);
    if (rateEl) rateEl.value = Number(cat.baseRate || 2000);
  };

  window.openQuickPartnerModal = async function (defaultMode = 'owner_driver') {
    const modal = document.getElementById('quickPartnerModal');
    if (!modal) return;
    if (!state.categories.length) {
      try { await fetchCategories(true); } catch (_) {}
    }
    state.qpDocs = {};
    state.qpCarFront = '';
    state.qpCarDocs = {};
    const defaultCase = defaultMode === 'owner' ? 'case_3' : (defaultMode === 'driver' ? 'case_2' : 'case_1');
    const caseSel = document.getElementById('qp-case');
    if (caseSel) caseSel.value = defaultCase;
    document.getElementById('qp-mode').value = defaultMode;
    if (document.getElementById('qp-domain')) document.getElementById('qp-domain').value = 'car';
    document.getElementById('qp-flash-mode').value = 'flash';
    document.getElementById('qp-name').value = '';
    document.getElementById('qp-phone').value = '';
    document.getElementById('qp-email').value = '';
    if (document.getElementById('qp-emergency-name')) document.getElementById('qp-emergency-name').value = '';
    document.getElementById('qp-emergency-phone').value = '';
    document.getElementById('qp-license').value = '';
    document.getElementById('qp-license-expiry').value = '';
    document.getElementById('qp-nid').value = '';
    if (document.getElementById('qp-tin')) document.getElementById('qp-tin').value = '';
    if (document.getElementById('qp-perm-addr')) document.getElementById('qp-perm-addr').value = '';
    if (document.getElementById('qp-pres-addr')) document.getElementById('qp-pres-addr').value = '';
    document.getElementById('qp-org').value = '';
    if (document.getElementById('qp-trade-license')) document.getElementById('qp-trade-license').value = '';
    if (document.getElementById('qp-trade-expiry')) document.getElementById('qp-trade-expiry').value = '';
    if (document.getElementById('qp-office-addr')) document.getElementById('qp-office-addr').value = '';
    if (document.getElementById('qp-owner-name')) document.getElementById('qp-owner-name').value = '';
    if (document.getElementById('qp-owner-phone')) document.getElementById('qp-owner-phone').value = '';
    if (document.getElementById('qp-owner-nid')) document.getElementById('qp-owner-nid').value = '';
    document.getElementById('qp-zone').value = 'Dhaka';
    document.getElementById('qp-password').value = '';
    document.getElementById('qp-payout-method').value = '';
    document.getElementById('qp-payout-account').value = '';
    document.querySelectorAll('[id^="qpdoc-lbl-"]').forEach(el => { el.textContent = ''; });

    const addCarCb = document.getElementById('qp-add-car-toggle');
    const carSec = document.getElementById('qp-car-section');
    if (addCarCb && carSec) {
      addCarCb.checked = defaultMode !== 'driver';
      carSec.style.display = addCarCb.checked ? 'flex' : 'none';
    }
    const catSel = document.getElementById('qp-car-category');
    if (catSel && state.categories.length) {
      catSel.innerHTML = state.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (৳${Number(c.baseRate || 2000).toLocaleString()} · ${Number(c.seats || 4)} Seats)</option>`).join('');
      window.onQuickPartnerCatChange(catSel.value);
    }
    document.getElementById('qp-car-name').value = '';
    document.getElementById('qp-car-reg').value = '';
    document.getElementById('qp-car-year').value = '';
    document.getElementById('qp-car-color').value = '';
    window.onQuickPartnerCaseChange(defaultCase);
    window.setQuickPartnerStep(1);

    modal.style.display = 'flex';
  };

  window.onQuickPartnerCaseChange = function (regCase) {
    const c2Box = document.getElementById('qp-case2-owner-box');
    const c3Box = document.getElementById('qp-case3-org-box');
    const ownDocs = document.getElementById('qp-owner-docs-box');
    const modeInput = document.getElementById('qp-mode');
    if (c2Box) c2Box.style.display = regCase === 'case_2' ? 'block' : 'none';
    if (c3Box) c3Box.style.display = regCase === 'case_3' ? 'block' : 'none';
    if (ownDocs) ownDocs.style.display = (regCase === 'case_2' || regCase === 'case_3') ? 'block' : 'none';
    if (modeInput) modeInput.value = regCase === 'case_1' ? 'owner_driver' : (regCase === 'case_3' ? 'owner' : 'driver');
  };

  window.handleAdminDocUpload = function (input, scope, key, labelId) {
    const file = input?.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      alert('Document file must be under 6 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (scope === 'qp') state.qpDocs[key] = dataUrl;
      else if (scope === 'qpCar') state.qpCarFront = dataUrl;
      else if (scope === 'qpCarDoc') state.qpCarDocs[key] = { photo: dataUrl, status: 'verified', renewedAt: new Date().toISOString() };
      else if (scope === 'veh') state.vehDocs[key] = { ...(state.vehDocs[key] || {}), photo: dataUrl, status: 'verified', renewedAt: new Date().toISOString() };
      const lbl = labelId ? document.getElementById(labelId) : null;
      if (lbl) lbl.textContent = '✓ Uploaded';
    };
    reader.readAsDataURL(file);
  };

  window.handleAdminExtraPhotosUpload = function (input, scope, labelId) {
    const files = Array.from(input?.files || []).slice(0, 4);
    if (!files.length) return;
    Promise.all(files.map(f => new Promise((resolve) => {
      if (f.size > 5 * 1024 * 1024) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => resolve(null);
      r.readAsDataURL(f);
    }))).then(urls => {
      const valid = urls.filter(Boolean);
      if (scope === 'veh') state.vehExtraPhotos = valid;
      const lbl = labelId ? document.getElementById(labelId) : null;
      if (lbl && valid.length) lbl.textContent = `✓ ${valid.length} photo(s)`;
    });
  };

  window.setQuickPartnerStep = function (step = 1) {
    const n = Math.max(1, Math.min(4, parseInt(step, 10) || 1));
    state.qpCurrentStep = n;
    [1, 2, 3, 4].forEach(idx => {
      const pane = document.getElementById(`qp-step-${idx}`);
      if (pane) pane.style.display = idx === n ? 'flex' : 'none';
      const pill = document.querySelector(`.qp-step-pill[data-qp-step="${idx}"]`);
      if (pill) {
        pill.classList.toggle('btn-outline', idx !== n);
        pill.classList.toggle('active', idx === n);
      }
    });
    const prevBtn = document.getElementById('qp-btn-prev');
    const nextBtn = document.getElementById('qp-btn-next');
    const saveBtn = document.getElementById('qp-btn-save');
    if (prevBtn) prevBtn.style.display = n > 1 ? 'inline-flex' : 'none';
    if (nextBtn) nextBtn.style.display = n < 4 ? 'inline-flex' : 'none';
    if (saveBtn) saveBtn.style.display = n === 4 ? 'inline-flex' : 'none';
  };

  window.stepQuickPartner = function (delta) {
    window.setQuickPartnerStep((state.qpCurrentStep || 1) + delta);
  };

  window.filterInventoryByCategory = function (catId) {
    if (!catId || state.selectedCategoryFilterId === catId) {
      state.selectedCategoryFilterId = null;
      const searchEl = document.getElementById('inv-search');
      if (searchEl) searchEl.value = '';
    } else {
      state.selectedCategoryFilterId = catId;
      const cat = state.categories.find(c => c.id === catId);
      const searchEl = document.getElementById('inv-search');
      if (searchEl && cat) searchEl.value = cat.name;
    }
    renderAdminCategoryProfiles();
    if (typeof window.renderInventory === 'function') window.renderInventory();
  };

  window.adminVerifyFlashEntity = async function (target = {}, btn = null) {
    const labelOrig = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Unlocking...'; }
    try {
      const res = await fetch('/api/inventory/admin/verify-flash', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ ...target, kycCompleted: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return alert(data.error || 'Failed to verify KYC.');
      await renderAdminCategoryProfiles();
      if (typeof window.renderInventory === 'function') window.renderInventory();
      if (typeof window.renderAllSystemUsers === 'function') window.renderAllSystemUsers();
    } catch (_) {
      alert('Network error verifying Flash profile.');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = labelOrig; }
    }
  };

  window.closeQuickPartnerModal = function () {
    const modal = document.getElementById('quickPartnerModal');
    if (modal) modal.style.display = 'none';
  };

  window.saveQuickPartnerProfile = async function (btn) {
    const name = (document.getElementById('qp-name')?.value || '').trim();
    const phone = (document.getElementById('qp-phone')?.value || '').trim();
    if (!name || phone.replace(/\D/g, '').length < 6) {
      return alert('Full name and a valid phone number are required.');
    }

    const regCase = document.getElementById('qp-case')?.value || 'case_1';
    const isFlash = (document.getElementById('qp-flash-mode')?.value || 'flash') === 'flash';
    const addCar = Boolean(document.getElementById('qp-add-car-toggle')?.checked);
    let vehicle = null;
    if (addCar) {
      const carName = (document.getElementById('qp-car-name')?.value || '').trim();
      const carCatId = (document.getElementById('qp-car-category')?.value || '').trim();
      if (!carName) return alert('Enter Car Make & Model or uncheck "+ Create Car Profile".');
      vehicle = {
        name: carName,
        categoryId: carCatId || undefined,
        registration: (document.getElementById('qp-car-reg')?.value || '').trim() || undefined,
        seats: parseInt(document.getElementById('qp-car-seats')?.value || '4', 10) || 4,
        baseRate: Number(document.getElementById('qp-car-rate')?.value || 2000),
        year: (document.getElementById('qp-car-year')?.value || '').trim() || undefined,
        color: (document.getElementById('qp-car-color')?.value || '').trim() || undefined,
        image: state.qpCarFront || undefined,
        photos: state.qpCarFront ? [state.qpCarFront] : undefined,
        documents: Object.keys(state.qpCarDocs || {}).length ? state.qpCarDocs : undefined
      };
    }

    const ownerName = (document.getElementById('qp-owner-name')?.value || '').trim();
    const ownerPhone = (document.getElementById('qp-owner-phone')?.value || '').trim();
    const ownerObj = (regCase === 'case_2' && ownerName && ownerPhone)
      ? { name: ownerName, phone: ownerPhone, nidNumber: (document.getElementById('qp-owner-nid')?.value || '').trim() || undefined }
      : undefined;

    const payload = {
      mode: document.getElementById('qp-mode')?.value || 'owner_driver',
      registrationCase: regCase,
      serviceDomain: document.getElementById('qp-domain')?.value || 'car',
      isFlashProfile: isFlash,
      name,
      phone,
      email: (document.getElementById('qp-email')?.value || '').trim() || undefined,
      emergencyName: (document.getElementById('qp-emergency-name')?.value || '').trim() || undefined,
      emergencyPhone: (document.getElementById('qp-emergency-phone')?.value || '').trim() || undefined,
      permanentAddress: (document.getElementById('qp-perm-addr')?.value || '').trim() || undefined,
      presentAddress: (document.getElementById('qp-pres-addr')?.value || '').trim() || undefined,
      licenseNumber: (document.getElementById('qp-license')?.value || '').trim() || undefined,
      licenseType: document.getElementById('qp-license-type')?.value || undefined,
      licenseExpiry: (document.getElementById('qp-license-expiry')?.value || '').trim() || undefined,
      experienceYears: document.getElementById('qp-exp-years')?.value || undefined,
      nidNumber: (document.getElementById('qp-nid')?.value || '').trim() || undefined,
      tinNumber: (document.getElementById('qp-tin')?.value || '').trim() || undefined,
      organizationName: (document.getElementById('qp-org')?.value || '').trim() || undefined,
      tradeLicenseNumber: (document.getElementById('qp-trade-license')?.value || '').trim() || undefined,
      tradeLicenseExpiry: (document.getElementById('qp-trade-expiry')?.value || '').trim() || undefined,
      officeAddress: (document.getElementById('qp-office-addr')?.value || '').trim() || undefined,
      zones: (document.getElementById('qp-zone')?.value || 'Dhaka').trim(),
      password: (document.getElementById('qp-password')?.value || '').trim() || undefined,
      payoutMethod: (document.getElementById('qp-payout-method')?.value || '').trim() || undefined,
      payoutAccount: (document.getElementById('qp-payout-account')?.value || '').trim() || undefined,
      owner: ownerObj,
      documents: Object.keys(state.qpDocs || {}).length ? state.qpDocs : undefined,
      status: 'approved',
      vehicle
    };

    if (btn) { btn.disabled = true; btn.textContent = 'Creating...'; }
    try {
      const res = await fetch('/api/inventory/admin/partner-profile', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return alert(data.error || 'Failed to create partner profile.');
      window.closeQuickPartnerModal();
      await fetchOwnersAndDrivers();
      if (document.getElementById('veh-prof-owner')) {
        populateOwnerDriverSelects(data.user?.id || '', data.driver?.id || '');
      }
      await renderAdminCategoryProfiles();
      if (typeof window.renderInventory === 'function') window.renderInventory();
      if (typeof window.renderAdminBusiness === 'function') window.renderAdminBusiness();
      if (typeof window.renderAllSystemUsers === 'function') window.renderAllSystemUsers();
      alert(`${isFlash ? '⚡ Flash Profile' : '✓ Verified Profile'} created for ${data.user.name}${data.vehicle ? ' with car "' + data.vehicle.name + '" in ' + data.vehicle.category : ''}.${isFlash ? '\n\nNote: Driver must complete KYC & vehicle documents before receiving customer rides.' : ''}`);
    } catch (_) {
      alert('Network error creating partner profile.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Create Profile & Car'; }
    }
  };

  function populateOwnerDriverSelects(selectedOwnerId = '', selectedDriverId = '') {
    const ownerSel = document.getElementById('veh-prof-owner');
    const driverSel = document.getElementById('veh-prof-driver');
    if (ownerSel) {
      ownerSel.innerHTML = `<option value="">Platform Fleet (No specific owner)</option>` +
        state.partners.map(u => `<option value="${esc(u.id)}" ${u.id === selectedOwnerId ? 'selected' : ''}>${esc(u.name)} (${esc(u.phone || u.role)})</option>`).join('');
    }
    if (driverSel) {
      driverSel.innerHTML = `<option value="">Unassigned (Assign later)</option>` +
        state.drivers.map(d => `<option value="${esc(d.id)}" ${d.id === selectedDriverId ? 'selected' : ''}>${esc(d.name)} (${esc(d.phone || 'N/A')})</option>`).join('');
    }
  }

  function populateCategorySelect(selectedCatOrId = '') {
    const sel = document.getElementById('veh-prof-category');
    if (!sel) return;
    if (!state.categories.length) return;
    const rawLower = String(selectedCatOrId || '').trim().toLowerCase();
    sel.innerHTML = state.categories.map(c => {
      const matched = rawLower && (c.id.toLowerCase() === rawLower || c.name.toLowerCase() === rawLower);
      return `<option value="${esc(c.id)}" ${matched ? 'selected' : ''}>${esc(c.name)} (৳${Number(c.baseRate || 2000).toLocaleString()} · ${Number(c.seats || 4)} Seats)</option>`;
    }).join('');
    if (!sel.value && state.categories[0]) sel.value = state.categories[0].id;
  }

  window.onVehicleCategoryChanged = function (catId) {
    const isEdit = Boolean((document.getElementById('veh-prof-id')?.value || '').trim());
    if (isEdit) return;
    const cat = state.categories.find(c => c.id === catId || c.name === catId);
    if (!cat) return;
    const rateEl = document.getElementById('veh-prof-rate');
    const seatsEl = document.getElementById('veh-prof-seats');
    const bagsEl = document.getElementById('veh-prof-bags');
    const imgEl = document.getElementById('veh-prof-image');
    const prevEl = document.getElementById('veh-prof-preview');
    if (rateEl) rateEl.value = Number(cat.baseRate || 2000);
    if (seatsEl) seatsEl.value = Number(cat.seats || 4);
    if (bagsEl) bagsEl.value = Number(cat.bags ?? 2);
    if (imgEl && !imgEl.value.trim()) {
      imgEl.value = cat.image || '';
      if (prevEl && cat.image) prevEl.src = cat.image;
    }
  };

  window.openVehicleProfileModal = async function (carId = null, presetCategoryId = null) {
    const modal = document.getElementById('vehicleProfileModal');
    if (!modal) return;
    await Promise.all([
      fetchCategories(true).catch(() => {}),
      fetchOwnersAndDrivers().catch(() => {})
    ]);

    let car = null;
    if (carId && window.InventoryManager) {
      car = await window.InventoryManager.getById(carId).catch(() => null);
    }

    document.getElementById('veh-prof-modal-title').textContent = car ? `Edit Vehicle: ${car.name}` : 'Add New Car Profile';
    document.getElementById('veh-prof-id').value = car ? car.id : '';
    document.getElementById('veh-prof-name').value = car ? (car.name || '') : '';
    document.getElementById('veh-prof-reg').value = car ? (car.registration || '') : '';
    document.getElementById('veh-prof-tags').value = car
      ? (Array.isArray(car.serviceTags) ? car.serviceTags.join(', ') : (car.serviceTags || 'hourly, airport, intercity, tour'))
      : 'hourly, airport, intercity, tour';

    populateCategorySelect(car ? (car.categoryId || car.category) : (presetCategoryId || 'sedan_standard'));
    populateOwnerDriverSelects(car?.ownerId || '', car?.primaryDriverId || '');

    const selCat = state.categories.find(c => c.id === document.getElementById('veh-prof-category')?.value);
    const defaultImg = car?.image || selCat?.image || 'assets/real/toyota-premio.jpg';
    document.getElementById('veh-prof-image').value = car ? (car.image || '') : (selCat?.image || '');
    document.getElementById('veh-prof-preview').src = defaultImg;
    document.getElementById('veh-prof-rate').value = car ? Number(car.baseRate || 2000) : Number(selCat?.baseRate || 2000);
    document.getElementById('veh-prof-seats').value = car ? Number(car.seats || 4) : Number(selCat?.seats || 4);
    document.getElementById('veh-prof-bags').value = car ? Number(car.bags ?? 2) : Number(selCat?.bags ?? 2);
    const kycCb = document.getElementById('veh-prof-kyc');
    if (kycCb) {
      kycCb.checked = car ? (car.kycCompleted === undefined || car.kycCompleted === null || Boolean(Number(car.kycCompleted))) : true;
    }
    state.vehDocs = (car?.documents && typeof car.documents === 'object') ? { ...car.documents } : {};
    state.vehExtraPhotos = Array.isArray(car?.photos) ? car.photos.slice(1) : [];
    if (document.getElementById('veh-prof-case')) document.getElementById('veh-prof-case').value = car?.registrationCase || 'case_1';
    if (document.getElementById('veh-prof-year')) document.getElementById('veh-prof-year').value = car?.year || '';
    if (document.getElementById('veh-prof-color')) document.getElementById('veh-prof-color').value = car?.color || '';
    ['blueBook', 'fitness', 'taxToken', 'insurance', 'routePermit'].forEach(k => {
      const lbl = document.getElementById(`vdoc-lbl-${k}`);
      if (lbl) lbl.textContent = state.vehDocs[k]?.photo ? '✓ On File' : '';
    });
    const exLbl = document.getElementById('vdoc-lbl-extraPhotos');
    if (exLbl) exLbl.textContent = state.vehExtraPhotos.length ? `✓ ${state.vehExtraPhotos.length} photo(s)` : '';

    modal.style.display = 'flex';
  };

  window.closeVehicleProfileModal = function () {
    const modal = document.getElementById('vehicleProfileModal');
    if (modal) modal.style.display = 'none';
  };

  window.handleVehiclePhotoUpload = function (input) {
    const file = input?.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      alert('Vehicle image must be under 6 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const imgEl = document.getElementById('veh-prof-image');
      const prev = document.getElementById('veh-prof-preview');
      if (imgEl) imgEl.value = dataUrl;
      if (prev) prev.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  window.saveVehicleProfile = async function () {
    if (!window.InventoryManager) return;
    const id = (document.getElementById('veh-prof-id')?.value || '').trim();
    const name = (document.getElementById('veh-prof-name')?.value || '').trim();
    const catKey = (document.getElementById('veh-prof-category')?.value || '').trim();
    if (!name || !catKey) return alert('Vehicle name and category are required.');

    const matchedCat = state.categories.find(c => c.id === catKey || c.name === catKey);
    const ownerId = (document.getElementById('veh-prof-owner')?.value || '').trim() || null;
    const primaryDriverId = (document.getElementById('veh-prof-driver')?.value || '').trim() || null;
    const tagsRaw = (document.getElementById('veh-prof-tags')?.value || 'hourly, airport, intercity, tour');
    const serviceTags = tagsRaw.split(',').map(s => s.trim()).filter(Boolean);

    const mainImg = (document.getElementById('veh-prof-image')?.value || '').trim() || matchedCat?.image || 'assets/real/toyota-premio.jpg';
    const allPhotos = [mainImg, ...(state.vehExtraPhotos || [])].filter(Boolean);
    const payload = {
      name,
      category: matchedCat ? matchedCat.name : catKey,
      categoryId: matchedCat ? matchedCat.id : undefined,
      vehicleType: matchedCat?.domain === 'ambulance' ? 'ambulance' : 'car',
      registrationCase: document.getElementById('veh-prof-case')?.value || 'case_1',
      year: (document.getElementById('veh-prof-year')?.value || '').trim() || undefined,
      color: (document.getElementById('veh-prof-color')?.value || '').trim() || undefined,
      baseRate: Number(document.getElementById('veh-prof-rate')?.value || 2000),
      seats: parseInt(document.getElementById('veh-prof-seats')?.value || '4', 10) || 4,
      bags: parseInt(document.getElementById('veh-prof-bags')?.value || '2', 10) || 2,
      registration: (document.getElementById('veh-prof-reg')?.value || '').trim() || 'DHAKA METRO',
      image: mainImg,
      photos: allPhotos,
      documents: Object.keys(state.vehDocs || {}).length ? state.vehDocs : undefined,
      serviceTags,
      ownerId,
      primaryDriverId,
      kycCompleted: document.getElementById('veh-prof-kyc') ? Boolean(document.getElementById('veh-prof-kyc').checked) : true,
      isFlashProfile: document.getElementById('veh-prof-kyc') ? !Boolean(document.getElementById('veh-prof-kyc').checked) : false,
      isActive: true,
      approvalStatus: 'approved'
    };

    const ok = id
      ? await window.InventoryManager.update(id, payload)
      : await window.InventoryManager.add(payload);
    if (!ok) return alert('Failed saving vehicle profile. Check inputs and try again.');

    window.closeVehicleProfileModal();
    await renderAdminCategoryProfiles();
    if (typeof window.renderInventory === 'function') window.renderInventory();
    if (typeof window.renderAdminDashboardKPIs === 'function') window.renderAdminDashboardKPIs();
  };

  window.renderAdminCategoryProfiles = renderAdminCategoryProfiles;
})();
