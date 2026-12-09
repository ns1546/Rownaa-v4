/**
 * Rownaa Customer Panel — Garibook-Style Aligned Services Grid & Bottom Shifting Poster Carousel
 */
(function () {
  'use strict';

  function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, t => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[t] || t));
  }

  // Uniform 88x56 viewBox crisp illustrated SVG icons so every service tile aligns on one baseline
  const SERVICE_SVGS = {
    airport: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M22 18 L54 8 L58 11 L40 20 L48 25 L54 24 L56 26 L46 30 L42 26 L26 24 Z" fill="#facc15"/>
        <path d="M14 40 C16 32, 24 27, 36 27 L56 27 C65 27, 73 32, 75 40 L76 44 C76 46, 74 47, 71 47 L17 47 C14 47, 12 46, 12 44 Z" fill="#2563eb"/>
        <path d="M26 29 L53 29 L62 36 L22 36 Z" fill="#93c5fd"/>
        <circle cx="25" cy="47" r="6" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="63" cy="47" r="6" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
      </svg>`,
    hourly: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M22 36 C24 28, 32 23, 44 23 L62 23 C70 23, 76 28, 78 36 L79 41 C79 43, 77 44, 74 44 L24 44 C22 44, 21 43, 21 41 Z" fill="#2563eb"/>
        <path d="M33 25 L58 25 L66 32 L29 32 Z" fill="#93c5fd"/>
        <circle cx="33" cy="44" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="67" cy="44" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="22" cy="36" r="13" fill="#fef08a" stroke="#eab308" stroke-width="2.5"/>
        <circle cx="22" cy="36" r="9.5" fill="#ffffff"/>
        <path d="M22 29 V36 L27 39" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      </svg>`,
    intercity: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M22 37 C24 29, 32 24, 44 24 L62 24 C70 24, 76 29, 78 37 L79 42 C79 44, 77 45, 74 45 L24 45 C22 45, 21 44, 21 42 Z" fill="#2563eb"/>
        <path d="M33 26 L58 26 L66 33 L29 33 Z" fill="#93c5fd"/>
        <circle cx="34" cy="45" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="67" cy="45" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <rect x="12" y="23" width="16" height="23" rx="3.5" fill="#facc15" stroke="#ca8a04" stroke-width="1.5"/>
        <path d="M16 23 V18 H24 V23" stroke="#cbd5e1" stroke-width="2" fill="none"/>
        <line x1="16" y1="28" x2="16" y2="41" stroke="#eab308" stroke-width="1.5"/>
        <line x1="24" y1="28" x2="24" y2="41" stroke="#eab308" stroke-width="1.5"/>
      </svg>`,
    return_trip: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M34 14 C48 8, 60 12, 64 20" stroke="#facc15" stroke-width="3.5" stroke-linecap="round" fill="none"/>
        <path d="M33 9 L26 16 L36 19 Z" fill="#facc15"/>
        <path d="M15 39 C17 31, 25 26, 37 26 L57 26 C66 26, 73 31, 75 39 L76 44 C76 46, 74 47, 71 47 L18 47 C15 47, 14 46, 14 44 Z" fill="#2563eb"/>
        <path d="M27 28 L53 28 L62 35 L23 35 Z" fill="#93c5fd"/>
        <circle cx="26" cy="47" r="5.8" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="64" cy="47" r="5.8" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
      </svg>`,
    tour: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M12 34 L25 14 L36 29 L44 19 L56 34 Z" fill="#10b981" opacity="0.9"/>
        <circle cx="63" cy="14" r="5" fill="#facc15"/>
        <path d="M20 39 C22 31, 30 27, 42 27 L60 27 C69 27, 75 31, 77 39 L78 44 C78 46, 76 47, 73 47 L22 47 C20 47, 19 46, 19 44 Z" fill="#0284c7"/>
        <path d="M31 29 L56 29 L64 35 L27 35 Z" fill="#bae6fd"/>
        <circle cx="31" cy="47" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="66" cy="47" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
      </svg>`,
    corporate: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <rect x="52" y="10" width="20" height="24" rx="2.5" fill="#334155" stroke="#64748b" stroke-width="1.2"/>
        <rect x="56" y="14" width="4" height="4" fill="#38bdf8"/>
        <rect x="64" y="14" width="4" height="4" fill="#38bdf8"/>
        <rect x="56" y="21" width="4" height="4" fill="#38bdf8"/>
        <rect x="64" y="21" width="4" height="4" fill="#38bdf8"/>
        <path d="M13 39 C15 31, 23 26, 35 26 L55 26 C64 26, 71 31, 73 39 L74 44 C74 46, 72 47, 69 47 L16 47 C13 47, 12 46, 12 44 Z" fill="#1d4ed8"/>
        <path d="M25 28 L51 28 L60 35 L21 35 Z" fill="#93c5fd"/>
        <circle cx="24" cy="47" r="5.8" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
        <circle cx="62" cy="47" r="5.8" fill="#0f172a" stroke="#e2e8f0" stroke-width="2"/>
      </svg>`,
    ambulance: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <rect x="38" y="12" width="8" height="4" rx="2" fill="#ef4444"/>
        <path d="M14 20 C14 17, 16 15, 19 15 L55 15 C59 15, 62 18, 66 23 L73 27 C75 28, 76 30, 76 33 L76 42 C76 44, 74 45, 71 45 L17 45 C15 45, 14 44, 14 42 Z" fill="#f8fafc"/>
        <rect x="14" y="34" width="62" height="4" fill="#ef4444"/>
        <path d="M55 19 L63 19 L69 27 L55 27 Z" fill="#38bdf8"/>
        <rect x="30" y="21" width="4" height="10" rx="1" fill="#ef4444"/>
        <rect x="27" y="24" width="10" height="4" rx="1" fill="#ef4444"/>
        <circle cx="27" cy="46" r="5.8" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
        <circle cx="63" cy="46" r="5.8" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
      </svg>`,
    event_wedding: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M14 39 C16 30, 24 25, 36 25 L56 25 C65 25, 73 30, 75 39 L76 44 C76 46, 74 47, 71 47 L17 47 C14 47, 13 46, 13 44 Z" fill="#e2e8f0"/>
        <path d="M26 27 L53 27 L62 34 L22 34 Z" fill="#334155"/>
        <path d="M36 26 L44 35 L52 26" stroke="#f43f5e" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <circle cx="44" cy="24" r="4" fill="#f43f5e"/>
        <circle cx="26" cy="47" r="5.8" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
        <circle cx="63" cy="47" r="5.8" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
      </svg>`,
    fleet: `
      <svg viewBox="0 0 88 56" width="76" height="48" aria-hidden="true">
        <path d="M26 32 C28 25, 35 21, 46 21 L63 21 C71 21, 77 25, 79 32 L80 36 C80 38, 78 39, 75 39 L28 39 Z" fill="#38bdf8" opacity="0.85"/>
        <path d="M10 40 C12 32, 20 27, 32 27 L52 27 C61 27, 68 32, 70 40 L71 45 C71 47, 69 48, 66 48 L13 48 C10 48, 9 47, 9 45 Z" fill="#d4ff00"/>
        <path d="M22 29 L48 29 L57 36 L18 36 Z" fill="#1e293b"/>
        <circle cx="21" cy="48" r="5.8" fill="#0f172a" stroke="#ffffff" stroke-width="2"/>
        <circle cx="59" cy="48" r="5.8" fill="#0f172a" stroke="#ffffff" stroke-width="2"/>
      </svg>`
  };

  const SERVICES_CATALOG = [
    { key: 'airport', label: 'Airport Rental', svg: SERVICE_SVGS.airport, action: () => window.openBook && window.openBook('airport') },
    { key: 'hourly', label: 'Hourly', svg: SERVICE_SVGS.hourly, action: () => window.openBook && window.openBook('hourly') },
    { key: 'intercity', label: 'Intercity', svg: SERVICE_SVGS.intercity, action: () => window.openBook && window.openBook('intercity') },
    { key: 'return_trip', settingKey: 'intercity', label: 'Return Trip', svg: SERVICE_SVGS.return_trip, action: () => launchReturnTrip() },
    { key: 'tour', label: 'Travel & Tour', svg: SERVICE_SVGS.tour, action: () => window.openBook && window.openBook('tour') },
    { key: 'corporate', label: 'Corporate', svg: SERVICE_SVGS.corporate, action: () => window.openBook && window.openBook('corporate') },
    { key: 'ambulance', label: 'Ambulance', svg: SERVICE_SVGS.ambulance, action: () => window.openBook && window.openBook('ambulance') },
    { key: 'event_wedding', label: 'Event & Wedding', svg: SERVICE_SVGS.event_wedding, action: () => window.openBook && window.openBook('event_wedding') },
    { key: 'fleet', label: 'All Fleet', svg: SERVICE_SVGS.fleet, action: () => window.switchTab && window.switchTab('fleet') }
  ];

  function launchReturnTrip() {
    if (typeof window.openBook === 'function') {
      window.openBook('intercity');
      setTimeout(() => {
        const roundBtn = document.querySelector('#form-intercity .seg-btn[onclick*="round_trip"], #form-intercity .seg-btn:nth-child(2)');
        if (roundBtn) roundBtn.click();
      }, 180);
    }
  }

  function renderAlignedServicesGrids(enabledMap) {
    const targets = ['gb-services-grid-mobile', 'gb-services-grid-desktop'];
    const items = SERVICES_CATALOG.filter(item => {
      const sKey = item.settingKey || item.key;
      if (!enabledMap || sKey === 'fleet') return true;
      return enabledMap[sKey] !== false;
    });

    targets.forEach(containerId => {
      const container = document.getElementById(containerId);
      if (!container) return;
      container.innerHTML = items.map(item => `
        <button type="button" class="gb-svc-tile" data-svc="${escHtml(item.key)}">
          <span class="gb-svc-art">${item.svg}</span>
          <span class="gb-svc-label">${escHtml(item.label)}</span>
        </button>
      `).join('');

      container.querySelectorAll('.gb-svc-tile').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = SERVICES_CATALOG.find(x => x.key === btn.dataset.svc);
          if (item && typeof item.action === 'function') item.action();
        });
      });
    });
  }

  // Saved Home / Work quick row on Mobile Home
  function syncHomeWorkDashboardButtons() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('rownaa_saved_places') || '{}') || {}; } catch (_) {}
    const homeSub = document.getElementById('gb-dash-home-sub');
    const workSub = document.getElementById('gb-dash-work-sub');
    if (homeSub) homeSub.textContent = saved.home?.name ? String(saved.home.name).split(',')[0].slice(0, 18) : 'Add Location';
    if (workSub) workSub.textContent = saved.work?.name ? String(saved.work.name).split(',')[0].slice(0, 18) : 'Add Location';
  }

  window.useOrSaveDashPlace = function (slot) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('rownaa_saved_places') || '{}') || {}; } catch (_) {}
    const entry = saved[slot];
    if (entry && entry.name && typeof window.quickLaunchUberDestination === 'function') {
      window.quickLaunchUberDestination(entry.name, entry.lat || 23.7936, entry.lng || 90.4137, entry.zone || 'Dhaka');
      return;
    }
    const labelTitle = slot === 'home' ? 'Home' : 'Work';
    const addr = window.prompt(`Save your ${labelTitle} location (e.g. Road 11, Banani, Dhaka):`, '');
    if (!addr || !addr.trim()) return;
    saved[slot] = { name: addr.trim(), lat: 23.7936, lng: 90.4137, zone: 'Dhaka' };
    try { localStorage.setItem('rownaa_saved_places', JSON.stringify(saved)); } catch (_) {}
    syncHomeWorkDashboardButtons();
    if (typeof window.refreshUberSavedPlaceButtons === 'function') {
      window.refreshUberSavedPlaceButtons();
    }
  };

  // =========================================================
  // CONTINUOUSLY SHIFTING CLICKABLE BOTTOM POSTER CAROUSEL
  // =========================================================
  const posterState = {
    posters: [],
    index: 0,
    timer: null,
    paused: false,
    touchStartX: 0
  };

  function handlePosterClick(poster) {
    if (!poster) return;
    const type = poster.actionType || 'service';
    const val = String(poster.actionValue || '').trim();
    if (!val) return;

    if (type === 'service') {
      if (typeof window.openBook === 'function') {
        window.openBook(val);
      } else {
        window.location.href = `checkout.html?service=${encodeURIComponent(val)}`;
      }
      return;
    }

    if (type === 'tab') {
      if (typeof window.switchTab === 'function') {
        window.switchTab(val);
      }
      return;
    }

    if (type === 'url') {
      if (/^https?:\/\//i.test(val)) {
        window.open(val, '_blank', 'noopener,noreferrer');
      } else if (/^\/?[a-z0-9_.-]+(\.html)?(\?[^#]*)?(#.*)?$/i.test(val)) {
        window.location.href = val;
      }
    }
  }

  function updatePosterTransform() {
    const track = document.getElementById('gb-poster-track');
    const dots = document.querySelectorAll('#gb-poster-dots .gb-poster-dot');
    if (!track || !posterState.posters.length) return;
    const idx = ((posterState.index % posterState.posters.length) + posterState.posters.length) % posterState.posters.length;
    posterState.index = idx;
    track.style.transform = `translate3d(-${idx * 100}%, 0, 0)`;
    dots.forEach((d, i) => d.classList.toggle('active', i === idx));
  }

  function startPosterAutoShift() {
    stopPosterAutoShift();
    if (posterState.posters.length <= 1) return;
    posterState.timer = setInterval(() => {
      if (posterState.paused) return;
      posterState.index = (posterState.index + 1) % posterState.posters.length;
      updatePosterTransform();
    }, 3600);
  }

  function stopPosterAutoShift() {
    if (posterState.timer) {
      clearInterval(posterState.timer);
      posterState.timer = null;
    }
  }

  window.shiftCustomerPoster = function (delta) {
    if (!posterState.posters.length) return;
    posterState.index = (posterState.index + delta + posterState.posters.length) % posterState.posters.length;
    updatePosterTransform();
    startPosterAutoShift();
  };

  window.goCustomerPoster = function (idx) {
    if (!posterState.posters.length) return;
    posterState.index = idx;
    updatePosterTransform();
    startPosterAutoShift();
  };

  function renderCustomerPosters(posters) {
    const section = document.getElementById('cust-bottom-posters-section');
    const track = document.getElementById('gb-poster-track');
    const dotsWrap = document.getElementById('gb-poster-dots');
    const prevBtn = document.getElementById('gb-poster-prev');
    const nextBtn = document.getElementById('gb-poster-next');
    if (!section || !track || !dotsWrap) return;

    const active = (Array.isArray(posters) ? posters : []).filter(p => p && p.isActive !== false && (p.imageUrl || p.title));
    posterState.posters = active;
    posterState.index = 0;

    if (!active.length) {
      section.style.display = 'none';
      stopPosterAutoShift();
      return;
    }

    section.style.display = 'block';
    const gradients = [
      'linear-gradient(135deg, #1e3a8a 0%, #0f172a 55%, #065f46 100%)',
      'linear-gradient(135deg, #3b0764 0%, #0f172a 55%, #0e7490 100%)',
      'linear-gradient(135deg, #064e3b 0%, #090d16 55%, #3730a3 100%)'
    ];
    track.innerHTML = active.map((p, idx) => `
      <div class="gb-poster-slide" style="background:${gradients[idx % gradients.length]};" role="button" tabindex="0" data-poster-idx="${idx}" aria-label="${escHtml(p.title || 'Promotional Offer')}">
        ${p.imageUrl ? `<img src="${escHtml(p.imageUrl)}" alt="${escHtml(p.title || 'Rownaa Offer')}" loading="lazy" onerror="this.style.display='none'" />` : ''}
        <div class="gb-poster-overlay">
          ${p.badge ? `<span class="gb-poster-badge">${escHtml(p.badge)}</span>` : ''}
          <div class="gb-poster-title">${escHtml(p.title || '')}</div>
          ${p.subtitle ? `<div class="gb-poster-sub">${escHtml(p.subtitle)}</div>` : ''}
        </div>
        <span class="gb-poster-cta" aria-hidden="true"><i class="ph-bold ph-arrow-right"></i></span>
      </div>
    `).join('');

    track.querySelectorAll('.gb-poster-slide').forEach(slide => {
      const idx = Number(slide.dataset.posterIdx);
      slide.addEventListener('click', () => handlePosterClick(posterState.posters[idx]));
      slide.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePosterClick(posterState.posters[idx]);
        }
      });
    });

    const multi = active.length > 1;
    if (prevBtn) prevBtn.style.display = multi ? 'inline-flex' : 'none';
    if (nextBtn) nextBtn.style.display = multi ? 'inline-flex' : 'none';
    dotsWrap.innerHTML = multi
      ? active.map((_, i) => `<button type="button" class="gb-poster-dot ${i === 0 ? 'active' : ''}" aria-label="Slide ${i + 1}" onclick="window.goCustomerPoster(${i})"></button>`).join('')
      : '';

    const viewport = document.getElementById('gb-poster-viewport');
    if (viewport && !viewport.dataset.boundEvents) {
      viewport.dataset.boundEvents = '1';
      viewport.addEventListener('mouseenter', () => { posterState.paused = true; });
      viewport.addEventListener('mouseleave', () => { posterState.paused = false; });
      viewport.addEventListener('touchstart', e => {
        posterState.paused = true;
        posterState.touchStartX = e.touches?.[0]?.clientX || 0;
      }, { passive: true });
      viewport.addEventListener('touchend', e => {
        const endX = e.changedTouches?.[0]?.clientX || 0;
        const diff = endX - posterState.touchStartX;
        if (Math.abs(diff) > 36) {
          window.shiftCustomerPoster(diff < 0 ? 1 : -1);
        }
        posterState.paused = false;
      }, { passive: true });
    }

    updatePosterTransform();
    startPosterAutoShift();
  }

  async function loadCustomerHomeConfig() {
    renderAlignedServicesGrids(null);
    syncHomeWorkDashboardButtons();

    if (window.location.protocol === 'file:') {
      renderCustomerPosters([
        {
          id: 'demo-1',
          title: 'Intercity Express — Instant Sedan & Noah Booking',
          subtitle: 'Travel across 64 districts with verified chauffeurs',
          badge: 'INTERCITY',
          imageUrl: 'assets/real/padma-bridge.jpg',
          actionType: 'service',
          actionValue: 'intercity'
        },
        {
          id: 'demo-2',
          title: 'Airport Meet & Greet — Zero Waiting at DAC',
          subtitle: 'Flight-tracked pickup & dropoff at Dhaka Airport',
          badge: 'AIRPORT VIP',
          imageUrl: 'assets/real/dhaka-airport.jpg',
          actionType: 'service',
          actionValue: 'airport'
        }
      ]);
      return;
    }

    try {
      const [setRes, postRes] = await Promise.all([
        fetch('/api/settings', { credentials: 'include' }).catch(() => null),
        fetch('/api/settings/posters', { credentials: 'include' }).catch(() => null)
      ]);
      if (setRes && setRes.ok) {
        const sData = await setRes.json().catch(() => ({}));
        if (sData.settings?.services) {
          renderAlignedServicesGrids(sData.settings.services);
        }
        if (postRes && postRes.ok) {
          const pData = await postRes.json().catch(() => ({}));
          renderCustomerPosters(pData.posters || sData.settings?.customerPosters || []);
        } else {
          renderCustomerPosters(sData.settings?.customerPosters || []);
        }
      } else if (postRes && postRes.ok) {
        const pData = await postRes.json().catch(() => ({}));
        renderCustomerPosters(pData.posters || []);
      }
    } catch (err) {
      console.warn('[CustomerHomeUI] Failed loading home config:', err);
    }
  }

  function bindRealtimePosterSync() {
    if (!window.AppState || !window.AppState.socket || window.AppState.socket._gbPostersBound) return;
    window.AppState.socket._gbPostersBound = true;
    window.AppState.socket.on('posters:updated', (data) => {
      if (data && Array.isArray(data.posters)) {
        renderCustomerPosters(data.posters);
      } else {
        loadCustomerHomeConfig();
      }
    });
    window.AppState.socket.on('settings:updated', () => {
      loadCustomerHomeConfig();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadCustomerHomeConfig();
    setTimeout(bindRealtimePosterSync, 1000);
  });

  window.reloadCustomerPosters = loadCustomerHomeConfig;
})();
