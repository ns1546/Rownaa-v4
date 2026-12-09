/**
 * Rownaa Unified Subpage Mobile Drawer
 * Ensures every subpage has a working hamburger button with the exact same
 * 6 navigation links as the desktop header.
 */
(function () {
  'use strict';

  function initSubnav() {
    const btn = document.getElementById('rn-menu-btn');
    if (!btn) return;

    let sheet = document.getElementById('rn-subnav-sheet');
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'rn-subnav-sheet';
      sheet.className = 'pwh-sheet';
      sheet.setAttribute('data-open', 'false');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', 'Navigation menu');
      sheet.innerHTML = `
        <div class="pwh-sheet-head">
          <a href="index.html" class="pwh-brand">
            <span class="pwh-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="7" cy="17" r="2.5" />
                <circle cx="17" cy="17" r="2.5" />
                <path d="M5 17H3v-4l2-5h10l3 5h3v4h-2M9.5 17h5" />
              </svg>
            </span>
            <span>Rownaa</span>
          </a>
          <button type="button" class="pwh-sheet-close" id="rn-sheet-close" aria-label="Close menu">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>
        <div class="pwh-sheet-links">
          <a href="services.html">Services</a>
          <a href="find-cars.html">Fleet</a>
          <a href="for-owners.html">For owners</a>
          <a href="drive-with-us.html">Drive with us</a>
          <a href="corporate.html">Corporate</a>
          <a href="how-it-works.html">How it works</a>
          <a href="owner-register.html">Register Car (Owner)</a>
          <a href="driver-register.html">Apply as Driver</a>
        </div>
        <div class="pwh-sheet-actions">
          <a href="login-sliding.html" style="background:transparent; color:#ece7dd; border:1px solid rgba(236,231,221,0.28);">Log in</a>
          <a href="login-sliding.html?mode=signup" style="background:#0a6847; color:#ffffff; border:none;">Get started</a>
        </div>
      `;
      document.body.appendChild(sheet);
    }

    const closeBtn = sheet.querySelector('#rn-sheet-close');
    const setOpen = (open) => {
      sheet.setAttribute('data-open', open ? 'true' : 'false');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    btn.addEventListener('click', () => setOpen(true));
    if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
    sheet.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setOpen(false);
    });
  }

  function initPillNav() {
    const navs = document.querySelectorAll('.pwh-links, .rn-subnav-links');
    navs.forEach((nav) => {
      if (nav.dataset.pillInit) return;
      nav.dataset.pillInit = '1';

      const cursor = document.createElement(nav.tagName === 'UL' ? 'li' : 'span');
      cursor.className = 'rn-nav-cursor';
      cursor.setAttribute('aria-hidden', 'true');
      nav.appendChild(cursor);

      const links = Array.from(nav.querySelectorAll('a'));
      const setTarget = (target) => {
        links.forEach((l) => l.classList.toggle('is-pill-target', l === target));
      };

      const moveTo = (el) => {
        if (!el) return;
        const navRect = nav.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        if (!elRect.width) return;
        cursor.style.width = `${elRect.width}px`;
        cursor.style.left = `${elRect.left - navRect.left}px`;
        cursor.style.opacity = '1';
        setTarget(el);
      };

      const resetToActive = () => {
        const active = nav.querySelector('a.is-active');
        if (active) {
          moveTo(active);
        } else {
          cursor.style.opacity = '0';
          setTarget(null);
        }
      };

      links.forEach((link) => {
        link.addEventListener('mouseenter', () => moveTo(link));
        link.addEventListener('focus', () => moveTo(link));
      });
      nav.addEventListener('mouseleave', resetToActive);
      window.addEventListener('resize', resetToActive);
      resetToActive();
    });
  }

  function initFooterLight() {
    const footer = document.querySelector('.site-footer');
    if (!footer) return;
    if (!('IntersectionObserver' in window)) {
      footer.classList.add('is-lit');
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          footer.classList.toggle('is-lit', entry.isIntersecting);
        });
      },
      { threshold: 0.12 }
    );
    obs.observe(footer);
  }

  function initHeroMenuButton() {
    const btns = Array.from(document.querySelectorAll('[data-hero-menu-btn], #pwh-menu-btn'));
    const pop = document.getElementById('nav-center');
    const closeBtn = document.getElementById('pwh-menu-close');
    if (!btns.length || !pop) return;

    const setMenuOpen = (open, triggerBtn) => {
      if (open && triggerBtn) {
        const root = pop.closest('.pwh-root');
        if (root) {
          const rootRect = root.getBoundingClientRect();
          const btnRect = triggerBtn.getBoundingClientRect();
          pop.style.top = `${Math.max(10, btnRect.top - rootRect.top)}px`;
          pop.style.left = `${Math.max(12, btnRect.left - rootRect.left)}px`;
        }
      }
      pop.hidden = !open;
      btns.forEach((b) => b.setAttribute('aria-expanded', open ? 'true' : 'false'));
    };

    btns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setMenuOpen(pop.hidden, btn);
      });
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setMenuOpen(false);
      });
    }

    document.addEventListener('click', (e) => {
      const clickedTrigger = btns.some((b) => b.contains(e.target));
      if (!pop.hidden && !pop.contains(e.target) && !clickedTrigger) {
        setMenuOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initSubnav();
    initHeroMenuButton();
    initPillNav();
    initFooterLight();
  });
})();
