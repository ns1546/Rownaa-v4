/**
 * Rownaa Admin Console — Google Ads Full Setup & Fixed Meta (Facebook) Ads Vault
 * Stores ALL private API tokens / OAuth secrets encrypted at rest on server; NEVER public.
 */
(function () {
  'use strict';

  const state = {
    data: null,
    audit: null
  };

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function notify(msg, isError) {
    if (typeof window.showToast === 'function') {
      try {
        window.showToast(msg, isError ? 'error' : 'success');
        return;
      } catch (_) {}
    }
    const el = document.getElementById('ads-status-banner');
    if (el) {
      el.style.display = 'flex';
      el.style.borderColor = isError ? 'rgba(239,68,68,0.45)' : 'rgba(16,185,129,0.45)';
      el.style.background = isError ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)';
      el.style.color = isError ? '#f87171' : '#34d399';
      el.textContent = msg;
    }
  }

  async function apiFetch(url, options) {
    const opts = Object.assign({ credentials: 'include', headers: {} }, options || {});
    if (opts.body && typeof opts.body === 'object') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function injectAdsStyles() {
    if (document.getElementById('ee-admin-styles') || document.getElementById('ads-admin-styles')) return;
    const style = document.createElement('style');
    style.id = 'ads-admin-styles';
    style.textContent = `
      .ee-wrap { display:flex; flex-direction:column; gap:20px; padding-bottom:40px; }
      .ee-hero { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:14px; padding:20px 22px; border-radius:14px; background:linear-gradient(135deg, rgba(212,248,0,0.08), rgba(131,124,162,0.10) 55%, rgba(15,17,21,0.9)); border:1px solid var(--border-strong); }
      .ee-hero h2 { font-family:var(--font-display); font-size:1.35rem; margin:0 0 4px; color:var(--text-primary); }
      .ee-hero p { margin:0; font-size:0.84rem; color:var(--text-secondary); }
      .ee-channel-tag { display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; font-size:0.72rem; font-weight:700; letter-spacing:0.6px; text-transform:uppercase; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); margin-bottom:6px; }
      .ee-grid-2 { display:grid; grid-template-columns:repeat(auto-fit, minmax(340px, 1fr)); gap:18px; align-items:start; }
      .ee-card { background:var(--bg-surface); border:1px solid var(--border-strong); border-radius:14px; padding:18px 20px; }
      .ee-card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:14px; flex-wrap:wrap; }
      .ee-card-title { font-family:var(--font-display); font-size:1.02rem; font-weight:700; color:var(--text-primary); margin:0; }
      .ee-form-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; }
      .ee-field { display:flex; flex-direction:column; gap:5px; min-width:0; }
      .ee-field label { font-size:0.76rem; color:var(--text-secondary); font-weight:600; display:block; }
      .ee-input, .ee-select, .ee-textarea { width:100%; max-width:100%; box-sizing:border-box; padding:10px 12px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-elevated, #14171c); color:var(--text-primary, #f8fafc); font-size:0.84rem; font-family:inherit; }
      .ee-input:focus { outline:none; border-color:var(--accent); box-shadow:0 0 0 2px rgba(16,185,129,0.2); }
      .ee-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border-radius:10px; background:var(--bg-elevated, #14171c); border:1px solid var(--border-subtle); }
      .ee-toggle-title { font-size:0.85rem; font-weight:600; color:var(--text-primary); }
      .ee-toggle-desc { font-size:0.74rem; color:var(--text-tertiary); margin-top:2px; }
      .ee-badge-sent { color:#34d399; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
      .ee-badge-sim { color:#fbbf24; background:rgba(251,191,36,0.14); border:1px solid rgba(251,191,36,0.35); padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
      @media (max-width: 768px) {
        .ee-grid-2, .ee-form-grid { grid-template-columns:1fr; }
        .ee-hero { padding:16px; }
        .ee-card { padding:14px; }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureShell() {
    const panel = document.getElementById('pnl-ads');
    if (!panel) return null;
    injectAdsStyles();
    if (!panel.querySelector('#ads-root')) {
      panel.innerHTML = '<div id="ads-root" class="ee-wrap"><div style="padding:36px;text-align:center;color:var(--text-tertiary);">Loading Google &amp; Meta Ads Security Console...</div></div>';
    }
    return panel.querySelector('#ads-root');
  }

  async function loadAdsData() {
    try {
      const [cfgRes, auditRes] = await Promise.all([
        apiFetch('/api/ads/config'),
        apiFetch('/api/ads/security-audit')
      ]);
      state.data = cfgRes;
      state.audit = auditRes;
      renderAdsUI();
    } catch (err) {
      notify('Could not load Ads Engine: ' + err.message, true);
      const root = ensureShell();
      if (root && !state.data) {
        root.innerHTML = `<div class="ee-card" style="color:#f87171;">Failed to load Google &amp; Meta Ads setup: ${esc(err.message)}</div>`;
      }
    }
  }

  function renderSecretField(id, label, configured, hint, placeholder) {
    return `
      <div class="ee-field">
        <label for="${esc(id)}">
          ${esc(label)}
          ${configured ? `<span style="color:#34d399;font-size:0.72rem;margin-left:6px;">[Encrypted ${esc(hint)}]</span>` : '<span style="color:#94a3b8;font-size:0.72rem;margin-left:6px;">[Not Set]</span>'}
        </label>
        <div style="display:flex;gap:6px;align-items:center;">
          <input id="${esc(id)}" type="password" class="ee-input" value="" placeholder="${configured ? 'Leave blank to keep encrypted key (' + esc(hint) + ')' : esc(placeholder)}" />
          ${configured ? `<button type="button" class="btn btn-outline" style="padding:6px 10px;font-size:0.72rem;white-space:nowrap;" data-ads-clear="${esc(id)}">Clear</button>` : ''}
        </div>
      </div>
    `;
  }

  function renderAdsUI() {
    const root = ensureShell();
    if (!root || !state.data) return;
    const g = state.data.googleAds || {};
    const m = state.data.metaAds || {};
    const evts = Array.isArray(state.data.recentEvents) ? state.data.recentEvents : [];
    const audit = state.audit || { secure: true, leakedKeys: [], publicPayload: {} };

    root.innerHTML = `
      <div id="ads-status-banner" style="display:none;align-items:center;padding:10px 14px;border-radius:10px;border:1px solid transparent;font-size:0.84rem;font-weight:600;"></div>

      <div class="ee-hero">
        <div>
          <div class="ee-channel-tag"><i class="ph ph-lock-key"></i> Zero-Trust Key Vault · Public Tags Isolated from Private API Secrets</div>
          <h2>Google Ads Full Setup &amp; Fixed Meta (Facebook) Ads Console</h2>
          <p>Configure browser Pixel/Conversion tags and AES-256-GCM encrypted server API credentials (Developer Tokens, OAuth Refresh Tokens, Meta CAPI Tokens). Private keys never leave the server.</p>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" id="ads-btn-audit"><i class="ph ph-shield-check"></i> Run Public Leak Audit</button>
          <button type="button" class="btn btn-primary" id="ads-btn-save"><i class="ph ph-floppy-disk"></i> Save All Ads Settings</button>
        </div>
      </div>

      <div class="ee-grid-2">
        <!-- GOOGLE ADS FULL SETUP -->
        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">1. Google Ads Full Setup (Conversion Tags + Private API Vault)</h3>
            <span class="${g.enabled ? 'ee-badge-sent' : 'ee-badge-sim'}">${g.enabled ? 'Tag Active' : 'Paused'}</span>
          </div>

          <label class="ee-toggle-row" for="ads-g-enabled" style="cursor:pointer;margin-bottom:12px;">
            <div>
              <div class="ee-toggle-title">Enable Google Ads &amp; GA4 Public Tagging</div>
              <div class="ee-toggle-desc">Loads ONLY your public AW- / G- / GTM- tags on customer storefront pages. Private API keys stay locked on server.</div>
            </div>
            <input id="ads-g-enabled" type="checkbox" ${g.enabled ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);" />
          </label>

          <div style="font-size:0.78rem;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Public Conversion Tags (Browser Safe)</div>
          <div class="ee-form-grid" style="margin-bottom:16px;">
            <div class="ee-field">
              <label for="ads-g-conv-id">Google Ads Conversion ID</label>
              <input id="ads-g-conv-id" class="ee-input" value="${esc(g.conversionId)}" placeholder="AW-123456789" />
            </div>
            <div class="ee-field">
              <label for="ads-g-ga4">GA4 Measurement ID</label>
              <input id="ads-g-ga4" class="ee-input" value="${esc(g.ga4MeasurementId)}" placeholder="G-XXXXXXXXXX" />
            </div>
            <div class="ee-field">
              <label for="ads-g-gtm">Google Tag Manager ID</label>
              <input id="ads-g-gtm" class="ee-input" value="${esc(g.gtmContainerId)}" placeholder="GTM-XXXXXXX" />
            </div>
            <div class="ee-field">
              <label for="ads-g-purchase-lbl">Purchase / Booking Conversion Label</label>
              <input id="ads-g-purchase-lbl" class="ee-input" value="${esc(g.purchaseLabel)}" placeholder="AbCdEfGhIjK" />
            </div>
            <div class="ee-field">
              <label for="ads-g-lead-lbl">Checkout / Lead Conversion Label</label>
              <input id="ads-g-lead-lbl" class="ee-input" value="${esc(g.leadLabel)}" placeholder="XyZ12345" />
            </div>
            <div class="ee-field">
              <label for="ads-g-signup-lbl">Sign-Up Conversion Label</label>
              <input id="ads-g-signup-lbl" class="ee-input" value="${esc(g.signUpLabel)}" placeholder="Reg98765" />
            </div>
            <div class="ee-field">
              <label for="ads-g-site-ver">Google Site Verification Code</label>
              <input id="ads-g-site-ver" class="ee-input" value="${esc(g.siteVerification)}" placeholder="Search Console / Ads verification token" />
            </div>
          </div>

          <div style="font-size:0.78rem;font-weight:700;color:#34d399;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Private Google Ads API Keys (Encrypted Vault — NEVER Public)</div>
          <div class="ee-form-grid" style="margin-bottom:12px;">
            <div class="ee-field">
              <label for="ads-g-cid">Google Ads Customer ID (Private)</label>
              <input id="ads-g-cid" class="ee-input" value="${esc(g.customerId)}" placeholder="123-456-7890" />
            </div>
            <div class="ee-field">
              <label for="ads-g-mcc">Manager / MCC Customer ID (Private)</label>
              <input id="ads-g-mcc" class="ee-input" value="${esc(g.loginCustomerId)}" placeholder="987-654-3210" />
            </div>
            ${renderSecretField('googleAdsDeveloperToken', 'Google Ads Developer Token', g.hasDeveloperToken, g.developerTokenHint, 'Enter Developer Token')}
            ${renderSecretField('googleAdsClientId', 'Google OAuth Client ID', g.hasClientId, g.clientIdHint, '...apps.googleusercontent.com')}
            ${renderSecretField('googleAdsClientSecret', 'Google OAuth Client Secret', g.hasClientSecret, g.clientSecretHint, 'GOCSPX-...')}
            ${renderSecretField('googleAdsRefreshToken', 'Google OAuth Refresh Token', g.hasRefreshToken, g.refreshTokenHint, '1//0g...')}
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.82rem;cursor:pointer;margin-bottom:12px;">
            <input id="ads-g-offline" type="checkbox" ${g.offlineSyncEnabled ? 'checked' : ''} />
            <span>Enable Offline Conversion Upload / Server Sync</span>
          </label>
          <button type="button" class="btn btn-outline" id="ads-btn-verify-google"><i class="ph ph-check-circle"></i> Validate Google Ads API Keys</button>
        </div>

        <!-- FACEBOOK / META ADS FIXED SETUP -->
        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">2. Facebook / Meta Ads Fixed Setup &amp; Conversions API (CAPI)</h3>
            <span class="${m.pixelEnabled ? 'ee-badge-sent' : 'ee-badge-sim'}">${m.pixelEnabled ? 'Pixel Active' : 'Paused'}</span>
          </div>

          <label class="ee-toggle-row" for="ads-m-enabled" style="cursor:pointer;margin-bottom:12px;">
            <div>
              <div class="ee-toggle-title">Enable Fixed Meta Pixel Tracking</div>
              <div class="ee-toggle-desc">Automatically runs fixed Rownaa standard events cleanly with zero manual script edits needed.</div>
            </div>
            <input id="ads-m-enabled" type="checkbox" ${m.pixelEnabled ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);" />
          </label>

          <div style="font-size:0.78rem;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Fixed Meta Pixel &amp; Standard Events</div>
          <div class="ee-form-grid" style="margin-bottom:12px;">
            <div class="ee-field">
              <label for="ads-m-pixel-id">Meta Pixel / Dataset ID</label>
              <input id="ads-m-pixel-id" class="ee-input" value="${esc(m.pixelId)}" placeholder="15-16 digit Pixel ID (e.g. 984512345678901)" />
            </div>
            <div class="ee-field">
              <label for="ads-m-domain-ver">Meta Domain Verification Code</label>
              <input id="ads-m-domain-ver" class="ee-input" value="${esc(m.domainVerification)}" placeholder="facebook-domain-verification token" />
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:12px;padding:10px 12px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:10px;margin-bottom:16px;font-size:0.8rem;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="ads-m-evt-pv" ${m.fixedEvents?.pageView !== false ? 'checked' : ''} /> PageView</label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="ads-m-evt-vc" ${m.fixedEvents?.viewContent !== false ? 'checked' : ''} /> ViewContent (Fleet)</label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="ads-m-evt-ic" ${m.fixedEvents?.initiateCheckout !== false ? 'checked' : ''} /> InitiateCheckout</label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="ads-m-evt-ld" ${m.fixedEvents?.lead !== false ? 'checked' : ''} /> Lead / SignUp</label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="ads-m-evt-pu" ${m.fixedEvents?.purchase !== false ? 'checked' : ''} /> Purchase (BDT)</label>
          </div>

          <div style="font-size:0.78rem;font-weight:700;color:#34d399;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Private Meta Ad Account &amp; CAPI Secrets (NEVER Public)</div>
          <div class="ee-form-grid" style="margin-bottom:12px;">
            <div class="ee-field">
              <label for="ads-m-act">Ad Account ID (Private)</label>
              <input id="ads-m-act" class="ee-input" value="${esc(m.adAccountId)}" placeholder="act_1234567890" />
            </div>
            <div class="ee-field">
              <label for="ads-m-bm">Business Manager ID (Private)</label>
              <input id="ads-m-bm" class="ee-input" value="${esc(m.businessId)}" placeholder="Business ID" />
            </div>
            <div class="ee-field">
              <label for="ads-m-cat">Vehicle Catalog ID (Private)</label>
              <input id="ads-m-cat" class="ee-input" value="${esc(m.catalogId)}" placeholder="Catalog ID (optional)" />
            </div>
            ${renderSecretField('metaAppId', 'Meta App ID', m.hasAppId, m.appIdHint, 'Meta App ID')}
            ${renderSecretField('metaAppSecret', 'Meta App Secret', m.hasAppSecret, m.appSecretHint, 'Meta App Secret')}
            ${renderSecretField('metaAccessToken', 'Meta Conversions API Access Token', m.hasAccessToken, m.accessTokenHint, 'EAAB... System User Token')}
            ${renderSecretField('metaTestEventCode', 'Meta Test Event Code', m.hasTestEventCode, m.testEventCodeHint, 'TEST12345')}
          </div>

          <label style="display:flex;align-items:center;gap:8px;font-size:0.82rem;cursor:pointer;margin-bottom:12px;">
            <input id="ads-m-capi" type="checkbox" ${m.capiEnabled ? 'checked' : ''} />
            <span>Enable Server-Side Conversions API (hashes customer email/phone via SHA-256)</span>
          </label>
          <button type="button" class="btn btn-outline" id="ads-btn-test-capi"><i class="ph ph-broadcast"></i> Dispatch Test Meta CAPI Event</button>
        </div>
      </div>

      <!-- SECURITY LEAK AUDIT & EVENT LOG -->
      <div class="ee-grid-2">
        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">3. Public Leak Protection &amp; Key Exposure Audit</h3>
            <span class="${audit.secure ? 'ee-badge-sent' : 'ee-badge-err'}">${audit.secure ? '0 Private Keys Exposed' : 'Leak Detected'}</span>
          </div>
          <p style="font-size:0.82rem;color:var(--text-secondary);margin:0 0 10px;">
            Live snapshot of <code>GET /api/ads/public</code> (the only payload storefront pages can read):
          </p>
          <pre style="margin:0;padding:12px;border-radius:10px;background:#0b0d10;border:1px solid var(--border-subtle);color:#93c5fd;font-size:0.76rem;overflow:auto;max-height:220px;">${esc(JSON.stringify(audit.publicPayload || {}, null, 2))}</pre>
        </div>

        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">4. Server-Side Conversion &amp; Verification Log</h3>
          </div>
          <div class="table-wrapper">
            <table class="table">
              <thead>
                <tr><th>Time</th><th>Provider</th><th>Event</th><th>Status</th></tr>
              </thead>
              <tbody>
                ${evts.length ? evts.map(ev => `
                  <tr>
                    <td style="font-size:0.76rem;color:var(--text-secondary);white-space:nowrap;">${esc(new Date(ev.createdAt).toLocaleString())}</td>
                    <td style="font-weight:600;">${esc(ev.provider)}</td>
                    <td>${esc(ev.eventName)}</td>
                    <td><span class="ee-badge-sim">${esc(ev.status)}</span></td>
                  </tr>
                `).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--text-tertiary);padding:20px;">No server-side ad verification or CAPI events recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    bindAdsEvents();
  }

  function bindAdsEvents() {
    const saveBtn = document.getElementById('ads-btn-save');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        try {
          saveBtn.disabled = true;
          const payload = {
            googleAdsEnabled: document.getElementById('ads-g-enabled').checked,
            googleAdsConversionId: document.getElementById('ads-g-conv-id').value.trim(),
            googleAdsPurchaseLabel: document.getElementById('ads-g-purchase-lbl').value.trim(),
            googleAdsLeadLabel: document.getElementById('ads-g-lead-lbl').value.trim(),
            googleAdsSignUpLabel: document.getElementById('ads-g-signup-lbl').value.trim(),
            ga4MeasurementId: document.getElementById('ads-g-ga4').value.trim(),
            gtmContainerId: document.getElementById('ads-g-gtm').value.trim(),
            googleSiteVerification: document.getElementById('ads-g-site-ver').value.trim(),
            googleAdsCustomerId: document.getElementById('ads-g-cid').value.trim(),
            googleAdsLoginCustomerId: document.getElementById('ads-g-mcc').value.trim(),
            googleAdsOfflineSyncEnabled: document.getElementById('ads-g-offline').checked,

            metaPixelEnabled: document.getElementById('ads-m-enabled').checked,
            metaPixelId: document.getElementById('ads-m-pixel-id').value.trim(),
            metaDomainVerification: document.getElementById('ads-m-domain-ver').value.trim(),
            metaFixedEvents: {
              pageView: document.getElementById('ads-m-evt-pv').checked,
              viewContent: document.getElementById('ads-m-evt-vc').checked,
              initiateCheckout: document.getElementById('ads-m-evt-ic').checked,
              lead: document.getElementById('ads-m-evt-ld').checked,
              purchase: document.getElementById('ads-m-evt-pu').checked
            },
            metaAdAccountId: document.getElementById('ads-m-act').value.trim(),
            metaBusinessId: document.getElementById('ads-m-bm').value.trim(),
            metaCatalogId: document.getElementById('ads-m-cat').value.trim(),
            metaCapiEnabled: document.getElementById('ads-m-capi').checked
          };

          [
            'googleAdsDeveloperToken',
            'googleAdsClientId',
            'googleAdsClientSecret',
            'googleAdsRefreshToken',
            'metaAppId',
            'metaAppSecret',
            'metaAccessToken',
            'metaTestEventCode'
          ].forEach((f) => {
            const el = document.getElementById(f);
            if (el && el.value.trim()) payload[f] = el.value.trim();
          });

          await apiFetch('/api/ads/config', { method: 'PUT', body: payload });
          notify('Google Ads & Meta Ads configuration saved cleanly inside encrypted vault.');
          await loadAdsData();
        } catch (err) {
          notify('Save failed: ' + err.message, true);
        } finally {
          saveBtn.disabled = false;
        }
      };
    }

    document.querySelectorAll('[data-ads-clear]').forEach((btn) => {
      btn.onclick = async () => {
        const field = btn.getAttribute('data-ads-clear');
        try {
          await apiFetch('/api/ads/config', { method: 'PUT', body: { clearSecretFields: [field] } });
          notify(`Cleared encrypted key: ${field}`);
          await loadAdsData();
        } catch (err) {
          notify('Clear failed: ' + err.message, true);
        }
      };
    });

    const auditBtn = document.getElementById('ads-btn-audit');
    if (auditBtn) {
      auditBtn.onclick = async () => {
        await loadAdsData();
        if (state.audit && state.audit.secure) {
          notify('Security Audit Passed: 0 private keys exposed on public tracking endpoint.');
        } else {
          notify('Warning: Security audit flagged unexpected fields.', true);
        }
      };
    }

    const googleValBtn = document.getElementById('ads-btn-verify-google');
    if (googleValBtn) {
      googleValBtn.onclick = async () => {
        try {
          googleValBtn.disabled = true;
          const res = await apiFetch('/api/ads/google/validate', { method: 'POST', body: {} });
          notify(res.result?.message || 'Google Ads validation finished.', res.result?.oauthExchangeOk === false);
          await loadAdsData();
        } catch (err) {
          notify('Google Ads verify error: ' + err.message, true);
        } finally {
          googleValBtn.disabled = false;
        }
      };
    }

    const testCapiBtn = document.getElementById('ads-btn-test-capi');
    if (testCapiBtn) {
      testCapiBtn.onclick = async () => {
        try {
          testCapiBtn.disabled = true;
          const res = await apiFetch('/api/ads/meta/test-capi', { method: 'POST', body: { eventName: 'Lead' } });
          const r = res.result || {};
          notify(r.dispatched ? `Meta CAPI test dispatched cleanly (${r.eventId || r.status}).` : `Meta CAPI notice: ${r.reason || r.error}`, !r.dispatched);
          await loadAdsData();
        } catch (err) {
          notify('Meta CAPI test failed: ' + err.message, true);
        } finally {
          testCapiBtn.disabled = false;
        }
      };
    }
  }

  window.renderAdminAdsEngine = async function () {
    ensureShell();
    await loadAdsData();
  };
})();
