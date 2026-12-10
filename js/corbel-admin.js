/**
 * Rownaa Admin — Dashboard Enhancement Engine
 * Keeps the familiar Admin Sidebar, adds the live Corbel Dispatch Health Gauge,
 * synced Live Pill counter, dark-optimized accent themes, and CSV Export.
 */
(function () {
  'use strict';

  const PALETTE_KEY = 'rownaa_admin_dark_accent';
  const VALID_PALETTES = new Set(['emerald', 'ocean', 'violet', 'amber']);

  function getSavedPalette() {
    try {
      const p = localStorage.getItem(PALETTE_KEY);
      return VALID_PALETTES.has(p) ? p : 'emerald';
    } catch (_) {
      return 'emerald';
    }
  }

  function applyPaletteVisuals(pal) {
    if (document.body) {
      document.body.setAttribute('data-palette', pal);
    }
    document.querySelectorAll('[data-cb-palette-opt]').forEach((btn) => {
      const on = btn.getAttribute('data-cb-palette-opt') === pal;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  window.setCorbelPalette = function (pal) {
    if (!VALID_PALETTES.has(pal)) return;
    try { localStorage.setItem(PALETTE_KEY, pal); } catch (_) {}
    applyPaletteVisuals(pal);
    if (typeof window.renderAnalyticsChart === 'function') {
      window.renderAnalyticsChart(window._lastAdminChartBookings || []);
    }
  };

  function buildGaugeTicks() {
    const g = document.getElementById('cb-gauge-ticks');
    if (!g || g.childElementCount > 0) return;
    const total = 31;
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < total; i++) {
      const a = Math.PI - (i / (total - 1)) * Math.PI;
      const r1 = 104;
      const r2 = i % 5 === 0 ? 113 : 109;
      const ln = document.createElementNS(ns, 'line');
      ln.setAttribute('x1', (120 + r1 * Math.cos(a)).toFixed(2));
      ln.setAttribute('y1', (125 - r1 * Math.sin(a)).toFixed(2));
      ln.setAttribute('x2', (120 + r2 * Math.cos(a)).toFixed(2));
      ln.setAttribute('y2', (125 - r2 * Math.sin(a)).toFixed(2));
      ln.setAttribute('stroke', 'currentColor');
      ln.setAttribute('stroke-width', '2');
      ln.setAttribute('stroke-linecap', 'round');
      g.appendChild(ln);
    }
  }

  function drawGaugeVisuals(score, insightText, noteText, counts) {
    buildGaugeTicks();
    const clamped = Math.max(15, Math.min(100, Number(score) || 0));

    const scoreEl = document.getElementById('cb-gauge-score');
    if (scoreEl) scoreEl.textContent = String(clamped);

    const insightEl = document.getElementById('cb-gauge-insight');
    const noteEl = document.getElementById('cb-gauge-note');
    if (insightEl && insightText) insightEl.textContent = insightText;
    if (noteEl && noteText) noteEl.textContent = noteText;

    const arc = document.getElementById('cb-gauge-arc');
    if (arc) {
      arc.setAttribute('stroke-dasharray', `${clamped.toFixed(1)} 100`);
    }

    const rad = Math.PI - (clamped / 100) * Math.PI;
    const kx = 120 + 90 * Math.cos(rad);
    const ky = 125 - 90 * Math.sin(rad);
    const kOuter = document.getElementById('cb-gauge-knob-outer');
    const kInner = document.getElementById('cb-gauge-knob-inner');
    if (kOuter && kInner) {
      kOuter.setAttribute('cx', kx.toFixed(2));
      kOuter.setAttribute('cy', ky.toFixed(2));
      kInner.setAttribute('cx', kx.toFixed(2));
      kInner.setAttribute('cy', ky.toFixed(2));
    }

    const g = document.getElementById('cb-gauge-ticks');
    if (g) {
      const litIdx = Math.round((clamped / 100) * 30);
      Array.from(g.children).forEach((ln, idx) => {
        ln.style.opacity = idx <= litIdx ? '0.88' : '0.18';
      });
    }

    if (counts) {
      const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
      setTxt('cb-disp-unassigned', counts.unassignedBookings ?? 0);
      setTxt('cb-disp-drivers', `${counts.availableDrivers ?? 0}/${counts.totalDrivers ?? 0}`);
      setTxt('cb-disp-cars', `${counts.readyVehicles ?? 0}/${counts.totalVehicles ?? 0}`);
      setTxt('cb-disp-queue', counts.totalPendingApprovals ?? 0);
    }
  }

  window.applyDispatchMetricsToGauge = function (metrics) {
    if (!metrics) return;
    const c = metrics.counts || {};
    const note = `${c.unassignedBookings || 0} unassigned · ${c.availableDrivers || 0} free drivers · ${c.readyVehicles || 0} ready vehicles`;
    drawGaugeVisuals(metrics.slaScore ?? 100, metrics.slaStatusLabel || 'Ahead of dispatch SLA', note, c);
  };

  window.refreshLiveDispatchMetrics = async function () {
    if (window.location.protocol === 'file:') return;
    try {
      const h = {};
      const tok = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
      if (tok && !tok.startsWith('demo-token-')) h['Authorization'] = `Bearer ${tok}`;
      const res = await fetch('/api/dispatch/metrics', { credentials: 'include', headers: h });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.success) {
        window.applyDispatchMetricsToGauge(data);
      }
    } catch (_) {}
  };

  window.updateCorbelGauge = function (totalBookings, pendingActions) {
    const total = Number(totalBookings) || 0;
    const pending = Number(pendingActions) || 0;
    const ratioPenalty = total > 0 ? Math.min(28, Math.round((pending / Math.max(total, 1)) * 45)) : Math.min(20, pending * 3);
    const score = Math.max(58, Math.min(98, 94 - ratioPenalty));
    let insight = 'Ahead of dispatch SLA';
    let note = `${pending} pending item${pending === 1 ? '' : 's'} currently in booking or partner review.`;
    if (pending === 0) {
      insight = 'All dispatch queues clear';
      note = 'Every booking and partner application across 64 districts is processed.';
    } else if (score < 82) {
      insight = 'Action needed in queue';
      note = `${pending} open bookings or partner signups waiting for admin approval.`;
    }
    drawGaugeVisuals(score, insight, note, null);
    window.refreshLiveDispatchMetrics();
  };

  function syncDashboardMetrics() {
    const total = parseInt(document.getElementById('kpi-admin-total-bookings')?.textContent || '0', 10) || 0;
    const pending = parseInt(document.getElementById('kpi-admin-pending-actions')?.textContent || '0', 10) || 0;
    window.updateCorbelGauge(total, pending);

    const liveNum = document.getElementById('cb-live-count');
    if (liveNum) liveNum.textContent = String(total);
  }

  window.exportAdminDashboardCSV = async function () {
    const filter = document.getElementById('admin-dash-time-filter')?.value || 'all';
    const totalB = document.getElementById('kpi-admin-total-bookings')?.textContent || '0';
    const totalR = document.getElementById('kpi-admin-total-rev')?.textContent || '৳ 0';
    const comm = document.getElementById('kpi-admin-comm')?.textContent || '৳ 0';
    const pending = document.getElementById('kpi-admin-pending-actions')?.textContent || '0';

    const rows = [
      ['Rownaa Admin Operations Report', `Scope: ${filter}`],
      [],
      ['Metric', 'Value'],
      ['Total Bookings', totalB],
      ['Total Platform Revenue', totalR],
      ['Platform Commission (10%)', comm],
      ['Pending Actions', pending]
    ];

    try {
      if (window.BookingsManager && typeof window.BookingsManager.getAll === 'function') {
        let list = (await window.BookingsManager.getAll()).filter((b) => !b.deletedAt);
        if (filter === 'today') {
          const todayStr = new Date().toISOString().slice(0, 10);
          list = list.filter(b => String(b.dateTime || b.createdAt || '').startsWith(todayStr));
        } else if (filter === 'month') {
          const monthStr = new Date().toISOString().slice(0, 7);
          list = list.filter(b => String(b.dateTime || b.createdAt || '').startsWith(monthStr));
        }
        if (list.length > 0) {
          rows.push([], ['Booking ID', 'Customer', 'Service', 'Vehicle', 'Driver', 'Payment', 'Status', 'Fare (BDT)']);
          list.slice(0, 200).forEach((b) => {
            rows.push([
              b.id || '',
              b.customerName || b.customer || '',
              b.service || b.serviceType || '',
              b.vehicle || '',
              b.driverName || 'Unassigned',
              b.paymentStatus || '',
              b.status || '',
              String(b.carFare ?? b.price ?? '')
            ]);
          });
        }
      }
    } catch (_) {}

    const csv = rows
      .map((r) => r.map((c) => {
        let s = String(c ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(','))
      .join('\n');

    try {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `rownaa-admin-report-${filter}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (_) {}
  };

  document.addEventListener('DOMContentLoaded', () => {
    applyPaletteVisuals(getSavedPalette());
    buildGaugeTicks();
    syncDashboardMetrics();

    const watchIds = ['kpi-admin-total-bookings', 'kpi-admin-pending-actions'];
    const obs = new MutationObserver(syncDashboardMetrics);
    watchIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) obs.observe(el, { childList: true, characterData: true, subtree: true });
    });
  });
})();
