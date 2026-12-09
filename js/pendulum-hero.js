/**
 * Rownaa Pendulum Wipe Hero — Vanilla JS Physics & Wipe Engine
 * Adapted from PendulumWipeHero for Rownaa Mobility (Bangladesh).
 * Features a 240 Hz damped double pendulum (cord + metallic car-key charm)
 * driving a real-time diagonal clip-path wipe between Dark Asphalt (Question)
 * and Warm Stone (Answer) faces.
 */
(function () {
  'use strict';

  const SWING = {
    g: 4.6,
    l1: 1,
    l2: 0.08,
    m1: 1.5,
    m2: 1,
    c1: 0.2,
    c2: 3,
    hand: 70,
    lagMax: 1.05,
    stop: 900,
    dt: 1 / 240
  };

  function swingAcc(s, torque) {
    const { g, l1, l2, m1, m2, c1, c2 } = SWING;
    const d = s.a1 - s.a2;
    const den = 2 * m1 + m2 - m2 * Math.cos(2 * d);
    const acc1 =
      (-g * (2 * m1 + m2) * Math.sin(s.a1) -
        m2 * g * Math.sin(s.a1 - 2 * s.a2) -
        2 * Math.sin(d) * m2 * (s.w2 * s.w2 * l2 + s.w1 * s.w1 * l1 * Math.cos(d))) /
      (l1 * den);
    const acc2 =
      (2 * Math.sin(d) * (s.w1 * s.w1 * l1 * (m1 + m2) + g * (m1 + m2) * Math.cos(s.a1) + s.w2 * s.w2 * l2 * m2 * Math.cos(d))) /
      (l2 * den);
    return [acc1 - c1 * s.w1 + torque, acc2 - c2 * (s.w2 - s.w1)];
  }

  function charmAcc(s, acc1) {
    const { g, l1, l2, c2 } = SWING;
    const ax = l1 * (acc1 * Math.cos(s.a1) - s.w1 * s.w1 * Math.sin(s.a1));
    const ay = l1 * (acc1 * Math.sin(s.a1) + s.w1 * s.w1 * Math.cos(s.a1));
    return -((g + ay) * Math.sin(s.a2) + ax * Math.cos(s.a2)) / l2 - c2 * (s.w2 - s.w1);
  }

  function stepSwing(s, torque, dragTo) {
    const dt = SWING.dt;
    let acc1, acc2;
    if (dragTo === null) {
      [acc1, acc2] = swingAcc(s, torque);
    } else {
      acc1 = SWING.hand * (dragTo - s.a1) - 2 * Math.sqrt(SWING.hand) * s.w1;
      acc2 = charmAcc(s, acc1);
    }
    const lag = s.a2 - s.a1;
    const over = Math.abs(lag) - SWING.lagMax;
    if (over > 0) acc2 -= Math.sign(lag) * (SWING.stop * over + 14 * Math.abs(s.w2 - s.w1));
    s.w1 += acc1 * dt;
    s.w2 += acc2 * dt;
    const lim = 1.25;
    if (s.a1 > lim && s.w1 > 0) s.w1 *= 0.9;
    if (s.a1 < -lim && s.w1 < 0) s.w1 *= 0.9;
    s.a1 += s.w1 * dt;
    s.a2 += s.w2 * dt;
  }

  function amplitudeOf(s) {
    const w0sq = SWING.g / (SWING.l1 + SWING.l2);
    const e = (s.w1 * s.w1) / (2 * w0sq) + (1 - Math.cos(s.a1));
    return Math.acos(Math.max(-1, 1 - e));
  }

  function pumpTorque(s, target) {
    const err = target - amplitudeOf(s);
    const k = Math.max(-0.7, Math.min(1.1, 18 * err));
    return (k * s.w1) / (Math.abs(s.w1) + 0.12);
  }

  function angleFrom(p, x) {
    return Math.atan2(x[0] - p[0], x[1] - p[1]);
  }

  function rightOfLine(p, a, w, h) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const f = (q) => (q[0] - p[0]) * c - (q[1] - p[1]) * s;
    const box = [[0, 0], [w, 0], [w, h], [0, h]];
    const out = [];
    for (let i = 0; i < 4; i++) {
      const A = box[i];
      const B = box[(i + 1) % 4];
      const fa = f(A);
      const fb = f(B);
      if (fa >= 0) out.push(A);
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb);
        out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    return out;
  }

  function spanOf(p, x0, y0, x1, y1) {
    const as = [
      angleFrom(p, [x0, y0]),
      angleFrom(p, [x1, y0]),
      angleFrom(p, [x1, y1]),
      angleFrom(p, [x0, y1])
    ];
    return [Math.min(...as), Math.max(...as)];
  }

  function hiddenSide(a, span) {
    if (a < span[0]) return 'L';
    if (a > span[1]) return 'R';
    return null;
  }

  function dropIn(t) {
    const u = Math.max(0, t - 0.15);
    if (u <= 0) return 0.55;
    const k = 1 - Math.exp(-5.2 * u) * Math.cos(7.5 * u);
    return 0.55 + 0.45 * Math.min(1.04, k);
  }

  function initPendulumHero() {
    const root = document.getElementById('pwh-root');
    if (!root) return;

    const faceR = document.getElementById('pwh-face-r');
    const shade = document.getElementById('pwh-shade');
    const rope = document.getElementById('pwh-rope');
    const ropeSh = document.getElementById('pwh-rope-sh');
    const ropeHi = document.getElementById('pwh-rope-hi');
    const charmBox = document.getElementById('pwh-charmbox');
    const charmBtn = document.getElementById('pwh-charm');
    const headL = document.getElementById('pwh-head-l');
    const headR = document.getElementById('pwh-head-r');
    const liveRegion = document.getElementById('pwh-live');
    const sheet = document.getElementById('pwh-sheet');
    const menuOpenBtn = document.getElementById('nav-burger');
    const menuOpenBtnL = document.getElementById('pwh-burger-l');
    const menuCloseBtn = document.getElementById('pwh-sheet-close');

    const ANSWERS = [
      'BOOK A CAR,\nANYWHERE',
      'YOUR RIDER\nIS WAITING'
    ];

    const state = {
      s: { a1: -0.44, w1: 0, a2: -0.44, w2: 0 },
      faces: { L: 0, R: 0 },
      armed: { L: false, R: false },
      initialized: false,
      w: 0,
      h: 0,
      fit: null,
      drag: null,
      lastUser: -1e9,
      t0: performance.now(),
      reduced: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      hover: null
    };

    function geo(w, h, reduced) {
      const isNarrow = w <= 640;
      const isCompact = w <= 768;
      const charmAnchorY = isNarrow ? 0.57 : 0.56;
      const base = isCompact ? Math.max(2.8 * h, 1.35 * w) : Math.max(1.85 * h, 1.25 * w);
      const g = Math.max(16, Math.min(48, w * 0.034));
      const px = reduced ? g * 0.5 : w / 2;
      const py = Math.min(charmAnchorY * h - base, -(w / 2) / Math.tan(0.72));
      const L = charmAnchorY * h - py;
      const charmSize = Math.max(40, Math.min(86, h * 0.105, w * 0.12));
      return { L, p: [px, py], charm: charmSize, charmAnchorY };
    }

    function renderHeadline(el, text, fontSizePx, withAnim) {
      if (!el) return;
      const lines = text.split('\n');
      el.innerHTML = lines
        .map((line, idx) => {
          const delay = (0.35 + idx * 0.08).toFixed(2);
          const animClass = withAnim ? ' pwh-in' : '';
          return `<span class="pwh-line${animClass}" style="animation-delay:${delay}s">${line}</span>`;
        })
        .join('');
      if (fontSizePx) {
        el.style.fontSize = fontSizePx.toFixed(2) + 'px';
        el.style.visibility = 'visible';
      }
    }

    function measure() {
      const r = root.getBoundingClientRect();
      const w = r.width;
      const h = r.height;
      if (!w || !h) return;
      if (state.initialized && Math.abs(w - state.w) < 1.5 && Math.abs(h - state.h) < 1.5) return;
      const isNarrow = w <= 640;
      const isMobileOrTablet = w <= 900;
      const g = Math.max(16, Math.min(48, w * 0.034));
      const ctx = document.createElement('canvas').getContext('2d');
      if (!ctx) return;
      ctx.font = '800 100px "Plus Jakarta Sans", "DM Sans", sans-serif';

      const { L, p, charm: cs } = geo(w, h, state.reduced);
      const cy = h * (isMobileOrTablet ? 0.34 : 0.35);
      const maxH = h * (isNarrow ? 0.22 : 0.25);
      const safeEdgeAmp = Math.atan2(Math.max(48, w * 0.48 - cs * 0.42), L);
      const aClear = Math.max(0.05, safeEdgeAmp - 0.008);
      const dyTop = (cy - maxH / 2) - p[1];
      const sweepAvail = 2 * Math.max(80, dyTop * Math.tan(aClear) - 8);
      const avail = Math.min(w - 2 * g - 24, sweepAvail);

      const sizeOf = (t) => {
        const ls = t.split('\n');
        let widest = 0;
        for (const l of ls) widest = Math.max(widest, ctx.measureText(l).width);
        const maxByH = maxH / (ls.length * 0.98);
        const s = Math.max(22, Math.min((avail / Math.max(widest, 1)) * 100, w * 0.105, maxByH));
        return { s, w: (widest * s) / 100, h: ls.length * 0.98 * s };
      };
      const a = ANSWERS.map(sizeOf);
      state.fit = {
        a: a.map((x) => x.s),
        w: Math.max(...a.map((x) => x.w)),
        h: Math.max(...a.map((x) => x.h))
      };
      state.w = w;
      state.h = h;

      if (!state.initialized && !state.reduced) {
        const initAmp = isNarrow ? Math.min(0.24, safeEdgeAmp * 0.65) : Math.min(0.44, safeEdgeAmp * 1.05);
        state.s.a1 = -initAmp;
        state.s.a2 = -initAmp;
        state.initialized = true;
      }

      if (charmBox && charmBtn) {
        charmBox.style.width = cs + 'px';
        charmBox.style.height = (cs * 1.22) + 'px';
        charmBtn.style.width = cs + 'px';
        charmBtn.style.height = (cs * 1.22) + 'px';
      }

      renderHeadline(headL, ANSWERS[state.faces.L], state.fit.a[state.faces.L], false);
      renderHeadline(headR, ANSWERS[(state.faces.R + 1) % ANSWERS.length], state.fit.a[(state.faces.R + 1) % ANSWERS.length], false);
    }

    measure();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(measure).observe(root);
    } else {
      window.addEventListener('resize', measure);
    }

    if (state.reduced) {
      state.s.a1 = 0;
      state.s.a2 = 0;
    }

    let visible = true;
    if (typeof IntersectionObserver !== 'undefined') {
      new IntersectionObserver((es) => {
        visible = es[0] ? es[0].isIntersecting : true;
      }).observe(root);
    }

    let last = performance.now();
    let acc = 0;

    function frame(now) {
      requestAnimationFrame(frame);
      const dtw = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = state.w;
      const h = state.h;
      const f = state.fit;
      if (!w || !h || !f || !visible) return;

      const { L, p, charm: cs } = geo(w, h, state.reduced);
      const s = state.s;
      const t = (now - state.t0) / 1000;

      const cx = w / 2;
      const cy = h * (w <= 900 ? 0.34 : 0.35);
      const zone = spanOf(p, cx - f.w / 2, cy - f.h / 2, cx + f.w / 2, cy + f.h / 2);
      const zoneMax = Math.max(-zone[0], zone[1]);
      const copyAmp = zoneMax + (w <= 768 ? 0.014 : 0.045);
      const safeEdgeAmp = Math.atan2(Math.max(48, w * 0.48 - cs * 0.42), L);
      const idle = now - state.lastUser > 3200 && !state.drag;
      let torque = 0;
      if (!state.reduced && !state.drag && idle && t > 1.4) {
        const targetAmp = Math.min(1.02, Math.max(zoneMax + 0.012, Math.min(safeEdgeAmp, copyAmp + 0.02)));
        torque = pumpTorque(s, targetAmp);
      }

      acc += dtw;
      let steps = 0;
      while (acc >= SWING.dt && steps < 40) {
        stepSwing(s, torque, state.drag ? state.drag.to : null);
        acc -= SWING.dt;
        steps++;
      }
      if (steps >= 40) acc = 0;

      const a = s.a1;
      const hid = hiddenSide(a, zone);
      if (hid === 'L') {
        if (state.armed.L) {
          state.faces.L = (state.faces.L + 1) % ANSWERS.length;
          state.armed.L = false;
          renderHeadline(headL, ANSWERS[state.faces.L], f.a[state.faces.L], false);
          if (liveRegion) liveRegion.textContent = ANSWERS[state.faces.L].replace('\n', ' ');
        }
      } else {
        state.armed.L = true;
      }

      if (hid === 'R') {
        if (state.armed.R) {
          state.faces.R = (state.faces.R + 1) % ANSWERS.length;
          state.armed.R = false;
          renderHeadline(headR, ANSWERS[(state.faces.R + 1) % ANSWERS.length], f.a[(state.faces.R + 1) % ANSWERS.length], false);
        }
      } else {
        state.armed.R = true;
      }

      const drop = state.reduced ? 1 : dropIn(t);
      const rl = L * drop;
      const rx = p[0] + rl * Math.sin(a);
      const ry = p[1] + rl * Math.cos(a);
      const poly = rightOfLine(p, a, w, h);

      if (faceR) {
        faceR.style.clipPath = poly.length
          ? 'polygon(' + poly.map((q) => q[0].toFixed(2) + 'px ' + q[1].toFixed(2) + 'px').join(',') + ')'
          : 'polygon(0 0,0 0,0 0)';
      }
      if (shade) {
        shade.style.height = (L + h * 2).toFixed(0) + 'px';
        shade.style.transform =
          'translate(' + p[0].toFixed(2) + 'px,' + p[1].toFixed(2) + 'px) rotate(' + (-a).toFixed(5) + 'rad) translateX(-100%)';
      }
      if (rope && ropeSh && ropeHi) {
        const hx = -0.7 * Math.cos(a);
        const hy = 0.7 * Math.sin(a);
        [
          [rope, 0, 0],
          [ropeSh, 7, 11],
          [ropeHi, hx, hy]
        ].forEach(([ln, dx, dy]) => {
          ln.setAttribute('x1', (p[0] + dx).toFixed(2));
          ln.setAttribute('y1', (p[1] + dy).toFixed(2));
          ln.setAttribute('x2', (rx + dx).toFixed(2));
          ln.setAttribute('y2', (ry + dy).toFixed(2));
        });
      }
      if (charmBox && charmBtn) {
        charmBox.style.transform = 'translate(' + (rx - cs / 2).toFixed(2) + 'px,' + (ry - cs * 0.012).toFixed(2) + 'px)';
        charmBtn.style.transform = 'rotate(' + (-s.a2).toFixed(5) + 'rad)';
      }
    }
    requestAnimationFrame(frame);

    // Interactive Pointer & Keyboard Controls
    function localPt(e) {
      const r = root.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    }

    function kick(dir, amount) {
      state.s.w1 += dir * amount;
      state.lastUser = performance.now();
    }

    function tugDir() {
      return state.s.w1 !== 0 ? Math.sign(state.s.w1) : -Math.sign(state.s.a1 || 1);
    }

    if (charmBtn) {
      charmBtn.addEventListener('pointerdown', (e) => {
        if (!state.w) return;
        charmBtn.setPointerCapture(e.pointerId);
        const { p } = geo(state.w, state.h, state.reduced);
        const q = localPt(e);
        const a = angleFrom(p, q);
        state.drag = { id: e.pointerId, to: a, hist: [[performance.now(), a]], moved: 0, x0: q[0], y0: q[1] };
        state.lastUser = performance.now();
      });

      charmBtn.addEventListener('pointermove', (e) => {
        const d = state.drag;
        if (!d || d.id !== e.pointerId) return;
        const { p } = geo(state.w, state.h, state.reduced);
        const q = localPt(e);
        const a = Math.max(-1.2, Math.min(1.2, angleFrom(p, q)));
        d.to = a;
        d.moved = Math.max(d.moved, Math.hypot(q[0] - d.x0, q[1] - d.y0));
        const now = performance.now();
        d.hist.push([now, a]);
        while (d.hist.length > 2 && now - d.hist[0][0] > 90) d.hist.shift();
        state.lastUser = now;
      });

      const endDrag = (e) => {
        const d = state.drag;
        if (!d || d.id !== e.pointerId) return;
        state.drag = null;
        state.lastUser = performance.now();
        if (d.moved < 6) {
          kick(tugDir(), 0.75);
          return;
        }
        const h0 = d.hist[0];
        const h1 = d.hist[d.hist.length - 1];
        const dt = (h1[0] - h0[0]) / 1000;
        if (dt > 0.008) state.s.w1 = Math.max(-3.2, Math.min(3.2, (h1[1] - h0[1]) / dt));
      };
      charmBtn.addEventListener('pointerup', endDrag);
      charmBtn.addEventListener('pointercancel', endDrag);

      charmBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          kick(e.key === 'ArrowLeft' ? -1 : 1, 0.6);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          kick(tugDir(), 0.75);
        }
      });
    }

    root.addEventListener('pointermove', (e) => {
      if (state.drag || e.pointerType !== 'mouse' || !state.w) return;
      const { L, p } = geo(state.w, state.h, state.reduced);
      const q = localPt(e);
      const prev = state.hover;
      const now = performance.now();
      state.hover = [q[0], q[1], now];
      if (!prev || now - prev[2] > 80) return;
      const a = state.s.a1;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const along = (q[0] - p[0]) * s + (q[1] - p[1]) * c;
      const across = (q[0] - p[0]) * c - (q[1] - p[1]) * s;
      if (along < 0 || along > L * 1.08 || Math.abs(across) > 26) return;
      const mv = (q[0] - prev[0]) * c - (q[1] - prev[1]) * s;
      state.s.w1 += Math.max(-0.12, Math.min(0.12, (mv / L) * 1.6));
      state.lastUser = now;
    });

    // Mobile Menu Sheet Controls
    function setSheetOpen(open) {
      if (!sheet) return;
      sheet.setAttribute('data-open', open ? 'true' : 'false');
      if (menuOpenBtn) menuOpenBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (menuOpenBtnL) menuOpenBtnL.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (menuOpenBtn) menuOpenBtn.addEventListener('click', () => setSheetOpen(true));
    if (menuOpenBtnL) menuOpenBtnL.addEventListener('click', () => setSheetOpen(true));
    if (menuCloseBtn) menuCloseBtn.addEventListener('click', () => setSheetOpen(false));
    if (sheet) {
      sheet.querySelectorAll('a, button').forEach((el) => {
        if (el !== menuCloseBtn) {
          el.addEventListener('click', () => setSheetOpen(false));
        }
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setSheetOpen(false);
    });
  }

  document.addEventListener('DOMContentLoaded', initPendulumHero);
})();
