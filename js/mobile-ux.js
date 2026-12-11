/* ==========================================================================
   ROWNAA — Unified Mobile App UX Helpers (js/mobile-ux.js)
   Progressive enhancement for mobile drawers, popovers, swipe rails,
   responsive card tables, and non-blocking toasts.
   Safe to include on every HTML page (zero hardcoded ID requirements).
   ========================================================================== */
(function () {
  'use strict';

  // 1. Non-blocking Mobile Toast Notification
  let toastContainer = null;
  window.rownaaToast = function (message, type) {
    if (!message) return;
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.className = 'rownaa-toast-container';
      toastContainer.setAttribute('role', 'status');
      toastContainer.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastContainer);
    }
    const toast = document.createElement('div');
    toast.className = 'rownaa-toast' + (type ? ' ' + type : '');
    toast.textContent = String(message);
    toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  };

  // 2. Mobile Sidebar Drawer Manager (for portals with .sidebar)
  function initMobileSidebarDrawer() {
    const sidebar = document.querySelector('aside.sidebar');
    if (!sidebar) return;

    let backdrop = document.querySelector('.mobile-sidebar-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.className = 'mobile-sidebar-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }

    // Ensure close button inside sidebar header on mobile
    const brand = sidebar.querySelector('.brand');
    if (brand && !brand.querySelector('.mobile-drawer-close-btn')) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'mobile-drawer-close-btn';
      closeBtn.setAttribute('aria-label', 'Close navigation menu');
      closeBtn.innerHTML = '&times;';
      closeBtn.style.display = 'none';
      closeBtn.addEventListener('click', closeDrawer);
      brand.appendChild(closeBtn);
    }

    function openDrawer() {
      sidebar.classList.add('mobile-drawer-open');
      sidebar.style.display = '';
      sidebar.style.position = '';
      sidebar.style.zIndex = '';
      backdrop.classList.add('active');
      document.body.style.overflow = 'hidden';
    }

    function closeDrawer() {
      sidebar.classList.remove('mobile-drawer-open');
      sidebar.style.display = '';
      sidebar.style.position = '';
      sidebar.style.zIndex = '';
      backdrop.classList.remove('active');
      document.body.style.overflow = '';
    }

    window.rownaaOpenMobileDrawer = openDrawer;
    window.rownaaCloseMobileDrawer = closeDrawer;

    backdrop.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('mobile-drawer-open')) {
        closeDrawer();
      }
    });

    // Clear mobile drawer styles when resizing back to desktop
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) {
        closeDrawer();
      }
    });
  }

  // 3. Outside-Tap & Escape Close for Header Popovers (#notif-dropdown, #role-switcher-dropdown)
  function initPopoverDismiss() {
    document.addEventListener('click', (e) => {
      const notif = document.getElementById('notif-dropdown');
      if (notif && (notif.classList.contains('active') || notif.style.display === 'flex')) {
        const trigger = e.target.closest('#btn-notif, #btn-owner-notif, #btn-admin-notif-bell, #notif-dropdown');
        if (!trigger) {
          notif.classList.remove('active');
          notif.style.display = 'none';
        }
      }

      const roleDrop = document.getElementById('role-switcher-dropdown');
      if (roleDrop && roleDrop.style.display === 'block') {
        const inRole = e.target.closest('#role-switcher-dropdown') ||
          (e.target.closest('button') && /Portals/i.test(e.target.closest('button').textContent || ''));
        if (!inRole) {
          roleDrop.style.display = 'none';
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const notif = document.getElementById('notif-dropdown');
      if (notif) {
        notif.classList.remove('active');
        notif.style.display = 'none';
      }
      const roleDrop = document.getElementById('role-switcher-dropdown');
      if (roleDrop) roleDrop.style.display = 'none';
    });
  }

  // 4. Auto-Center Active Tab Inside Horizontal Swipe Rails
  function initSwipeRailCentering() {
    const railSelector = '.tabs, .page-tabs, .svc-tabs, .trip-tabs, #cust-trip-tabs, #regs-sub-tabs, #pricing-tabs';
    document.addEventListener('click', (e) => {
      const tab = e.target.closest('.tab-item, .pt-item, .s-tab, .trip-tab-pill, .bs-tab, .stab');
      if (!tab) return;
      const rail = tab.closest(railSelector);
      if (!rail || window.innerWidth > 900) return;
      requestAnimationFrame(() => {
        try {
          tab.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch (_) { }
      });
    });
  }

  // 5. Universal Native Bottom Sheet Detail Viewer (Live DOM Move & Safe Restore)
  let activeSheetCtx = null;
  let sheetEls = null;

  let isHandlingPopstate = false;
  let lastPortalExitBackAt = 0;
  let portalGuardArmed = false;

  function pushNavState(layerTag, extra) {
    if (isHandlingPopstate) return;
    if (typeof window === 'undefined' || !window.history || typeof window.history.pushState !== 'function') return;
    try {
      const cur = window.history.state;
      if (layerTag === 'overlay' && cur && cur.__rownaaLayer === 'overlay') return;
      window.history.pushState(Object.assign({ __rownaaLayer: layerTag, ts: Date.now() }, extra || {}), '');
    } catch (_) {}
  }

  function armPortalBackGuard(portalCtx) {
    if (!portalCtx && !document.getElementById('drv-trips-container')) return;
    if (portalGuardArmed) return;
    portalGuardArmed = true;
    const armOnce = () => {
      if (typeof window === 'undefined' || !window.history || typeof window.history.pushState !== 'function') return;
      try {
        if (!window.history.state || window.history.state.__rownaaLayer === 'base') {
          window.history.pushState({ __rownaaLayer: 'portal-guard', ts: Date.now() }, '');
        }
      } catch (_) {}
    };
    window.addEventListener('pointerdown', armOnce, { once: true, passive: true });
    window.addEventListener('touchstart', armOnce, { once: true, passive: true });
    window.addEventListener('keydown', armOnce, { once: true, passive: true });
  }

  function closeTopmostOverlayLayer() {
    // 1. Mobile App Bottom Sheet
    if (sheetEls && sheetEls.sheet && sheetEls.sheet.classList.contains('open')) {
      closeAppSheet();
      return true;
    }

    // 2. Customer Live Trip Tracker Modal
    const tracker = document.getElementById('custTripTrackerModal');
    if (tracker && getComputedStyle(tracker).display !== 'none') {
      if (typeof window.closeCustomerTripTracker === 'function') window.closeCustomerTripTracker();
      else tracker.style.display = 'none';
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      return true;
    }

    // 3. Customer Map Modal
    const custMapModal = document.getElementById('custMapModal');
    if (custMapModal && (custMapModal.classList.contains('active') || getComputedStyle(custMapModal).display !== 'none')) {
      if (typeof window.closeCustMapModal === 'function') {
        window.closeCustMapModal();
      } else {
        custMapModal.classList.remove('active');
        custMapModal.style.display = 'none';
      }
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      return true;
    }

    // 4. Customer Payment / Cross-sell / Review / Schedule Popover
    const schedPop = document.getElementById('uber-schedule-popover');
    if (schedPop && getComputedStyle(schedPop).display !== 'none') {
      if (typeof window.toggleUberSchedulePopover === 'function') window.toggleUberSchedulePopover(false);
      else schedPop.style.display = 'none';
      return true;
    }

    const revPanel = document.getElementById('review-modal-panel');
    if (revPanel && (revPanel.classList.contains('active') || getComputedStyle(revPanel).display !== 'none')) {
      const cBtn = revPanel.querySelector('[onclick*="close"], .close-btn');
      if (cBtn) cBtn.click();
      else {
        revPanel.classList.remove('active');
        revPanel.style.display = 'none';
      }
      return true;
    }

    // 5. Slide Panels (Admin / Owner / Customer)
    const activeSlides = Array.from(document.querySelectorAll('.slide-panel.active'));
    if (activeSlides.length > 0) {
      const topSlide = activeSlides[activeSlides.length - 1];
      const closeBtn = topSlide.querySelector('[onclick*="close"], [onclick*="Close"], .close-btn, .slide-close');
      if (closeBtn) closeBtn.click();
      else topSlide.classList.remove('active');
      document.body.style.overflow = '';
      return true;
    }

    // 6. Standard Overlays & Modals across Portals and Landing Page
    const overlayIds = [
      'cust-pay-modal',
      'ew-cross-sell-modal',
      'addVehicleModal',
      'editBusinessModal',
      'addPaymentModal',
      'docRenewModal',
      'addStaffModal',
      'assignUserPwdModal',
      'wipeDataWizardModal',
      'planModal',
      'voucherModal',
      'vehicleProfileModal',
      'legalModal',
      'forgot-password-modal',
      'verify-email-modal'
    ];
    for (let i = overlayIds.length - 1; i >= 0; i--) {
      const el = document.getElementById(overlayIds[i]);
      if (!el) continue;
      const isShown = el.classList.contains('active') || getComputedStyle(el).display !== 'none';
      if (isShown) {
        const closeBtn = el.querySelector('[aria-label*="Close"], [onclick*="close"], [onclick*="Close"], .close-btn, .modal-close');
        if (closeBtn) closeBtn.click();
        else {
          el.classList.remove('active');
          el.style.display = 'none';
        }
        document.body.style.overflow = '';
        return true;
      }
    }

    const genericOverlay = Array.from(document.querySelectorAll('.modal-overlay.active, .owner-modal-overlay.active, .map-modal-overlay.active')).pop();
    if (genericOverlay) {
      const closeBtn = genericOverlay.querySelector('[aria-label*="Close"], [onclick*="close"], [onclick*="Close"], .close-btn');
      if (closeBtn) closeBtn.click();
      else {
        genericOverlay.classList.remove('active');
        genericOverlay.style.display = 'none';
      }
      document.body.style.overflow = '';
      return true;
    }

    // 7. Mobile Navigation Drawers & Hero Menus
    const sidebar = document.querySelector('aside.sidebar.mobile-drawer-open, .app-sidebar.mobile-drawer-open');
    if (sidebar) {
      if (typeof window.rownaaCloseMobileDrawer === 'function') window.rownaaCloseMobileDrawer();
      else sidebar.classList.remove('mobile-drawer-open');
      return true;
    }

    const navCenter = document.getElementById('nav-center');
    if (navCenter && navCenter.classList.contains('active')) {
      navCenter.classList.remove('active');
      const burger = document.getElementById('nav-burger');
      if (burger) burger.classList.remove('active');
      return true;
    }

    const pwhSheet = document.querySelector('.pwh-sheet[data-open="true"]');
    if (pwhSheet) {
      const closePwh = pwhSheet.querySelector('[id*="close"], button');
      if (closePwh) closePwh.click();
      else pwhSheet.setAttribute('data-open', 'false');
      return true;
    }

    return false;
  }

  function hasAnyOverlayOpenNow() {
    if (sheetEls && sheetEls.sheet && sheetEls.sheet.classList.contains('open')) return true;
    if (document.querySelector('.slide-panel.active, aside.sidebar.mobile-drawer-open, #nav-center.active, .pwh-sheet[data-open="true"], .modal-overlay.active, .owner-modal-overlay.active, .map-modal-overlay.active')) return true;
    const modalIds = ['custTripTrackerModal', 'custMapModal', 'cust-pay-modal', 'ew-cross-sell-modal', 'legalModal', 'addStaffModal', 'assignUserPwdModal', 'wipeDataWizardModal', 'planModal', 'voucherModal', 'vehicleProfileModal'];
    return modalIds.some((id) => {
      const el = document.getElementById(id);
      return el && getComputedStyle(el).display !== 'none';
    });
  }

  function ensureAppSheet() {
    if (sheetEls) return sheetEls;
    const backdrop = document.createElement('div');
    backdrop.id = 'm-app-sheet-backdrop';
    backdrop.className = 'm-app-sheet-backdrop';
    backdrop.hidden = true;

    const sheet = document.createElement('div');
    sheet.id = 'm-app-sheet';
    sheet.className = 'm-app-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-labelledby', 'm-app-sheet-title');
    sheet.hidden = true;
    sheet.innerHTML = [
      '<div class="m-app-sheet-handle-bar"><span class="m-app-sheet-handle"></span></div>',
      '<div class="m-app-sheet-head">',
      '  <div class="m-app-sheet-titles">',
      '    <div class="m-app-sheet-kicker" id="m-app-sheet-kicker"></div>',
      '    <h3 class="m-app-sheet-title" id="m-app-sheet-title">Details</h3>',
      '  </div>',
      '  <button type="button" class="m-app-sheet-close" id="m-app-sheet-close" aria-label="Close details">',
      '    <i class="ph-bold ph-x"></i>',
      '  </button>',
      '</div>',
      '<div class="m-app-sheet-body" id="m-app-sheet-body"></div>'
    ].join('');

    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);

    const closeBtn = sheet.querySelector('#m-app-sheet-close');
    const titleEl = sheet.querySelector('#m-app-sheet-title');
    const kickerEl = sheet.querySelector('#m-app-sheet-kicker');
    const bodyEl = sheet.querySelector('#m-app-sheet-body');
    const handleBar = sheet.querySelector('.m-app-sheet-handle-bar');

    backdrop.addEventListener('click', closeAppSheet);
    closeBtn.addEventListener('click', closeAppSheet);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeSheetCtx) closeAppSheet();
    });

    // Swipe down gesture on sheet handle bar
    let startY = 0;
    let deltaY = 0;
    handleBar.addEventListener('touchstart', (e) => {
      if (!e.touches || !e.touches.length) return;
      startY = e.touches[0].clientY;
      deltaY = 0;
      sheet.style.transition = 'none';
    }, { passive: true });
    handleBar.addEventListener('touchmove', (e) => {
      if (!e.touches || !e.touches.length) return;
      deltaY = Math.max(0, e.touches[0].clientY - startY);
      sheet.style.transform = `translateY(${deltaY}px)`;
    }, { passive: true });
    handleBar.addEventListener('touchend', () => {
      sheet.style.transition = '';
      if (deltaY > 75) {
        sheet.style.transform = '';
        closeAppSheet();
      } else {
        sheet.style.transform = '';
      }
      startY = 0;
      deltaY = 0;
    });

    sheetEls = { backdrop, sheet, titleEl, kickerEl, bodyEl };
    return sheetEls;
  }

  function restoreSheetElement(ctx) {
    if (!ctx) return;
    const { el, stub, table } = ctx;
    if (table) table._mSheetSuspend = true;
    try {
      el.classList.remove('m-in-sheet');
      if (stub && stub.parentNode) {
        stub.parentNode.insertBefore(el, stub);
        stub.remove();
      } else if (stub) {
        stub.remove();
      }
    } finally {
      if (table) {
        setTimeout(() => { table._mSheetSuspend = false; }, 0);
      }
    }
  }

  function closeAppSheet() {
    document.body.classList.remove('m-sheet-open');
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    if (!activeSheetCtx || !sheetEls) return;
    const ctx = activeSheetCtx;
    activeSheetCtx = null;
    sheetEls.sheet.classList.remove('open');
    sheetEls.backdrop.classList.remove('open');
    document.body.classList.remove('m-sheet-open');
    restoreSheetElement(ctx);
    sheetEls.bodyEl.innerHTML = '';
    sheetEls.sheet.hidden = true;
    sheetEls.backdrop.hidden = true;
    if (sheetEls.sheet) sheetEls.sheet.style.transform = '';
  }

  function openAppSheetForElement(el, opts) {
    if (!el) return;
    const options = opts || {};
    const els = ensureAppSheet();
    if (activeSheetCtx) {
      restoreSheetElement(activeSheetCtx);
      els.bodyEl.innerHTML = '';
      activeSheetCtx = null;
    }

    const table = options.isTableRow ? el.closest('table') : null;
    if (table) table._mSheetSuspend = true;

    const stub = el.cloneNode(true);
    stub.classList.add('m-sheet-stub');
    stub.classList.remove('m-row-expanded', 'ct-expanded', 'ob-expanded');
    stub.setAttribute('aria-hidden', 'true');
    if (stub.hasAttribute('id')) stub.removeAttribute('id');
    stub.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    stub.querySelectorAll('[onclick]').forEach((n) => n.removeAttribute('onclick'));

    if (el.parentNode) {
      el.parentNode.insertBefore(stub, el);
    }

    els.titleEl.textContent = options.title || 'Details';
    els.kickerEl.textContent = options.kicker || '';
    els.kickerEl.style.display = options.kicker ? 'block' : 'none';

    els.bodyEl.innerHTML = '';
    el.classList.add('m-in-sheet');
    if (options.isTableRow) {
      const wrap = document.createElement('div');
      wrap.className = 'm-sheet-table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'm-sheet-table';
      const tbody = document.createElement('tbody');
      tbody.appendChild(el);
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      els.bodyEl.appendChild(wrap);
    } else {
      els.bodyEl.appendChild(el);
    }

    if (table) {
      setTimeout(() => { table._mSheetSuspend = false; }, 0);
    }

    activeSheetCtx = { el, stub, table };
    els.backdrop.hidden = false;
    els.sheet.hidden = false;
    document.body.classList.add('m-sheet-open');
    requestAnimationFrame(() => {
      els.backdrop.classList.add('open');
      els.sheet.classList.add('open');
    });
    pushNavState('overlay');
  }

  window.RownaaAppSheet = {
    openElement: openAppSheetForElement,
    close: closeAppSheet
  };

  // Auto-Label Cells & 2-Line App List Conversion for Responsive Card Tables (.mobile-card-table)
  function syncTableDataLabels(table) {
    if (!table || table._mSheetSuspend) return;
    const headers = Array.from(table.querySelectorAll('thead th'))
      .filter((th) => !th.classList.contains('rownaa-bulk-th'))
      .map((th) => th.textContent.replace(/\s+/g, ' ').trim());
    if (!headers.length) return;
    const isPricingTbl = Boolean(table.closest('#pnl-pricing'));
    table.querySelectorAll('tbody tr').forEach((row) => {
      if (row.classList.contains('m-sheet-stub') || row.classList.contains('inv-detail-row')) return;
      const cells = Array.from(row.children).filter(
        (el) => el.tagName === 'TD'
          && !el.classList.contains('rownaa-bulk-td')
          && !el.classList.contains('m-row-toggle-cell')
          && !el.classList.contains('m-row-chevron-cell')
      );
      if (!cells.length) return;
      const isPlaceholder = cells.some((c) => c.hasAttribute('colspan'));
      let summaryAssigned = false;
      let subAssigned = false;

      cells.forEach((cell, idx) => {
        if (!cell.hasAttribute('colspan') && headers[idx]) {
          cell.setAttribute('data-label', headers[idx]);
          const hasInteractive = Boolean(cell.querySelector('input, select, textarea, button, a, img, svg'));
          const txt = (cell.textContent || '').replace(/\s+/g, ' ').trim();
          if (!hasInteractive && (txt === '—' || txt === '-' || txt === 'N/A' || txt === '')) {
            cell.setAttribute('data-empty', '1');
          } else {
            cell.removeAttribute('data-empty');
          }
        }
      });

      if (isPlaceholder || cells.length < 3) return;

      // Classify cells for crisp 2-line native mobile list rows + full bottom sheet on tap
      const lastCell = cells[cells.length - 1];
      const lastHasAction = Boolean(lastCell.querySelector('button, a, .btn'));
      const lastLabel = (lastCell.getAttribute('data-label') || '').toLowerCase();
      const hasActionBar = lastHasAction || /action|invoice/i.test(lastLabel);

      let detailCount = 0;
      cells.forEach((cell, idx) => {
        cell.classList.remove('m-primary-cell', 'm-sub-cell', 'm-summary-cell', 'm-action-cell', 'm-detail-cell');
        if (idx === 0) {
          cell.classList.add('m-primary-cell');
          return;
        }
        if (hasActionBar && idx === cells.length - 1) {
          cell.classList.add('m-action-cell');
          detailCount++;
          return;
        }
        const lbl = (cell.getAttribute('data-label') || '').toLowerCase();
        const hasEditableControl = Boolean(cell.querySelector('input, select, textarea'));
        const isStatusOrNet = Boolean(cell.querySelector('.status-badge, .badge, .t-amt, .pay-pill')) ||
          /^(status|payout status|net payout|net to owner|type|seats|fare|amount|total|price|monthly)$/i.test(lbl);
        if (!summaryAssigned && !hasEditableControl && isStatusOrNet && !cell.hasAttribute('data-empty')) {
          cell.classList.add('m-summary-cell');
          summaryAssigned = true;
          return;
        }
        // In pricing tables keep 1 non-input summary or seats badge visible, open full editor sheet on tap
        if (isPricingTbl && idx === 1 && !summaryAssigned && !hasEditableControl) {
          cell.classList.add('m-summary-cell');
          summaryAssigned = true;
          return;
        }
        // Assign at most 1 concise secondary subtitle cell (no interactive inputs) for 2-line list feel
        if (!subAssigned && !hasEditableControl && !cell.hasAttribute('data-empty') && idx <= 2) {
          cell.classList.add('m-sub-cell');
          subAssigned = true;
          detailCount++; // Also show inside bottom sheet for full clarity
          return;
        }
        if (!cell.hasAttribute('data-empty')) {
          cell.classList.add('m-detail-cell');
          detailCount++;
        }
      });

      row.classList.add('m-app-list-tr');
      const existingToggle = row.querySelector('.m-row-toggle-cell');
      if (existingToggle) existingToggle.remove();

      if (detailCount > 0 && !row.querySelector('.m-row-chevron-cell')) {
        const chevCell = document.createElement('td');
        chevCell.className = 'm-row-chevron-cell';
        chevCell.innerHTML = '<button type="button" class="m-row-open-btn" aria-label="Open details"><i class="ph-bold ph-caret-right"></i></button>';
        row.appendChild(chevCell);
      }
    });
  }

  // 7. Mobile Section Accordions (Profiles, Pricing Settings, Triggers, Rider Details)
  function initMobileAccordions() {
    const selectors = [
      '#pnl-profile .profile-card',
      '#pnl-profile .data-card',
      '#pnl-profile .cust-profile-form-card',
      '#pnl-pricing .pricing-sub-panel > .data-card',
      '#pnl-notif .admin-card-box',
      '#pnl-content .admin-card-box',
      '#pnl-book .form-section:first-of-type'
    ];
    document.querySelectorAll(selectors.join(', ')).forEach((card) => {
      if (card.dataset.mAccInit) return;
      const titleEl = card.querySelector('h3, .fs-title, .card-title');
      if (!titleEl) return;
      card.dataset.mAccInit = '1';
      card.classList.add('m-acc-card');

      // Wrap all siblings after titleEl into .m-acc-body so desktop is untouched and mobile collapses cleanly
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'm-acc-body';
      let next = titleEl.nextSibling;
      while (next) {
        const cur = next;
        next = cur.nextSibling;
        bodyWrap.appendChild(cur);
      }
      card.appendChild(bodyWrap);

      titleEl.classList.add('m-acc-trigger');
      titleEl.setAttribute('role', 'button');
      titleEl.setAttribute('tabindex', '0');
      titleEl.setAttribute('aria-expanded', 'false');
      if (!titleEl.querySelector('.m-acc-caret')) {
        const caret = document.createElement('i');
        caret.className = 'ph ph-caret-down m-acc-caret';
        titleEl.appendChild(caret);
      }

      const toggleAcc = () => {
        const open = card.classList.toggle('m-acc-open');
        titleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      titleEl.addEventListener('click', toggleAcc);
      titleEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleAcc();
        }
      });
    });
  }

  // 8. Mobile Filter Drawer Toggles (hide secondary selects behind "Filters & Sort" button)
  function initMobileFilterDrawers() {
    const bars = document.querySelectorAll('.filter-bar, .bookings-filter-card');
    bars.forEach((bar) => {
      if (bar.dataset.mFilterInit || bar.classList.contains('m-collapsible-filters')) return;
      const controls = Array.from(bar.children).filter((el) =>
        !el.matches('input[type="text"], input[type="search"], .f-search-wrap, .fleet-search-wrap, .m-compact-toolbar, .m-filter-toggle-btn')
      );
      if (controls.length < 2) return;
      bar.dataset.mFilterInit = '1';
      bar.classList.add('m-filter-has-drawer');

      controls.forEach((el) => el.classList.add('m-filter-extra'));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'm-filter-toggle-btn';
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = '<i class="ph-bold ph-sliders-horizontal"></i> <span>Filters &amp; Sort</span> <i class="ph ph-caret-down m-ft-caret"></i>';
      btn.addEventListener('click', () => {
        const open = bar.classList.toggle('m-filter-open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });

      const searchEl = bar.querySelector('input[type="text"], input[type="search"], .f-search-wrap, .fleet-search-wrap');
      if (searchEl && searchEl.nextSibling) {
        bar.insertBefore(btn, searchEl.nextSibling);
      } else {
        bar.insertBefore(btn, bar.firstChild);
      }
    });
  }

  function getRowSheetTitle(row) {
    const primary = row.querySelector('.m-primary-cell') || row.cells?.[0];
    if (!primary) return 'Item Details';
    const raw = (primary.textContent || '').replace(/\s+/g, ' ').trim();
    return raw.length > 56 ? raw.slice(0, 53) + '...' : (raw || 'Item Details');
  }

  function getCardSheetMeta(card) {
    if (card.classList.contains('ct-card')) {
      const route = card.querySelector('.ct-route')?.textContent?.replace(/\s+/g, ' ').trim();
      const id = card.querySelector('.ct-id-chip')?.textContent?.replace(/\s+/g, ' ').trim();
      return { kicker: id || 'My Trip', title: route || 'Trip Details' };
    }
    if (card.classList.contains('ob-card')) {
      const title = card.querySelector('.ob-route-desktop, .ob-rt-txt, .ob-route, h3, h4')?.textContent?.replace(/\s+/g, ' ').trim();
      const id = card.querySelector('.ob-id-chip, .ob-svc-chip, .badge')?.textContent?.replace(/\s+/g, ' ').trim();
      return { kicker: id || 'Dispatch Request', title: title || 'Booking Details' };
    }
    if (card.classList.contains('car-card')) {
      const title = card.querySelector('h3, h4, .car-title, .cc-name')?.textContent?.replace(/\s+/g, ' ').trim();
      const sub = card.querySelector('.cc-cat, .car-plate, .badge')?.textContent?.replace(/\s+/g, ' ').trim();
      return { kicker: sub || 'Fleet Vehicle', title: title || 'Vehicle Details' };
    }
    if (card.classList.contains('inv-mob-card')) {
      const title = card.querySelector('.inv-mob-title, h4, strong')?.textContent?.replace(/\s+/g, ' ').trim();
      return { kicker: 'Inventory Vehicle', title: title || 'Vehicle Details' };
    }
    return { kicker: 'Details', title: 'Item Details' };
  }

  function initMobileCardTables() {
    const tables = document.querySelectorAll('table.mobile-card-table, table.table:not(.table-no-card)');
    tables.forEach((table) => {
      if (!table.classList.contains('mobile-card-table')) {
        table.classList.add('mobile-card-table');
      }
      syncTableDataLabels(table);
      const tbody = table.querySelector('tbody');
      if (tbody && typeof MutationObserver !== 'undefined') {
        const obs = new MutationObserver(() => syncTableDataLabels(table));
        obs.observe(tbody, { childList: true, subtree: false });
      }
      if (!table.dataset.mSheetClickBound) {
        table.dataset.mSheetClickBound = '1';
        table.addEventListener('click', (e) => {
          if (window.innerWidth > 768) return;
          const row = e.target.closest('tbody tr.m-app-list-tr');
          if (!row || row.classList.contains('m-in-sheet') || row.classList.contains('m-sheet-stub')) return;
          if (!row.querySelector('.m-row-chevron-cell')) return;
          // Preserve native clicks on inline inputs, selects, links, and explicit inline buttons
          if (e.target.closest('button:not(.m-row-open-btn), a, input, select, textarea, label')) return;
          e.preventDefault();
          const panel = row.closest('.panel, .tab-panel, [id^="pnl-"]');
          const kicker = panel?.querySelector('.ph-title, h1, h2')?.textContent?.replace(/\s+/g, ' ').trim() ||
            document.getElementById('head-title')?.textContent?.trim() || 'Record Details';
          openAppSheetForElement(row, {
            kicker,
            title: getRowSheetTitle(row),
            isTableRow: true
          });
        });
      }
    });
  }

  // Tap-to-Bottom-Sheet for Customer Trip Cards, Owner Bookings & Fleet Cards
  function initCardListSheets() {
    document.addEventListener('click', (e) => {
      if (window.innerWidth > 768) return;
      if (e.target.closest('.m-app-sheet')) return;
      const card = e.target.closest('.ct-card, .ob-card, .car-card');
      if (!card || card.classList.contains('m-in-sheet') || card.classList.contains('m-sheet-stub')) return;
      // Ignore fleet picker cards inside #pnl-book or overview quick grid (clicking picks a car!)
      if (card.closest('#pnl-book, #overview-fleet-preview, #book-vehicle-photo-grid')) return;
      // Ignore direct clicks on native buttons/links unless user clicked our details trigger button
      const directControl = e.target.closest('button, a, input, select, textarea, label');
      if (directControl && !directControl.classList.contains('ct-mobile-toggle') && !directControl.classList.contains('ob-mobile-details-btn')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const meta = getCardSheetMeta(card);
      openAppSheetForElement(card, {
        kicker: meta.kicker,
        title: meta.title,
        isTableRow: false
      });
    }, true);
  }

  // 9. Smart Material App Bar (Auto Back Button + Clean Portal Switcher) & Context-Aware Mobile FAB
  function detectPortalContext() {
    if (document.getElementById('pnl-dashboard')) return { portal: 'customer', rootTab: 'dashboard' };
    if (document.getElementById('pnl-home')) return { portal: 'owner', rootTab: 'home' };
    if (document.getElementById('pnl-dash')) return { portal: 'admin', rootTab: 'dash' };
    return null;
  }

  function getActiveTabId(ctx) {
    if (!ctx) return '';
    const activePanel = document.querySelector('.panel.active[id^="pnl-"], .tab-panel.active[id^="pnl-"], .tab-content.active[id^="pnl-"]');
    if (activePanel && activePanel.id) return activePanel.id.replace(/^pnl-/, '');
    return ctx.rootTab;
  }

  let fabEl = null;
  let backBtnEl = null;

  function syncAppShell() {
    const ctx = detectPortalContext();
    if (!ctx) return;
    const activeTab = getActiveTabId(ctx);
    const wizardStep = Number(window.__custWizardStep || 1);
    const isSubScreen = ctx.portal === 'customer'
      ? false
      : (activeTab !== ctx.rootTab || wizardStep > 1);

    if (backBtnEl) {
      backBtnEl.classList.toggle('is-visible', isSubScreen);
      backBtnEl.setAttribute('aria-hidden', isSubScreen ? 'false' : 'true');
    }

    if (fabEl) {
      let fabCfg = null;
      if (ctx.portal === 'customer') {
        fabCfg = null;
      } else if (ctx.portal === 'owner') {
        // Owner already has '+ Add' in #owner-fleet-mobile-bar and '+ Add Car' on Home hero; avoid FAB covering Renew Docs
        fabCfg = null;
      } else if (ctx.portal === 'admin') {
        if (activeTab === 'inventory') {
          fabCfg = {
            label: 'Add Vehicle',
            icon: 'ph-plus',
            onClick: () => {
              if (typeof window.openVehicleProfileModal === 'function') window.openVehicleProfileModal();
              else if (typeof window.openAddVehicleModal === 'function') window.openAddVehicleModal();
            }
          };
        } else if (activeTab === 'regs') {
          fabCfg = {
            label: 'Register',
            icon: 'ph-user-plus',
            onClick: () => {
              const staffBtn = document.getElementById('staff-fleet-reg-btn');
              if (staffBtn && typeof window.openStaffFleetRegModal === 'function') {
                window.openStaffFleetRegModal();
              } else if (typeof window.openDriverRegistrationModal === 'function') {
                window.openDriverRegistrationModal();
              }
            }
          };
        } else if (activeTab === 'subs') {
          fabCfg = { label: 'New Plan', icon: 'ph-plus', onClick: () => window.createSubscriptionPlan && window.createSubscriptionPlan() };
        } else if (activeTab === 'roles') {
          fabCfg = { label: 'Add Staff', icon: 'ph-user-plus', onClick: () => window.openAddStaffModal && window.openAddStaffModal() };
        }
      }

      if (fabCfg) {
        fabEl.innerHTML = `<i class="ph-bold ${fabCfg.icon}"></i><span>${fabCfg.label}</span>`;
        fabEl.onclick = fabCfg.onClick;
        fabEl.classList.add('is-visible');
        fabEl.hidden = false;
      } else {
        fabEl.classList.remove('is-visible');
        fabEl.hidden = true;
      }
    }
  }

  window.rownaaSyncAppShell = syncAppShell;

  function initAppTopBarAndFAB() {
    const ctx = detectPortalContext();
    if (!ctx) return;

    const tabHistory = ctx ? [ctx.rootTab] : [];
    const header = document.querySelector('header.top-header');
    if (ctx && header) {
      const roleDrop = document.getElementById('role-switcher-dropdown');
      const roleTrigger = roleDrop?.previousElementSibling;
      if (roleTrigger && roleTrigger.tagName === 'BUTTON') {
        roleTrigger.classList.add('m-portal-switcher-btn');
      }

      const headTitle = document.getElementById('head-title') || header.querySelector('.header-title');
      if (headTitle && !document.getElementById('m-app-back-btn')) {
        backBtnEl = document.createElement('button');
        backBtnEl.type = 'button';
        backBtnEl.id = 'm-app-back-btn';
        backBtnEl.className = 'm-app-back-btn';
        backBtnEl.setAttribute('aria-label', 'Go back');
        backBtnEl.innerHTML = '<i class="ph-bold ph-arrow-left"></i>';
        backBtnEl.addEventListener('click', () => {
          closeAppSheet();
          const activeTab = getActiveTabId(ctx);
          if (ctx.portal === 'customer' && activeTab === 'book') {
            if (typeof window.__custWizardPrev === 'function' && window.__custWizardPrev()) return;
            const pnlBook = document.getElementById('pnl-book');
            if (pnlBook && pnlBook.getAttribute('data-uber-stage') === 'rides' && typeof window.setUberBookStage === 'function') {
              window.setUberBookStage('plan');
              return;
            }
          }
          if (typeof window.switchTab === 'function') {
            isHandlingPopstate = true;
            try {
              if (tabHistory.length > 1) {
                tabHistory.pop();
                window.switchTab(tabHistory[tabHistory.length - 1] || ctx.rootTab);
              } else {
                window.switchTab(ctx.rootTab);
              }
            } finally {
              setTimeout(() => { isHandlingPopstate = false; }, 0);
            }
          }
        });
        header.insertBefore(backBtnEl, headTitle);
      } else {
        backBtnEl = document.getElementById('m-app-back-btn');
      }
    }

    if (ctx && !document.getElementById('m-app-fab')) {
      fabEl = document.createElement('button');
      fabEl.type = 'button';
      fabEl.id = 'm-app-fab';
      fabEl.className = 'm-app-fab';
      fabEl.hidden = true;
      document.body.appendChild(fabEl);
    } else if (ctx) {
      fabEl = document.getElementById('m-app-fab');
    }

    // Wrap switchTab so any navigation closes sheet, pushes History state for mobile Back button, and syncs shell chrome
    if (ctx && typeof window.switchTab === 'function' && !window.switchTab._mShellWrapped) {
      const origSwitchTab = window.switchTab;
      const wrapped = function (id) {
        const prevTab = getActiveTabId(ctx);
        closeAppSheet();
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        const res = origSwitchTab.apply(this, arguments);
        const nextTab = getActiveTabId(ctx) || id;
        if (!isHandlingPopstate && nextTab && nextTab !== prevTab) {
          if (tabHistory[tabHistory.length - 1] !== nextTab) tabHistory.push(nextTab);
          if (tabHistory.length > 25) tabHistory.shift();
          pushNavState('tab', { tab: nextTab });
        }
        syncAppShell();
        if (window.innerWidth <= 768) {
          try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) { window.scrollTo(0, 0); }
        }
        return res;
      };
      wrapped._mShellWrapped = true;
      window.switchTab = wrapped;
    }

    // Also observe panel active attribute changes directly
    const panels = document.querySelectorAll('.panel[id^="pnl-"], .tab-panel[id^="pnl-"]');
    if (panels.length && typeof MutationObserver !== 'undefined') {
      const pObs = new MutationObserver(() => syncAppShell());
      panels.forEach((p) => pObs.observe(p, { attributes: true, attributeFilter: ['class'] }));
    }
    // Wrap customer booking sub-stages so phone Back button steps back naturally inside Get a Ride
    if (ctx && ctx.portal === 'customer') {
      if (typeof window.setUberBookStage === 'function' && !window.setUberBookStage._mBackWrapped) {
        const origStage = window.setUberBookStage;
        const wrappedStage = function (stage) {
          const prevStage = document.getElementById('pnl-book')?.getAttribute('data-uber-stage') || 'plan';
          const out = origStage.apply(this, arguments);
          if (!isHandlingPopstate && stage === 'rides' && prevStage !== 'rides') {
            pushNavState('uber-stage', { stage: 'rides' });
          }
          return out;
        };
        wrappedStage._mBackWrapped = true;
        window.setUberBookStage = wrappedStage;
      }

      if (typeof window.setCustBookWizardStep === 'function' && !window.setCustBookWizardStep._mBackWrapped) {
        const origStep = window.setCustBookWizardStep;
        const wrappedStep = function (step) {
          const prevStep = Number(window.__custWizardStep || 1);
          const out = origStep.apply(this, arguments);
          const nextStep = Number(window.__custWizardStep || 1);
          if (!isHandlingPopstate && nextStep > prevStep) {
            pushNavState('wizard-step', { step: nextStep });
          }
          return out;
        };
        wrappedStep._mBackWrapped = true;
        window.setCustBookWizardStep = wrappedStep;
      }
    }

    syncAppShell();
    // Initialize History Base State + Overlay Mutation Watcher + Hardware Back (popstate) Handler
    if (!window._rownaaBackHandlerBound) {
      window._rownaaBackHandlerBound = true;
      try {
        if (!window.history.state || !window.history.state.__rownaaLayer) {
          window.history.replaceState({ __rownaaLayer: 'base', ts: Date.now() }, '');
        }
      } catch (_) {}

      armPortalBackGuard(ctx);

      if (typeof MutationObserver !== 'undefined') {
        let overlayOpenPrev = hasAnyOverlayOpenNow();
        const ovObs = new MutationObserver(() => {
          const nowOpen = hasAnyOverlayOpenNow();
          if (nowOpen && !overlayOpenPrev && !isHandlingPopstate) {
            pushNavState('overlay');
          }
          overlayOpenPrev = nowOpen;
        });
        const overlayWatchSelectors = [
          '#custTripTrackerModal', '#custMapModal', '#cust-pay-modal', '#ew-cross-sell-modal',
          '#review-modal-panel', '#uber-schedule-popover', '#legalModal', '#addStaffModal',
          '#assignUserPwdModal', '#wipeDataWizardModal', '#planModal', '#voucherModal',
          '#vehicleProfileModal', '#forgot-password-modal', '#verify-email-modal',
          '#nav-center', '.pwh-sheet', 'aside.sidebar', '.app-sidebar',
          '.slide-panel', '.modal-overlay', '.owner-modal-overlay', '.map-modal-overlay'
        ];
        document.querySelectorAll(overlayWatchSelectors.join(', ')).forEach((el) => {
          ovObs.observe(el, {
            subtree: false,
            attributes: true,
            attributeFilter: ['class', 'style', 'data-open']
          });
        });
      }

      let lastHash = window.location.hash;
      document.addEventListener('click', (ev) => {
        const hashNav = ev.target && ev.target.closest ? ev.target.closest('a.nav-item[href="#"], a[href="#"][onclick*="switchTab"]') : null;
        if (hashNav) ev.preventDefault();
      }, false);

      window.addEventListener('popstate', (ev) => {
        if ((!ev || !ev.state) && window.location.hash !== lastHash) {
          lastHash = window.location.hash;
          return;
        }
        lastHash = window.location.hash;
        isHandlingPopstate = true;
        try {
          if (closeTopmostOverlayLayer()) {
            return;
          }

          if (ctx) {
            const activeTab = getActiveTabId(ctx);
            if (ctx.portal === 'customer' && activeTab === 'book') {
              if (typeof window.__custWizardPrev === 'function' && window.__custWizardPrev()) {
                return;
              }
              const pnlBook = document.getElementById('pnl-book');
              if (pnlBook && pnlBook.getAttribute('data-uber-stage') === 'rides' && typeof window.setUberBookStage === 'function') {
                window.setUberBookStage('plan');
                return;
              }
            }

            if (tabHistory.length > 1) {
              tabHistory.pop();
              const prevTab = tabHistory[tabHistory.length - 1] || ctx.rootTab;
              if (typeof window.switchTab === 'function' && prevTab !== activeTab) {
                window.switchTab(prevTab);
                return;
              }
            } else if (activeTab !== ctx.rootTab && typeof window.switchTab === 'function') {
              window.switchTab(ctx.rootTab);
              return;
            }
          }

          // Root of authenticated portal: require 2nd Back tap within 2.2s so accidental Back never closes workspace
          const isPortalPage = Boolean(ctx || document.getElementById('drv-trips-container'));
          if (isPortalPage) {
            const now = Date.now();
            if (now - lastPortalExitBackAt < 2200) {
              return;
            }
            lastPortalExitBackAt = now;
            try {
              window.history.pushState({ __rownaaLayer: 'portal-guard', ts: now }, '');
            } catch (_) {}
            if (typeof window.rownaaToast === 'function') {
              window.rownaaToast('Press back again to exit portal');
            }
          }
        } finally {
          setTimeout(() => { isHandlingPopstate = false; }, 0);
        }
      });
    }

    if (ctx) {
      // Also observe panel active attribute changes directly
      const panels = document.querySelectorAll('.panel[id^="pnl-"], .tab-panel[id^="pnl-"]');
      if (panels.length && typeof MutationObserver !== 'undefined') {
        const pObs = new MutationObserver(() => syncAppShell());
        panels.forEach((p) => pObs.observe(p, { attributes: true, attributeFilter: ['class'] }));
      }
      syncAppShell();
    }
  }

  // 6. Auto-Enhance Standard Modal Overlays with Bottom-Sheet Classes on Mobile
  function initBottomSheetEnhancements() {
    const sheetOverlaySelectors = [
      '#editBusinessModal',
      '#addPaymentModal',
      '#docRenewModal',
      '#addVehicleModal',
      '#addStaffModal',
      '#planModal',
      '#vehicleProfileModal',
      '#ew-cross-sell-modal',
      '#portalModal',
      '#legalModal',
      '#b-modal',
      '#vouchersModal',
      '#authGateModal',
      '#successScreen',
      '#driver-settings-overlay'
    ];
    sheetOverlaySelectors.forEach((sel) => {
      const overlay = document.querySelector(sel);
      if (!overlay) return;
      overlay.classList.add('mobile-bottom-sheet-backdrop');
      const card = overlay.firstElementChild;
      if (card) card.classList.add('mobile-bottom-sheet-card');
    });
  }

  function boot() {
    ensureAppSheet();
    initMobileSidebarDrawer();
    initPopoverDismiss();
    initSwipeRailCentering();
    initMobileCardTables();
    initCardListSheets();
    initMobileAccordions();
    initMobileFilterDrawers();
    initBottomSheetEnhancements();
    initAppTopBarAndFAB();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
