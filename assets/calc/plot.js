/* plot.js — Calc's `g` graphics, drawn on a canvas over the stack (Calc itself uses gnuplot).
 * Drag to pan, pinch (or wheel) to zoom, press and hold to trace values.
 */
(function (root) {
  'use strict';
  const { numeric, isFormula } = root.CalcEngine;
  const COLORS = ['#51afef', '#da8548', '#98be65', '#c678dd', '#46d9ff', '#ecbe7b', '#ff6c6b'];
  // Grayscale (the default; ◐ switches): graphite inks, told apart by tone and dash.
  const GRAYS = ['#f2f2f2', '#b4b4b4', '#8a8a8a', '#d6d6d6', '#9e9e9e', '#6e6e6e', '#c4c4c4'];
  const DASHES = [[], [7, 4], [2, 3], [10, 3, 2, 3], [4, 4], [1, 2], [12, 6]];
  const GRAY_KEY = 'calc-plot-gray';
  const isGray = () => { try { return localStorage.getItem(GRAY_KEY) !== 'color'; } catch (_) { return true; } };

  function niceStep(range, maxTicks) {
    const raw = range / Math.max(1, maxTicks);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }
  function tickLabel(v, step) {
    if (Math.abs(v) < step * 1e-9) return '0';
    const dec = Math.max(0, -Math.floor(Math.log10(step)));
    const a = Math.abs(v);
    if (a >= 1e6 || (a < 1e-4)) return v.toExponential(1).replace('e+', 'e');
    return v.toFixed(Math.min(dec, 10));
  }
  const fmt = (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(6))) : '—');

  class Plotter {
    constructor(host, { onClose, say }) {
      this.onClose = onClose;
      this.say = say;
      this.el = document.createElement('div');
      this.el.id = 'plot';
      this.el.hidden = true;
      this.el.innerHTML = '<div class="plot-head"><span class="plot-title"></span>' +
        '<button type="button" class="plot-btn" data-act="gray" title="Grayscale / colour">◐</button>' +
        '<button type="button" class="plot-btn" data-act="reset" title="Reset view">⟲</button>' +
        '<button type="button" class="plot-btn" data-act="share" title="Save image">⇪</button>' +
        '<button type="button" class="plot-btn" data-act="close" title="Close">✕</button></div><canvas></canvas>';
      host.appendChild(this.el);
      this.canvas = this.el.querySelector('canvas');
      this.titleEl = this.el.querySelector('.plot-title');
      this.ctx2d = this.canvas.getContext('2d');
      this.curves = [];
      this.grid = true;
      this.key = true;
      this.trace = null;
      this.el.querySelector('.plot-head').addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'close') this.onClose();
        if (b.dataset.act === 'reset') { this.view = { ...this.home }; this.draw(); }
        if (b.dataset.act === 'share') this.share();
        if (b.dataset.act === 'gray') {
          const now = !isGray();
          try { localStorage.setItem(GRAY_KEY, now ? 'gray' : 'color'); } catch (_) { /* ignore */ }
          this.draw();
        }
        b.blur();
      });
      this.bindGestures();
      new ResizeObserver(() => { if (!this.el.hidden) this.draw(); }).observe(this.el);
    }

    get open() { return !this.el.hidden; }

    // spec = { curves: [{ node, label }], v, xmin, xmax, ymin?, ymax?, env, calcCtx, grid, key }
    show(spec) {
      this.v = spec.v;
      this.env = spec.env;
      this.calcCtx = spec.calcCtx;
      this.grid = spec.grid;
      this.key = spec.key;
      this.curves = spec.curves.map((c, i) => ({ ...c, color: COLORS[i % COLORS.length], f: this.compile(c.node) }));
      // Fail early with a clear message (e.g. an unbound variable) instead of drawing nothing.
      const mid = (spec.xmin + spec.xmax) / 2;
      for (const c of this.curves) {
        try { c.f(mid, true); } catch (err) { if (/No value/.test(err.message)) throw err; }
      }
      this.el.hidden = false;
      const y = spec.ymin != null ? { ymin: spec.ymin, ymax: spec.ymax } : this.autoY(spec.xmin, spec.xmax);
      this.view = { xmin: spec.xmin, xmax: spec.xmax, ...y };
      this.home = { ...this.view };
      this.trace = null;
      this.titleEl.textContent = this.curves.map((c) => c.label).join('  ·  ');
      this.draw();
    }
    hide() { this.el.hidden = true; this.trace = null; }

    compile(node) {
      const env = this.env, ctx = this.calcCtx, v = this.v;
      return (x, strict) => {
        try {
          const y = numeric(node, { ...env, [v]: x }, ctx);
          return typeof y === 'number' ? y : NaN;
        } catch (err) {
          if (strict) throw err;
          return NaN;
        }
      };
    }

    autoY(xmin, xmax) {
      const ys = [];
      for (const c of this.curves) {
        for (let i = 0; i <= 400; i++) {
          const y = c.f(xmin + ((xmax - xmin) * i) / 400);
          if (Number.isFinite(y)) ys.push(y);
        }
      }
      if (!ys.length) return { ymin: -1, ymax: 1 };
      ys.sort((a, b) => a - b);
      // Ignore the extreme 2% at each end so asymptotes don't squash the rest of the curve.
      let lo = ys[Math.floor(ys.length * 0.02)], hi = ys[Math.ceil(ys.length * 0.98) - 1];
      if (hi - lo < 1e-12) { lo -= 1; hi += 1; }
      const pad = (hi - lo) * 0.08;
      return { ymin: lo - pad, ymax: hi + pad };
    }

    // ---------- drawing ----------
    draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = this.el.clientWidth, h = this.el.clientHeight - 34;
      if (w <= 0 || h <= 0) return;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.w = w; this.h = h;
      const g = this.ctx2d;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#21242b';
      g.fillRect(0, 0, w, h);
      const gray = isGray();
      this.curves.forEach((c, i) => { c.color = gray ? GRAYS[i % GRAYS.length] : COLORS[i % COLORS.length]; c.dash = gray ? DASHES[i % DASHES.length] : []; });
      const { xmin, xmax, ymin, ymax } = this.view;
      const sx = (x) => ((x - xmin) / (xmax - xmin)) * w;
      const sy = (y) => h - ((y - ymin) / (ymax - ymin)) * h;
      this.sx = sx; this.sy = sy;

      // grid + tick labels
      const xs = niceStep(xmax - xmin, w / 70), ys = niceStep(ymax - ymin, h / 45);
      g.font = '11px ui-monospace, Menlo, monospace';
      g.lineWidth = 1;
      const x0 = Math.min(Math.max(sx(0), 0), w), y0 = Math.min(Math.max(sy(0), 0), h);
      for (let x = Math.ceil(xmin / xs) * xs; x <= xmax; x += xs) {
        const px = Math.round(sx(x)) + 0.5;
        if (this.grid) { g.strokeStyle = '#2f343f'; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke(); }
        g.fillStyle = '#5b6268';
        g.textAlign = 'center';
        g.textBaseline = y0 > h - 16 ? 'bottom' : 'top';
        if (Math.abs(x) > xs / 2) g.fillText(tickLabel(x, xs), px, y0 > h - 16 ? y0 - 3 : y0 + 3);
      }
      for (let y = Math.ceil(ymin / ys) * ys; y <= ymax; y += ys) {
        const py = Math.round(sy(y)) + 0.5;
        if (this.grid) { g.strokeStyle = '#2f343f'; g.beginPath(); g.moveTo(0, py); g.lineTo(w, py); g.stroke(); }
        g.fillStyle = '#5b6268';
        g.textBaseline = 'middle';
        const right = x0 > w - 40;
        g.textAlign = right ? 'right' : 'left';
        if (Math.abs(y) > ys / 2) g.fillText(tickLabel(y, ys), right ? x0 - 4 : x0 + 4, py);
      }
      // axes
      g.strokeStyle = '#5b6268';
      g.lineWidth = 1.2;
      g.beginPath();
      if (ymin <= 0 && ymax >= 0) { g.moveTo(0, sy(0)); g.lineTo(w, sy(0)); }
      if (xmin <= 0 && xmax >= 0) { g.moveTo(sx(0), 0); g.lineTo(sx(0), h); }
      g.stroke();

      // curves
      const n = Math.max(300, Math.round(w * 2));
      const clampY = (py) => Math.max(-10 * h, Math.min(11 * h, py));
      for (const c of this.curves) {
        g.strokeStyle = c.color;
        g.lineWidth = 2;
        g.lineJoin = 'round';
        g.setLineDash(c.dash || []);
        g.beginPath();
        let penDown = false, px = 0, py = 0, xp = 0, yp = NaN;
        for (let i = 0; i <= n; i++) {
          const x = xmin + ((xmax - xmin) * i) / n;
          const y = c.f(x);
          if (!Number.isFinite(y)) { penDown = false; yp = NaN; continue; }
          const qx = sx(x), qy = clampY(sy(y));
          if (penDown && Math.abs(qy - py) > h * 0.75) {
            // Big jump: is there an asymptote (or a hole) between the two samples?
            const ym = c.f((x + xp) / 2);
            if (!Number.isFinite(ym) || Math.abs(ym) > Math.max(Math.abs(y), Math.abs(yp)) ||
                Math.sign(y) !== Math.sign(yp)) penDown = false;
          }
          if (penDown) g.lineTo(qx, qy); else g.moveTo(qx, qy);
          penDown = true; px = qx; py = qy; xp = x; yp = y;
        }
        g.stroke();
      }

      g.setLineDash([]);
      // legend (g k)
      if (this.key && this.curves.length > 1) {
        g.font = '12px ui-monospace, Menlo, monospace';
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        this.curves.forEach((c, i) => {
          const y = 14 + i * 18;
          g.fillStyle = c.color;
          g.fillRect(8, y - 2, 16, 3);
          g.fillStyle = '#bbc2cf';
          g.fillText(c.label.length > 40 ? c.label.slice(0, 39) + '…' : c.label, 30, y);
        });
      }

      // trace (press and hold)
      if (this.trace) {
        const x = xmin + (this.trace.px / w) * (xmax - xmin);
        g.strokeStyle = '#bbc2cf';
        g.setLineDash([4, 4]);
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(this.trace.px, 0); g.lineTo(this.trace.px, h); g.stroke();
        g.setLineDash([]);
        const parts = [`${this.v} = ${fmt(x)}`];
        this.curves.forEach((c, i) => {
          const y = c.f(x);
          if (Number.isFinite(y)) {
            g.fillStyle = c.color;
            g.beginPath(); g.arc(sx(x), sy(y), 4.5, 0, Math.PI * 2); g.fill();
          }
          parts.push(`${this.curves.length > 1 ? `y${i + 1}` : 'y'} = ${fmt(y)}`);
        });
        const text = parts.join('   ');
        g.font = '13px ui-monospace, Menlo, monospace';
        const tw = g.measureText(text).width + 16;
        const bx = Math.min(Math.max(this.trace.px - tw / 2, 4), w - tw - 4);
        g.fillStyle = 'rgba(40,44,52,0.92)';
        g.fillRect(bx, h - 30, tw, 24);
        g.fillStyle = '#ecbe7b';
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillText(text, bx + 8, h - 18);
      }
    }

    // ---------- gestures ----------
    bindGestures() {
      const pts = new Map();
      let start = null, holdTimer = null, moved = false;
      const cv = this.canvas;
      cv.style.touchAction = 'none';
      const local = (ev) => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };

      cv.addEventListener('pointerdown', (ev) => {
        cv.setPointerCapture(ev.pointerId);
        pts.set(ev.pointerId, local(ev));
        moved = false;
        this.trace = null;
        start = { view: { ...this.view }, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])) };
        clearTimeout(holdTimer);
        if (pts.size === 1) {
          const p = local(ev);
          holdTimer = setTimeout(() => { if (!moved) { this.trace = { px: p.x }; this.draw(); } }, 380);
        }
        this.draw();
      });
      cv.addEventListener('pointermove', (ev) => {
        if (!pts.has(ev.pointerId)) return;
        const p = local(ev);
        pts.set(ev.pointerId, p);
        if (this.trace) { this.trace.px = Math.max(0, Math.min(this.w, p.x)); this.draw(); return; }
        const s0 = start.pts.get(ev.pointerId);
        if (s0 && Math.hypot(p.x - s0.x, p.y - s0.y) > 6) { moved = true; clearTimeout(holdTimer); }
        if (!moved) return;
        const v0 = start.view;
        const wx = (v0.xmax - v0.xmin) / this.w, wy = (v0.ymax - v0.ymin) / this.h;
        if (pts.size === 1) {
          const dx = (p.x - s0.x) * wx, dy = (p.y - s0.y) * wy;
          this.view = { xmin: v0.xmin - dx, xmax: v0.xmax - dx, ymin: v0.ymin + dy, ymax: v0.ymax + dy };
        } else if (pts.size === 2) {
          const [a0, b0] = [...start.pts.values()], [a1, b1] = [...pts.values()];
          const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y), d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
          if (!d0 || !d1) return;
          const k = d0 / d1;
          const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
          const cx = v0.xmin + m0.x * wx, cy = v0.ymax - m0.y * wy;   // world point under the fingers
          const W = (v0.xmax - v0.xmin) * k, H = (v0.ymax - v0.ymin) * k;
          const xmin = cx - (m1.x / this.w) * W, ymax = cy + (m1.y / this.h) * H;
          this.view = { xmin, xmax: xmin + W, ymin: ymax - H, ymax };
        }
        this.draw();
      });
      const end = (ev) => {
        pts.delete(ev.pointerId);
        clearTimeout(holdTimer);
        start = { view: { ...this.view }, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])) };
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
      cv.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        const p = local(ev);
        const k = Math.pow(1.0015, ev.deltaY);
        const v = this.view;
        const cx = v.xmin + (p.x / this.w) * (v.xmax - v.xmin), cy = v.ymax - (p.y / this.h) * (v.ymax - v.ymin);
        this.view = { xmin: cx - (cx - v.xmin) * k, xmax: cx + (v.xmax - cx) * k, ymin: cy - (cy - v.ymin) * k, ymax: cy + (v.ymax - cy) * k };
        this.draw();
      }, { passive: false });
    }

    share() {
      this.canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], 'calc-plot.png', { type: 'image/png' });
        try {
          if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Calc plot' }); return; }
        } catch (_) { return; }   // user cancelled the share sheet
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'calc-plot.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        this.say('Saved calc-plot.png');
      }, 'image/png');
    }
  }

  root.CalcPlotter = Plotter;
  root.CalcPlotter.isFormula = isFormula;
})(window);
