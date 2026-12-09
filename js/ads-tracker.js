/**
 * Rownaa Public Browser Ad Tag & Pixel Loader (Strictly Public Tags Only)
 * Never stores or accesses private OAuth secrets, developer tokens, or Meta CAPI tokens.
 */
(function (global) {
  'use strict';

  const state = {
    loaded: false,
    tags: null
  };

  function injectMetaTag(name, content) {
    if (!content || typeof document === 'undefined') return;
    if (document.querySelector(`meta[name="${name}"]`)) return;
    const m = document.createElement('meta');
    m.name = name;
    m.content = String(content);
    document.head.appendChild(m);
  }

  function initGoogleTags(g) {
    if (!g || !g.enabled) return;
    if (g.siteVerification) injectMetaTag('google-site-verification', g.siteVerification);

    const primaryId = (g.ga4MeasurementId && /^G-[A-Z0-9_-]{4,40}$/i.test(g.ga4MeasurementId))
      ? g.ga4MeasurementId
      : ((g.conversionId && /^AW-[A-Z0-9_-]{4,40}$/i.test(g.conversionId)) ? g.conversionId : '');

    if (primaryId) {
      global.dataLayer = global.dataLayer || [];
      global.gtag = global.gtag || function () { global.dataLayer.push(arguments); };
      global.gtag('js', new Date());
      if (g.ga4MeasurementId) global.gtag('config', g.ga4MeasurementId);
      if (g.conversionId) global.gtag('config', g.conversionId);

      const s = document.createElement('script');
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(primaryId)}`;
      document.head.appendChild(s);
    }

    if (g.gtmContainerId && /^GTM-[A-Z0-9_-]{4,40}$/i.test(g.gtmContainerId)) {
      global.dataLayer = global.dataLayer || [];
      global.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
      const gtmScript = document.createElement('script');
      gtmScript.async = true;
      gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(g.gtmContainerId)}`;
      document.head.appendChild(gtmScript);
    }
  }

  function initMetaPixel(m) {
    if (!m || !m.enabled || !m.pixelId || !/^\d{10,22}$/.test(m.pixelId)) return;
    if (m.domainVerification) injectMetaTag('facebook-domain-verification', m.domainVerification);

    if (!global.fbq) {
      const n = global.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!global._fbq) global._fbq = n;
      n.push = n;
      n.loaded = true;
      n.version = '2.0';
      n.queue = [];
      const t = document.createElement('script');
      t.async = true;
      t.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(t);
    }
    global.fbq('init', m.pixelId);

    const fixed = m.fixedEvents || {};
    const path = (global.location && global.location.pathname) || '';
    if (fixed.pageView !== false) {
      global.fbq('track', 'PageView');
    }
    if (fixed.viewContent !== false && /find-cars|services|customer-panel/i.test(path)) {
      global.fbq('track', 'ViewContent', { content_category: 'CarRental' });
    }
    if (fixed.initiateCheckout !== false && /checkout/i.test(path)) {
      global.fbq('track', 'InitiateCheckout', { currency: 'BDT' });
    }
  }

  function fireGoogleConversion(label, value, transactionId) {
    const g = state.tags && state.tags.google;
    if (!g || !g.enabled || !g.conversionId || !label || typeof global.gtag !== 'function') return;
    global.gtag('event', 'conversion', {
      send_to: `${g.conversionId}/${label}`,
      value: Number(value) || 0,
      currency: 'BDT',
      ...(transactionId ? { transaction_id: String(transactionId) } : {})
    });
  }

  const RownaaAds = {
    trackLead: (meta) => {
      const m = state.tags && state.tags.meta;
      const g = state.tags && state.tags.google;
      if (m && m.enabled && m.fixedEvents?.lead !== false && typeof global.fbq === 'function') {
        global.fbq('track', 'Lead', meta || {});
      }
      if (g && g.enabled && g.leadLabel) {
        fireGoogleConversion(g.leadLabel, meta?.value || 0);
      }
    },
    trackSignUp: () => {
      const m = state.tags && state.tags.meta;
      const g = state.tags && state.tags.google;
      if (m && m.enabled && m.fixedEvents?.lead !== false && typeof global.fbq === 'function') {
        global.fbq('track', 'CompleteRegistration');
      }
      if (g && g.enabled && g.signUpLabel) {
        fireGoogleConversion(g.signUpLabel, 0);
      }
    },
    trackPurchase: ({ bookingId, value } = {}) => {
      const m = state.tags && state.tags.meta;
      const g = state.tags && state.tags.google;
      if (m && m.enabled && m.fixedEvents?.purchase !== false && typeof global.fbq === 'function') {
        global.fbq('track', 'Purchase', { value: Number(value) || 0, currency: 'BDT' }, bookingId ? { eventID: String(bookingId) } : undefined);
      }
      if (g && g.enabled && g.purchaseLabel) {
        fireGoogleConversion(g.purchaseLabel, value || 0, bookingId);
      }
    }
  };

  global.RownaaAds = RownaaAds;

  if (typeof document !== 'undefined' && global.location && global.location.protocol !== 'file:') {
    document.addEventListener('DOMContentLoaded', async () => {
      if (state.loaded) return;
      state.loaded = true;
      try {
        const res = await fetch('/api/ads/public');
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!data || !data.tags) return;
        state.tags = data.tags;
        initGoogleTags(data.tags.google);
        initMetaPixel(data.tags.meta);
      } catch (_) {}
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
