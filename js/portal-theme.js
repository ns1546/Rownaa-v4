/**
 * Rownaa Portals — Black & White Theme Switcher + Universal Runtime WCAG Contrast Guard
 * Shared across Customer Portal, Partner & Chauffeur Portal, Driver Portal,
 * and Admin Command Center. Ensures ZERO invisible text in either Black or White mode.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'rownaa_portal_theme';

  function getSavedTheme() {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      if (val === 'light' || val === 'dark') return val;
    } catch (_) {}
    return 'dark';
  }

  function setSavedTheme(mode) {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (_) {}
  }

  function parseRgb(str) {
    if (!str || str === 'transparent') return null;
    const m = String(str).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
    return { r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]), a: Number.isFinite(a) ? a : 1 };
  }

  function luminance(c) {
    if (!c) return 0;
    const norm = [c.r / 255, c.g / 255, c.b / 255].map(v =>
      v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    );
    return 0.2126 * norm[0] + 0.7152 * norm[1] + 0.0722 * norm[2];
  }

  function contrastRatio(c1, c2) {
    const l1 = luminance(c1);
    const l2 = luminance(c2);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function isPreservedTree(el) {
    return !!el.closest(
      '[data-bw-preserve="true"], .gb-poster-viewport, .gb-poster-slide, .gb-poster-card, .pwh-root, svg, .maplibregl-map, .leaflet-container, .rn-bw-toggle'
    );
  }

  function isIntentionalSolidControl(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'BUTTON' || el.classList.contains('btn') || el.classList.contains('btn-primary') ||
        el.classList.contains('btn-success') || el.classList.contains('btn-danger') ||
        el.classList.contains('btn-submit') || el.classList.contains('seg-btn') ||
        el.classList.contains('tab-item') || el.classList.contains('pt-item') ||
        el.classList.contains('badge') || el.classList.contains('rn-spot-track-btn') ||
        el.classList.contains('rownaa-toast') || el.id === 'notif-badge') {
      return true;
    }
    return false;
  }

  function getEffectiveBg(el, fallbackLight) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = window.getComputedStyle(cur);
      const bg = parseRgb(cs.backgroundColor);
      if (bg && bg.a >= 0.65) {
        return bg;
      }
      cur = cur.parentElement;
    }
    return fallbackLight ? { r: 244, g: 246, b: 249, a: 1 } : { r: 10, g: 12, b: 16, a: 1 };
  }

  function pickHighContrastColorOnLight(orig) {
    if (!orig) return '#0f172a';
    const r = orig.r, g = orig.g, b = orig.b;
    const maxc = Math.max(r, g, b);
    const minc = Math.min(r, g, b);
    const sat = maxc > 0 ? (maxc - minc) / maxc : 0;
    if (sat < 0.22) {
      return orig.a < 0.78 ? '#475569' : '#0f172a';
    }
    if (r > 150 && g > 170 && b < 110) return '#0f766e';
    if (b > 170 && g > 140 && r < 140) return '#0369a1';
    if (g >= r && g >= b) return '#047857';
    if (r > 180 && g > 120 && b < 120) return '#b45309';
    if (b > 160 && r > 120) return '#6d28d9';
    if (r > 160 && g < 150) return '#b91c1c';
    return '#0f172a';
  }

  function hasDirectTextContent(el) {
    for (let i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3 && el.childNodes[i].nodeValue.trim().length > 0) {
        return true;
      }
    }
    return el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.tagName === 'I';
  }

  function restoreGuardedElements() {
    document.querySelectorAll('[data-rn-orig-bg]').forEach(el => {
      const orig = el.getAttribute('data-rn-orig-bg');
      if (orig === '__none__') el.style.removeProperty('background');
      else el.style.background = orig;
      el.removeAttribute('data-rn-orig-bg');
    });
    document.querySelectorAll('[data-rn-orig-color]').forEach(el => {
      const orig = el.getAttribute('data-rn-orig-color');
      if (orig === '__none__') el.style.removeProperty('color');
      else el.style.color = orig;
      el.removeAttribute('data-rn-orig-color');
    });
    document.querySelectorAll('[data-rn-orig-border]').forEach(el => {
      const orig = el.getAttribute('data-rn-orig-border');
      if (orig === '__none__') el.style.removeProperty('border-color');
      else el.style.borderColor = orig;
      el.removeAttribute('data-rn-orig-border');
    });
  }

  let guardPaused = false;

  function runContrastGuard(mode) {
    if (!document.body || guardPaused) return;
    guardPaused = true;
    try {
      if (mode !== 'light') {
        restoreGuardedElements();
        return;
      }

      // Pass 1: Normalize ANY dark surface containers (inline or un-themed card classes) except intentional dark buttons/posters/maps
      const allContainers = document.body.querySelectorAll('div, section, article, aside, header, nav, ul, table, thead, tbody, tr, td, th, form');
      allContainers.forEach(el => {
        if (isPreservedTree(el) || isIntentionalSolidControl(el)) return;
        const cs = window.getComputedStyle(el);
        const compBg = parseRgb(cs.backgroundColor);
        const bgImg = (cs.backgroundImage || '').toLowerCase();

        // Check dark CSS gradient cards with dark tones
        if (bgImg && bgImg !== 'none' && bgImg.includes('gradient') &&
            /(?:rgb\(\s*(?:0|4|5|6|8|9|10|11|12|13|14|15|16|17|18|20|22|24|26|30)\b)/i.test(bgImg)) {
          if (!el.hasAttribute('data-rn-orig-bg')) {
            el.setAttribute('data-rn-orig-bg', el.style.background || '__none__');
          }
          el.style.setProperty('background', '#ffffff', 'important');
          return;
        }

        if (compBg) {
          if (compBg.a >= 0.72 && luminance(compBg) < 0.08 && !el.closest('#notif-badge')) {
            if (!el.hasAttribute('data-rn-orig-bg')) {
              el.setAttribute('data-rn-orig-bg', el.style.background || el.style.backgroundColor || '__none__');
            }
            el.style.setProperty('background', '#ffffff', 'important');
          } else if (compBg.a > 0 && compBg.a < 0.25 && compBg.r > 230 && compBg.g > 230 && compBg.b > 230) {
            if (!el.hasAttribute('data-rn-orig-bg')) {
              el.setAttribute('data-rn-orig-bg', el.style.background || el.style.backgroundColor || '__none__');
            }
            el.style.setProperty('background', 'rgba(15, 23, 42, 0.05)', 'important');
          }
        }
      });

      // Pass 2: Normalize subtle white/lime inline borders & guarantee WCAG >= 4.5 contrast on EVERY visible leaf text node
      const allNodes = document.body.querySelectorAll('*');
      allNodes.forEach(el => {
        if (isPreservedTree(el) || isIntentionalSolidControl(el)) return;
        if (el.closest('button, .btn, .pt-item, .tab-item, .seg-btn, .trip-tab-pill, .badge, .status-badge')) return;

        if (el.style && (el.style.borderColor || (el.style.border && el.style.border.trim()))) {
          const bStr = (el.style.borderColor || el.style.border || '').toLowerCase();
          if (bStr.includes('255, 255, 255') || bStr.includes('255,255,255') || bStr.includes('#d4ff00') || bStr.includes('#fff')) {
            if (!el.hasAttribute('data-rn-orig-border')) {
              el.setAttribute('data-rn-orig-border', el.style.borderColor || '__none__');
            }
            el.style.setProperty('border-color', bStr.includes('#d4ff00') ? 'rgba(15, 118, 110, 0.45)' : 'rgba(15, 23, 42, 0.14)', 'important');
          }
        }

        if (!hasDirectTextContent(el)) return;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const fg = parseRgb(cs.color);
        const bg = getEffectiveBg(el, true);
        if (!fg || !bg) return;

        const ratio = contrastRatio(fg, bg);
        if (ratio < 4.5) {
          if (!el.hasAttribute('data-rn-orig-color')) {
            el.setAttribute('data-rn-orig-color', el.style.color || '__none__');
          }
          if (luminance(bg) >= 0.45) {
            el.style.setProperty('color', pickHighContrastColorOnLight(fg), 'important');
          } else {
            el.style.setProperty('color', '#ffffff', 'important');
          }
        }
      });
    } finally {
      guardPaused = false;
    }
  }

  function updateChartJsTheme(mode) {
    try {
      if (!window.Chart) return;
      const textCol = mode === 'light' ? '#334155' : 'rgba(255,255,255,0.72)';
      const gridCol = mode === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)';
      if (window.Chart.defaults) {
        window.Chart.defaults.color = textCol;
      }
      const insts = window.Chart.instances ? Object.values(window.Chart.instances) : [];
      insts.forEach(chart => {
        if (!chart || !chart.options) return;
        if (chart.options.plugins?.legend?.labels) {
          chart.options.plugins.legend.labels.color = textCol;
        }
        if (chart.options.scales) {
          Object.values(chart.options.scales).forEach(sc => {
            if (sc.ticks) sc.ticks.color = textCol;
            if (sc.grid) sc.grid.color = gridCol;
          });
        }
        try { chart.update('none'); } catch (_) {}
      });
    } catch (_) {}
  }

  function syncToggleButtons(mode) {
    document.querySelectorAll('.rn-bw-toggle').forEach(wrap => {
      wrap.querySelectorAll('.rn-bw-opt').forEach(btn => {
        const active = btn.getAttribute('data-bw') === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  }

  function injectToggleControls() {
    const containers = document.querySelectorAll('.top-header .header-actions, .drv-header .drv-actions');
    containers.forEach(box => {
      if (box.querySelector('.rn-bw-toggle')) return;
      const toggle = document.createElement('div');
      toggle.className = 'rn-bw-toggle';
      toggle.setAttribute('role', 'group');
      toggle.setAttribute('aria-label', 'Portal color mode');
      toggle.innerHTML =
        '<button type="button" class="rn-bw-opt" data-bw="dark" aria-pressed="true" title="Black Mode"><i class="ph-fill ph-moon"></i><span class="rn-bw-lbl">Black</span></button>' +
        '<button type="button" class="rn-bw-opt" data-bw="light" aria-pressed="false" title="White Mode"><i class="ph-fill ph-sun"></i><span class="rn-bw-lbl">White</span></button>';
      toggle.querySelectorAll('.rn-bw-opt').forEach(btn => {
        btn.addEventListener('click', () => {
          applyTheme(btn.getAttribute('data-bw'));
        });
      });
      box.insertBefore(toggle, box.firstChild);
    });
    syncToggleButtons(getCurrentTheme());
  }

  function getCurrentTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    return attr === 'light' ? 'light' : 'dark';
  }

  function applyTheme(mode) {
    const clean = mode === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', clean);
    setSavedTheme(clean);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', clean === 'light' ? '#f4f6f9' : '#08080a');
    syncToggleButtons(clean);
    runContrastGuard(clean);
    updateChartJsTheme(clean);
    try {
      window.dispatchEvent(new CustomEvent('rownaa:themechange', { detail: { theme: clean } }));
    } catch (_) {}
  }

  window.applyRownaaTheme = applyTheme;
  window.toggleRownaaTheme = function () {
    applyTheme(getCurrentTheme() === 'light' ? 'dark' : 'light');
  };

  const initial = getSavedTheme();
  document.documentElement.setAttribute('data-theme', initial);

  function boot() {
    injectToggleControls();
    applyTheme(getSavedTheme());

    let rafId = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      const obs = new MutationObserver(() => {
        if (getCurrentTheme() !== 'light' || guardPaused) return;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          runContrastGuard('light');
        });
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-uber-stage'] });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
