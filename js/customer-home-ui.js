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

  // Ultra-premium 3D automotive studio icons (uniform 74x74 baseline across all service tiles)
  function serviceIconHtml(key, label) {
    return `<img src="assets/service-icons/${escHtml(key)}.png?v=1" alt="${escHtml(label)}" width="74" height="74" loading="lazy" decoding="async" style="width:74px;height:74px;object-fit:contain;border-radius:16px;box-shadow:0 8px 20px rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.08);background:#13161b;display:block;margin:0 auto;" />`;
  }

  const SERVICES_CATALOG = [
    { key: 'airport', label: 'Airport Rental', svg: serviceIconHtml('airport', 'Airport Rental'), action: () => window.openBook && window.openBook('airport') },
    { key: 'hourly', label: 'Hourly', svg: serviceIconHtml('hourly', 'Hourly Rental'), action: () => window.openBook && window.openBook('hourly') },
    { key: 'intercity', label: 'Intercity', svg: serviceIconHtml('intercity', 'Intercity Travel'), action: () => window.openBook && window.openBook('intercity') },
    { key: 'return_trip', settingKey: 'intercity', label: 'Return Trip', svg: serviceIconHtml('return_trip', 'Return Trip'), action: () => launchReturnTrip() },
    { key: 'tour', label: 'Travel & Tour', svg: serviceIconHtml('tour', 'Travel & Tour'), action: () => window.openBook && window.openBook('tour') },
    { key: 'corporate', label: 'Corporate', svg: serviceIconHtml('corporate', 'Corporate Mobility'), action: () => window.openBook && window.openBook('corporate') },
    { key: 'ambulance', label: 'Ambulance', svg: serviceIconHtml('ambulance', 'Ambulance'), action: () => window.openBook && window.openBook('ambulance') },
    { key: 'event_wedding', label: 'Event & Wedding', svg: serviceIconHtml('event_wedding', 'Event & Wedding'), action: () => window.openBook && window.openBook('event_wedding') },
    { key: 'fleet', label: 'All Fleet', svg: serviceIconHtml('fleet', 'All Fleet'), action: () => window.switchTab && window.switchTab('fleet') }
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
