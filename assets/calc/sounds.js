/* sounds.js — synthesized key-switch sounds (Web Audio, no sample files).
   Profiles: off, blue (clicky), brown (tactile), red (linear), topre (rubber dome thock). */
(function (root) {
  'use strict';
  let ctx = null, master = null, noise = null;

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 4;
      // A limiter after the gain, so louder never means distorted.
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -4; lim.knee.value = 3; lim.ratio.value = 12;
      lim.attack.value = 0.001; lim.release.value = 0.05;
      master.connect(lim); lim.connect(ctx.destination);
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  const jitter = (v, amt = 0.06) => v * (1 + (Math.random() * 2 - 1) * amt);

  // A short band-passed noise burst: the "click" / plastic contact part.
  function burst(t, freq, q, gain, dur, type = 'bandpass') {
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = jitter(freq); f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(jitter(gain, 0.12), t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.02);
  }
  // A falling sine: the body / bottom-out "thock".
  function thump(t, f0, f1, gain, dur) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(jitter(f0), t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(jitter(gain, 0.12), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const PROFILES = {
    blue: {
      press(t) { burst(t, 4800, 2.2, 0.85, 0.013); burst(t + 0.016, 2900, 1.4, 0.45, 0.018); thump(t + 0.016, 190, 90, 0.28, 0.04); },
      release(t) { burst(t, 4100, 2, 0.4, 0.01); burst(t + 0.008, 2500, 1.2, 0.12, 0.012); },
    },
    brown: {
      press(t) { burst(t, 2300, 1.1, 0.3, 0.02); thump(t + 0.006, 150, 80, 0.34, 0.05); },
      release(t) { burst(t, 1900, 1, 0.11, 0.015); },
    },
    red: {
      press(t) { burst(t, 1500, 0.8, 0.38, 0.024); thump(t, 125, 70, 0.48, 0.055); },
      release(t) { burst(t, 1250, 0.8, 0.12, 0.014); },
    },
    topre: {
      press(t) { thump(t, 115, 58, 0.5, 0.075); burst(t, 950, 0.7, 0.3, 0.035, 'lowpass'); },
      release(t) { thump(t, 170, 105, 0.14, 0.03); burst(t, 700, 0.7, 0.08, 0.02, 'lowpass'); },
    },
  };

  const KeySounds = {
    profiles: ['off', 'blue', 'brown', 'red', 'topre'],
    names: { off: 'Off', blue: 'Cherry MX Blue (clicky)', brown: 'Cherry MX Brown (tactile)', red: 'Cherry MX Red (linear)', topre: 'Topre' },
    profile: 'off',
    unlock() { if (this.profile !== 'off') audio(); },
    press() { const p = PROFILES[this.profile]; if (p && audio()) p.press(ctx.currentTime + 0.001); },
    release() { const p = PROFILES[this.profile]; if (p && audio()) p.release(ctx.currentTime + 0.001); },
  };
  root.KeySounds = KeySounds;
})(typeof window !== 'undefined' ? window : globalThis);
