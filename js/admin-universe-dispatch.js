/**
 * Rownaa Admin — Dashboard Universe Drilldowns & Live Dispatch SLA Command Center
 * Powers openAdminUniverse(), renderAdminUniverse(), and openDispatchPerformanceCenter()
 */
(function () {
  'use strict';

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, t => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
  }

  function getAuthHeaders(isJson = false) {
    const h = isJson ? { 'Content-Type': 'application/json' } : {};
    try {
      const tok = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
      if (tok && !tok.startsWith('demo-token-')) h['Authorization'] = `Bearer ${tok}`;
    } catch (_) {}
    return h;
  }

  function filterByDashTimeframe(list) {
    const filter = document.getElementById('admin-dash-time-filter')?.value || 'all';
    const active = (list || []).filter(b => !b.deletedAt);
    if (filter === 'today') {
      const todayStr = new Date().toISOString().slice(0, 10);
      return active.filter(b => String(b.dateTime || b.createdAt || '').startsWith(todayStr));
    }
    if (filter === 'month') {
      const monthStr = new Date().toISOString().slice(0, 7);
      return active.filter(b => String(b.dateTime || b.createdAt || '').startsWith(monthStr));
    }
    return active;
  }

  function parseFare(b) {
    const carFare = (b.carFare !== undefined && b.carFare !== null)
      ? Number(b.carFare)
      : (parseInt(String(b.price || '0').replace(/[^0-9]/g, ''), 10) || 0);
    const dec = Number(b.decorationCharge || 0);
    return { carFare, dec, total: carFare + dec };
  }

  function kpiMiniBox(label, val, accentColor = 'var(--text-primary)') {
    return `
      <div class="stat-box" style="padding:14px 16px; border:1px solid var(--border-subtle); border-radius:12px; background:var(--bg-elevated);">
        <div style="font-size:0.74rem; color:var(--text-tertiary); font-weight:700; text-transform:uppercase; letter-spacing:0.04em;">${esc(label)}</div>
        <div style="font-size:1.35rem; font-weight:800; color:${accentColor}; margin-top:4px;">${esc(val)}</div>
      </div>
    `;
  }

  function statusBadge(status) {
    const s = String(status || 'Pending').toLowerCase();
    let cls = 'st-pending';
    if (s === 'completed' || s === 'confirmed' || s === 'approved') cls = 'st-approved';
    else if (s === 'ongoing' || s === 'in progress') cls = 'st-ongoing';
    else if (s === 'cancelled' || s === 'rejected') cls = 'st-rejected';
    return `<span class="status-badge ${cls}">${esc(status || 'Pending')}</span>`;
  }

  window.openAdminUniverse = function (type) {
    const allowed = ['bookings', 'revenue', 'commission', 'pending'];
    const target = allowed.includes(type) ? type : 'bookings';
    if (typeof window.switchTab === 'function') {
      window.switchTab('uni-' + target);
    } else {
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      const pnl = document.getElementById('pnl-uni-' + target);
      if (pnl) pnl.classList.add('active');
    }
    window.renderAdminUniverse(target);
  };

  window.renderAdminUniverse = async function (type = 'bookings') {
    const allBookingsRaw = (window.BookingsManager && typeof window.BookingsManager.getAll === 'function')
      ? await window.BookingsManager.getAll().catch(() => [])
      : [];
    const scopedBookings = filterByDashTimeframe(allBookingsRaw);

    if (type === 'bookings') {
      const searchQ = (document.getElementById('uni-bkg-search')?.value || '').trim().toLowerCase();
      const statusFilter = (document.getElementById('uni-bkg-status')?.value || '').trim().toLowerCase();

      const filtered = scopedBookings.filter(b => {
        if (statusFilter && String(b.status || '').toLowerCase() !== statusFilter) return false;
        if (searchQ) {
          const hay = `${b.id || ''} ${b.customerName || ''} ${b.customerPhone || ''} ${b.vehicle || ''} ${b.service || ''} ${b.pickupLocation || ''} ${b.dropoffLocation || ''}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      });

      const counts = { total: scopedBookings.length, pending: 0, active: 0, completed: 0, cancelled: 0 };
      const byService = new Map();
      scopedBookings.forEach(b => {
        const s = String(b.status || '').toLowerCase();
        if (s === 'pending') counts.pending++;
        else if (s === 'confirmed' || s === 'ongoing' || s === 'in progress') counts.active++;
        else if (s === 'completed') counts.completed++;
        else if (s === 'cancelled' || s === 'rejected') counts.cancelled++;
        const svc = String(b.serviceType || b.service || 'Standard').split('-')[0].trim();
        byService.set(svc, (byService.get(svc) || 0) + 1);
      });

      const kpiWrap = document.getElementById('uni-bookings-kpis');
      if (kpiWrap) {
        kpiWrap.innerHTML = [
          kpiMiniBox('Total Bookings', counts.total),
          kpiMiniBox('Pending Review', counts.pending, 'var(--warning)'),
          kpiMiniBox('Confirmed / Active', counts.active, 'var(--info)'),
          kpiMiniBox('Completed', counts.completed, 'var(--success)'),
          kpiMiniBox('Cancelled', counts.cancelled, 'var(--danger)')
        ].join('');
      }

      const brkWrap = document.getElementById('uni-bookings-breakdowns');
      if (brkWrap) {
        const rows = Array.from(byService.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
        brkWrap.innerHTML = `
          <div style="padding:14px; border-radius:12px; background:var(--bg-elevated); border:1px solid var(--border-subtle);">
            <div style="font-weight:700; font-size:0.84rem; margin-bottom:10px;">Top Service Channels</div>
            ${rows.length ? rows.map(([name, cnt]) => {
              const pct = Math.max(8, Math.round((cnt / Math.max(1, counts.total)) * 100));
              return `<div style="margin-bottom:8px;">
                <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px;"><span>${esc(name)}</span><strong>${cnt} (${pct}%)</strong></div>
                <div style="height:6px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;"><div style="width:${pct}%;height:100%;background:var(--accent);"></div></div>
              </div>`;
            }).join('') : '<div style="font-size:0.8rem;color:var(--text-tertiary);">No channel data yet.</div>'}
          </div>
          <div style="padding:14px; border-radius:12px; background:var(--bg-elevated); border:1px solid var(--border-subtle); display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
            <div>
              <div style="font-weight:700; font-size:0.84rem; margin-bottom:4px;">Dispatch Shortcuts</div>
              <div style="font-size:0.78rem; color:var(--text-secondary);">Jump directly to live driver assignment, fleet queue, or export reports.</div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" onclick="switchTab('books')"><i class="ph ph-calendar-check"></i> Open Booking Command</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.openDispatchPerformanceCenter && window.openDispatchPerformanceCenter()"><i class="ph ph-gauge"></i> Dispatch SLA</button>
            </div>
          </div>
        `;
      }

      const tbody = document.getElementById('uni-bookings-tbody');
      if (tbody) {
        if (!filtered.length) {
          tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--text-tertiary);padding:24px;">No bookings match your search or status filter.</td></tr>';
        } else {
          tbody.innerHTML = filtered.slice(0, 120).map(b => {
            const { total } = parseFare(b);
            return `
              <tr>
                <td style="font-family:monospace;font-size:0.78rem;">#${esc(String(b.id || '').slice(0, 8))}</td>
                <td><div style="font-weight:700;">${esc(b.customerName || 'Guest')}</div><div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(b.customerPhone || '')}</div></td>
                <td><div>${esc(b.service || 'Car Rental')}</div><div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(b.vehicle || 'Standard')}</div></td>
                <td style="font-size:0.78rem;">${esc(b.pickupLocation || 'Dhaka')} → ${esc(b.dropoffLocation || 'As Directed')}</td>
                <td style="font-size:0.78rem;">${esc(b.dateTime || b.createdAt || '--')}</td>
                <td style="font-size:0.78rem;">${esc(b.driverName || 'Unassigned')}</td>
                <td style="font-weight:700;">৳ ${total.toLocaleString()}</td>
                <td>${statusBadge(b.status)}</td>
              </tr>
            `;
          }).join('');
        }
      }
      return;
    }

    if (type === 'revenue') {
      const confirmed = scopedBookings.filter(b => b.status === 'Completed' || b.status === 'Confirmed');
      let gross = 0;
      let commission = 0;
      let ownerNet = 0;
      const byServiceRev = new Map();

      confirmed.forEach(b => {
        const { carFare, dec, total } = parseFare(b);
        const comm = Math.round(carFare * 0.10) + dec;
        const net = Math.max(0, total - comm);
        gross += total;
        commission += comm;
        ownerNet += net;
        const svc = String(b.serviceType || b.service || 'Standard').split('-')[0].trim();
        byServiceRev.set(svc, (byServiceRev.get(svc) || 0) + total);
      });

      const kpiWrap = document.getElementById('uni-revenue-kpis');
      if (kpiWrap) {
        kpiWrap.innerHTML = [
          kpiMiniBox('Confirmed Gross Revenue', `৳ ${gross.toLocaleString()}`, 'var(--success)'),
          kpiMiniBox('Partner Net Share (90%)', `৳ ${ownerNet.toLocaleString()}`),
          kpiMiniBox('Platform Commission', `৳ ${commission.toLocaleString()}`, 'var(--accent)'),
          kpiMiniBox('Billable Trips', confirmed.length)
        ].join('');
      }

      const brkWrap = document.getElementById('uni-revenue-breakdowns');
      if (brkWrap) {
        const rows = Array.from(byServiceRev.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
        brkWrap.innerHTML = `
          <div style="padding:14px; border-radius:12px; background:var(--bg-elevated); border:1px solid var(--border-subtle);">
            <div style="font-weight:700; font-size:0.84rem; margin-bottom:10px;">Revenue Contribution by Service</div>
            ${rows.length ? rows.map(([svc, amt]) => {
              const pct = Math.max(6, Math.round((amt / Math.max(1, gross)) * 100));
              return `<div style="margin-bottom:8px;">
                <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px;"><span>${esc(svc)}</span><strong>৳ ${amt.toLocaleString()} (${pct}%)</strong></div>
                <div style="height:6px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;"><div style="width:${pct}%;height:100%;background:var(--success);"></div></div>
              </div>`;
            }).join('') : '<div style="font-size:0.8rem;color:var(--text-tertiary);">No confirmed revenue recorded in this window.</div>'}
          </div>
        `;
      }

      const tbody = document.getElementById('uni-revenue-tbody');
      if (tbody) {
        if (!confirmed.length) {
          tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-tertiary);padding:24px;">No confirmed or completed trips found for revenue reporting.</td></tr>';
        } else {
          tbody.innerHTML = confirmed.slice(0, 120).map(b => {
            const { carFare, dec, total } = parseFare(b);
            const comm = Math.round(carFare * 0.10) + dec;
            const share = Math.max(0, total - comm);
            return `
              <tr>
                <td style="font-size:0.78rem;">${esc(String(b.dateTime || b.createdAt || '').slice(0, 10))}</td>
                <td style="font-family:monospace;font-size:0.78rem;">#${esc(String(b.id || '').slice(0, 8))}</td>
                <td>${esc(b.customerName || 'Guest')}</td>
                <td>${esc(b.serviceType || b.service || 'Ride')}</td>
                <td>${esc(b.vehicle || 'Standard')}</td>
                <td style="font-weight:700;">৳ ${total.toLocaleString()}</td>
                <td style="color:var(--success);font-weight:700;">৳ ${share.toLocaleString()}</td>
                <td style="color:var(--accent);font-weight:700;">৳ ${comm.toLocaleString()}</td>
                <td>${statusBadge(b.status)}</td>
              </tr>
            `;
          }).join('');
        }
      }
      return;
    }

    if (type === 'commission') {
      const confirmed = scopedBookings.filter(b => b.status === 'Completed' || b.status === 'Confirmed');
      let payouts = [];
      try {
        const res = await fetch('/api/payouts', { credentials: 'include', headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          payouts = data.payouts || [];
        }
      } catch (_) {}

      const paidByBooking = new Set(payouts.filter(p => String(p.status || '').toLowerCase() === 'paid').map(p => p.bookingId));
      const partnerMap = new Map();
      let totalGross = 0, totalComm = 0, totalNet = 0, totalSettled = 0;

      confirmed.forEach(b => {
        const { carFare, dec, total } = parseFare(b);
        const comm = Math.round(carFare * 0.10) + dec;
        const net = Math.max(0, total - comm);
        const isPaid = paidByBooking.has(b.id) || String(b.payoutStatus || '').toLowerCase() === 'paid';
        totalGross += total;
        totalComm += comm;
        totalNet += net;
        if (isPaid) totalSettled += net;

        const key = b.ownerId || 'pool-direct';
        const cur = partnerMap.get(key) || { name: b.ownerName || (b.ownerId ? `Partner (${b.ownerId.slice(0, 8)})` : 'Direct / Pool Fleet'), trips: 0, gross: 0, comm: 0, net: 0, settled: 0 };
        cur.trips++;
        cur.gross += total;
        cur.comm += comm;
        cur.net += net;
        if (isPaid) cur.settled += net;
        partnerMap.set(key, cur);
      });

      const kpiWrap = document.getElementById('uni-commission-kpis');
      if (kpiWrap) {
        kpiWrap.innerHTML = [
          kpiMiniBox('Gross Billable Fare', `৳ ${totalGross.toLocaleString()}`),
          kpiMiniBox('Rownaa Commission (10%)', `৳ ${totalComm.toLocaleString()}`, 'var(--accent)'),
          kpiMiniBox('Partner Net Share', `৳ ${totalNet.toLocaleString()}`, 'var(--success)'),
          kpiMiniBox('Already Settled', `৳ ${totalSettled.toLocaleString()}`)
        ].join('');
      }

      const ptBody = document.getElementById('uni-commission-partners-tbody');
      if (ptBody) {
        const pRows = Array.from(partnerMap.values()).sort((a, b) => b.gross - a.gross);
        ptBody.innerHTML = pRows.length
          ? pRows.map(p => `
              <tr>
                <td><strong>${esc(p.name)}</strong></td>
                <td>${p.trips}</td>
                <td>৳ ${p.gross.toLocaleString()}</td>
                <td style="color:var(--accent);font-weight:700;">৳ ${p.comm.toLocaleString()}</td>
                <td style="color:var(--success);font-weight:700;">৳ ${p.net.toLocaleString()}</td>
                <td>৳ ${p.settled.toLocaleString()}</td>
              </tr>
            `).join('')
          : '<tr><td colspan="6" style="text-align:center;color:var(--text-tertiary);padding:20px;">No partner commission entries yet.</td></tr>';
      }

      const tripBody = document.getElementById('uni-commission-trips-tbody');
      if (tripBody) {
        tripBody.innerHTML = confirmed.length
          ? confirmed.slice(0, 100).map(b => {
              const { carFare, dec, total } = parseFare(b);
              const comm = Math.round(carFare * 0.10) + dec;
              return `
                <tr>
                  <td style="font-family:monospace;font-size:0.78rem;">#${esc(String(b.id || '').slice(0, 8))}</td>
                  <td>${esc(b.service || 'Ride')} · ${esc(b.vehicle || 'Standard')}</td>
                  <td>${esc(b.customerName || 'Guest')}</td>
                  <td>৳ ${total.toLocaleString()}</td>
                  <td style="color:var(--accent);font-weight:700;">৳ ${comm.toLocaleString()}</td>
                  <td>${statusBadge(b.status)}</td>
                </tr>
              `;
            }).join('')
          : '<tr><td colspan="6" style="text-align:center;color:var(--text-tertiary);padding:20px;">No billable trip commissions recorded yet.</td></tr>';
      }
      return;
    }

    if (type === 'pending') {
      const pendingBookings = scopedBookings.filter(b => String(b.status || '').toLowerCase() === 'pending');
      let pendingOwners = [];
      let pendingVehicles = [];
      let pendingDrivers = [];
      try {
        const [ownRes, vehRes, drvRes] = await Promise.all([
          fetch('/api/users/owners', { credentials: 'include', headers: getAuthHeaders() }),
          fetch('/api/fleet-registry/vehicles?approvalStatus=pending', { credentials: 'include', headers: getAuthHeaders() }),
          fetch('/api/fleet-registry/drivers?approvalStatus=pending', { credentials: 'include', headers: getAuthHeaders() })
        ]);
        if (ownRes.ok) {
          const d = await ownRes.json();
          pendingOwners = (d.owners || []).filter(o => String(o.status || '').toLowerCase() === 'pending');
        }
        if (vehRes.ok) {
          const d = await vehRes.json();
          pendingVehicles = d.vehicles || [];
        }
        if (drvRes.ok) {
          const d = await drvRes.json();
          pendingDrivers = d.drivers || [];
        }
      } catch (_) {}

      const kpiWrap = document.getElementById('uni-pending-kpis');
      if (kpiWrap) {
        kpiWrap.innerHTML = [
          kpiMiniBox('Pending Bookings', pendingBookings.length, 'var(--warning)'),
          kpiMiniBox('Pending Partners', pendingOwners.length, 'var(--info)'),
          kpiMiniBox('Pending Vehicles', pendingVehicles.length, 'var(--warning)'),
          kpiMiniBox('Pending Drivers', pendingDrivers.length, 'var(--accent)')
        ].join('');
      }

      const bBody = document.getElementById('uni-pending-bookings-tbody');
      if (bBody) {
        bBody.innerHTML = pendingBookings.length
          ? pendingBookings.map(b => `
              <tr>
                <td style="font-family:monospace;font-size:0.78rem;">#${esc(String(b.id || '').slice(0, 8))}</td>
                <td><strong>${esc(b.customerName || 'Guest')}</strong><div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(b.customerPhone || '')}</div></td>
                <td>${esc(b.service || 'Ride')} · ${esc(b.vehicle || 'Standard')}</td>
                <td style="font-size:0.78rem;">${esc(b.pickupLocation || 'Dhaka')} → ${esc(b.dropoffLocation || 'As Directed')}</td>
                <td style="font-size:0.78rem;">${esc(b.dateTime || '--')}</td>
                <td style="font-weight:700;">${esc(b.price || '৳0')}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-sm" data-bid="${esc(b.id)}" onclick="approveBooking && approveBooking(this.dataset.bid); setTimeout(()=>window.renderAdminUniverse('pending'), 400)">Approve</button>
                    <button type="button" class="btn btn-outline btn-sm" data-bid="${esc(b.id)}" onclick="switchTab('books'); if(window.openAssignBooking) window.openAssignBooking(this.dataset.bid)">Assign</button>
                  </div>
                </td>
              </tr>
            `).join('')
          : '<tr><td colspan="7" style="text-align:center;color:var(--text-tertiary);padding:20px;">No pending bookings awaiting dispatch!</td></tr>';
      }

      const rBody = document.getElementById('uni-pending-regs-tbody');
      if (rBody) {
        rBody.innerHTML = pendingOwners.length
          ? pendingOwners.map(o => `
              <tr>
                <td><strong>${esc(o.name)}</strong><div style="font-size:0.72rem;color:var(--text-tertiary);">${esc(o.id)}</div></td>
                <td>${esc(o.role || 'owner')}</td>
                <td style="font-size:0.78rem;">${esc(o.phone || 'N/A')} · ${esc(o.email || '')}</td>
                <td style="font-size:0.78rem;">${o.createdAt ? new Date(o.createdAt).toLocaleDateString() : 'Recent'}</td>
                <td>
                  <button type="button" class="btn btn-accent btn-sm" data-oid="${esc(o.id)}" onclick="if(window.approveBusiness) window.approveBusiness(this.dataset.oid); setTimeout(()=>window.renderAdminUniverse('pending'), 400)">Approve</button>
                  <button type="button" class="btn btn-outline btn-sm" onclick="switchTab('regs')">Inspect</button>
                </td>
              </tr>
            `).join('')
          : '<tr><td colspan="5" style="text-align:center;color:var(--text-tertiary);padding:20px;">Zero pending partner signups!</td></tr>';
      }

      const fBody = document.getElementById('uni-pending-fleet-tbody');
      if (fBody) {
        const combined = [
          ...pendingVehicles.map(v => ({ kind: 'Vehicle', id: v.id, name: v.name, sub: v.registration || v.category, status: v.approvalStatus, tab: 'vehicles' })),
          ...pendingDrivers.map(d => ({ kind: 'Driver', id: d.id, name: d.name, sub: d.licenseNumber || d.phone, status: d.approvalStatus, tab: 'drivers' }))
        ];
        fBody.innerHTML = combined.length
          ? combined.map(item => `
              <tr>
                <td><span class="status-badge st-pending">${esc(item.kind)}</span></td>
                <td><strong>${esc(item.name)}</strong></td>
                <td style="font-size:0.78rem;">${esc(item.sub || 'N/A')}</td>
                <td>${statusBadge(item.status)}</td>
                <td><button type="button" class="btn btn-outline btn-sm" data-tab="${esc(item.tab)}" onclick="switchTab('regs'); setTimeout(()=>{ const el = document.querySelector('#regs-sub-tabs .pt-item[onclick*=' + JSON.stringify(this.dataset.tab) + ']'); if(window.switchRegRegistryTab) window.switchRegRegistryTab(this.dataset.tab, el); }, 80)">Review Queue</button></td>
              </tr>
            `).join('')
          : '<tr><td colspan="5" style="text-align:center;color:var(--text-tertiary);padding:20px;">All vehicles &amp; drivers verified!</td></tr>';
      }
    }
  };

  function ensureDispatchSlidePanel() {
    let slide = document.getElementById('slide-dispatch-perf');
    if (slide) return slide;
    slide = document.createElement('div');
    slide.id = 'slide-dispatch-perf';
    slide.className = 'slide-panel';
    slide.style.cssText = 'width:820px; max-width:100%;';
    slide.innerHTML = `
      <div class="sp-head">
        <div>
          <div class="sp-title"><i class="ph-fill ph-gauge" style="color:var(--accent);"></i> Live Dispatch Performance &amp; SLA Command</div>
          <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">Real-time driver readiness, unassigned bookings, and approval bottlenecks.</div>
        </div>
        <button type="button" class="btn-icon" style="border:none;" aria-label="Close dispatch panel" onclick="closeSlide()"><i class="ph ph-x"></i></button>
      </div>
      <div class="sp-body" id="dispatch-perf-slide-body">
        <div style="text-align:center; padding:32px; color:var(--text-tertiary);">Loading live dispatch metrics...</div>
      </div>
      <div class="sp-foot" style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="closeSlide(); switchTab('books')"><i class="ph ph-calendar-check"></i> Booking Command</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="closeSlide(); switchTab('inventory')"><i class="ph ph-car"></i> Fleet Inventory</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="closeSlide(); switchTab('regs')"><i class="ph ph-user-check"></i> Partner &amp; Driver Queue</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.openDispatchPerformanceCenter()"><i class="ph ph-arrows-clockwise"></i> Refresh SLA</button>
      </div>
    `;
    document.body.appendChild(slide);
    return slide;
  }

  window.openDispatchPerformanceCenter = async function () {
    const slide = ensureDispatchSlidePanel();
    if (typeof window.openSlide === 'function') window.openSlide('slide-dispatch-perf');
    const body = document.getElementById('dispatch-perf-slide-body');
    if (!body) return;
    body.innerHTML = '<div style="text-align:center; padding:32px; color:var(--text-tertiary);"><i class="ph ph-spinner ph-spin"></i> Calculating live Dispatch SLA metrics...</div>';

    try {
      const res = await fetch('/api/dispatch/metrics', { credentials: 'include', headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok || !data.success) {
        body.innerHTML = `<div style="color:var(--danger); padding:20px;">Could not load live dispatch metrics (${esc(data.error || res.status)}).</div>`;
        return;
      }

      const c = data.counts || {};
      const breakdown = data.slaBreakdown || [];
      const queue = data.dispatchQueue || [];
      const drivers = data.freeDriversList || [];

      if (typeof window.applyDispatchMetricsToGauge === 'function') {
        window.applyDispatchMetricsToGauge(data);
      }

      body.innerHTML = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(145px,1fr)); gap:10px; margin-bottom:18px;">
          ${kpiMiniBox('Dispatch SLA Score', `${data.slaScore}/100`, data.slaScore >= 85 ? 'var(--success)' : (data.slaScore >= 65 ? 'var(--warning)' : 'var(--danger)'))}
          ${kpiMiniBox('Unassigned Trips', c.unassignedBookings || 0, (c.unassignedBookings || 0) > 0 ? 'var(--warning)' : 'var(--success)')}
          ${kpiMiniBox('Free Chauffeurs', `${c.availableDrivers || 0}/${c.totalDrivers || 0}`, 'var(--info)')}
          ${kpiMiniBox('Ready Vehicles', `${c.readyVehicles || 0}/${c.totalVehicles || 0}`)}
          ${kpiMiniBox('Fulfillment Rate', `${data.fulfillmentRate ?? 100}%`, 'var(--success)')}
        </div>

        <div class="sec-title" style="margin-bottom:8px;">SLA Score Factors</div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:8px; margin-bottom:20px;">
          ${breakdown.map(item => `
            <div style="padding:10px 12px; border-radius:10px; background:var(--bg-elevated); border:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div>
                <div style="font-size:0.78rem; font-weight:700;">${esc(item.label)}</div>
                <div style="font-size:0.72rem; color:var(--text-tertiary);">Penalty: -${Number(item.penalty || 0)} pts</div>
              </div>
              <span class="status-badge ${item.status === 'clear' ? 'st-approved' : (item.status === 'danger' ? 'st-rejected' : 'st-pending')}">${esc(item.value)}</span>
            </div>
          `).join('')}
        </div>

        <div class="sec-title" style="margin-bottom:8px;">Active Trips Requiring Dispatch / Driver Assignment (${queue.length})</div>
        <div class="table-wrapper" style="margin-bottom:20px;">
          <table class="table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>Customer</th>
                <th>Service &amp; Route</th>
                <th>Status</th>
                <th>Dispatch Action</th>
              </tr>
            </thead>
            <tbody>
              ${queue.length ? queue.map(b => `
                <tr>
                  <td style="font-family:monospace;font-size:0.76rem;">#${esc(String(b.id || '').slice(0, 8))}</td>
                  <td><strong>${esc(b.customerName)}</strong><div style="font-size:0.71rem;color:var(--text-tertiary);">${esc(b.customerPhone || '')}</div></td>
                  <td style="font-size:0.76rem;"><div>${esc(b.service)}</div><div style="color:var(--text-tertiary);">${esc(b.pickupLocation || 'Dhaka')} → ${esc(b.dropoffLocation || 'As Directed')}</div></td>
                  <td>${statusBadge(b.status)}${!b.hasDriver ? ' <span class="status-badge st-pending">No Driver</span>' : ''}</td>
                  <td>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button type="button" class="btn btn-primary btn-sm" data-bid="${esc(b.id)}" onclick="closeSlide(); switchTab('books'); if(window.openAssignBooking) window.openAssignBooking(this.dataset.bid)"><i class="ph ph-steering-wheel"></i> Assign</button>
                      ${String(b.status).toLowerCase() === 'pending' ? `<button type="button" class="btn btn-outline btn-sm" data-bid="${esc(b.id)}" onclick="if(window.approveBooking){ window.approveBooking(this.dataset.bid).then(()=>window.openDispatchPerformanceCenter()); }">Approve</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--success);padding:18px;">Every active booking has an assigned driver and vehicle!</td></tr>'}
            </tbody>
          </table>
        </div>

        <div class="sec-title" style="margin-bottom:8px;">Available Chauffeurs Ready for Dispatch (${drivers.length})</div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:8px;">
          ${drivers.length ? drivers.map(d => `
            <a href="/driver-profile.html?id=${encodeURIComponent(d.id)}" style="text-decoration:none; padding:10px 12px; border-radius:10px; background:var(--bg-elevated); border:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-weight:700; font-size:0.82rem; color:var(--text-primary);">${esc(d.name)}</div>
                <div style="font-size:0.72rem; color:var(--text-tertiary);">${esc(d.phone)} · ${esc(d.vehicleAssigned)}</div>
              </div>
              <span class="status-badge st-approved">★ ${d.rating.toFixed(1)}</span>
            </a>
          `).join('') : '<div style="font-size:0.8rem; color:var(--text-tertiary);">No idle drivers online right now. Add/approve drivers in Registrations.</div>'}
        </div>
      `;
    } catch (e) {
      body.innerHTML = '<div style="color:var(--danger); padding:20px;">Network error fetching live dispatch telemetry.</div>';
    }
  };
})();
