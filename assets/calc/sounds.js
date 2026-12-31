/* sounds.js — synthesized key-switch sounds (Web Audio, no sample files).
   Each sound = a short noise transient (the contact) exciting a few decaying
   resonant modes (the housing / plate / case ringing). */
(function (root) {
  'use strict';
  let ctx = null, out = null, noise = null;

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 2.7;
      const tone = ctx.createBiquadFilter();       // take the fizz off the top, like a real desk would
      tone.type = 'lowpass'; tone.frequency.value = 9000; tone.Q.value = 0.5;
      const lim = ctx.createDynamicsCompressor();  // louder never means distorted
      lim.threshold.value = -4; lim.knee.value = 3; lim.ratio.value = 12; lim.attack.value = 0.001; lim.release.value = 0.05;
      out.connect(tone); tone.connect(lim); lim.connect(ctx.destination);
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  const vary = (v, amt) => v * (1 + (Math.random() * 2 - 1) * amt);

  // The contact transient: a very short filtered noise tick.
  function tick(t, { type = 'bandpass', f = 2000, q = 0.8, amp = 0.3, dur = 0.005 }) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = vary(f, 0.08); flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vary(amp, 0.15), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt); flt.connect(g); g.connect(out);
    s.start(t, Math.random() * 0.03); s.stop(t + dur + 0.01);
  }
  // Ringing modes: decaying sines. modes = [[freq, decaySeconds, amp], ...]
  function ring(t, modes, detune = 0.03) {
    for (const [f, tau, amp] of modes) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const f0 = vary(f, detune);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.97, t + tau * 3);   // a hint of pitch drop, as the energy leaves
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vary(amp, 0.12), t + 0.0008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + tau * 4);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + tau * 4 + 0.02);
    }
  }

  // The switch "travel" offsets vary a little per press, like a real finger.
  const later = (t, ms) => t + vary(ms, 0.25) / 1000;

  const PROFILES = {
    blue: {            // click jacket snaps at actuation, then the stem bottoms out; clicks again on the way up
      press(t) {
        tick(t, { type: 'highpass', f: 3000, q: 0.7, amp: 0.55, dur: 0.004 });
        ring(t, [[3400, 0.0035, 0.32], [5200, 0.0025, 0.2], [2300, 0.004, 0.14]]);
        const b = later(t, 22);
        tick(b, { f: 1700, q: 0.9, amp: 0.3, dur: 0.006 });
        ring(b, [[1250, 0.007, 0.22], [2500, 0.005, 0.12], [320, 0.012, 0.3]]);
      },
      release(t) {
        tick(t, { type: 'highpass', f: 3200, q: 0.7, amp: 0.38, dur: 0.0035 });
        ring(t, [[3600, 0.003, 0.22], [5400, 0.002, 0.12]]);
        const u = later(t, 14);
        ring(u, [[1500, 0.005, 0.12], [360, 0.008, 0.12]]);
      },
    },
    brown: {           // a soft tactile bump, then a muted bottom-out
      press(t) {
        tick(t, { type: 'lowpass', f: 1400, q: 0.7, amp: 0.07, dur: 0.006 });
        const b = later(t, 26);
        tick(b, { f: 1500, q: 0.8, amp: 0.26, dur: 0.007 });
        ring(b, [[1100, 0.008, 0.24], [2150, 0.005, 0.11], [260, 0.016, 0.38]]);
      },
      release(t) {
        tick(t, { f: 2100, q: 0.9, amp: 0.12, dur: 0.004 });
        ring(t, [[1450, 0.005, 0.13], [2900, 0.003, 0.06], [310, 0.009, 0.12]]);
      },
    },
    red: {             // linear: just the bottom-out, and a slightly brighter top-out on release
      press(t) {
        const b = later(t, 18);
        tick(b, { f: 1300, q: 0.8, amp: 0.24, dur: 0.008 });
        ring(b, [[980, 0.009, 0.26], [1950, 0.006, 0.12], [240, 0.018, 0.42]]);
      },
      release(t) {
        tick(t, { f: 2300, q: 0.9, amp: 0.18, dur: 0.004 });
        ring(t, [[1650, 0.005, 0.17], [3200, 0.003, 0.08], [340, 0.008, 0.1]]);
      },
    },
    topre: {           // rubber dome over a spring: a deep, damped thock, then a soft pop
      press(t) {
        tick(t, { type: 'lowpass', f: 700, q: 0.6, amp: 0.3, dur: 0.012 });
        ring(t, [[185, 0.022, 0.55], [410, 0.013, 0.3], [820, 0.006, 0.1]], 0.02);
      },
      release(t) {
        tick(t, { type: 'lowpass', f: 1100, q: 0.6, amp: 0.1, dur: 0.008 });
        ring(t, [[620, 0.006, 0.18], [290, 0.011, 0.14]], 0.02);
      },
    },
  };

  const KeySounds = {
    profiles: ['off', 'blue', 'brown', 'red', 'topre'],
    names: { off: 'Off', blue: 'Cherry MX Blue (clicky)', brown: 'Cherry MX Brown (tactile)', red: 'Cherry MX Red (linear)', topre: 'Topre' },
    profile: 'off',
    unlock() { if (this.profile !== 'off') audio(); },
    press() { const p = PROFILES[this.profile]; if (p && audio()) p.press(ctx.currentTime + 0.002); },
    release() { const p = PROFILES[this.profile]; if (p && audio()) p.release(ctx.currentTime + 0.002); },
  };
  // The clear button's own sounds, unlike any key: 'arm' is one soft high tick; 'clear' is a quick
  // descending two-note chime over a short air sweep, like the stack being wiped away.
  KeySounds.cue = function (kind) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + 0.005;
    const pip = (f0, f1, at, dur, vol) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.02);
    };
    if (kind === 'arm') { pip(2400, 2200, t, 0.05, 0.05); return; }
    // pocket keys: short square-wave blips, a different pitch per key (pip takes a frequency as the 2nd arg here)
    if (kind === 'blip' || kind === 'fold' || kind === 'unfold') {
      const f = Number(arguments[1]) || 660;
      const o2 = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
      o2.type = 'square'; lp.type = 'lowpass'; lp.frequency.value = 3200;
      o2.frequency.setValueAtTime(f, t);
      if (kind === 'unfold') o2.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.09);
      if (kind === 'fold') o2.frequency.exponentialRampToValueAtTime(f / 1.5, t + 0.09);
      const dur = kind === 'blip' ? 0.045 : 0.11;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.045, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o2.connect(lp); lp.connect(g); g.connect(out); o2.start(t); o2.stop(t + dur + 0.02);
      return;
    }
    // the ? panel: a soft rising two-note "ding-ding" on open, the same notes falling on close
    if (kind === 'open') { pip(1175, 1175, t, 0.12, 0.06); pip(1760, 1760, t + 0.07, 0.2, 0.06); return; }   // D6 → A6
    if (kind === 'close') { pip(1760, 1760, t, 0.08, 0.04); pip(1175, 1175, t + 0.05, 0.14, 0.04); return; }
    pip(1568, 1480, t, 0.11, 0.09);          // G6
    pip(1046, 980, t + 0.09, 0.16, 0.09);    // C6
    const n = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();   // the wipe
    n.buffer = noise; n.loop = true;
    bp.type = 'bandpass'; bp.Q.value = 1.2; bp.frequency.setValueAtTime(5000, t); bp.frequency.exponentialRampToValueAtTime(600, t + 0.22);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.26);
  };
  root.KeySounds = KeySounds;
})(typeof window !== 'undefined' ? window : globalThis);
