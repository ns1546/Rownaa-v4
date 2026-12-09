/**
 * Rownaa Customer Journey, Funnel & Drop-Off Tracker
 * Captures visitor/customer progression across pages & checkout sections
 * so Admin can identify exactly where customers fall, who made IDs without ordering,
 * and contact/recover dropped leads.
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || !window.location) return;
  if (window.location.protocol === 'file:') {
    window.RownaaTracker = {
      track: function () {},
      flush: function () {},
      getSessionId: function () { return 'local-preview'; }
    };
    return;
  }

  const pageName = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase() || 'index.html';
  const EXCLUDED_PAGES = new Set([
    'admin-panel.html',
    'owner-panel.html',
    'driver-panel.html',
    'customer-profile.html',
    'driver-profile.html',
    'admin-notify.html',
    'owner-register.html',
    'driver-register.html',
    'invoice.html'
  ]);
  if (EXCLUDED_PAGES.has(pageName)) {
    window.RownaaTracker = {
      track: function () {},
      flush: function () {},
      getSessionId: function () { return null; }
    };
    return;
  }

  const STORAGE_KEY = 'rownaa_cj_session_v1';
  const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours rolling session window

  function getOrCreateSession() {
    const now = Date.now();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id && parsed.ts && (now - parsed.ts) < SESSION_TTL_MS) {
          parsed.ts = now;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
          return parsed;
        }
      }
    } catch (_) {}

    const id = 'cj-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const created = { id, startTs: now, ts: now };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(created)); } catch (_) {}
    return created;
  }

  const sessionObj = getOrCreateSession();
  const sessionId = sessionObj.id;

  function detectDeviceType() {
    const w = window.innerWidth || 1280;
    if (w < 768) return 'mobile';
    if (w < 1024) return 'tablet';
    return 'desktop';
  }

  function isNonCustomerRole() {
    try {
      const u = (window.AppState && window.AppState.user) || window.rownaaSession;
      return Boolean(u && ['admin', 'owner', 'driver'].includes(String(u.role || '').toLowerCase()));
    } catch (_) {
      return false;
    }
  }

  const state = {
    queue: [],
    flushTimer: null,
    converted: false,
    exitSent: false,
    lastSection: 'page_loaded',
    lastStage: 'visit',
    meta: {
      leadName: null,
      leadPhone: null,
      leadEmail: null,
      serviceInterest: null,
      vehicleInterest: null,
      pickupInterest: null,
      dropoffInterest: null,
      estimatedFare: null,
      lastError: null,
      bookingId: null
    }
  };

  function cleanStr(val, maxLen) {
    if (val === undefined || val === null) return null;
    const s = String(val).replace(/[<>]/g, '').trim();
    return s ? s.slice(0, maxLen || 200) : null;
  }

  function captureSnapshotFields() {
    const pick = (id) => cleanStr(document.getElementById(id)?.value, 200);
    const text = (id) => cleanStr(document.getElementById(id)?.textContent, 80);

    if (pageName === 'checkout.html') {
      state.meta.leadName = pick('c-name') || pick('agm-reg-name') || state.meta.leadName;
      state.meta.leadPhone = pick('c-phone') || pick('agm-reg-phone') || state.meta.leadPhone;
      state.meta.leadEmail = pick('c-email') || pick('agm-reg-email') || state.meta.leadEmail;
      state.meta.serviceInterest = pick('c-service') || state.meta.serviceInterest;
      state.meta.vehicleInterest = pick('c-vehicle') || state.meta.vehicleInterest;
      state.meta.pickupInterest = pick('c-pickup') || state.meta.pickupInterest;
      state.meta.dropoffInterest = pick('c-dropoff') || state.meta.dropoffInterest;
      const fare = text('s-total');
      if (fare && fare !== '৳0') state.meta.estimatedFare = fare;
    } else if (pageName === 'find-cars.html') {
      state.meta.leadName = pick('m-name') || state.meta.leadName;
      state.meta.leadPhone = pick('m-phone') || state.meta.leadPhone;
      state.meta.vehicleInterest = text('m-car') || state.meta.vehicleInterest;
      const svc = pick('f-svc');
      if (svc && svc !== 'All Services') state.meta.serviceInterest = svc;
    } else if (pageName === 'register.html' || pageName === 'login-sliding.html' || pageName === 'login.html') {
      state.meta.leadName = pick('reg-name') || pick('sl-reg-name') || state.meta.leadName;
      state.meta.leadEmail = pick('reg-email') || pick('sl-reg-email') || state.meta.leadEmail;
      state.meta.leadPhone = pick('reg-phone') || pick('sl-reg-phone') || state.meta.leadPhone;
    } else if (pageName === 'customer-panel.html') {
      try {
        const u = (window.AppState && window.AppState.user) || window.rownaaSession;
        if (u && u.role === 'customer') {
          state.meta.leadName = state.meta.leadName || cleanStr(u.name, 120);
          state.meta.leadPhone = state.meta.leadPhone || cleanStr(u.phone, 40);
          state.meta.leadEmail = state.meta.leadEmail || cleanStr(u.email, 120);
        }
      } catch (_) {}
      state.meta.leadName = pick('cust-profile-name') || state.meta.leadName;
      state.meta.leadPhone = pick('cust-profile-phone') || state.meta.leadPhone;
      state.meta.pickupInterest = pick('uber-pickup-input') || pick('hourly-pickup') || pick('corp-pickup') || state.meta.pickupInterest;
      state.meta.dropoffInterest = pick('uber-dropoff-input') || pick('hourly-dropoff') || pick('ic-dest') || state.meta.dropoffInterest;
      const fareEl = text('cust-base-fare') || text('cust-ew-car-fare');
      if (fareEl && fareEl !== '৳ 0' && fareEl !== '৳0') state.meta.estimatedFare = fareEl;
      const activeSvcTab = document.querySelector('.svc-tab.active, .bs-tab.active');
      if (activeSvcTab && activeSvcTab.textContent) {
        state.meta.serviceInterest = cleanStr(activeSvcTab.textContent, 80) || state.meta.serviceInterest;
      }
      const selCarTitle = cleanStr(document.querySelector('#book-vehicle-photo-grid .car-card.selected .cc-name, #uber-rides-container .uber-ride-option.selected .ur-title')?.textContent, 120);
      if (selCarTitle) state.meta.vehicleInterest = selCarTitle;
    }
  }

  function buildPayload(events, isExit) {
    captureSnapshotFields();
    const durationSeconds = Math.max(0, Math.round((Date.now() - (sessionObj.startTs || Date.now())) / 1000));
    const body = {
      sessionId,
      page: pageName,
      section: state.lastSection,
      stage: state.lastStage,
      deviceType: detectDeviceType(),
      referrer: cleanStr(document.referrer, 280) || undefined,
      durationSeconds,
      events
    };
    const m = state.meta;
    if (m.leadName) body.leadName = m.leadName;
    if (m.leadPhone) body.leadPhone = m.leadPhone;
    if (m.leadEmail) body.leadEmail = m.leadEmail;
    if (m.serviceInterest) body.serviceInterest = m.serviceInterest;
    if (m.vehicleInterest) body.vehicleInterest = m.vehicleInterest;
    if (m.pickupInterest) body.pickupInterest = m.pickupInterest;
    if (m.dropoffInterest) body.dropoffInterest = m.dropoffInterest;
    if (m.estimatedFare) body.estimatedFare = m.estimatedFare;
    if (m.lastError) body.lastError = m.lastError;
    if (m.bookingId) body.bookingId = m.bookingId;
    if (isExit && !state.converted) {
      body.eventType = 'exit';
    }
    return body;
  }

  function flush(isExit) {
    if (isNonCustomerRole()) {
      state.queue = [];
      return;
    }
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = null;
    }
    if (isExit && state.exitSent && state.queue.length === 0) return;

    const events = state.queue.splice(0, 25);
    if (isExit && !state.converted) {
      state.exitSent = true;
      events.push({
        page: pageName,
        section: state.lastSection,
        stage: state.lastStage,
        eventType: 'exit',
        label: 'Left page at ' + state.lastSection
      });
    }
    if (events.length === 0) return;

    const payload = buildPayload(events, Boolean(isExit));
    const json = JSON.stringify(payload);

    if (isExit && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([json], { type: 'application/json' });
        if (navigator.sendBeacon('/api/analytics/track', blob)) return;
      } catch (_) {}
    }

    fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: Boolean(isExit),
      body: json
    }).catch(function () {});
  }

  function track(opts) {
    if (!opts || isNonCustomerRole()) return;
    const section = cleanStr(opts.section, 120) || state.lastSection || 'page_loaded';
    const stage = opts.stage || state.lastStage || 'visit';
    const eventType = opts.eventType || 'section_focus';

    state.lastSection = section;
    state.lastStage = stage;
    if (opts.leadName) state.meta.leadName = cleanStr(opts.leadName, 120);
    if (opts.leadPhone) state.meta.leadPhone = cleanStr(opts.leadPhone, 40);
    if (opts.leadEmail) state.meta.leadEmail = cleanStr(opts.leadEmail, 120);
    if (opts.serviceInterest) state.meta.serviceInterest = cleanStr(opts.serviceInterest, 120);
    if (opts.vehicleInterest) state.meta.vehicleInterest = cleanStr(opts.vehicleInterest, 160);
    if (opts.pickupInterest) state.meta.pickupInterest = cleanStr(opts.pickupInterest, 240);
    if (opts.dropoffInterest) state.meta.dropoffInterest = cleanStr(opts.dropoffInterest, 240);
    if (opts.estimatedFare) state.meta.estimatedFare = cleanStr(opts.estimatedFare, 80);
    if (opts.lastError) state.meta.lastError = cleanStr(opts.lastError, 300);
    if (opts.bookingId) {
      state.meta.bookingId = cleanStr(opts.bookingId, 80);
      state.converted = true;
    }
    if (eventType === 'conversion' || stage === 'order_placed') {
      state.converted = true;
    }

    // Reset exit flag on fresh activity
    state.exitSent = false;

    state.queue.push({
      page: pageName,
      section: section,
      stage: stage,
      eventType: eventType,
      label: cleanStr(opts.label, 240) || undefined,
      metadata: opts.metadata && typeof opts.metadata === 'object' ? opts.metadata : undefined
    });

    if (eventType === 'conversion' || eventType === 'auth_gate_open' || eventType === 'account_created') {
      flush(false);
    } else if (!state.flushTimer) {
      state.flushTimer = setTimeout(function () { flush(false); }, 650);
    }
  }

  function bindAutoListeners() {
    const urlParams = new URLSearchParams(window.location.search || '');
    if (urlParams.get('service')) state.meta.serviceInterest = cleanStr(urlParams.get('service'), 120);
    if (urlParams.get('car')) state.meta.vehicleInterest = cleanStr(urlParams.get('car'), 160);
    if (urlParams.get('pickup')) state.meta.pickupInterest = cleanStr(urlParams.get('pickup'), 240);
    if (urlParams.get('dropoff')) state.meta.dropoffInterest = cleanStr(urlParams.get('dropoff'), 240);

    let initialStage = 'visit';
    let initialSection = 'page_loaded';
    if (pageName === 'index.html' || pageName === '') {
      initialStage = 'visit';
      initialSection = 'hero_console';
    } else if (pageName === 'find-cars.html') {
      initialStage = 'explore';
      initialSection = 'fleet_browse';
    } else if (pageName === 'checkout.html') {
      initialStage = 'checkout_start';
      initialSection = 'checkout_loaded';
    } else if (pageName === 'register.html') {
      initialStage = 'auth_gate';
      initialSection = 'register_form';
    } else if (pageName === 'login.html' || pageName === 'login-sliding.html' || pageName === 'login-cinematic.html') {
      initialStage = 'auth_gate';
      initialSection = 'login_form';
    } else if (pageName === 'customer-panel.html') {
      initialStage = 'visit';
      initialSection = 'customer_portal';
    } else {
      initialStage = 'explore';
      initialSection = 'page_' + pageName.replace(/\.html$/i, '').replace(/[^a-z0-9]+/g, '_');
    }

    track({ stage: initialStage, section: initialSection, eventType: 'page_view', label: 'Visited ' + pageName });

    // Page-specific automatic interaction tracking
    if (pageName === 'checkout.html') {
      const bindFocus = (id, section, stage, label) => {
        const el = document.getElementById(id);
        if (!el) return;
        const handler = () => track({ stage, section, eventType: 'section_focus', label });
        el.addEventListener('focus', handler, { passive: true });
        el.addEventListener('change', () => track({ stage, section, eventType: 'field_blur', label: label + ' updated' }), { passive: true });
      };

      bindFocus('c-service', 'checkout_service_type', 'checkout_start', 'Selected service type');
      bindFocus('c-vehicle', 'checkout_service_type', 'checkout_start', 'Selected vehicle');
      bindFocus('c-name', 'checkout_passenger_info', 'checkout_details', 'Entered passenger name');
      bindFocus('c-phone', 'checkout_passenger_info', 'checkout_details', 'Entered passenger phone');
      bindFocus('c-email', 'checkout_passenger_info', 'checkout_details', 'Entered passenger email');
      bindFocus('c-pickup', 'checkout_route_pickup', 'checkout_details', 'Entered pickup location');
      bindFocus('c-dropoff', 'checkout_route_pickup', 'checkout_details', 'Entered dropoff location');
      bindFocus('c-date', 'checkout_schedule', 'checkout_details', 'Selected travel date');
      bindFocus('c-time', 'checkout_schedule', 'checkout_details', 'Selected pickup time');
      bindFocus('c-manual-sender', 'checkout_payment_method', 'checkout_payment', 'Entered MFS sender number');
      bindFocus('c-manual-trxid', 'checkout_payment_method', 'checkout_payment', 'Entered MFS TrxID');

      ['pm-mfs', 'pm-cash', 'pm-gateway'].forEach(pmId => {
        const el = document.getElementById(pmId);
        if (el) {
          el.addEventListener('click', () => {
            track({ stage: 'checkout_payment', section: 'checkout_payment_method', eventType: 'step_advance', label: 'Selected payment: ' + pmId });
          }, { passive: true });
        }
      });

      const voucherBtn = document.getElementById('btn-vouchers-hub');
      if (voucherBtn) {
        voucherBtn.addEventListener('click', () => {
          track({ stage: 'checkout_details', section: 'checkout_promo_voucher', eventType: 'section_focus', label: 'Opened vouchers hub' });
        }, { passive: true });
      }
      const applyPromoBtn = document.getElementById('btn-apply-promo');
      if (applyPromoBtn) {
        applyPromoBtn.addEventListener('click', () => {
          track({ stage: 'checkout_details', section: 'checkout_promo_voucher', eventType: 'section_focus', label: 'Applied promo code' });
        }, { passive: true });
      }
      const submitBtn = document.getElementById('btn-submit-booking');
      if (submitBtn) {
        submitBtn.addEventListener('click', () => {
          track({ stage: 'checkout_payment', section: 'checkout_submit_attempt', eventType: 'step_advance', label: 'Clicked Confirm Reservation' });
        }, { passive: true });
      }

      // Track Auth Gate tab switches inside checkout
      const tabSignIn = document.getElementById('tab-btn-signin');
      const tabReg = document.getElementById('tab-btn-register');
      if (tabSignIn) {
        tabSignIn.addEventListener('click', () => track({ stage: 'auth_gate', section: 'checkout_auth_gate_signin', eventType: 'section_focus', label: 'Auth Gate Sign-In Tab' }), { passive: true });
      }
      if (tabReg) {
        tabReg.addEventListener('click', () => track({ stage: 'auth_gate', section: 'checkout_auth_gate_register', eventType: 'section_focus', label: 'Auth Gate Register Tab' }), { passive: true });
      }
    } else if (pageName === 'find-cars.html') {
      ['f-svc', 'f-zone', 'f-sort', 'fc-search'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('change', () => {
            track({ stage: 'explore', section: 'fleet_browse', eventType: 'section_focus', label: 'Filtered fleet (' + id + ')' });
          }, { passive: true });
        }
      });
      ['m-name', 'm-phone'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('blur', () => {
            track({ stage: 'car_select', section: 'find_cars_modal', eventType: 'field_blur', label: 'Entered contact in car modal' });
          }, { passive: true });
        }
      });
    } else if (pageName === 'index.html' || pageName === '') {
      document.querySelectorAll('.bs-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          track({
            stage: 'explore',
            section: 'hero_console',
            serviceInterest: tab.dataset.svc || tab.textContent,
            eventType: 'section_focus',
            label: 'Selected hero service tab: ' + (tab.dataset.svc || tab.textContent).trim()
          });
        }, { passive: true });
      });
    } else if (pageName === 'register.html' || pageName === 'login-sliding.html') {
      ['reg-name', 'reg-email', 'reg-phone', 'sl-reg-name', 'sl-reg-email', 'sl-reg-phone'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('blur', () => {
            track({ stage: 'auth_gate', section: 'register_form', eventType: 'field_blur', label: 'Filled registration field' });
          }, { passive: true });
        }
      });
    } else if (pageName === 'customer-panel.html') {
      const bindCustField = (id, section, stage, label) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('focus', () => track({ stage, section, eventType: 'section_focus', label }), { passive: true });
        el.addEventListener('change', () => track({ stage, section, eventType: 'field_blur', label: label + ' updated' }), { passive: true });
      };
      bindCustField('uber-pickup-input', 'portal_book_route', 'checkout_details', 'Entered portal pickup');
      bindCustField('uber-dropoff-input', 'portal_book_route', 'checkout_details', 'Entered portal dropoff');
      bindCustField('hourly-pickup', 'portal_book_route', 'checkout_details', 'Entered hourly pickup');
      bindCustField('uber-date', 'portal_book_schedule', 'checkout_details', 'Selected portal travel date');
      bindCustField('uber-time', 'portal_book_schedule', 'checkout_details', 'Selected portal pickup time');
      bindCustField('cust-promo', 'checkout_promo_voucher', 'checkout_details', 'Entered portal promo code');
      bindCustField('cust-manual-trxid', 'portal_book_payment', 'checkout_payment', 'Entered portal MFS TrxID');
      bindCustField('cust-pay-modal-sender', 'portal_pay_modal', 'checkout_payment', 'Entered modal sender phone');
      bindCustField('cust-pay-modal-trxid', 'portal_pay_modal', 'checkout_payment', 'Entered modal TrxID');

      const payGrid = document.getElementById('cust-pay-methods-grid');
      if (payGrid) {
        payGrid.addEventListener('click', () => {
          track({ stage: 'checkout_payment', section: 'portal_book_payment', eventType: 'step_advance', label: 'Selected portal payment method' });
        }, { passive: true });
      }
      const payModalBtn = document.getElementById('cust-pay-modal-submit');
      if (payModalBtn) {
        payModalBtn.addEventListener('click', () => {
          track({ stage: 'checkout_payment', section: 'portal_pay_modal', eventType: 'step_advance', label: 'Submitted payment modal' });
        }, { passive: true });
      }
      if (typeof window.switchTab === 'function' && !window.switchTab._trackerWrapped) {
        const origCustSwitch = window.switchTab;
        const wrappedSwitch = function (tabId) {
          const out = origCustSwitch.apply(this, arguments);
          if (tabId === 'book') {
            track({ stage: 'checkout_start', section: 'portal_book_start', eventType: 'step_advance', label: 'Opened Get a Ride booking flow' });
          } else if (tabId === 'fleet') {
            track({ stage: 'explore', section: 'fleet_browse', eventType: 'section_focus', label: 'Opened Browse Fleet tab' });
          }
          return out;
        };
        wrappedSwitch._trackerWrapped = true;
        window.switchTab = wrappedSwitch;
      }
    }
  }

  window.addEventListener('pagehide', function () { flush(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush(true);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindAutoListeners);
  } else {
    bindAutoListeners();
  }

  window.RownaaTracker = {
    track: track,
    flush: flush,
    getSessionId: function () { return sessionId; }
  };
})();
