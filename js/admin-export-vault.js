/**
 * Rownaa Admin — Encrypted Driver & Owner KYC ZIP Vault UI
 * Supports Full Both / Drivers Only / Owners Only / Lookup by Driver ID or Phone / Custom Selection
 * Protected with Admin-chosen custom ZIP encryption password.
 */
(function () {
  'use strict';

  const state = {
    directory: { drivers: [], owners: [] },
    selectedDrivers: new Set(),
    selectedOwners: new Set(),
    mode: 'all', // 'all' | 'drivers' | 'owners' | 'lookup' | 'custom'
    driverSearch: '',
    ownerSearch: '',
    loaded: false,
    loading: false
  };

  function getAuthHeaders(isJson) {
    const h = isJson ? { 'Content-Type': 'application/json' } : {};
    try {
      const tok = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
      if (tok && !tok.startsWith('demo-token-')) h['Authorization'] = `Bearer ${tok}`;
    } catch (_) {}
    return h;
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, t => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
  }

  function normPhone(p) {
    const d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('8801') && d.length === 13) return '0' + d.slice(3);
    if (d.startsWith('1') && d.length === 10) return '0' + d;
    return d;
  }

  function setStatusBanner(msg, type = 'info') {
    const el = document.getElementById('zip-vault-status-banner');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    const palette = type === 'error'
      ? { bg: 'rgba(239,68,68,0.12)', bd: 'rgba(239,68,68,0.4)', col: '#ef4444' }
      : type === 'success'
        ? { bg: 'rgba(16,185,129,0.14)', bd: 'rgba(16,185,129,0.4)', col: '#10b981' }
        : { bg: 'rgba(59,130,246,0.12)', bd: 'rgba(59,130,246,0.38)', col: '#3b82f6' };
    el.style.display = 'block';
    el.style.background = palette.bg;
    el.style.border = `1px solid ${palette.bd}`;
    el.style.color = palette.col;
    el.textContent = msg;
  }

  async function loadDirectory(force = false) {
    if (state.loading) return;
    if (state.loaded && !force) {
      renderDirectoryLists();
      updateLookupPreview();
      return;
    }
    if (window.location.protocol === 'file:') {
      setStatusBanner('Encrypted ZIP Vault export requires live server mode.', 'error');
      return;
    }
    state.loading = true;
    try {
      const res = await fetch('/api/exports/directory', {
        credentials: 'include',
        headers: getAuthHeaders(false)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusBanner(data.error || `Failed to load driver & owner directory (HTTP ${res.status})`, 'error');
        return;
      }
      state.directory = {
        drivers: Array.isArray(data.drivers) ? data.drivers : [],
        owners: Array.isArray(data.owners) ? data.owners : []
      };
      state.loaded = true;
      updateCountsUI();
      renderDirectoryLists();
      updateLookupPreview();
    } catch (err) {
      setStatusBanner('Network error loading drivers & owners directory.', 'error');
    } finally {
      state.loading = false;
    }
  }

  function updateCountsUI() {
    const dTotal = state.directory.drivers.length;
    const oTotal = state.directory.owners.length;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('zv-count-all', `${dTotal + oTotal} Records (${dTotal} Drivers · ${oTotal} Owners)`);
    setTxt('zv-count-drivers', `${dTotal} Drivers`);
    setTxt('zv-count-owners', `${oTotal} Owners & Organizations`);
    setTxt('zv-custom-summary', `${state.selectedDrivers.size} driver(s) & ${state.selectedOwners.size} owner(s) selected`);
  }

  function updateLookupPreview() {
    const box = document.getElementById('zv-lookup-preview');
    const inp = document.getElementById('zv-lookup-input');
    if (!box || !inp) return;
    const q = inp.value.trim().toLowerCase();
    if (!q) {
      box.innerHTML = '<span style="color:var(--text-tertiary);">Type any Driver ID (e.g. <code>drv-...</code>) or Owner/Driver Phone (e.g. <code>017...</code>) to preview matching records.</span>';
      return;
    }
    const qDig = normPhone(q);
    const matchedDrivers = state.directory.drivers.filter(d => {
      if (String(d.id || '').toLowerCase().includes(q) || String(d.name || '').toLowerCase().includes(q) || String(d.licenseNumber || '').toLowerCase().includes(q)) return true;
      const dDig = normPhone(d.phone);
      return Boolean(qDig && qDig.length >= 4 && dDig.includes(qDig));
    });
    const matchedOwners = state.directory.owners.filter(o => {
      if (String(o.id || '').toLowerCase().includes(q) || String(o.organizationId || '').toLowerCase().includes(q) || String(o.name || '').toLowerCase().includes(q)) return true;
      const oDig = normPhone(o.phone);
      return Boolean(qDig && qDig.length >= 4 && oDig.includes(qDig));
    });

    if (!matchedDrivers.length && !matchedOwners.length) {
      box.innerHTML = `<span style="color:var(--warning);"><i class="ph ph-warning-circle"></i> No Driver ID or Owner Phone matching "${esc(inp.value.trim())}".</span>`;
      return;
    }
    const tags = [
      ...matchedDrivers.slice(0, 6).map(d => `<span class="status-badge st-ongoing" style="margin:2px;">Driver: ${esc(d.name)} (${esc(d.phone || d.id)}) · ${d.docsCount || 0} docs</span>`),
      ...matchedOwners.slice(0, 6).map(o => `<span class="status-badge st-approved" style="margin:2px;">Owner: ${esc(o.name)} (${esc(o.phone || o.id)}) · ${o.vehiclesCount || 0} veh · ${o.docsCount || 0} files</span>`)
    ].join('');
    box.innerHTML = `<div style="margin-bottom:4px;font-weight:700;color:var(--text-primary);">Found ${matchedDrivers.length} driver(s) and ${matchedOwners.length} owner(s):</div><div>${tags}</div>`;
  }

  function renderDirectoryLists() {
    const drvBox = document.getElementById('zv-custom-drivers-list');
    const ownBox = document.getElementById('zv-custom-owners-list');
    if (drvBox) {
      const q = state.driverSearch.toLowerCase();
      const filtered = state.directory.drivers.filter(d =>
        !q || String(d.id || '').toLowerCase().includes(q) || String(d.name || '').toLowerCase().includes(q) || String(d.phone || '').toLowerCase().includes(q)
      );
      if (!filtered.length) {
        drvBox.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-tertiary);font-size:0.82rem;">No drivers registered yet or matching search.</div>';
      } else {
        drvBox.innerHTML = filtered.map(d => {
          const checked = state.selectedDrivers.has(d.id) ? 'checked' : '';
          return `
            <label style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border-subtle);cursor:pointer;">
              <input type="checkbox" ${checked} data-zv-drv="${esc(d.id)}" onchange="window.toggleZipVaultDriver(this.getAttribute('data-zv-drv'), this.checked)" />
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:0.84rem;color:var(--text-primary);">${esc(d.name)} <span style="font-weight:500;color:var(--text-tertiary);font-size:0.74rem;">(${esc(d.id)})</span></div>
                <div style="font-size:0.74rem;color:var(--text-secondary);">${esc(d.phone || 'No phone')} · Lic: ${esc(d.licenseNumber || 'N/A')} · ${d.docsCount || 0} files</div>
              </div>
              <span class="status-badge ${d.approvalStatus === 'approved' ? 'st-approved' : 'st-pending'}">${esc(d.approvalStatus || 'pending')}</span>
            </label>
          `;
        }).join('');
      }
    }

    if (ownBox) {
      const q = state.ownerSearch.toLowerCase();
      const filtered = state.directory.owners.filter(o =>
        !q || String(o.id || '').toLowerCase().includes(q) || String(o.organizationId || '').toLowerCase().includes(q) || String(o.name || '').toLowerCase().includes(q) || String(o.phone || '').toLowerCase().includes(q)
      );
      if (!filtered.length) {
        ownBox.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-tertiary);font-size:0.82rem;">No owners or organizations registered yet or matching search.</div>';
      } else {
        ownBox.innerHTML = filtered.map(o => {
          const checked = state.selectedOwners.has(o.id) ? 'checked' : '';
          return `
            <label style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border-subtle);cursor:pointer;">
              <input type="checkbox" ${checked} data-zv-own="${esc(o.id)}" onchange="window.toggleZipVaultOwner(this.getAttribute('data-zv-own'), this.checked)" />
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:0.84rem;color:var(--text-primary);">${esc(o.name)} <span style="font-weight:500;color:var(--text-tertiary);font-size:0.74rem;">(${esc(o.organizationId || o.id)})</span></div>
                <div style="font-size:0.74rem;color:var(--text-secondary);">${esc(o.phone || 'No phone')} · ${o.vehiclesCount || 0} vehicle(s) · ${o.docsCount || 0} files</div>
              </div>
              <span class="status-badge ${o.approvalStatus === 'approved' ? 'st-approved' : 'st-pending'}">${esc(o.approvalStatus || 'pending')}</span>
            </label>
          `;
        }).join('');
      }
    }
    updateCountsUI();
  }

  window.setZipVaultMode = function (mode) {
    state.mode = mode;
    document.querySelectorAll('#regs-export-vault-section .zv-mode-btn').forEach(btn => {
      const active = btn.getAttribute('data-zv-mode') === mode;
      btn.classList.toggle('active', active);
    });
    const lookupPanel = document.getElementById('zv-lookup-panel');
    const customPanel = document.getElementById('zv-custom-panel');
    if (lookupPanel) lookupPanel.style.display = mode === 'lookup' ? 'block' : 'none';
    if (customPanel) customPanel.style.display = mode === 'custom' ? 'block' : 'none';
    setStatusBanner('', 'info');
  };

  window.toggleZipVaultDriver = function (id, on) {
    if (!id) return;
    if (on) state.selectedDrivers.add(id);
    else state.selectedDrivers.delete(id);
    updateCountsUI();
  };

  window.toggleZipVaultOwner = function (id, on) {
    if (!id) return;
    if (on) state.selectedOwners.add(id);
    else state.selectedOwners.delete(id);
    updateCountsUI();
  };

  window.zipVaultSelectAll = function (kind, selectAll) {
    if (kind === 'drivers') {
      state.selectedDrivers.clear();
      if (selectAll) state.directory.drivers.forEach(d => state.selectedDrivers.add(d.id));
    } else if (kind === 'owners') {
      state.selectedOwners.clear();
      if (selectAll) state.directory.owners.forEach(o => state.selectedOwners.add(o.id));
    }
    renderDirectoryLists();
  };

  window.toggleZipPasswordVisibility = function () {
    const inp = document.getElementById('zv-password-input');
    const icon = document.getElementById('zv-password-eye');
    if (!inp) return;
    const isPw = inp.type === 'password';
    inp.type = isPw ? 'text' : 'password';
    if (icon) icon.className = isPw ? 'ph ph-eye-slash' : 'ph ph-eye';
  };

  window.openAdminZipVault = async function (opts = {}) {
    const regTab = document.querySelector('#regs-sub-tabs .pt-item[data-zv-tab="export-vault"]');
    if (typeof window.switchTab === 'function') {
      window.switchTab('regs');
    }
    if (typeof window.switchRegRegistryTab === 'function' && regTab) {
      window.switchRegRegistryTab('export-vault', regTab);
    }
    await loadDirectory(true);
    if (opts.mode) {
      window.setZipVaultMode(opts.mode);
    } else if (opts.lookupQuery) {
      window.setZipVaultMode('lookup');
    }
    if (opts.lookupQuery) {
      const inp = document.getElementById('zv-lookup-input');
      if (inp) {
        inp.value = opts.lookupQuery;
        updateLookupPreview();
      }
    }
    const pwEl = document.getElementById('zv-password-input');
    if (pwEl) pwEl.focus();
  };

  window.downloadAdminEncryptedZip = async function () {
    const pwInput = document.getElementById('zv-password-input');
    const encSelect = document.getElementById('zv-encryption-method');
    const btn = document.getElementById('zv-download-btn');
    const zipPassword = pwInput ? pwInput.value : '';
    const encryptionMethod = encSelect ? encSelect.value : 'zip20';

    if (!zipPassword || zipPassword.trim().length < 4) {
      setStatusBanner('Enter a custom ZIP password (at least 4 characters) to lock this archive.', 'error');
      if (pwInput) pwInput.focus();
      return;
    }

    const payload = {
      scope: state.mode,
      zipPassword,
      encryptionMethod
    };

    if (state.mode === 'lookup') {
      const lq = (document.getElementById('zv-lookup-input')?.value || '').trim();
      if (!lq || lq.length < 2) {
        setStatusBanner('Enter a Driver ID (e.g. drv-...) or Owner/Driver Phone Number first.', 'error');
        return;
      }
      payload.lookupQuery = lq;
    } else if (state.mode === 'custom') {
      payload.driverIds = Array.from(state.selectedDrivers);
      payload.ownerIds = Array.from(state.selectedOwners);
      if (!payload.driverIds.length && !payload.ownerIds.length) {
        setStatusBanner('Select at least one Driver or Owner checkbox before downloading Custom ZIP.', 'error');
        return;
      }
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i> Building Encrypted ZIP...';
    }
    setStatusBanner('Collecting documents, vehicle photos, and encrypting ZIP archive with your password...', 'info');

    try {
      const res = await fetch('/api/exports/archive', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setStatusBanner(errData.error || `Export failed (HTTP ${res.status})`, 'error');
        return;
      }

      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const fnMatch = disp.match(/filename="?([^"]+)"?/i);
      const filename = (fnMatch && fnMatch[1]) || `Rownaa_${state.mode}_KYC_Vault.zip`;
      const dCnt = res.headers.get('X-Export-Drivers-Count') || '0';
      const oCnt = res.headers.get('X-Export-Owners-Count') || '0';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setStatusBanner(
        `Downloaded encrypted archive "${filename}" (${dCnt} driver(s), ${oCnt} owner(s)). Use your password when unzipping.`,
        'success'
      );
    } catch (err) {
      setStatusBanner('Network error while generating encrypted ZIP archive.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="ph-bold ph-lock-key"></i> Download Password-Protected ZIP';
      }
    }
  };

  window.renderAdminExportVault = async function () {
    const root = document.getElementById('regs-export-vault-section');
    if (!root) return;
    if (!root.dataset.mounted) {
      root.dataset.mounted = '1';
      root.innerHTML = `
        <div class="card" style="padding:20px; border:1px solid var(--border-subtle); border-radius:14px; background:var(--bg-panel);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
            <div>
              <h3 style="margin:0;font-size:1.08rem;font-weight:800;display:flex;align-items:center;gap:8px;color:var(--text-primary);">
                <i class="ph-fill ph-vault" style="color:var(--accent);"></i>
                Driver &amp; Owner Encrypted KYC ZIP Vault
              </h3>
              <p style="margin:4px 0 0;font-size:0.82rem;color:var(--text-secondary);">
                Download organized folders containing every submitted profile detail, NID, Driving License, Trade License, payout record, vehicle info, and photos — locked by your custom Admin ZIP password.
              </p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.renderAdminExportVault(true)">
              <i class="ph ph-arrows-clockwise"></i> Refresh Directory
            </button>
          </div>

          <!-- Export Scope Selector -->
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px;margin-bottom:16px;">
            <button type="button" class="pt-item zv-mode-btn active" data-zv-mode="all" onclick="window.setZipVaultMode('all')" style="text-align:left;padding:10px 12px;">
              <div style="font-weight:700;font-size:0.82rem;"><i class="ph ph-users-three"></i> Full Both (All)</div>
              <div id="zv-count-all" style="font-size:0.7rem;opacity:0.8;margin-top:2px;">All Drivers + Owners</div>
            </button>
            <button type="button" class="pt-item zv-mode-btn" data-zv-mode="drivers" onclick="window.setZipVaultMode('drivers')" style="text-align:left;padding:10px 12px;">
              <div style="font-weight:700;font-size:0.82rem;"><i class="ph ph-steering-wheel"></i> Full Drivers Only</div>
              <div id="zv-count-drivers" style="font-size:0.7rem;opacity:0.8;margin-top:2px;">All Drivers</div>
            </button>
            <button type="button" class="pt-item zv-mode-btn" data-zv-mode="owners" onclick="window.setZipVaultMode('owners')" style="text-align:left;padding:10px 12px;">
              <div style="font-weight:700;font-size:0.82rem;"><i class="ph ph-buildings"></i> Full Owners Only</div>
              <div id="zv-count-owners" style="font-size:0.7rem;opacity:0.8;margin-top:2px;">All Owners</div>
            </button>
            <button type="button" class="pt-item zv-mode-btn" data-zv-mode="lookup" onclick="window.setZipVaultMode('lookup')" style="text-align:left;padding:10px 12px;">
              <div style="font-weight:700;font-size:0.82rem;"><i class="ph ph-magnifying-glass"></i> By Driver ID / Phone</div>
              <div style="font-size:0.7rem;opacity:0.8;margin-top:2px;">Single ID or mobile</div>
            </button>
            <button type="button" class="pt-item zv-mode-btn" data-zv-mode="custom" onclick="window.setZipVaultMode('custom')" style="text-align:left;padding:10px 12px;">
              <div style="font-weight:700;font-size:0.82rem;"><i class="ph ph-check-square-offset"></i> Custom Pick</div>
              <div id="zv-custom-summary" style="font-size:0.7rem;opacity:0.8;margin-top:2px;">Pick drivers &amp; owners</div>
            </button>
          </div>

          <!-- Lookup by Driver ID or Phone Panel -->
          <div id="zv-lookup-panel" style="display:none;margin-bottom:16px;padding:14px;border-radius:12px;background:var(--bg-elevated);border:1px solid var(--border-subtle);">
            <label for="zv-lookup-input" class="f-label" style="display:block;margin-bottom:6px;">Enter Driver ID (e.g. drv-...) or Owner / Driver Phone Number</label>
            <input type="text" id="zv-lookup-input" class="f-input" placeholder="e.g. drv-8a4f91 or +8801712345678 or 017..." style="width:100%;" />
            <div id="zv-lookup-preview" style="margin-top:8px;font-size:0.78rem;line-height:1.45;"></div>
          </div>

          <!-- Custom Checkboxes Panel -->
          <div id="zv-custom-panel" style="display:none;margin-bottom:16px;">
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;">
              <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:12px;overflow:hidden;">
                <div style="padding:10px 12px;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong style="font-size:0.85rem;">Select Drivers</strong>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-outline btn-sm" onclick="window.zipVaultSelectAll('drivers', true)">Select All</button>
                    <button type="button" class="btn btn-outline btn-sm" onclick="window.zipVaultSelectAll('drivers', false)">Clear</button>
                  </div>
                </div>
                <div style="padding:8px 10px;border-bottom:1px solid var(--border-subtle);">
                  <input type="text" id="zv-filter-drivers" class="f-input" placeholder="Filter drivers by ID, name, phone..." style="width:100%;" />
                </div>
                <div id="zv-custom-drivers-list" style="max-height:240px;overflow-y:auto;"></div>
              </div>

              <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:12px;overflow:hidden;">
                <div style="padding:10px 12px;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong style="font-size:0.85rem;">Select Owners &amp; Organizations</strong>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-outline btn-sm" onclick="window.zipVaultSelectAll('owners', true)">Select All</button>
                    <button type="button" class="btn btn-outline btn-sm" onclick="window.zipVaultSelectAll('owners', false)">Clear</button>
                  </div>
                </div>
                <div style="padding:8px 10px;border-bottom:1px solid var(--border-subtle);">
                  <input type="text" id="zv-filter-owners" class="f-input" placeholder="Filter owners by ID, phone, org name..." style="width:100%;" />
                </div>
                <div id="zv-custom-owners-list" style="max-height:240px;overflow-y:auto;"></div>
              </div>
            </div>
          </div>

          <!-- Admin Password + Encryption + Download Action -->
          <div style="padding:14px;border-radius:12px;background:var(--bg-elevated);border:1px solid var(--border-subtle);display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;align-items:end;">
            <div>
              <label for="zv-password-input" class="f-label" style="display:block;margin-bottom:6px;">Set ZIP Unzip Password (Required)</label>
              <div style="position:relative;display:flex;align-items:center;">
                <input type="password" id="zv-password-input" class="f-input" autocomplete="new-password" placeholder="Enter your unzip password (min 4 chars)" style="width:100%;padding-right:38px;" />
                <button type="button" onclick="window.toggleZipPasswordVisibility()" aria-label="Show or hide ZIP password"
                  style="position:absolute;right:8px;background:transparent;border:none;color:var(--text-secondary);cursor:pointer;font-size:1.05rem;">
                  <i id="zv-password-eye" class="ph ph-eye"></i>
                </button>
              </div>
            </div>
            <div>
              <label for="zv-encryption-method" class="f-label" style="display:block;margin-bottom:6px;">ZIP Encryption Compatibility</label>
              <select id="zv-encryption-method" class="f-input" style="width:100%;">
                <option value="zip20" selected>Standard ZIP Password (Windows Explorer, WinRAR, 7-Zip, Mac)</option>
                <option value="aes256">AES-256 High Security (7-Zip, WinRAR, macOS Archive)</option>
              </select>
            </div>
            <div>
              <button type="button" id="zv-download-btn" class="btn btn-primary" style="width:100%;min-height:42px;justify-content:center;" onclick="window.downloadAdminEncryptedZip()">
                <i class="ph-bold ph-lock-key"></i> Download Password-Protected ZIP
              </button>
            </div>
          </div>

          <div id="zip-vault-status-banner" style="display:none;margin-top:12px;padding:10px 14px;border-radius:10px;font-size:0.82rem;font-weight:600;"></div>
        </div>
      `;

      const lInp = document.getElementById('zv-lookup-input');
      if (lInp) lInp.addEventListener('input', updateLookupPreview);
      const dFilt = document.getElementById('zv-filter-drivers');
      if (dFilt) dFilt.addEventListener('input', e => { state.driverSearch = (e.target.value || '').trim(); renderDirectoryLists(); });
      const oFilt = document.getElementById('zv-filter-owners');
      if (oFilt) oFilt.addEventListener('input', e => { state.ownerSearch = (e.target.value || '').trim(); renderDirectoryLists(); });
    }
    await loadDirectory(true);
  };
})();
