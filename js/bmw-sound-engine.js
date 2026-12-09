/**
 * Rownaa BMW Inline-6 / M-Power Procedural Audio Synthesizer
 * Synced to car animations & sign-in/sign-up interactions; zero external assets required.
 */
(function (global) {
  'use strict';

  const MUTE_KEY = 'rownaa_bmw_sound_muted';
  let ctx = null;
  let masterComp = null;
  let muted = false;

  try {
    muted = global.localStorage && global.localStorage.getItem(MUTE_KEY) === '1';
  } catch (_) {}

  function ensureContext() {
    try {
      const AudioCtor = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!ctx) {
        ctx = new AudioCtor();
        masterComp = ctx.createDynamicsCompressor();
        masterComp.threshold.setValueAtTime(-10, ctx.currentTime);
        masterComp.knee.setValueAtTime(16, ctx.currentTime);
        masterComp.ratio.setValueAtTime(4, ctx.currentTime);
        masterComp.attack.setValueAtTime(0.004, ctx.currentTime);
        masterComp.release.setValueAtTime(0.18, ctx.currentTime);
        masterComp.connect(ctx.destination);
      }
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function runWhenRunning(renderFn) {
    if (muted) return;
    const ac = ensureContext();
    if (!ac || !masterComp) return;
    if (ac.state === 'running') {
      try { renderFn(ac, masterComp); } catch (_) {}
      return;
    }
    if (typeof ac.resume === 'function') {
      ac.resume().then(() => {
        if (!muted && ac.state === 'running') {
          try { renderFn(ac, masterComp); } catch (_) {}
        }
      }).catch(() => {});
    }
  }

  const AUDIO_FILES = {
    drive: 'assets/audio/bmw-drive.mp3?v=2',
    ignition: 'assets/audio/bmw-ignition.mp3?v=2',
    idle: 'assets/audio/bmw-idle.mp3?v=2'
  };
  const decodedBuffers = {};
  const loadingBuffers = {};

  function preloadAudioBuffer(key) {
    if (decodedBuffers[key] || loadingBuffers[key]) return;
    if (typeof fetch !== 'function' || typeof global.location === 'undefined' || global.location.protocol === 'file:') return;
    const ac = ensureContext();
    if (!ac || typeof ac.decodeAudioData !== 'function') return;
    loadingBuffers[key] = fetch(AUDIO_FILES[key])
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ac.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) decodedBuffers[key] = decoded;
      })
      .catch(() => {});
  }

  function playRealClip(key, { panSweep = false, volume = 0.85, fallbackFn = null } = {}) {
    if (muted) return;
    if (typeof global.location !== 'undefined' && global.location.protocol !== 'file:') {
      const ac = ensureContext();
      if (ac && masterComp && decodedBuffers[key]) {
        runWhenRunning((ctxRunning, dest) => {
          const src = ctxRunning.createBufferSource();
          src.buffer = decodedBuffers[key];
          const g = ctxRunning.createGain();
          g.gain.setValueAtTime(volume, ctxRunning.currentTime);
          if (panSweep && typeof ctxRunning.createStereoPanner === 'function') {
            const p = ctxRunning.createStereoPanner();
            const now = ctxRunning.currentTime;
            p.pan.setValueAtTime(-0.55, now);
            p.pan.linearRampToValueAtTime(0.55, now + Math.min(1.1, decodedBuffers[key].duration || 1.0));
            src.connect(p);
            p.connect(g);
          } else {
            src.connect(g);
          }
          g.connect(dest);
          src.start(0);
        });
        return;
      }
      if (typeof global.Audio === 'function' && AUDIO_FILES[key]) {
        try {
          preloadAudioBuffer(key);
          const a = new global.Audio(AUDIO_FILES[key]);
          a.volume = Math.min(1, Math.max(0.1, volume));
          const p = a.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => { if (fallbackFn) fallbackFn(); });
          }
          return;
        } catch (_) {}
      }
    }
    if (fallbackFn) fallbackFn();
  }

  function unlockOnGesture() {
    const ac = ensureContext();
    if (ac && ac.state === 'suspended' && typeof ac.resume === 'function') {
      ac.resume().catch(() => {});
    }
    preloadAudioBuffer('drive');
    preloadAudioBuffer('ignition');
    preloadAudioBuffer('idle');
  }

  if (typeof document !== 'undefined') {
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click'].forEach((evt) => {
      document.addEventListener(evt, unlockOnGesture, { capture: true, passive: true });
    });
  }

  function playBmwLock() {
    runWhenRunning((ac, dest) => {
      const now = ac.currentTime;
      [0, 0.11].forEach((offset, idx) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(idx === 0 ? 2250 : 2550, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(0.16, now + offset + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(now + offset);
        osc.stop(now + offset + 0.07);
      });
    });
  }

  function playBmwChime() {
    runWhenRunning((ac, dest) => {
      const now = ac.currentTime;
      const notes = [659.25, 880, 1108.73];
      notes.forEach((freq, i) => {
        const t = now + i * 0.14;
        const osc = ac.createOscillator();
        const harm = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        harm.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        harm.frequency.setValueAtTime(freq * 2, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        const harmGain = ac.createGain();
        harmGain.gain.setValueAtTime(0.22, t);
        harm.connect(harmGain);
        harmGain.connect(gain);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(t);
        harm.start(t);
        osc.stop(t + 0.58);
        harm.stop(t + 0.58);
      });
    });
  }

  // Synced to the sliding car driving across the neon road track (1.0s)
  function playBmwDriveSweep() {
    playRealClip('drive', {
      panSweep: true,
      volume: 0.9,
      fallbackFn: () => {
        runWhenRunning((ac, dest) => {
      const now = ac.currentTime;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(3.4, now);
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(1150, now + 0.44);
      filter.frequency.exponentialRampToValueAtTime(520, now + 0.54);
      filter.frequency.exponentialRampToValueAtTime(1280, now + 0.85);
      filter.frequency.exponentialRampToValueAtTime(240, now + 1.05);

      const panner = (typeof ac.createStereoPanner === 'function') ? ac.createStereoPanner() : null;
      const master = ac.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.55, now + 0.16);
      master.gain.linearRampToValueAtTime(0.46, now + 0.50);
      master.gain.linearRampToValueAtTime(0.58, now + 0.78);
      master.gain.exponentialRampToValueAtTime(0.005, now + 1.06);

      if (panner) {
        panner.pan.setValueAtTime(-0.55, now);
        panner.pan.linearRampToValueAtTime(0.55, now + 1.0);
        filter.connect(panner);
        panner.connect(master);
      } else {
        filter.connect(master);
      }
      master.connect(dest);

      [
        { base: 52, type: 'sawtooth', amp: 0.56 },
        { base: 78, type: 'triangle', amp: 0.30 },
        { base: 104, type: 'sawtooth', amp: 0.28 },
        { base: 156, type: 'triangle', amp: 0.14 }
      ].forEach((h) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = h.type;
        // 1st gear pull -> quick DCT upshift -> 2nd gear sweep & settle
        osc.frequency.setValueAtTime(h.base, now);
        osc.frequency.exponentialRampToValueAtTime(h.base * 2.9, now + 0.45);
        osc.frequency.setValueAtTime(h.base * 1.9, now + 0.49);
        osc.frequency.exponentialRampToValueAtTime(h.base * 2.7, now + 0.86);
        osc.frequency.exponentialRampToValueAtTime(h.base * 0.95, now + 1.05);
        g.gain.setValueAtTime(h.amp, now);
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + 1.06);
      });

      // Subtle turbo spool + blow-off flutter at upshift
      const turbo = ac.createOscillator();
      const turboGain = ac.createGain();
      turbo.type = 'sine';
      turbo.frequency.setValueAtTime(1800, now + 0.12);
      turbo.frequency.exponentialRampToValueAtTime(3800, now + 0.46);
      turbo.frequency.exponentialRampToValueAtTime(2100, now + 0.62);
      turboGain.gain.setValueAtTime(0.001, now + 0.12);
      turboGain.gain.linearRampToValueAtTime(0.045, now + 0.42);
      turboGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
      turbo.connect(turboGain);
      turboGain.connect(dest);
      turbo.start(now + 0.12);
      turbo.stop(now + 0.9);
        });
      }
    });
  }

  function playBmwIgnition() {
    playRealClip('ignition', {
      volume: 0.92,
      fallbackFn: () => {
        runWhenRunning((ac, dest) => {
      const now = ac.currentTime;

      const starter = ac.createOscillator();
      const starterGain = ac.createGain();
      starter.type = 'sawtooth';
      starter.frequency.setValueAtTime(38, now);
      starter.frequency.linearRampToValueAtTime(64, now + 0.24);
      starterGain.gain.setValueAtTime(0.001, now);
      starterGain.gain.linearRampToValueAtTime(0.26, now + 0.04);
      starterGain.gain.setValueAtTime(0.12, now + 0.11);
      starterGain.gain.linearRampToValueAtTime(0.28, now + 0.16);
      starterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      starter.connect(starterGain);
      starterGain.connect(dest);
      starter.start(now);
      starter.stop(now + 0.27);

      const exhaustFilter = ac.createBiquadFilter();
      exhaustFilter.type = 'lowpass';
      exhaustFilter.Q.setValueAtTime(3.2, now + 0.2);
      exhaustFilter.frequency.setValueAtTime(190, now + 0.2);
      exhaustFilter.frequency.exponentialRampToValueAtTime(1020, now + 0.52);
      exhaustFilter.frequency.exponentialRampToValueAtTime(240, now + 1.32);

      const engMaster = ac.createGain();
      engMaster.gain.setValueAtTime(0.001, now + 0.18);
      engMaster.gain.linearRampToValueAtTime(0.62, now + 0.34);
      engMaster.gain.linearRampToValueAtTime(0.46, now + 0.72);
      engMaster.gain.exponentialRampToValueAtTime(0.008, now + 1.36);

      exhaustFilter.connect(engMaster);
      engMaster.connect(dest);

      [
        { mult: 1.0, type: 'sawtooth', amp: 0.56 },
        { mult: 1.5, type: 'triangle', amp: 0.32 },
        { mult: 2.0, type: 'sawtooth', amp: 0.28 },
        { mult: 3.0, type: 'triangle', amp: 0.14 }
      ].forEach((h) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = h.type;
        osc.frequency.setValueAtTime(48 * h.mult, now + 0.2);
        osc.frequency.exponentialRampToValueAtTime(144 * h.mult, now + 0.52);
        osc.frequency.exponentialRampToValueAtTime(62 * h.mult, now + 0.92);
        osc.frequency.linearRampToValueAtTime(54 * h.mult, now + 1.15);
        osc.frequency.linearRampToValueAtTime(42 * h.mult, now + 1.34);
        g.gain.setValueAtTime(h.amp, now + 0.2);
        osc.connect(g);
        g.connect(exhaustFilter);
        osc.start(now + 0.2);
        osc.stop(now + 1.36);
      });

      const turbo = ac.createOscillator();
      const turboGain = ac.createGain();
      turbo.type = 'sine';
      turbo.frequency.setValueAtTime(1900, now + 0.38);
      turbo.frequency.exponentialRampToValueAtTime(4200, now + 0.62);
      turbo.frequency.exponentialRampToValueAtTime(1600, now + 0.96);
      turboGain.gain.setValueAtTime(0.001, now + 0.38);
      turboGain.gain.linearRampToValueAtTime(0.05, now + 0.58);
      turboGain.gain.exponentialRampToValueAtTime(0.001, now + 0.98);
      turbo.connect(turboGain);
      turboGain.connect(dest);
      turbo.start(now + 0.38);
      turbo.stop(now + 1.0);
        });
      }
    });
  }

  function playBmwRev() {
    playRealClip('idle', {
      volume: 0.85,
      fallbackFn: () => {
        runWhenRunning((ac, dest) => {
      const now = ac.currentTime;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(2.6, now);
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(940, now + 0.28);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.72);

      const master = ac.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.45, now + 0.14);
      master.gain.exponentialRampToValueAtTime(0.005, now + 0.75);
      filter.connect(master);
      master.connect(dest);

      [55, 110, 165].forEach((base, idx) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = idx === 1 ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(base, now);
        osc.frequency.exponentialRampToValueAtTime(base * 2.4, now + 0.3);
        osc.frequency.exponentialRampToValueAtTime(base * 1.05, now + 0.72);
        g.gain.setValueAtTime(idx === 0 ? 0.5 : 0.25, now);
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + 0.74);
      });
        });
      }
    });
  }

  function playBmwSputter() {
    runWhenRunning((ac, dest) => {
      const now = ac.currentTime;
      [0, 0.12].forEach((offset) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(68, now + offset);
        osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.08);
        g.gain.setValueAtTime(0.18, now + offset);
        g.gain.exponentialRampToValueAtTime(0.002, now + offset + 0.09);
        osc.connect(g);
        g.connect(dest);
        osc.start(now + offset);
        osc.stop(now + offset + 0.095);
      });
    });
  }

  global.RownaaBmwSound = {
    unlock: unlockOnGesture,
    playBmwIgnition,
    playBmwDriveSweep,
    playBmwRev,
    playBmwChime,
    playBmwLock,
    playBmwSputter,
    toggleMute: () => {
      muted = !muted;
      try { if (global.localStorage) global.localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) {}
      return muted;
    },
    isMuted: () => muted
  };
})(typeof window !== 'undefined' ? window : globalThis);
