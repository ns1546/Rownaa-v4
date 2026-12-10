/**
 * Rownaa Admin — Customer Journey, Funnel, Drop-Off ("Where They Fall") & CRM Outreach Engine
 */
(function () {
  'use strict';

  const state = {
    data: null,
    activeSubTab: 'incomplete',
    selectedSessionId: null,
    selectedCustomerId: null,
    selectedBookingId: null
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

  function formatDuration(sec) {
    const s = Math.max(0, Number(sec) || 0);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}m ${rem}s`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return 'N/A';
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return 'N/A';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function buildWhatsAppHref(phone, name, contextText) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 6) return null;
    const intl = digits.startsWith('01') && digits.length === 11
      ? `880${digits.slice(1)}`
      : (digits.startsWith('880') ? digits : digits);
    const msg = encodeURIComponent(
      `Hello ${name || 'there'}, this is Rownaa Concierge. We noticed you were checking ${contextText || 'a ride with us'} — can we help you complete your booking?`
    );
    return `https://wa.me/${intl}?text=${msg}`;
  }

  function buildTelHref(phone) {
    const clean = String(phone || '').replace(/[^\d+]/g, '');
    return clean.length >= 6 ? `tel:${clean}` : null;
  }

  function outreachBadge(status) {
    const st = String(status || 'uncontacted').toLowerCase();
    const map = {
      uncontacted: { cls: 'st-pending', label: 'Uncontacted' },
      contacted: { cls: 'st-ongoing', label: 'Contacted' },
      follow_up_needed: { cls: 'st-pending', label: 'Follow-Up' },
      recovered: { cls: 'st-approved', label: 'Recovered' },
      lost: { cls: 'st-rejected', label: 'Lost' }
    };
    const m = map[st] || map.uncontacted;
    return `<span class="status-badge ${m.cls}">${esc(m.label)}</span>`;
  }

  function outcomeBadge(outcome) {
    const o = String(outcome || 'active').toLowerCase();
    if (o === 'converted') return '<span class="status-badge st-approved">Ordered</span>';
    if (o === 'dropped') return '<span class="status-badge st-rejected">Fell / Dropped</span>';
    return '<span class="status-badge st-ongoing">Active Now</span>';
  }

  async function renderAdminCustomerAnalytics() {
    const panel = document.getElementById('pnl-cust-analytics');
    if (!panel) return;

    const sectionFilter = document.getElementById('ca-section-filter')?.value || 'all';
    const incompleteFilter = document.getElementById('ca-incomplete-filter')?.value || 'all';
    const hasContactOnly = Boolean(document.getElementById('ca-contact-only')?.checked);
    const search = document.getElementById('ca-search')?.value?.trim() || '';

    try {
      const qs = new URLSearchParams();
      if (sectionFilter !== 'all') qs.set('section', sectionFilter);
      if (incompleteFilter !== 'all') qs.set('incompleteType', incompleteFilter);
      if (hasContactOnly) qs.set('hasContact', 'true');
      if (search) qs.set('search', search);

      const res = await fetch(`/api/analytics/customers?${qs.toString()}`, {
        credentials: 'include',
        headers: authHeaders()
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      if (!json.success || !json.analytics) throw new Error(json.error || 'Invalid response');

      state.data = json.analytics;
      renderKPIs(state.data.summary);
      renderFunnel(state.data.funnel);
      renderSectionDrops(state.data.dropOffBySection);
      renderIncompleteInsights(state.data.incompleteStageBreakdown, state.data.topBottleneckRoutes);
      renderServiceAndReasons(state.data.dropOffByService, state.data.dropReasons, state.data.deviceBreakdown);
      renderActiveTable();
    } catch (err) {
      console.warn('[CustomerAnalytics] Load error:', err);
      const tbody = document.getElementById('ca-table-body');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--danger);padding:24px;">Unable to load customer analytics (${esc(err.message)}).</td></tr>`;
      }
    }
  }

  function renderKPIs(s = {}) {
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    set('ca-kpi-sessions', String(s.totalSessions || 0));
    set('ca-kpi-sessions-sub', `${s.activeSessions || 0} active · ${s.droppedSessions || 0} fell`);
    set('ca-kpi-incomplete', String(s.totalIncompleteOrders || 0));
    set('ca-kpi-incomplete-sub', `৳${Number(s.atRiskRevenue || 0).toLocaleString()} at risk · ${s.incompleteBookingsCount || 0} orders + ${s.abandonedCheckoutCartsCount || 0} carts`);
    set('ca-kpi-checkout-drop', `${s.checkoutDroppedCount || 0} (${s.checkoutDropRate || 0}%)`);
    set('ca-kpi-checkout-sub', `Out of ${s.checkoutStartedCount || 0} checkout starts`);
    set('ca-kpi-made-id', String(s.customersMadeIdNoOrder || 0));
    set('ca-kpi-made-id-sub', `Of ${s.totalRegisteredCustomers || 0} registered IDs`);
    set('ca-kpi-ordered', `${s.customersWhoOrdered || 0} (${s.overallConversionRate || 0}%)`);
    set('ca-kpi-ordered-sub', `${s.convertedSessions || 0} converted web sessions`);
    set('ca-kpi-recoverable', String(s.recoverableCheckoutLeads || 0));
    set('ca-kpi-recoverable-sub', `${s.recoveredLeadsCount || 0} recovered via outreach`);
  }

  function renderIncompleteInsights(pipeline = [], routes = []) {
    const pEl = document.getElementById('ca-incomplete-pipeline');
    if (pEl) {
      if (!pipeline.length) {
        pEl.innerHTML = '<div style="color:var(--text-tertiary);font-size:0.82rem;padding:12px;">Zero incomplete or stalled orders right now — pipeline healthy!</div>';
      } else {
        const badgeColor = cat => {
          if (['payment_abandoned', 'payment_failed', 'payment_proof_missing', 'pending_verification'].includes(cat)) return '#f87171';
          if (cat === 'abandoned_cart') return '#fbbf24';
          if (['awaiting_approval', 'unassigned_driver'].includes(cat)) return '#38bdf8';
          return 'var(--text-secondary)';
        };
        pEl.innerHTML = pipeline.map(item => `
          <div data-ca-cat="${esc(item.category)}" onclick="window.filterIncompleteByCategory(this.dataset.caCat)"
               style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 11px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:9px;margin-bottom:7px;font-size:0.8rem;"
               title="Click to filter Incomplete Orders to this stage">
            <div>
              <div style="font-weight:700;color:${badgeColor(item.category)};">${esc(item.label)}</div>
              <div style="font-size:0.72rem;color:var(--text-tertiary);">${item.withContact} contactable lead(s)</div>
            </div>
            <div style="text-align:right;white-space:nowrap;">
              <div style="font-weight:800;color:var(--text-primary);">${item.count} orders</div>
              <div style="font-size:0.72rem;color:var(--accent);font-weight:700;">৳${Number(item.amountAtRisk || 0).toLocaleString()}</div>
            </div>
          </div>
        `).join('');
      }
    }

    const rEl = document.getElementById('ca-bottleneck-routes');
    if (rEl) {
      if (!routes.length) {
        rEl.innerHTML = '<div style="color:var(--text-tertiary);font-size:0.82rem;padding:12px;">No route-level drop-offs captured yet.</div>';
      } else {
        rEl.innerHTML = routes.map(rt => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;background:var(--bg-elevated);border-radius:8px;margin-bottom:6px;font-size:0.8rem;">
            <span style="color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(rt.route)}</span>
            <span style="white-space:nowrap;font-weight:700;color:#f87171;">${rt.count} fell · <span style="color:var(--accent);">৳${Number(rt.amountAtRisk || 0).toLocaleString()}</span></span>
          </div>
        `).join('');
      }
    }
  }

  window.filterIncompleteByCategory = function (cat) {
    const sel = document.getElementById('ca-incomplete-filter');
    if (sel) {
      if (['payment_abandoned', 'payment_failed', 'pending_verification', 'payment_proof_missing'].includes(cat)) sel.value = 'payment_issue';
      else if (['awaiting_approval', 'unassigned_driver'].includes(cat)) sel.value = 'stalled_dispatch';
      else if (cat === 'abandoned_cart') sel.value = 'abandoned_cart';
      else if (cat === 'cancelled_pre_trip') sel.value = 'cancelled_pre_trip';
      else sel.value = 'all';
    }
    state.activeSubTab = 'incomplete';
    document.querySelectorAll('#ca-sub-tabs .pt-item').forEach((t, idx) => t.classList.toggle('active', idx === 0));
    renderAdminCustomerAnalytics();
  };

  function renderFunnel(funnel = []) {
    const el = document.getElementById('ca-funnel-chart');
    if (!el) return;
    if (!funnel.length || funnel[0].reached === 0) {
      el.innerHTML = '<div style="color:var(--text-tertiary);font-size:0.84rem;padding:20px;text-align:center;">No customer funnel sessions tracked yet. As visitors browse, enter checkout, and sign up, each step conversion &amp; drop rate appears here automatically.</div>';
      return;
    }
    const maxVal = Math.max(1, funnel[0].reached);
    el.innerHTML = funnel.map(step => {
      const widthPct = Math.max(6, Math.round((step.reached / maxVal) * 100));
      const isCheckout = step.rank >= 4 && step.rank <= 7;
      const barColor = step.stage === 'order_placed'
        ? 'var(--success)'
        : (isCheckout ? '#f59e0b' : 'var(--accent)');
      return `
        <div style="margin-bottom:11px;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.8rem;margin-bottom:4px;gap:8px;">
            <span style="font-weight:700;color:var(--text-primary);">${step.rank}. ${esc(step.label)}</span>
            <span style="display:flex;align-items:center;gap:8px;white-space:nowrap;">
              <strong style="color:var(--text-primary);">${step.reached}</strong>
              <span style="color:var(--text-tertiary);font-size:0.74rem;">(${step.conversionFromPrev}% pass)</span>
              ${step.fellHere > 0 ? `<span style="background:rgba(239,68,68,0.16);color:#f87171;padding:1px 7px;border-radius:999px;font-size:0.7rem;font-weight:700;">${step.fellHere} fell here</span>` : ''}
            </span>
          </div>
          <div style="height:9px;background:rgba(255,255,255,0.06);border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${widthPct}%;background:${barColor};border-radius:999px;transition:width 0.3s ease;"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderSectionDrops(sections = []) {
    const el = document.getElementById('ca-section-drops');
    if (!el) return;
    if (!sections.length) {
      el.innerHTML = '<div style="color:var(--text-tertiary);font-size:0.84rem;padding:20px;text-align:center;">No drop-offs recorded yet.</div>';
      return;
    }
    el.innerHTML = sections.slice(0, 8).map(sec => `
      <div data-ca-sec="${esc(sec.section)}" onclick="window.filterAnalyticsBySection(this.dataset.caSec)"
           style="cursor:pointer;padding:10px 12px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border-subtle);margin-bottom:8px;transition:border-color 0.15s;"
           title="Click to filter customers who fell in this section">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="font-weight:700;font-size:0.82rem;color:var(--text-primary);">${esc(sec.label)}</div>
          <div style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
            <span style="font-size:0.78rem;font-weight:800;color:#f87171;">${sec.count} fell</span>
            <span style="font-size:0.72rem;color:var(--text-tertiary);">(${sec.sharePct}%)</span>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;font-size:0.72rem;color:var(--text-tertiary);">
          <span>Page: <code>${esc(sec.page)}</code> · <strong style="color:var(--accent);">${sec.withContact} contactable</strong></span>
          ${sec.sampleErrors && sec.sampleErrors.length ? `<span style="color:#fbbf24;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">⚠ ${esc(sec.sampleErrors[0])}</span>` : ''}
        </div>
      </div>
    `).join('');
  }

  function renderServiceAndReasons(services = [], reasons = [], devices = []) {
    const svcEl = document.getElementById('ca-service-drops');
    if (svcEl) {
      if (!services.length) {
        svcEl.innerHTML = '<div style="color:var(--text-tertiary);font-size:0.82rem;padding:12px;">No checkout service data yet.</div>';
      } else {
        svcEl.innerHTML = services.map(sv => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:var(--bg-elevated);border-radius:8px;margin-bottom:6px;font-size:0.8rem;">
            <strong style="color:var(--text-primary);text-transform:capitalize;">${esc(sv.service)}</strong>
            <span style="color:var(--text-secondary);">
              ${sv.starts} checkout · <span style="color:var(--success);font-weight:700;">${sv.converted} booked</span> ·
              <span style="color:#f87171;font-weight:700;">${sv.dropped} fell (${sv.dropRate}%)</span>
            </span>
          </div>
        `).join('');
      }
    }

    const reasonEl = document.getElementById('ca-reasons-list');
    if (reasonEl) {
      const devicePills = (devices || []).map(d =>
        `<span style="background:rgba(255,255,255,0.06);padding:4px 10px;border-radius:999px;font-size:0.74rem;color:var(--text-secondary);">
          ${esc(d.device)}: <b>${d.sessions}</b> (${d.converted} booked / ${d.dropped} fell)
        </span>`
      ).join(' ');

      const reasonsHtml = !reasons.length
        ? '<div style="color:var(--text-tertiary);font-size:0.82rem;padding:8px 0;">No friction signals captured yet.</div>'
        : reasons.slice(0, 6).map(r => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;background:var(--bg-elevated);border-radius:8px;margin-bottom:6px;font-size:0.8rem;">
              <span style="color:var(--text-primary);">${esc(r.reason)}</span>
              <span style="font-weight:700;color:#fbbf24;">${r.count} (${r.sharePct}%)</span>
            </div>
          `).join('');

      reasonEl.innerHTML = reasonsHtml + (devicePills ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;">${devicePills}</div>` : '');
    }
  }

  window.switchCustomerAnalyticsSubTab = function (tab, el) {
    state.activeSubTab = tab;
    document.querySelectorAll('#ca-sub-tabs .pt-item').forEach(t => t.classList.remove('active'));
    if (el) el.classList.add('active');
    renderActiveTable();
  };

  window.filterAnalyticsBySection = function (section) {
    const sel = document.getElementById('ca-section-filter');
    if (sel) {
      if (!Array.from(sel.options).some(o => o.value === section)) {
        const opt = document.createElement('option');
        opt.value = section;
        opt.textContent = section;
        sel.appendChild(opt);
      }
      sel.value = section;
    }
    state.activeSubTab = 'dropped';
    document.querySelectorAll('#ca-sub-tabs .pt-item').forEach(t => {
      const oc = t.getAttribute('onclick') || '';
      t.classList.toggle('active', oc.includes("'dropped'"));
    });
    renderAdminCustomerAnalytics();
  };

  function renderActiveTable() {
    const thead = document.getElementById('ca-table-head');
    const tbody = document.getElementById('ca-table-body');
    if (!thead || !tbody || !state.data) return;

    const tab = state.activeSubTab;
    const search = (document.getElementById('ca-search')?.value || '').trim().toLowerCase();

    if (tab === 'incomplete') {
      thead.innerHTML = `
        <tr>
          <th>Order / Cart Ref &amp; Customer</th>
          <th>Incomplete Stage &amp; Blocker</th>
          <th>Service, Vehicle &amp; Route</th>
          <th>Value at Risk</th>
          <th>Age &amp; Outreach</th>
          <th>Actions</th>
        </tr>`;
      let list = state.data.incompleteOrders || [];
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-tertiary);padding:24px;">No incomplete orders or abandoned checkout carts match your filters.</td></tr>';
        return;
      }
      tbody.innerHTML = list.map(o => {
        const tel = buildTelHref(o.customerPhone);
        const wa = buildWhatsAppHref(o.customerPhone, o.customerName, `${o.vehicle || o.service}${o.pickupLocation ? ' (' + o.pickupLocation + ')' : ''}`);
        const sevColor = o.severity === 'high' ? '#f87171' : (o.severity === 'medium' ? '#fbbf24' : 'var(--text-secondary)');
        const typePill = o.recordType === 'abandoned_cart'
          ? '<span class="status-badge st-pending">Abandoned Cart</span>'
          : `<span class="status-badge st-ongoing">${esc(o.bookingStatus || 'Booking')}</span>`;
        const ageText = o.ageMinutes >= 60 ? `${Math.floor(o.ageMinutes / 60)}h ${o.ageMinutes % 60}m` : `${o.ageMinutes || 0}m`;
        return `
          <tr>
            <td>
              <div style="font-weight:700;color:var(--text-primary);">
                ${o.customerId ? `<a href="/customer-profile.html?id=${encodeURIComponent(o.customerId)}" style="color:var(--text-primary);text-decoration:none;" title="Open Customer Profile">${esc(o.customerName)} <i class="ph ph-arrow-square-out" style="color:var(--accent);font-size:0.75rem;"></i></a>` : esc(o.customerName)}
                <span style="font-family:monospace;font-size:0.75rem;color:var(--accent);">${esc(o.orderRef)}</span>
              </div>
              <div style="font-size:0.76rem;font-family:monospace;color:${o.customerPhone ? 'var(--text-primary)' : 'var(--text-tertiary)'};">${esc(o.customerPhone || 'No phone')}</div>
              ${o.customerEmail ? `<div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(o.customerEmail)}</div>` : ''}
              <div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                ${typePill}
                ${o.driverName ? (o.driverId ? `<a href="/driver-profile.html?id=${encodeURIComponent(o.driverId)}" class="status-badge st-approved" style="text-decoration:none;" title="Open Driver Profile"><i class="ph ph-steering-wheel"></i> ${esc(o.driverName)}</a>` : `<span class="status-badge st-approved"><i class="ph ph-steering-wheel"></i> ${esc(o.driverName)}</span>`) : ''}
              </div>
            </td>
            <td style="font-size:0.78rem;">
              <div style="font-weight:800;color:${sevColor};">${esc(o.incompleteStageLabel)}</div>
              <div style="color:var(--text-secondary);margin-top:3px;">${esc(o.reasonOrError || '')}</div>
              ${o.transactionId ? `<div style="font-family:monospace;font-size:0.72rem;color:var(--accent);margin-top:2px;">TrxID: ${esc(o.transactionId)}</div>` : ''}
            </td>
            <td style="font-size:0.78rem;">
              <div style="color:var(--text-primary);font-weight:600;">${esc(o.vehicle || o.service)}</div>
              ${(o.pickupLocation || o.dropoffLocation) ? `<div style="color:var(--text-tertiary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(o.pickupLocation || '?')} → ${esc(o.dropoffLocation || '?')}</div>` : ''}
              <div style="font-size:0.71rem;color:var(--text-tertiary);margin-top:2px;">Pay: ${esc((o.paymentMethod || 'N/A').toUpperCase())}</div>
            </td>
            <td style="font-weight:800;color:var(--accent);font-size:0.9rem;">
              ${Number(o.amountAtRisk || 0) > 0 ? `৳${Number(o.amountAtRisk).toLocaleString()}` : '<span style="color:var(--text-tertiary);font-weight:500;">N/A</span>'}
            </td>
            <td style="font-size:0.76rem;">
              <div style="color:var(--text-secondary);">Idle ${esc(ageText)} · ${esc(o.deviceType || 'web')}</div>
              <div style="margin-top:4px;">${outreachBadge(o.outreachStatus)}</div>
            </td>
            <td>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                ${tel ? `<a class="btn btn-outline btn-sm" href="${esc(tel)}" title="Call Customer"><i class="ph ph-phone"></i></a>` : ''}
                ${wa ? `<a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp Customer" style="color:#4ade80;"><i class="ph ph-whatsapp-logo"></i></a>` : ''}
                ${(o.sessionId || o.customerId) ? `<button type="button" class="btn btn-primary btn-sm" data-sess-id="${esc(o.sessionId || '')}" data-cust-id="${esc(o.customerId || '')}" data-bkg-id="${esc(o.bookingId || '')}" onclick="window.openJourneyOutreachModal(this.dataset.sessId, this.dataset.custId, this.dataset.bkgId)"><i class="ph ph-chat-circle-text"></i> Recover</button>` : ''}
                ${o.bookingId ? `<button type="button" class="btn btn-outline btn-sm" onclick="switchTab('books')" title="Manage Booking in Dispatch"><i class="ph ph-calendar-check"></i></button>` : ''}
              </div>
            </td>
          </tr>
        `;
      }).join('');
      return;
    }

    if (tab === 'no_order') {
      thead.innerHTML = `
        <tr>
          <th>Customer (Made ID)</th>
          <th>Phone &amp; Email</th>
          <th>Verification</th>
          <th>Last Tracked Place</th>
          <th>Joined</th>
          <th>Outreach</th>
          <th>Actions</th>
        </tr>`;
      let list = state.data.customerSegments?.madeIdNeverOrdered || [];
      if (search) {
        list = list.filter(c => [c.name, c.phone, c.email, c.username, c.id, c.lastTrackedSectionLabel].some(v => v && String(v).toLowerCase().includes(search)));
      }
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-tertiary);padding:24px;">No registered customers with 0 orders match your filter.</td></tr>';
        return;
      }
      tbody.innerHTML = list.map(c => {
        const tel = buildTelHref(c.phone);
        const wa = buildWhatsAppHref(c.phone, c.name, c.vehicleInterest || c.serviceInterest || 'Rownaa ride booking');
        const safeId = esc(c.id);
        return `
          <tr>
            <td>
              <div style="font-weight:700;color:var(--text-primary);">${esc(c.name)}</div>
              <div style="font-size:0.72rem;color:var(--text-tertiary);font-family:monospace;">${safeId}</div>
            </td>
            <td style="font-size:0.8rem;">
              <div style="font-family:monospace;color:var(--text-primary);">${esc(c.phone || 'No phone')}</div>
              <div style="color:var(--text-tertiary);">${esc(c.email || 'No email')}</div>
            </td>
            <td>
              ${c.emailVerified
                ? '<span class="status-badge st-approved">Verified</span>'
                : '<span class="status-badge st-rejected">Unverified OTP</span>'}
            </td>
            <td style="font-size:0.8rem;">
              <div style="color:var(--text-primary);font-weight:600;">${esc(c.lastTrackedSectionLabel)}</div>
              ${c.lastError ? `<div style="color:#fbbf24;font-size:0.72rem;">⚠ ${esc(c.lastError)}</div>` : ''}
            </td>
            <td style="font-size:0.8rem;color:var(--text-tertiary);">${esc(formatRelativeTime(c.createdAt))}</td>
            <td>${outreachBadge(c.outreachStatus)}</td>
            <td>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                ${tel ? `<a class="btn btn-outline btn-sm" href="${esc(tel)}" title="Call"><i class="ph ph-phone"></i></a>` : ''}
                ${wa ? `<a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp" style="color:#4ade80;"><i class="ph ph-whatsapp-logo"></i></a>` : ''}
                <button type="button" class="btn btn-primary btn-sm" data-sess-id="${esc(c.latestSessionId || '')}" data-cust-id="${safeId}" onclick="window.openJourneyOutreachModal(this.dataset.sessId, this.dataset.custId)">
                  <i class="ph ph-chat-circle-text"></i> Contact
                </button>
                <button type="button" class="btn btn-outline btn-sm" data-cust-id="${safeId}" data-cust-name="${esc(c.name)}" data-cust-user="${esc(c.username || '')}" data-cust-phone="${esc(c.phone || '')}" onclick="viewCustomerDetails(this.dataset.custId, this.dataset.custName, this.dataset.custUser, this.dataset.custPhone)">360°</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
      return;
    }

    if (tab === 'ordered') {
      thead.innerHTML = `
        <tr>
          <th>Customer</th>
          <th>Contact</th>
          <th>Orders (Done / Cancel)</th>
          <th>Total Spend</th>
          <th>Last Service &amp; Route</th>
          <th>Last Order</th>
          <th>Actions</th>
        </tr>`;
      let list = state.data.customerSegments?.orderedCustomers || [];
      if (search) {
        list = list.filter(c => [c.name, c.phone, c.email, c.lastService, c.lastVehicle, c.lastRoute].some(v => v && String(v).toLowerCase().includes(search)));
      }
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-tertiary);padding:24px;">No ordered customers match your filter.</td></tr>';
        return;
      }
      tbody.innerHTML = list.map(c => {
        const tel = buildTelHref(c.phone);
        const wa = buildWhatsAppHref(c.phone, c.name, c.lastService || 'your Rownaa trip');
        const safeId = esc(c.id);
        return `
          <tr>
            <td>
              <div style="font-weight:700;color:var(--text-primary);">
                <a href="/customer-profile.html?id=${safeId}" style="color:var(--text-primary);text-decoration:none;" title="Open Customer Profile">${esc(c.name)} <i class="ph ph-arrow-square-out" style="color:var(--accent);font-size:0.75rem;"></i></a>
              </div>
              <div style="font-size:0.72rem;color:var(--text-tertiary);font-family:monospace;">${safeId}</div>
            </td>
            <td style="font-size:0.8rem;">
              <div style="font-family:monospace;color:var(--text-primary);">${esc(c.phone || 'N/A')}</div>
              <div style="color:var(--text-tertiary);">${esc(c.email || 'N/A')}</div>
            </td>
            <td style="font-size:0.82rem;">
              <span class="status-badge st-approved">${c.totalOrders} Order${c.totalOrders === 1 ? '' : 's'}</span>
              <div style="font-size:0.72rem;color:var(--text-tertiary);margin-top:3px;">${c.completedOrders} done · ${c.cancelledOrders} cancelled</div>
              ${c.lastDriverName ? `<div style="margin-top:4px;font-size:0.73rem;">Driver: ${c.lastDriverId ? `<a href="/driver-profile.html?id=${encodeURIComponent(c.lastDriverId)}" style="color:var(--accent);font-weight:700;text-decoration:none;"><i class="ph ph-steering-wheel"></i> ${esc(c.lastDriverName)}</a>` : esc(c.lastDriverName)}</div>` : ''}
            </td>
            <td style="font-weight:800;color:var(--accent);">৳${Number(c.totalSpent || 0).toLocaleString()}</td>
            <td style="font-size:0.78rem;">
              <div style="color:var(--text-primary);font-weight:600;">${esc(c.lastService || 'Ride')} ${c.lastVehicle ? `· ${esc(c.lastVehicle)}` : ''}</div>
              <div style="color:var(--text-tertiary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(c.lastRoute || '')}</div>
            </td>
            <td style="font-size:0.8rem;color:var(--text-tertiary);">${esc(formatRelativeTime(c.lastOrderAt))}</td>
            <td>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                ${tel ? `<a class="btn btn-outline btn-sm" href="${esc(tel)}" title="Call"><i class="ph ph-phone"></i></a>` : ''}
                ${wa ? `<a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp" style="color:#4ade80;"><i class="ph ph-whatsapp-logo"></i></a>` : ''}
                <button type="button" class="btn btn-outline btn-sm" data-cust-id="${safeId}" data-cust-name="${esc(c.name)}" data-cust-user="${esc(c.username || '')}" data-cust-phone="${esc(c.phone || '')}" onclick="viewCustomerDetails(this.dataset.custId, this.dataset.custName, this.dataset.custUser, this.dataset.custPhone)">360° Profile</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
      return;
    }

    // Default: 'dropped' or 'all_sessions'
    thead.innerHTML = `
      <tr>
        <th>Customer / Lead</th>
        <th>Where They Fell / Current Place</th>
        <th>Trip Intent &amp; Fare</th>
        <th>Friction / Reason</th>
        <th>Time &amp; Device</th>
        <th>Outreach</th>
        <th>Actions</th>
      </tr>`;

    let sessions = state.data.sessions || [];
    if (tab === 'dropped') {
      sessions = sessions.filter(s => s.effectiveOutcome === 'dropped' || (s.furthestStageRank >= 4 && s.effectiveOutcome !== 'converted'));
    }

    if (!sessions.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-tertiary);padding:24px;">No matching customer journey sessions found.</td></tr>';
      return;
    }

    tbody.innerHTML = sessions.map(s => {
      const tel = buildTelHref(s.displayPhone);
      const wa = buildWhatsAppHref(s.displayPhone, s.displayName, s.vehicleInterest || s.serviceInterest || 'your Rownaa booking');
      const safeSid = esc(s.sessionId);
      const safeCid = esc(s.customerId || '');
      return `
        <tr>
          <td>
            <div style="font-weight:700;color:var(--text-primary);">${esc(s.displayName)}</div>
            <div style="font-size:0.76rem;font-family:monospace;color:${s.displayPhone ? 'var(--accent)' : 'var(--text-tertiary)'};">
              ${esc(s.displayPhone || 'No phone captured')}
            </div>
            ${s.displayEmail ? `<div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(s.displayEmail)}</div>` : ''}
            <div style="margin-top:3px;">${outcomeBadge(s.effectiveOutcome)}</div>
          </td>
          <td style="font-size:0.8rem;">
            <div style="font-weight:700;color:#f87171;">${esc(s.lastSectionLabel)}</div>
            <div style="font-size:0.72rem;color:var(--text-tertiary);">Page: <code>${esc(s.currentPage || 'index.html')}</code> · Stage ${s.furthestStageRank}/8</div>
            ${s.lastError ? `<div style="font-size:0.72rem;color:#fbbf24;margin-top:3px;">⚠ ${esc(s.lastError)}</div>` : ''}
          </td>
          <td style="font-size:0.78rem;">
            <div style="color:var(--text-primary);font-weight:600;">${esc(s.vehicleInterest || s.serviceInterest || 'Browsing')}</div>
            ${(s.pickupInterest || s.dropoffInterest) ? `<div style="color:var(--text-tertiary);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(s.pickupInterest || '?')} → ${esc(s.dropoffInterest || '?')}</div>` : ''}
            ${s.estimatedFare ? `<div style="color:var(--accent);font-weight:700;margin-top:2px;">${esc(s.estimatedFare)}</div>` : ''}
          </td>
          <td style="font-size:0.78rem;color:var(--text-secondary);">
            ${esc(s.dropReason || s.inferredReason || 'Inactivity')}
          </td>
          <td style="font-size:0.76rem;color:var(--text-tertiary);">
            <div>${esc(formatRelativeTime(s.updatedAt))}</div>
            <div>${esc(formatDuration(s.durationSeconds))} · ${esc(s.deviceType || 'desktop')}</div>
          </td>
          <td>${outreachBadge(s.outreachStatus)}</td>
          <td>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${tel ? `<a class="btn btn-outline btn-sm" href="${esc(tel)}" title="Call Customer"><i class="ph ph-phone"></i></a>` : ''}
              ${wa ? `<a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp Customer" style="color:#4ade80;"><i class="ph ph-whatsapp-logo"></i></a>` : ''}
              <button type="button" class="btn btn-primary btn-sm" onclick="window.openJourneyOutreachModal('${safeSid}', '${safeCid}')">
                <i class="ph ph-magnifying-glass"></i> Inspect
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  window.openJourneyOutreachModal = async function (sessionId, customerId, bookingId) {
    state.selectedSessionId = sessionId || null;
    state.selectedCustomerId = customerId || null;
    state.selectedBookingId = bookingId || null;

    const modal = document.getElementById('modal-journey-inspector');
    if (!modal) return;
    modal.style.display = 'flex';

    const titleEl = document.getElementById('ji-title');
    const summaryEl = document.getElementById('ji-summary');
    const timelineEl = document.getElementById('ji-timeline');
    const quickLinksEl = document.getElementById('ji-quick-links');
    const statusSel = document.getElementById('ji-outreach-status');
    const reasonInp = document.getElementById('ji-drop-reason');
    const noteInp = document.getElementById('ji-admin-note');
    const msgInp = document.getElementById('ji-contact-msg');

    if (timelineEl) timelineEl.innerHTML = '<div style="padding:14px;color:var(--text-tertiary);">Loading journey steps...</div>';

    let session = null;
    let events = [];
    let customer = null;

    if (sessionId) {
      try {
        const res = await fetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}`, {
          credentials: 'include',
          headers: authHeaders()
        });
        if (res.ok) {
          const d = await res.json();
          session = d.session;
          events = d.events || [];
          customer = d.customer || null;
        }
      } catch (e) {
        console.warn('[JourneyInspector] Fetch error:', e);
      }
    } else if (customerId) {
      try {
        const res = await fetch(`/api/users/customers/${encodeURIComponent(customerId)}/profile`, {
          credentials: 'include',
          headers: authHeaders()
        });
        if (res.ok) {
          const d = await res.json();
          customer = d.profile?.customer || null;
          session = d.profile?.journeySessions?.[0] || null;
        }
      } catch (_) {}
    }

    const name = session?.leadName || customer?.name || 'Visitor / Lead';
    const phone = session?.leadPhone || customer?.phone || '';
    const email = session?.leadEmail || customer?.email || '';

    if (titleEl) titleEl.textContent = `${name} — Journey & Outreach`;
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
          <div><span style="font-size:0.7rem;color:var(--text-tertiary);display:block;">PHONE</span><strong style="font-family:monospace;">${esc(phone || 'Not captured')}</strong></div>
          <div><span style="font-size:0.7rem;color:var(--text-tertiary);display:block;">EMAIL</span><strong>${esc(email || 'Not captured')}</strong></div>
          <div><span style="font-size:0.7rem;color:var(--text-tertiary);display:block;">FELL / LAST PLACE</span><strong style="color:#f87171;">${esc(session?.lastSectionLabel || session?.lastSection || 'Registered Only')}</strong></div>
          <div><span style="font-size:0.7rem;color:var(--text-tertiary);display:block;">INTENT</span><strong>${esc(session?.vehicleInterest || session?.serviceInterest || 'N/A')} ${session?.estimatedFare ? `(${esc(session.estimatedFare)})` : ''}</strong></div>
        </div>
        ${(session?.pickupInterest || session?.dropoffInterest) ? `<div style="margin-top:8px;font-size:0.8rem;color:var(--text-secondary);">Route: <b>${esc(session.pickupInterest || '?')}</b> &rarr; <b>${esc(session.dropoffInterest || '?')}</b></div>` : ''}
        ${session?.lastError ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:rgba(245,158,11,0.12);color:#fbbf24;font-size:0.8rem;">⚠ Friction / Error: ${esc(session.lastError)}</div>` : ''}
      `;
    }

    if (quickLinksEl) {
      const tel = buildTelHref(phone);
      const wa = buildWhatsAppHref(phone, name, session?.vehicleInterest || session?.serviceInterest || 'Rownaa');
      quickLinksEl.innerHTML = [
        tel ? `<a class="btn btn-outline btn-sm" href="${esc(tel)}"><i class="ph ph-phone"></i> Call ${esc(phone)}</a>` : '',
        wa ? `<a class="btn btn-outline btn-sm" href="${esc(wa)}" target="_blank" rel="noopener" style="color:#4ade80;"><i class="ph ph-whatsapp-logo"></i> WhatsApp</a>` : '',
        email ? `<a class="btn btn-outline btn-sm" href="mailto:${esc(email)}"><i class="ph ph-envelope"></i> Email App</a>` : '',
        state.selectedCustomerId ? `<a class="btn btn-outline btn-sm" href="/customer-profile.html?id=${encodeURIComponent(state.selectedCustomerId)}"><i class="ph ph-user-circle"></i> Full Profile</a>` : ''
      ].filter(Boolean).join('') || '<span style="font-size:0.78rem;color:var(--text-tertiary);">No phone/email captured in this anonymous session.</span>';
    }

    if (statusSel) statusSel.value = session?.outreachStatus || 'uncontacted';
    if (reasonInp) reasonInp.value = session?.dropReason || '';
    if (noteInp) noteInp.value = session?.adminNote || '';
    if (msgInp && !msgInp.value) {
      msgInp.value = `Hi ${name}, we noticed you were booking ${session?.vehicleInterest || 'a ride'} on Rownaa. Reply or call us if you need any help or special pricing!`;
    }

    if (timelineEl) {
      if (!events.length) {
        timelineEl.innerHTML = '<div style="padding:12px;color:var(--text-tertiary);font-size:0.82rem;">No granular page/section breadcrumbs recorded for this record yet.</div>';
      } else {
        timelineEl.innerHTML = events.map((ev, idx) => `
          <div style="display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border-left:3px solid ${ev.eventType === 'error' ? '#f59e0b' : (ev.eventType === 'exit' ? '#ef4444' : (ev.eventType === 'conversion' ? '#10b981' : 'var(--accent)'))};background:var(--bg-elevated);border-radius:0 8px 8px 0;margin-bottom:6px;font-size:0.78rem;">
            <div>
              <div style="font-weight:700;color:var(--text-primary);">${idx + 1}. ${esc(ev.sectionLabel || ev.section)}</div>
              <div style="color:var(--text-tertiary);font-size:0.72rem;">${esc(ev.page)} · ${esc(ev.eventType)} ${ev.label ? `· ${esc(ev.label)}` : ''}</div>
            </div>
            <div style="color:var(--text-tertiary);font-size:0.7rem;white-space:nowrap;">${esc(formatRelativeTime(ev.createdAt))}</div>
          </div>
        `).join('');
      }
    }
  };

  window.closeJourneyOutreachModal = function () {
    const modal = document.getElementById('modal-journey-inspector');
    if (modal) modal.style.display = 'none';
  };

  window.saveJourneyOutreachUpdate = async function () {
    if (!state.selectedSessionId) {
      alert('No web session linked to update. Use Contact Dispatch to log a note on this customer.');
      return;
    }
    const outreachStatus = document.getElementById('ji-outreach-status')?.value || 'contacted';
    const dropReason = document.getElementById('ji-drop-reason')?.value?.trim() || '';
    const adminNote = document.getElementById('ji-admin-note')?.value?.trim() || '';

    try {
      const res = await fetch(`/api/analytics/sessions/${encodeURIComponent(state.selectedSessionId)}/outreach`, {
        method: 'PATCH',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ outreachStatus, dropReason, adminNote })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) {
        alert(d.error || 'Failed to update outreach status.');
        return;
      }
      alert('Follow-up status & reason saved!');
      await renderAdminCustomerAnalytics();
    } catch (_) {
      alert('Network error saving outreach status.');
    }
  };

  window.dispatchCustomerRecoveryMessage = async function () {
    const channel = document.getElementById('ji-contact-channel')?.value || 'sms';
    const message = document.getElementById('ji-contact-msg')?.value?.trim() || '';
    const dropReason = document.getElementById('ji-drop-reason')?.value?.trim() || undefined;
    const outreachStatus = document.getElementById('ji-outreach-status')?.value || 'contacted';
    const targetId = state.selectedCustomerId || state.selectedSessionId;

    if (!targetId) {
      alert('No customer or session selected.');
      return;
    }
    if (!message || message.length < 2) {
      alert('Please enter a message to send.');
      return;
    }

    try {
      const res = await fetch(`/api/analytics/customers/${encodeURIComponent(targetId)}/contact`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          channel,
          message,
          sessionId: state.selectedSessionId || undefined,
          dropReason,
          outreachStatus
        })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) {
        alert(d.error || 'Failed to send outreach message.');
        return;
      }
      alert(`Outreach logged & dispatched via ${channel.toUpperCase()}!`);
      await renderAdminCustomerAnalytics();
    } catch (_) {
      alert('Network error sending message.');
    }
  };

  window.exportCustomerAnalyticsCsv = function () {
    if (!state.data) return;
    let rows = [];
    let header = [];
    if (state.activeSubTab === 'incomplete') {
      header = ['Ref', 'Type', 'Customer Name', 'Phone', 'Email', 'Incomplete Stage', 'Vehicle/Service', 'Route', 'Value (BDT)', 'Blocker/Error', 'Outreach Status', 'Updated'];
      rows = (state.data.incompleteOrders || []).map(o => [
        o.orderRef, o.recordType, o.customerName, o.customerPhone || '', o.customerEmail || '',
        o.incompleteStageLabel, o.vehicle || o.service || '',
        `${o.pickupLocation || ''} -> ${o.dropoffLocation || ''}`,
        o.amountAtRisk || 0, o.reasonOrError || '', o.outreachStatus || 'uncontacted', o.updatedAt || o.createdAt || ''
      ]);
    } else if (state.activeSubTab === 'no_order') {
      header = ['Customer ID', 'Name', 'Phone', 'Email', 'Last Place', 'Outreach Status', 'Joined'];
      rows = (state.data.customerSegments?.madeIdNeverOrdered || []).map(c => [c.id, c.name, c.phone || '', c.email || '', c.lastTrackedSectionLabel, c.outreachStatus, c.createdAt]);
    } else {
      header = ['Session ID', 'Name', 'Phone', 'Email', 'Fell Section', 'Intent', 'Fare', 'Reason', 'Outreach Status', 'Updated'];
      rows = (state.data.sessions || []).map(s => [s.sessionId, s.displayName, s.displayPhone || '', s.displayEmail || '', s.lastSectionLabel, s.vehicleInterest || s.serviceInterest || '', s.estimatedFare || '', s.inferredReason || '', s.outreachStatus, s.updatedAt]);
    }

    const csv = [header, ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rownaa-customer-${state.activeSubTab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  window.renderAdminCustomerAnalytics = renderAdminCustomerAnalytics;
})();
