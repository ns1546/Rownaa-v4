/**
 * Rownaa Admin Console — Creative Email Engine & Marketing Automation
 * Completely isolated from SMS / BulkSMSBD channels.
 */
(function () {
  'use strict';

  const state = {
    initialized: false,
    loading: false,
    config: null,
    stats: null,
    templates: [],
    selectedTemplateId: 'welcome',
    previewMode: 'desktop',
    previewData: null,
    logs: [],
    logFilterPurpose: 'all',
    logFilterStatus: 'all'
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
    const banner = document.getElementById('ee-status-banner');
    if (banner) {
      banner.style.display = 'flex';
      banner.style.borderColor = isError ? 'rgba(239,68,68,0.45)' : 'rgba(16,185,129,0.45)';
      banner.style.background = isError ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)';
      banner.style.color = isError ? '#f87171' : '#34d399';
      banner.textContent = msg;
      setTimeout(() => {
        if (banner && banner.textContent === msg) banner.style.display = 'none';
      }, 5000);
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

  function fmtDate(iso) {
    if (!iso) return 'Never';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString();
  }

  function purposeLabel(p) {
    if (!p) return 'General';
    if (p.startsWith('marketing_auto')) return 'Auto Marketing';
    if (p.startsWith('marketing_campaign')) return 'Campaign';
    if (p.startsWith('test')) return 'Test Preview';
    const map = {
      login_otp: 'Login OTP',
      welcome: 'First Welcome',
      password_reset: 'Password Reset',
      email_verification: 'Email Verify'
    };
    return map[p] || p;
  }

  function themeBadge(theme) {
    if (theme === 'noir_luxury') return '<span class="ee-pill ee-pill-noir">Noir Luxury</span>';
    if (theme === 'editorial_pastel') return '<span class="ee-pill ee-pill-pastel">Editorial Pastel</span>';
    return '<span class="ee-pill ee-pill-vault">Security Vault</span>';
  }

  function injectStyles() {
    if (document.getElementById('ee-admin-styles')) return;
    const style = document.createElement('style');
    style.id = 'ee-admin-styles';
    style.textContent = `
      .ee-wrap { display:flex; flex-direction:column; gap:20px; padding-bottom:40px; }
      .ee-hero { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:14px; padding:20px 22px; border-radius:14px; background:linear-gradient(135deg, rgba(212,248,0,0.08), rgba(131,124,162,0.10) 55%, rgba(15,17,21,0.9)); border:1px solid var(--border-strong); }
      .ee-hero h2 { font-family:var(--font-display); font-size:1.35rem; margin:0 0 4px; color:var(--text-primary); }
      .ee-hero p { margin:0; font-size:0.84rem; color:var(--text-secondary); }
      .ee-channel-tag { display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; font-size:0.72rem; font-weight:700; letter-spacing:0.6px; text-transform:uppercase; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); margin-bottom:6px; }
      .ee-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:12px; }
      .ee-kpi { background:var(--bg-surface); border:1px solid var(--border-strong); border-radius:12px; padding:14px 16px; }
      .ee-kpi-lbl { font-size:0.74rem; color:var(--text-tertiary); text-transform:uppercase; letter-spacing:0.7px; margin-bottom:6px; }
      .ee-kpi-val { font-family:var(--font-display); font-size:1.55rem; font-weight:700; color:var(--text-primary); }
      .ee-kpi-sub { font-size:0.74rem; color:var(--text-secondary); margin-top:4px; }
      .ee-grid-2 { display:grid; grid-template-columns:1.1fr 1fr; gap:18px; align-items:start; }
      .ee-studio { display:grid; grid-template-columns:380px 1fr; gap:18px; align-items:start; }
      @media (max-width: 1120px) { .ee-grid-2, .ee-studio { grid-template-columns:1fr; } }
      .ee-card { background:var(--bg-surface); border:1px solid var(--border-strong); border-radius:14px; padding:18px 20px; }
      .ee-card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:14px; flex-wrap:wrap; }
      .ee-card-title { font-family:var(--font-display); font-size:1.02rem; font-weight:700; color:var(--text-primary); margin:0; }
      .ee-form-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px; }
      .ee-field { display:flex; flex-direction:column; gap:5px; }
      .ee-field label { font-size:0.76rem; color:var(--text-secondary); font-weight:600; }
      .ee-input, .ee-select, .ee-textarea { width:100%; padding:9px 11px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-elevated); color:var(--text-primary); font-size:0.84rem; font-family:inherit; }
      .ee-textarea { min-height:76px; resize:vertical; }
      .ee-toggle-list { display:flex; flex-direction:column; gap:10px; }
      .ee-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border-radius:10px; background:var(--bg-elevated); border:1px solid var(--border-subtle); }
      .ee-toggle-title { font-size:0.85rem; font-weight:600; color:var(--text-primary); }
      .ee-toggle-desc { font-size:0.74rem; color:var(--text-tertiary); margin-top:2px; }
      .ee-tpl-tabs { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; }
      .ee-tpl-btn { padding:7px 12px; border-radius:9px; border:1px solid var(--border-strong); background:var(--bg-elevated); color:var(--text-secondary); font-size:0.8rem; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:7px; }
      .ee-tpl-btn.active { border-color:var(--accent); color:#0c0d10; background:var(--accent); }
      .ee-pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:0.68rem; font-weight:700; letter-spacing:0.4px; text-transform:uppercase; }
      .ee-pill-noir { background:#111827; color:#d4f800; border:1px solid rgba(212,248,0,0.4); }
      .ee-pill-pastel { background:#fff7ed; color:#6d28d9; border:1px solid #ddd6fe; }
      .ee-pill-vault { background:rgba(16,185,129,0.16); color:#34d399; border:1px solid rgba(16,185,129,0.35); }
      .ee-preview-shell { background:#0b0d10; border:1px solid var(--border-strong); border-radius:12px; padding:12px; display:flex; flex-direction:column; gap:10px; }
      .ee-preview-frame-wrap { display:flex; justify-content:center; background:#14171c; border-radius:10px; padding:14px; overflow:auto; min-height:560px; }
      .ee-preview-iframe { border:none; border-radius:8px; background:#ffffff; height:580px; transition:width 0.2s ease; box-shadow:0 12px 32px rgba(0,0,0,0.45); }
      .ee-badge-sent { color:#34d399; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
      .ee-badge-sim { color:#fbbf24; background:rgba(251,191,36,0.14); border:1px solid rgba(251,191,36,0.35); padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
      .ee-badge-err { color:#f87171; background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.35); padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
    `;
    document.head.appendChild(style);
  }

  function ensureShell() {
    const panel = document.getElementById('pnl-email');
    if (!panel) return null;
    injectStyles();
    if (!panel.querySelector('#ee-root')) {
      panel.innerHTML = '<div id="ee-root" class="ee-wrap"><div style="padding:36px;text-align:center;color:var(--text-tertiary);">Loading Rownaa Creative Email Engine...</div></div>';
    }
    return panel.querySelector('#ee-root');
  }

  async function loadAllData() {
    state.loading = true;
    try {
      const [cfgRes, tplRes, logRes] = await Promise.all([
        apiFetch('/api/email/config'),
        apiFetch('/api/email/templates'),
        apiFetch(`/api/email/logs?limit=60&purpose=${encodeURIComponent(state.logFilterPurpose)}&status=${encodeURIComponent(state.logFilterStatus)}`)
      ]);
      state.config = cfgRes.config;
      state.stats = cfgRes.stats || {};
      state.templates = Array.isArray(tplRes.templates) ? tplRes.templates : [];
      state.logs = Array.isArray(logRes.logs) ? logRes.logs : [];
      if (!state.templates.find(t => t.id === state.selectedTemplateId) && state.templates.length) {
        state.selectedTemplateId = state.templates[0].id;
      }
      renderUI();
      await loadTemplatePreview(state.selectedTemplateId);
    } catch (err) {
      notify('Email Engine load failed: ' + err.message, true);
      const root = ensureShell();
      if (root && !state.config) {
        root.innerHTML = `<div class="ee-card" style="color:#f87171;">Failed to load Email Engine: ${esc(err.message)}</div>`;
      }
    } finally {
      state.loading = false;
    }
  }

  async function loadTemplatePreview(templateId, overrides) {
    try {
      let data;
      if (overrides) {
        data = await apiFetch(`/api/email/templates/${encodeURIComponent(templateId)}/preview`, {
          method: 'POST',
          body: overrides
        });
      } else {
        data = await apiFetch(`/api/email/templates/${encodeURIComponent(templateId)}/preview`);
      }
      state.previewData = data;
      const frame = document.getElementById('ee-preview-iframe');
      const subjEl = document.getElementById('ee-preview-subject');
      if (frame && data.html) frame.srcdoc = data.html;
      if (subjEl && data.subject) subjEl.textContent = data.subject;
    } catch (err) {
      notify('Preview failed: ' + err.message, true);
    }
  }

  function renderUI() {
    const root = ensureShell();
    if (!root || !state.config) return;
    const c = state.config;
    const s = state.stats || {};
    const tpl = state.templates.find(t => t.id === state.selectedTemplateId) || state.templates[0] || {};
    let parsedCustomHtml = '';
    if (tpl.customBlocksJson) {
      try {
        const blk = typeof tpl.customBlocksJson === 'string' ? JSON.parse(tpl.customBlocksJson) : tpl.customBlocksJson;
        if (blk && blk.customHtml) parsedCustomHtml = blk.customHtml;
      } catch (_) {}
    }
    const marketingTemplates = state.templates.filter(t => t.category === 'marketing' || !['login_otp', 'password_reset'].includes(t.id));

    root.innerHTML = `
      <div id="ee-status-banner" style="display:none;align-items:center;padding:10px 14px;border-radius:10px;border:1px solid transparent;font-size:0.84rem;font-weight:600;"></div>

      <div class="ee-hero">
        <div>
          <div class="ee-channel-tag"><i class="ph ph-envelope-simple"></i> Isolated Email Engine · Zero SMS Overlap</div>
          <h2>Rownaa Creative Email Engine &amp; Marketing Studio</h2>
          <p>Admin-controlled XHTML responsive campaigns, Sign-In Email Codes, First-Time Welcome journeys, and automated every-${esc(c.marketingIntervalDays)}-day broadcasts.</p>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" id="ee-btn-refresh"><i class="ph ph-arrows-clockwise"></i> Refresh</button>
          <button type="button" class="btn btn-primary" id="ee-btn-run-due"><i class="ph ph-paper-plane-tilt"></i> Run Due Marketing Cycle</button>
        </div>
      </div>

      <div class="ee-kpis">
        <div class="ee-kpi">
          <div class="ee-kpi-lbl">Total Dispatched</div>
          <div class="ee-kpi-val">${esc(s.total || 0)}</div>
          <div class="ee-kpi-sub">${esc(s.delivered || 0)} SMTP delivered · ${esc((s.total || 0) - (s.delivered || 0))} sim/err</div>
        </div>
        <div class="ee-kpi">
          <div class="ee-kpi-lbl">First Welcome Sent</div>
          <div class="ee-kpi-val">${esc(s.welcome || 0)}</div>
          <div class="ee-kpi-sub">${c.welcomeEmailEnabled ? 'Auto on 1st sign-in' : 'Paused by Admin'}</div>
        </div>
        <div class="ee-kpi">
          <div class="ee-kpi-lbl">Email Login Codes</div>
          <div class="ee-kpi-val">${esc(s.loginCodes || 0)}</div>
          <div class="ee-kpi-sub">${c.requireLoginCodeGate ? 'Strict 2FA Gate ON' : 'Optional Email OTP ON'}</div>
        </div>
        <div class="ee-kpi">
          <div class="ee-kpi-lbl">Marketing &amp; Promos</div>
          <div class="ee-kpi-val">${esc(s.marketing || 0)}</div>
          <div class="ee-kpi-sub">Every ${esc(c.marketingIntervalDays)} days · ${esc(s.optOuts || 0)} opt-outs</div>
        </div>
        <div class="ee-kpi">
          <div class="ee-kpi-lbl">SMTP Transport</div>
          <div class="ee-kpi-val" style="font-size:1.05rem;padding-top:6px;">${c.smtpConfigured ? '<span style="color:#34d399;">Configured Ready</span>' : '<span style="color:#fbbf24;">Sandbox Simulation</span>'}</div>
          <div class="ee-kpi-sub">${esc(c.smtpHost || c.envSmtpHost || 'Set SMTP host below or in .env')}</div>
        </div>
      </div>

      <div class="ee-grid-2">
        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">1. Automation Switches &amp; Recurring Cadence</h3>
            <span style="font-size:0.75rem;color:var(--text-tertiary);">Last auto check: ${esc(fmtDate(c.lastAutoRunAt))}</span>
          </div>
          <div class="ee-toggle-list" style="margin-bottom:14px;">
            ${renderToggle('ee-cfg-enabled', 'Master Email Engine Enabled', 'Controls all transactional & promotional emails cleanly separate from SMS.', c.enabled)}
            ${renderToggle('ee-cfg-logingate', 'Require 6-Digit Email Code on Every Login (All-Time Code Gate)', 'Default OFF: new users verify once on first sign-up via emailed code and subsequent logins need no code. Turn ON to require an email code on ALL logins.', c.requireLoginCodeGate)}
            ${renderToggle('ee-cfg-welcome', 'First-Time Sign-In Welcome Email', 'Automatically sends the creative Welcome email exactly once when a user signs in for the first time.', c.welcomeEmailEnabled)}
            ${renderToggle('ee-cfg-reset', 'Branded Password Reset Emails', 'Sends forgot-password recovery OTPs through the Creative XHTML Email Engine.', c.passwordResetEmailEnabled)}
            ${renderToggle('ee-cfg-mkt-auto', 'Automated Recurring Marketing Scheduler', 'Checks eligible opted-in users and dispatches marketing mail automatically on the configured day cadence.', c.marketingAutoEnabled)}
          </div>
          <div class="ee-form-grid">
            <div class="ee-field">
              <label for="ee-cfg-interval">Send Marketing Every __ Days</label>
              <input id="ee-cfg-interval" type="number" min="1" max="365" class="ee-input" value="${esc(c.marketingIntervalDays)}" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-mkt-tpl">Recurring Marketing Template</label>
              <select id="ee-cfg-mkt-tpl" class="ee-select">
                ${marketingTemplates.map(t => `<option value="${esc(t.id)}" ${t.id === c.marketingTemplateId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
              </select>
            </div>
            <div class="ee-field">
              <label for="ee-cfg-audience">Default Marketing Audience</label>
              <select id="ee-cfg-audience" class="ee-select">
                <option value="all" ${c.marketingAudience === 'all' ? 'selected' : ''}>All Active Opted-In Users</option>
                <option value="customer" ${c.marketingAudience === 'customer' ? 'selected' : ''}>Customers Only</option>
                <option value="partner" ${c.marketingAudience === 'partner' ? 'selected' : ''}>Partners &amp; Chauffeurs Only</option>
              </select>
            </div>
          </div>
        </div>

        <div class="ee-card">
          <div class="ee-card-head">
            <h3 class="ee-card-title">2. Brand Identity &amp; SMTP Auth Code Settings</h3>
            <select id="ee-smtp-preset" class="ee-select" style="width:auto;min-width:175px;font-size:0.78rem;">
              <option value="">Quick SMTP Preset...</option>
              <option value="gmail">Gmail SMTP + App Code (587)</option>
              <option value="brevo">Brevo / Sendinblue SMTP (587)</option>
              <option value="sendgrid">SendGrid SMTP API (587)</option>
              <option value="cpanel">cPanel / Private Email TLS (465)</option>
            </select>
          </div>
          <div class="ee-form-grid" style="margin-bottom:14px;">
            <div class="ee-field">
              <label for="ee-cfg-brand">Brand Name</label>
              <input id="ee-cfg-brand" class="ee-input" value="${esc(c.brandName || 'Rownaa')}" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-sender-name">Sender Display Name</label>
              <input id="ee-cfg-sender-name" class="ee-input" value="${esc(c.senderName || 'Rownaa Concierge')}" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-sender-email">Sender Email Address</label>
              <input id="ee-cfg-sender-email" type="email" class="ee-input" value="${esc(c.senderEmail || '')}" placeholder="concierge@rownaa.com" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-smtp-host">SMTP Host</label>
              <input id="ee-cfg-smtp-host" class="ee-input" value="${esc(c.smtpHost || '')}" placeholder="${esc(c.envSmtpHost || 'smtp.gmail.com')}" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-smtp-port">SMTP Port</label>
              <input id="ee-cfg-smtp-port" type="number" class="ee-input" value="${esc(c.smtpPort || 587)}" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-smtp-user">SMTP Username / Email</label>
              <input id="ee-cfg-smtp-user" class="ee-input" value="${esc(c.smtpUser || '')}" placeholder="noreply@rownaa.com" />
            </div>
            <div class="ee-field">
              <label for="ee-cfg-smtp-pass">SMTP Auth Code / App Password ${c.hasSmtpPassOverride ? '(Encrypted Ready)' : ''}</label>
              <input id="ee-cfg-smtp-pass" type="password" class="ee-input" value="" placeholder="${c.hasSmtpPassOverride ? 'Leave blank to keep saved SMTP code' : '16-digit Gmail App Password or API Key'}" />
            </div>
            <div class="ee-field" style="justify-content:flex-end;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:10px 0;">
                <input id="ee-cfg-smtp-secure" type="checkbox" ${c.smtpSecure ? 'checked' : ''} />
                <span>Use TLS/SSL (Port 465)</span>
              </label>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-subtle);">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary" id="ee-btn-save-config"><i class="ph ph-floppy-disk"></i> Save Email Config &amp; SMTP Code</button>
              <button type="button" class="btn btn-outline" id="ee-btn-verify-smtp"><i class="ph ph-plugs-connected"></i> Verify SMTP Connection</button>
            </div>
            <span style="font-size:0.75rem;color:var(--text-tertiary);">AES-256-GCM encrypted in platform_settings.</span>
          </div>

          <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-subtle);">
            <div class="ee-card-title" style="font-size:0.94rem;margin-bottom:10px;">Instant Marketing Broadcast Launcher</div>
            <div class="ee-form-grid">
              <div class="ee-field">
                <label for="ee-camp-tpl">Campaign Template</label>
                <select id="ee-camp-tpl" class="ee-select">
                  ${marketingTemplates.map(t => `<option value="${esc(t.id)}" ${t.id === c.marketingTemplateId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                </select>
              </div>
              <div class="ee-field">
                <label for="ee-camp-aud">Target Audience</label>
                <select id="ee-camp-aud" class="ee-select">
                  <option value="all">All Opted-In Users</option>
                  <option value="customer">Customers Only</option>
                  <option value="partner">Partners &amp; Chauffeurs Only</option>
                </select>
              </div>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;">
              <button type="button" class="btn btn-outline" id="ee-btn-launch-due">Send to Interval-Due Users</button>
              <button type="button" class="btn btn-primary" id="ee-btn-launch-now"><i class="ph ph-megaphone"></i> Broadcast Campaign Now</button>
            </div>
          </div>
        </div>
      </div>

      <div class="ee-card">
        <div class="ee-card-head">
          <div>
            <h3 class="ee-card-title">3. Creative XHTML Email Template Studio &amp; Live Split Preview</h3>
            <div style="font-size:0.76rem;color:var(--text-tertiary);margin-top:2px;">Responsive XHTML 1.0 Transitional templates with Noir Luxury &amp; Editorial Pastel card layouts.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="ee-test-email" type="email" class="ee-input" style="width:220px;" placeholder="Test recipient email..." value="${esc(c.senderEmail || '')}" />
            <button type="button" class="btn btn-outline" id="ee-btn-send-test"><i class="ph ph-paper-plane-right"></i> Send Test Email</button>
          </div>
        </div>

        <div class="ee-tpl-tabs">
          ${state.templates.map(t => `
            <button type="button" class="ee-tpl-btn ${t.id === tpl.id ? 'active' : ''}" data-ee-tpl="${esc(t.id)}">
              <span>${esc(t.name)}</span>
            </button>
          `).join('')}
        </div>

        <div class="ee-studio">
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="font-size:0.9rem;">Editing: ${esc(tpl.name || tpl.id)}</strong>
              ${themeBadge(tpl.designStyle)}
            </div>
            <div class="ee-form-grid">
              <div class="ee-field">
                <label for="ee-tpl-theme">Visual Design Theme</label>
                <select id="ee-tpl-theme" class="ee-select">
                  <option value="noir_luxury" ${tpl.designStyle === 'noir_luxury' ? 'selected' : ''}>Noir Luxury (Black &amp; Bold CTA)</option>
                  <option value="editorial_pastel" ${tpl.designStyle === 'editorial_pastel' ? 'selected' : ''}>Editorial Pastel (Multi-Card Showcase)</option>
                  <option value="security_vault" ${tpl.designStyle === 'security_vault' ? 'selected' : ''}>Security Vault (High-Contrast OTP)</option>
                </select>
              </div>
              <div class="ee-field">
                <label for="ee-tpl-badge">Top Badge Text</label>
                <input id="ee-tpl-badge" class="ee-input" value="${esc(tpl.badgeText || '')}" />
              </div>
            </div>
            <div class="ee-field">
              <label for="ee-tpl-subject">Email Subject (supports {{firstName}}, {{brandName}}, {{code}}, {{promoCode}})</label>
              <input id="ee-tpl-subject" class="ee-input" value="${esc(tpl.subject || '')}" />
            </div>
            <div class="ee-field">
              <label for="ee-tpl-preheader">Preheader Summary Text</label>
              <input id="ee-tpl-preheader" class="ee-input" value="${esc(tpl.preheader || '')}" />
            </div>
            <div class="ee-field">
              <label for="ee-tpl-promo">Promo / Highlight Code</label>
              <input id="ee-tpl-promo" class="ee-input" value="${esc(tpl.promoCode || '')}" placeholder="ROWNAA25" />
            </div>
            <div class="ee-field">
              <label for="ee-tpl-headline">Headline</label>
              <input id="ee-tpl-headline" class="ee-input" value="${esc(tpl.headline || '')}" />
            </div>
            <div class="ee-field">
              <label for="ee-tpl-subheadline">Subheadline</label>
              <input id="ee-tpl-subheadline" class="ee-input" value="${esc(tpl.subheadline || '')}" />
            </div>
            <div class="ee-form-grid">
              <div class="ee-field">
                <label for="ee-tpl-cta-text">CTA Button Label</label>
                <input id="ee-tpl-cta-text" class="ee-input" value="${esc(tpl.ctaText || '')}" />
              </div>
              <div class="ee-field">
                <label for="ee-tpl-cta-url">CTA Destination URL</label>
                <input id="ee-tpl-cta-url" class="ee-input" value="${esc(tpl.ctaUrl || '')}" />
              </div>
            </div>
            <div class="ee-form-grid">
              <div class="ee-field">
                <label for="ee-tpl-accent">Accent Color</label>
                <input id="ee-tpl-accent" type="color" class="ee-input" style="height:38px;padding:3px;" value="${esc(tpl.accentColor || '#d4ff00')}" />
              </div>
              <div class="ee-field">
                <label for="ee-tpl-hero">Hero Banner Image URL</label>
                <input id="ee-tpl-hero" class="ee-input" value="${esc(tpl.heroImageUrl || '')}" placeholder="https://..." />
              </div>
            </div>
            <div class="ee-field">
              <label for="ee-tpl-body">Main Body Copy</label>
              <textarea id="ee-tpl-body" class="ee-textarea">${esc(tpl.bodyText || '')}</textarea>
            </div>
            <div class="ee-field">
              <label for="ee-tpl-custom-html">Custom XHTML Email Code Override (Optional — leave blank for built-in PC/Mobile studio layout)</label>
              <textarea id="ee-tpl-custom-html" class="ee-textarea" style="font-family:monospace;font-size:0.76rem;min-height:86px;" placeholder="Optional full XHTML code supporting {{firstName}}, {{code}}, {{promoCode}}, {{unsubscribeUrl}}...">${esc(parsedCustomHtml)}</textarea>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:0.82rem;cursor:pointer;">
              <input id="ee-tpl-active" type="checkbox" ${tpl.isEnabled !== 0 && tpl.isEnabled !== false ? 'checked' : ''} />
              <span>Template Active</span>
            </label>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline" id="ee-btn-preview-live"><i class="ph ph-eye"></i> Update Live Preview</button>
              <button type="button" class="btn btn-primary" id="ee-btn-save-tpl"><i class="ph ph-check-circle"></i> Save Template Changes</button>
            </div>
          </div>

          <div class="ee-preview-shell">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div style="font-size:0.8rem;color:var(--text-secondary);">
                <strong>Subject:</strong> <span id="ee-preview-subject">${esc((state.previewData && state.previewData.subject) || tpl.subject || '')}</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn ${state.previewMode === 'desktop' ? 'btn-primary' : 'btn-outline'}" style="padding:5px 10px;font-size:0.75rem;" data-ee-viewport="desktop">PC 600px</button>
                <button type="button" class="btn ${state.previewMode === 'mobile' ? 'btn-primary' : 'btn-outline'}" style="padding:5px 10px;font-size:0.75rem;" data-ee-viewport="mobile">Mobile 375px</button>
                <a class="btn btn-outline" style="padding:5px 10px;font-size:0.75rem;" target="_blank" rel="noopener noreferrer" href="/api/email/view/${encodeURIComponent(tpl.id || 'welcome')}">View in Browser</a>
              </div>
            </div>
            <div class="ee-preview-frame-wrap">
              <iframe id="ee-preview-iframe" title="Email HTML Live Preview" sandbox="allow-same-origin" class="ee-preview-iframe" style="width:${state.previewMode === 'mobile' ? '375px' : '620px'};max-width:100%;"></iframe>
            </div>
          </div>
        </div>
      </div>

      <div class="ee-card">
        <div class="ee-card-head">
          <h3 class="ee-card-title">4. Email Engine Delivery Logs &amp; XHTML Archive</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="ee-log-purpose" class="ee-select" style="width:180px;">
              <option value="all" ${state.logFilterPurpose === 'all' ? 'selected' : ''}>All Purposes</option>
              <option value="login_otp" ${state.logFilterPurpose === 'login_otp' ? 'selected' : ''}>Login OTP</option>
              <option value="welcome" ${state.logFilterPurpose === 'welcome' ? 'selected' : ''}>First-Time Welcome</option>
              <option value="password_reset" ${state.logFilterPurpose === 'password_reset' ? 'selected' : ''}>Password Reset</option>
              <option value="email_verification" ${state.logFilterPurpose === 'email_verification' ? 'selected' : ''}>Email Verification</option>
              <option value="marketing" ${state.logFilterPurpose === 'marketing' ? 'selected' : ''}>Marketing Campaigns</option>
              <option value="test" ${state.logFilterPurpose === 'test' ? 'selected' : ''}>Test Sends</option>
            </select>
            <select id="ee-log-status" class="ee-select" style="width:170px;">
              <option value="all" ${state.logFilterStatus === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="Delivered" ${state.logFilterStatus === 'Delivered' ? 'selected' : ''}>SMTP Delivered</option>
              <option value="Logged (SMTP Unconfigured)" ${state.logFilterStatus === 'Logged (SMTP Unconfigured)' ? 'selected' : ''}>Sandbox Logged</option>
              <option value="Failed" ${state.logFilterStatus === 'Failed' ? 'selected' : ''}>Failed</option>
            </select>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Recipient</th>
                <th>Purpose</th>
                <th>Template</th>
                <th>Subject</th>
                <th>Status</th>
                <th style="text-align:right;">Inspect</th>
              </tr>
            </thead>
            <tbody>
              ${state.logs.length ? state.logs.map(l => {
                const stCls = l.status === 'Delivered' ? 'ee-badge-sent' : (l.status === 'Failed' ? 'ee-badge-err' : 'ee-badge-sim');
                return `
                  <tr>
                    <td style="font-size:0.78rem;color:var(--text-secondary);white-space:nowrap;">${esc(fmtDate(l.createdAt))}</td>
                    <td style="font-weight:600;">${esc(l.recipient)}</td>
                    <td><span class="ee-pill">${esc(purposeLabel(l.purpose))}</span></td>
                    <td style="font-size:0.8rem;color:var(--text-secondary);">${esc(l.templateId || '—')}</td>
                    <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(l.subject)}</td>
                    <td><span class="${stCls}">${esc(l.status)}</span></td>
                    <td style="text-align:right;">
                      <button type="button" class="btn btn-outline" style="padding:4px 10px;font-size:0.74rem;" data-ee-inspect-log="${esc(l.id)}">View HTML</button>
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--text-tertiary);padding:24px;">No email dispatches recorded for this filter yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div id="ee-log-modal" style="display:none;position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.78);align-items:center;justify-content:center;padding:20px;">
        <div style="background:var(--bg-surface);border:1px solid var(--border-strong);border-radius:14px;width:100%;max-width:720px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden;">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--border-strong);">
            <strong id="ee-log-modal-title">Email Render Snapshot</strong>
            <button type="button" id="ee-log-modal-close" class="btn btn-outline" style="padding:4px 10px;">Close</button>
          </div>
          <div style="padding:12px;background:#14171c;overflow:auto;">
            <iframe id="ee-log-modal-iframe" sandbox="allow-same-origin" style="width:100%;height:520px;border:none;border-radius:8px;background:#fff;"></iframe>
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function renderToggle(id, title, desc, checked) {
    return `
      <label class="ee-toggle-row" for="${esc(id)}" style="cursor:pointer;">
        <div>
          <div class="ee-toggle-title">${esc(title)}</div>
          <div class="ee-toggle-desc">${esc(desc)}</div>
        </div>
        <input id="${esc(id)}" type="checkbox" ${checked ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
      </label>
    `;
  }

  function collectTemplateForm() {
    return {
      designStyle: document.getElementById('ee-tpl-theme').value,
      badgeText: document.getElementById('ee-tpl-badge').value,
      subject: document.getElementById('ee-tpl-subject').value,
      preheader: document.getElementById('ee-tpl-preheader').value,
      promoCode: document.getElementById('ee-tpl-promo').value,
      headline: document.getElementById('ee-tpl-headline').value,
      subheadline: document.getElementById('ee-tpl-subheadline').value,
      ctaText: document.getElementById('ee-tpl-cta-text').value,
      ctaUrl: document.getElementById('ee-tpl-cta-url').value,
      accentColor: document.getElementById('ee-tpl-accent').value,
      heroImageUrl: document.getElementById('ee-tpl-hero').value,
      bodyText: document.getElementById('ee-tpl-body').value,
      customHtml: document.getElementById('ee-tpl-custom-html') ? document.getElementById('ee-tpl-custom-html').value : '',
      isEnabled: document.getElementById('ee-tpl-active').checked
    };
  }

  function bindEvents() {
    const refreshBtn = document.getElementById('ee-btn-refresh');
    if (refreshBtn) refreshBtn.onclick = () => loadAllData();

    const presetSel = document.getElementById('ee-smtp-preset');
    if (presetSel) {
      presetSel.onchange = () => {
        const presets = {
          gmail: { host: 'smtp.gmail.com', port: 587, secure: false },
          brevo: { host: 'smtp-relay.brevo.com', port: 587, secure: false },
          sendgrid: { host: 'smtp.sendgrid.net', port: 587, secure: false, user: 'apikey' },
          cpanel: { host: 'mail.yourdomain.com', port: 465, secure: true }
        };
        const p = presets[presetSel.value];
        if (!p) return;
        document.getElementById('ee-cfg-smtp-host').value = p.host;
        document.getElementById('ee-cfg-smtp-port').value = p.port;
        document.getElementById('ee-cfg-smtp-secure').checked = p.secure;
        if (p.user) document.getElementById('ee-cfg-smtp-user').value = p.user;
        notify('Applied ' + presetSel.value.toUpperCase() + ' SMTP settings. Enter username + SMTP code and click Verify/Save.');
      };
    }

    const verifySmtpBtn = document.getElementById('ee-btn-verify-smtp');
    if (verifySmtpBtn) {
      verifySmtpBtn.onclick = async () => {
        try {
          verifySmtpBtn.disabled = true;
          verifySmtpBtn.textContent = 'Verifying...';
          const overrides = {
            smtpHost: document.getElementById('ee-cfg-smtp-host').value.trim(),
            smtpPort: Number(document.getElementById('ee-cfg-smtp-port').value) || 587,
            smtpSecure: document.getElementById('ee-cfg-smtp-secure').checked,
            smtpUser: document.getElementById('ee-cfg-smtp-user').value.trim()
          };
          const passVal = document.getElementById('ee-cfg-smtp-pass').value;
          if (passVal) overrides.smtpPass = passVal;
          const res = await apiFetch('/api/email/smtp/verify', { method: 'POST', body: overrides });
          notify(res.message || 'SMTP probe complete.', !res.ok);
        } catch (err) {
          notify('SMTP verify failed: ' + err.message, true);
        } finally {
          verifySmtpBtn.disabled = false;
          verifySmtpBtn.innerHTML = '<i class="ph ph-plugs-connected"></i> Verify SMTP Connection';
        }
      };
    }

    const saveCfgBtn = document.getElementById('ee-btn-save-config');
    if (saveCfgBtn) {
      saveCfgBtn.onclick = async () => {
        try {
          saveCfgBtn.disabled = true;
          const payload = {
            enabled: document.getElementById('ee-cfg-enabled').checked,
            loginCodeEnabled: document.getElementById('ee-cfg-logingate').checked,
            requireLoginCodeGate: document.getElementById('ee-cfg-logingate').checked,
            welcomeEmailEnabled: document.getElementById('ee-cfg-welcome').checked,
            passwordResetEmailEnabled: document.getElementById('ee-cfg-reset').checked,
            marketingAutoEnabled: document.getElementById('ee-cfg-mkt-auto').checked,
            marketingIntervalDays: Number(document.getElementById('ee-cfg-interval').value) || 7,
            marketingTemplateId: document.getElementById('ee-cfg-mkt-tpl').value,
            marketingAudience: document.getElementById('ee-cfg-audience').value,
            brandName: document.getElementById('ee-cfg-brand').value.trim(),
            senderName: document.getElementById('ee-cfg-sender-name').value.trim(),
            senderEmail: document.getElementById('ee-cfg-sender-email').value.trim(),
            smtpHost: document.getElementById('ee-cfg-smtp-host').value.trim(),
            smtpPort: Number(document.getElementById('ee-cfg-smtp-port').value) || 587,
            smtpSecure: document.getElementById('ee-cfg-smtp-secure').checked,
            smtpUser: document.getElementById('ee-cfg-smtp-user').value.trim()
          };
          const passVal = document.getElementById('ee-cfg-smtp-pass').value;
          if (passVal) payload.smtpPass = passVal;
          const res = await apiFetch('/api/email/config', { method: 'PUT', body: payload });
          state.config = res.config;
          state.stats = res.stats;
          notify('Email Engine settings saved cleanly.');
          renderUI();
          await loadTemplatePreview(state.selectedTemplateId);
        } catch (err) {
          notify('Save failed: ' + err.message, true);
        } finally {
          saveCfgBtn.disabled = false;
        }
      };
    }

    document.querySelectorAll('[data-ee-tpl]').forEach(btn => {
      btn.onclick = async () => {
        state.selectedTemplateId = btn.getAttribute('data-ee-tpl');
        renderUI();
        await loadTemplatePreview(state.selectedTemplateId);
      };
    });

    const previewBtn = document.getElementById('ee-btn-preview-live');
    if (previewBtn) {
      previewBtn.onclick = () => loadTemplatePreview(state.selectedTemplateId, collectTemplateForm());
    }

    const saveTplBtn = document.getElementById('ee-btn-save-tpl');
    if (saveTplBtn) {
      saveTplBtn.onclick = async () => {
        try {
          saveTplBtn.disabled = true;
          const payload = collectTemplateForm();
          const res = await apiFetch(`/api/email/templates/${encodeURIComponent(state.selectedTemplateId)}`, {
            method: 'PUT',
            body: payload
          });
          const idx = state.templates.findIndex(t => t.id === state.selectedTemplateId);
          if (idx >= 0 && res.template) state.templates[idx] = res.template;
          notify('Email template saved.');
          await loadTemplatePreview(state.selectedTemplateId);
        } catch (err) {
          notify('Template save failed: ' + err.message, true);
        } finally {
          saveTplBtn.disabled = false;
        }
      };
    }

    const testBtn = document.getElementById('ee-btn-send-test');
    if (testBtn) {
      testBtn.onclick = async () => {
        const to = document.getElementById('ee-test-email').value.trim();
        if (!to) {
          notify('Enter a recipient email address first.', true);
          return;
        }
        try {
          testBtn.disabled = true;
          const res = await apiFetch('/api/email/test', {
            method: 'POST',
            body: { templateId: state.selectedTemplateId, to }
          });
          notify(res.message || `Test email processed for ${to}`);
          await loadAllData();
        } catch (err) {
          notify('Test send failed: ' + err.message, true);
        } finally {
          testBtn.disabled = false;
        }
      };
    }

    const launchDue = async () => {
      try {
        const tplId = document.getElementById('ee-camp-tpl').value;
        const audience = document.getElementById('ee-camp-aud').value;
        const res = await apiFetch('/api/email/campaigns/send', {
          method: 'POST',
          body: { templateId: tplId, audience, mode: 'due_only' }
        });
        notify(`Due marketing cycle complete: ${res.dispatched}/${res.totalTargeted} targeted dispatched (${res.delivered} SMTP delivered).`);
        await loadAllData();
      } catch (err) {
        notify('Marketing cycle failed: ' + err.message, true);
      }
    };

    const runDueTopBtn = document.getElementById('ee-btn-run-due');
    if (runDueTopBtn) runDueTopBtn.onclick = launchDue;
    const launchDueBtn = document.getElementById('ee-btn-launch-due');
    if (launchDueBtn) launchDueBtn.onclick = launchDue;

    const launchNowBtn = document.getElementById('ee-btn-launch-now');
    if (launchNowBtn) {
      launchNowBtn.onclick = async () => {
        try {
          launchNowBtn.disabled = true;
          const tplId = document.getElementById('ee-camp-tpl').value;
          const audience = document.getElementById('ee-camp-aud').value;
          const res = await apiFetch('/api/email/campaigns/send', {
            method: 'POST',
            body: { templateId: tplId, audience, mode: 'broadcast_now' }
          });
          notify(`Broadcast sent: ${res.dispatched}/${res.totalTargeted} users (${res.delivered} SMTP delivered).`);
          await loadAllData();
        } catch (err) {
          notify('Broadcast failed: ' + err.message, true);
        } finally {
          launchNowBtn.disabled = false;
        }
      };
    }

    document.querySelectorAll('[data-ee-viewport]').forEach(btn => {
      btn.onclick = () => {
        state.previewMode = btn.getAttribute('data-ee-viewport');
        document.querySelectorAll('[data-ee-viewport]').forEach(b => {
          const active = b.getAttribute('data-ee-viewport') === state.previewMode;
          b.className = active ? 'btn btn-primary' : 'btn btn-outline';
        });
        const iframe = document.getElementById('ee-preview-iframe');
        if (iframe) iframe.style.width = state.previewMode === 'mobile' ? '375px' : '620px';
      };
    });

    const pFilter = document.getElementById('ee-log-purpose');
    if (pFilter) pFilter.onchange = () => { state.logFilterPurpose = pFilter.value; loadAllData(); };
    const sFilter = document.getElementById('ee-log-status');
    if (sFilter) sFilter.onchange = () => { state.logFilterStatus = sFilter.value; loadAllData(); };

    document.querySelectorAll('[data-ee-inspect-log]').forEach(btn => {
      btn.onclick = async () => {
        const logId = btn.getAttribute('data-ee-inspect-log');
        try {
          const res = await apiFetch(`/api/email/logs/${encodeURIComponent(logId)}`);
          const modal = document.getElementById('ee-log-modal');
          const title = document.getElementById('ee-log-modal-title');
          const frame = document.getElementById('ee-log-modal-iframe');
          if (title && res.log) title.textContent = `${res.log.subject} — ${res.log.recipient}`;
          if (frame) {
            frame.srcdoc = (res.log && res.log.htmlPreview) || '<p style="font-family:sans-serif;padding:24px;">No archived HTML snapshot stored for this log entry.</p>';
          }
          if (modal) modal.style.display = 'flex';
        } catch (err) {
          notify('Could not inspect log HTML: ' + err.message, true);
        }
      };
    });

    const closeModalBtn = document.getElementById('ee-log-modal-close');
    if (closeModalBtn) {
      closeModalBtn.onclick = () => {
        const modal = document.getElementById('ee-log-modal');
        if (modal) modal.style.display = 'none';
      };
    }
  }

  window.renderAdminEmailEngine = async function () {
    ensureShell();
    await loadAllData();
  };
})();
