/* plot3d.js — Calc's `g F` (3-D graph): a surface z = f(x, y), drawn on a canvas over the stack.
 * Drag to rotate, pinch (or wheel) to zoom, ⟲ resets the view.
 */
(function (root) {
  'use strict';
  const { numeric } = root.CalcEngine;
  const N = 60;   // grid cells per side (fine enough for a sharp front)
  const GRAY_KEY = 'calc-plot-gray';
  let gray = true;   // default: the grayscale, lit look; ◐ switches to colour
  try { gray = localStorage.getItem(GRAY_KEY) !== 'color'; } catch (_) { /* ignore */ }
  const fmt = (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(4))) : '—');

  // Height colours: deep blue → teal → green → amber (readable on dark and on aluminum).
  const RAMP = [[40, 70, 150], [40, 140, 170], [90, 180, 120], [225, 190, 80], [235, 120, 70]];
  function ramp(t) {
    t = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
    const i = Math.min(RAMP.length - 2, Math.floor(t)), f = t - i, a = RAMP[i], b = RAMP[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }

  class Plotter3D {
    constructor(host, { onClose, say }) {
      this.onClose = onClose;
      this.say = say;
      this.el = document.createElement('div');
      this.el.id = 'plot3d';
      this.el.className = 'plot3d';
      this.el.hidden = true;
      this.el.innerHTML = '<div class="plot-head"><span class="plot-title"></span>' +
        '<button type="button" class="plot-btn" data-act="gray" title="Grayscale / colour">◐</button>' +
        '<button type="button" class="plot-btn" data-act="reset" title="Reset view">⟲</button>' +
        '<button type="button" class="plot-btn" data-act="close" title="Close">✕</button></div><canvas></canvas>';
      host.appendChild(this.el);
      this.canvas = this.el.querySelector('canvas');
      this.titleEl = this.el.querySelector('.plot-title');
      this.g = this.canvas.getContext('2d');
      this.home = { yaw: -0.75, pitch: 0.55, zoom: 1 };
      this.view = { ...this.home };
      this.el.querySelector('.plot-head').addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'close') this.onClose();
        if (b.dataset.act === 'reset') { this.view = { ...this.home }; this.draw(); }
        if (b.dataset.act === 'gray') {
          gray = !gray;
          try { localStorage.setItem(GRAY_KEY, gray ? 'gray' : 'color'); } catch (_) { /* ignore */ }
          this.say && this.say(gray ? 'Grayscale' : 'Colour'); this.draw();
        }
        b.blur();
      });
      this.bindGestures();
      new ResizeObserver(() => { if (!this.el.hidden) this.draw(); }).observe(this.el);
    }

    get open() { return !this.el.hidden; }

    // spec = { node, label, xv, xmin, xmax, yv, ymin, ymax, env, calcCtx }
    show(spec) {
      const { node, xv, yv, xmin, xmax, ymin, ymax, env, calcCtx } = spec;
      const f = (x, y) => {
        try { const z = numeric(node, { ...env, [xv]: x, [yv]: y }, calcCtx); return typeof z === 'number' ? z : NaN; } catch (_) { return NaN; }
      };
      // sample the surface once
      const Z = [];
      let zmin = Infinity, zmax = -Infinity;
      for (let i = 0; i <= N; i++) {
        Z.push([]);
        for (let j = 0; j <= N; j++) {
          const z = f(xmin + ((xmax - xmin) * i) / N, ymin + ((ymax - ymin) * j) / N);
          Z[i].push(z);
          if (Number.isFinite(z)) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
        }
      }
      if (!Number.isFinite(zmin)) throw new Error(`Nothing to draw: the formula has no values over that range`);
      if (zmax - zmin < 1e-12) { zmin -= 1; zmax += 1; }
      Object.assign(this, { Z, zmin, zmax, xv, yv, xmin, xmax, ymin, ymax });
      this.titleEl.textContent = `${spec.label}   (3-D: drag to rotate)`;
      this.view = { ...this.home };
      this.el.hidden = false;
      this.draw();
    }
    hide() { this.el.hidden = true; }

    // model coords in [-1, 1]³ → screen
    project(px, py, pz) {
      const { yaw, pitch, zoom } = this.view;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const x1 = px * cy - py * sy, y1 = px * sy + py * cy;           // turn about the vertical axis
      const y2 = y1 * cp - pz * sp, z2 = y1 * sp + pz * cp;           // tip toward the viewer
      const persp = 1 / (1 + y2 * 0.18);
      const s = Math.min(this.w, this.h) * 0.33 * zoom * persp;
      return { x: this.w / 2 + x1 * s, y: this.h * 0.54 - z2 * s, depth: y2 };
    }

    draw() {
      if (!this.Z) return;
      const dpr = window.devicePixelRatio || 1;
      const w = this.el.clientWidth, h = this.el.clientHeight - 34;
      if (w <= 0 || h <= 0) return;
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.w = w; this.h = h;
      const g = this.g, { Z, zmin, zmax } = this;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const light = document.documentElement.classList.contains('skeuo') && document.documentElement.dataset.palette !== 'true-winter';
      g.fillStyle = light ? '#eef0f2' : '#21242b';
      g.fillRect(0, 0, w, h);
      const ink = light ? '#3a3f47' : '#bbc2cf', dim = light ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.14)';
      const m = (i) => (i / N) * 2 - 1, mz = (z) => ((z - zmin) / (zmax - zmin)) * 1.4 - 0.7;

      // floor box
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => this.project(a, b, -0.7));
      g.strokeStyle = dim; g.lineWidth = 1;
      g.beginPath(); corners.forEach((c, k) => (k ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath(); g.stroke();
      for (let k = 1; k < 4; k++) {   // floor grid
        const t = (k / 4) * 2 - 1;
        let a = this.project(t, -1, -0.7), b = this.project(t, 1, -0.7);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        a = this.project(-1, t, -0.7); b = this.project(1, t, -0.7);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }

      // surface quads, back to front
      const quads = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const zs = [Z[i][j], Z[i + 1][j], Z[i + 1][j + 1], Z[i][j + 1]];
        if (!zs.every(Number.isFinite)) continue;
        const p = [this.project(m(i), m(j), mz(zs[0])), this.project(m(i + 1), m(j), mz(zs[1])),
          this.project(m(i + 1), m(j + 1), mz(zs[2])), this.project(m(i), m(j + 1), mz(zs[3]))];
        quads.push({ m: [[m(i), m(j), mz(zs[0])], [m(i + 1), m(j), mz(zs[1])], [m(i + 1), m(j + 1), mz(zs[2])], [m(i), m(j + 1), mz(zs[3])]], p, depth: (p[0].depth + p[1].depth + p[2].depth + p[3].depth) / 4, t: ((zs[0] + zs[1] + zs[2] + zs[3]) / 4 - zmin) / (zmax - zmin),
          shade: Math.max(0.55, Math.min(1.15, 1 + (zs[0] - zs[2]) / (zmax - zmin) * 2.2)) });
      }
      quads.sort((a, b) => b.depth - a.depth);
      g.lineWidth = gray ? 0.35 : 0.6;
      // Grayscale: real lighting. Each facet's normal, turned with the view, against a soft key light.
      const { yaw, pitch } = this.view;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const Lx = -0.45, Ly = -0.55, Lz = 0.70, Ll = Math.hypot(Lx, Ly, Lz);   // (screen-right, depth, up), from upper left, in front
      const lit = (q) => {
        const [a, b, c, d] = q.m;
        const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const x1 = nx * cy - ny * sy, y1 = nx * sy + ny * cy;
        let X = x1, Y = y1 * cp - nz * sp, Z2 = y1 * sp + nz * cp;
        const l = Math.hypot(X, Y, Z2) || 1; X /= l; Y /= l; Z2 /= l;
        if (Y > 0) { X = -X; Y = -Y; Z2 = -Z2; }   // light both sides; face the viewer
        const diff = Math.max(0, (X * Lx + Y * Ly + Z2 * Lz) / Ll);
        const hx = Lx / Ll, hy = Ly / Ll - 1, hz = Lz / Ll, hl = Math.hypot(hx, hy, hz);   // half-vector to the eye
        const spec = Math.pow(Math.max(0, (X * hx + Y * hy + Z2 * hz) / hl), 28);
        return Math.min(1, 0.16 + 0.74 * diff + 0.35 * spec);
      };
      for (const q of quads) {
        if (gray) {
          const v = light ? 30 + 205 * lit(q) : 26 + 214 * lit(q);
          g.fillStyle = `rgb(${v | 0},${v | 0},${(v + 3) | 0})`;
          g.strokeStyle = light ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.28)';
          g.beginPath(); g.moveTo(q.p[0].x, q.p[0].y);
          for (let k = 1; k < 4; k++) g.lineTo(q.p[k].x, q.p[k].y);
          g.closePath(); g.fill(); g.stroke();
          continue;
        }
        const [r, gg, b] = ramp(q.t).map((c) => Math.min(255, c * q.shade));
        g.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
        g.strokeStyle = `rgba(${(r * 0.6) | 0},${(gg * 0.6) | 0},${(b * 0.6) | 0},0.9)`;
        g.beginPath(); g.moveTo(q.p[0].x, q.p[0].y);
        for (let k = 1; k < 4; k++) g.lineTo(q.p[k].x, q.p[k].y);
        g.closePath(); g.fill(); g.stroke();
      }

      // axis labels along the floor edges, and the z range
      g.fillStyle = ink; g.font = '12px ui-monospace, Menlo, monospace'; g.textAlign = 'center';
      const lab = (a, b, text) => { const p = this.project(a, b, -0.7); g.fillText(text, p.x, p.y + 16); };
      lab(0, -1.25, `${this.xv}  ${fmt(this.xmin)} → ${fmt(this.xmax)}`);
      lab(1.3, 0, `${this.yv}  ${fmt(this.ymin)} → ${fmt(this.ymax)}`);
      g.textAlign = 'left';
      g.fillText(`z  ${fmt(this.zmin)} … ${fmt(this.zmax)}`, 10, 18);
      // colour key
      if (!gray) for (let k = 0; k < 60; k++) { const [r, gg, b] = ramp(k / 59); g.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`; g.fillRect(10 + k * 2, 26, 2, 6); }
    }

    bindGestures() {
      const cv = this.canvas, pts = new Map();
      let last = null, pinch = null;
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', (ev) => { cv.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); last = { x: ev.clientX, y: ev.clientY }; });
      cv.addEventListener('pointermove', (ev) => {
        if (!pts.has(ev.pointerId)) return;
        pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (pts.size === 2) {
          const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch) this.view.zoom = Math.max(0.4, Math.min(3, this.view.zoom * d / pinch));
          pinch = d; this.draw(); return;
        }
        if (!last) return;
        this.view.yaw += (ev.clientX - last.x) * 0.01;
        this.view.pitch = Math.max(-0.2, Math.min(1.45, this.view.pitch + (ev.clientY - last.y) * 0.01));
        last = { x: ev.clientX, y: ev.clientY };
        this.draw();
      });
      const end = (ev) => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) last = null; };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
      cv.addEventListener('wheel', (ev) => { ev.preventDefault(); this.view.zoom = Math.max(0.4, Math.min(3, this.view.zoom * Math.pow(0.999, ev.deltaY))); this.draw(); }, { passive: false });
    }
  }

  root.CalcPlotter3D = Plotter3D;
})(window);
