/* algebra.js — more of Calc's `a` commands:
 *   a t  Taylor series        a f  factor a polynomial (over the rationals)
 *   a F  least-squares fit    a + / a *  sum / product over a range
 *   a N / a X  minimize / maximize
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.CalcEngine;
  const { Calc, CalcError, simplify, derivative, substitute, numeric, toPoly, expand, solveVars, hasVar, mkFrac, toFraction, parse } = E;

  const N = (v) => ({ k: 'num', v });
  const V = (v) => ({ k: 'var', v });
  const C = (f, ...args) => ({ k: 'call', f, args });
  const isFormula = (x) => typeof x === 'object' && x !== null;
  const toNode = (x) => (isFormula(x) ? x : N(x));
  const isNum = (n, v) => n.k === 'num' && (v === undefined || n.v === v);

  // ---------- a t: Taylor series ----------
  function taylor(node, x, a, order, ctx) {
    if (!(order >= 0 && order <= 30)) throw new CalcError('Order must be 0–30');
    const xa = isNum(a, 0) ? V(x) : C('sub', V(x), a);
    const terms = [];
    let f = node, fact = 1;
    for (let k = 0; k <= order; k++) {
      if (k > 0) { f = simplify(derivative(f, x, ctx), ctx); fact *= k; }
      const at = simplify(substitute(f, { [x]: a }), ctx);
      if (at.k === 'num' && !Number.isFinite(at.v)) throw new CalcError(`Not analytic at ${x} = ${E.formulaToString(a, String)}`);
      if (isNum(at, 0)) continue;
      const pw = k === 0 ? null : k === 1 ? xa : C('pow', xa, N(k));
      let term = at;
      if (pw) {
        if (at.k === 'num' && Number.isInteger(at.v)) {   // reduce n / k! so 2/6 shows as 1/3
          let g = fact, r = Math.abs(at.v);
          while (r) [g, r] = [r, g % r];
          const num = at.v / g, den = fact / g;
          const top = num === 1 ? pw : num === -1 ? C('neg', pw) : C('mul', N(num), pw);
          term = den === 1 ? top : C('div', top, N(den));
        } else term = C('div', C('mul', at, pw), N(fact));
      }
      terms.push(term);
    }
    if (!terms.length) return N(0);
    terms.reverse();   // highest power first, like the rest of the app's polynomials
    return simplify(terms.reduce((s, t) => C('add', s, t)), ctx);
  }

  // ---------- a f: factor a polynomial over the rationals ----------
  const bgcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
  function divisors(n) {
    n = n < 0n ? -n : n;
    if (n > 10000000n) return null;   // too big to search
    const out = [];
    for (let d = 1n; d * d <= n; d++) if (n % d === 0n) { out.push(d); if (d * d !== n) out.push(n / d); }
    return out;
  }
  function factorPoly(node, x, ctx) {
    const p = toPoly(expand(node, ctx), x, ctx);
    if (!p || p.length < 2) throw new CalcError(`Not a polynomial in ${x}`);
    // exact rational coefficients
    const rat = p.map((c) => {
      if (c.k === 'num') { const f = Number.isInteger(c.v) ? c : toFraction(c.v, 1e-12); return f; }
      if (c.k === 'frac') return c;
      throw new CalcError('a f factors polynomials with numeric coefficients');
    }).map((c) => (c.k === 'frac' ? [BigInt(c.n), BigInt(c.d)] : [BigInt(c.v), 1n]));
    const L = rat.reduce((l, [, d]) => (l * d) / bgcd(l, d), 1n);
    let a = rat.map(([n, d]) => (n * L) / d);                       // integer coefficients, ascending
    let content = a.reduce((g, v) => bgcd(g, v), 0n);
    if (a[a.length - 1] < 0n) content = -content;
    a = a.map((v) => v / content);
    const constant = mkFrac(Number(content), Number(L));
    let low = 0;
    while (a[low] === 0n) low++;
    a = a.slice(low);
    const found = [];
    const evalAt = (poly, num, den) => {   // Σ a_i num^i den^(n-i)
      const n = poly.length - 1;
      return poly.reduce((s, c, i) => s + c * num ** BigInt(i) * den ** BigInt(n - i), 0n);
    };
    const divide = (poly, num, den) => {   // poly / (den x − num), exact
      const n = poly.length - 1, out = new Array(n);
      let r = poly[n];
      for (let i = n - 1; i >= 0; i--) { out[i] = r / den; r = poly[i] + (r / den) * num; }
      return out;
    };
    let progress = true;
    while (a.length > 2 && progress) {
      progress = false;
      const ps = divisors(a[0]), qs = divisors(a[a.length - 1]);
      if (!ps || !qs) break;
      outer: for (const q of qs) for (const pp of ps) for (const num of [pp, -pp]) {
        if (bgcd(num, q) !== 1n) continue;
        if (evalAt(a, num, q) === 0n) { found.push([num, q]); a = divide(a, num, q); progress = true; break outer; }
      }
    }
    if (a.length === 2) { found.push([-a[0], a[1]]); a = [1n]; }   // last linear factor q x − p  (a1 x + a0)
    // group repeated factors
    const groups = [];
    for (const [num, den] of found) {
      const g = groups.find((h) => h.num === num && h.den === den);
      if (g) g.m++; else groups.push({ num, den, m: 1 });
    }
    const factors = [];
    if (low) factors.push(low === 1 ? V(x) : C('pow', V(x), N(low)));
    for (const { num, den, m } of groups) {
      const lin = simplify(C('sub', C('mul', N(Number(den)), V(x)), N(Number(num))), ctx);
      factors.push(m === 1 ? lin : C('pow', lin, N(m)));
    }
    if (a.length > 1) {   // what's left has no rational roots
      const rest = a.map((c) => N(Number(c)));
      factors.push(E.fromPoly(rest, x, ctx));
    }
    let out = factors.reduce((acc, f) => (acc ? C('mul', acc, f) : f), null) || N(1);
    if (!(constant.k === 'num' && constant.v === 1)) out = C('mul', constant, out);
    return simplify(out, ctx);
  }

  // ---------- a F: linear least squares ----------
  const POLY_MODELS = ['a', 'a + b x', 'a + b x + c x^2', 'a + b x + c x^2 + d x^3', 'a + b x + c x^2 + d x^3 + f x^4'];
  function fitData(data) {
    const isVec = (v) => isFormula(v) && v.k === 'vec';
    if (!isVec(data)) throw new CalcError('a F needs data on the stack: [[x1, x2, …], [y1, y2, …]]');
    const num = (n) => numeric(n, {}, {});
    let xs, ys;
    if (data.items.every(isVec)) {
      const rows = data.items;
      if (rows.length === 2) { xs = rows[0].items.map(num); ys = rows[1].items.map(num); }
      else if (rows.every((r) => r.items.length === 2)) { xs = rows.map((r) => num(r.items[0])); ys = rows.map((r) => num(r.items[1])); }
      else throw new CalcError('Data must be 2 rows (x and y) or n rows of [x, y]');
    } else { ys = data.items.map(num); xs = ys.map((_, i) => i + 1); }
    if (xs.length !== ys.length) throw new CalcError('x and y have different lengths');
    return { xs, ys };
  }
  function solveDense(A, b) {   // Gaussian elimination with partial pivoting (floats)
    const n = A.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-300) throw new CalcError('Fit is singular — too few distinct data points for this model');
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  function fit(modelSrc, data, ctx) {
    const t = modelSrc.trim();
    const model = parse(/^[0-4]$/.test(t) ? POLY_MODELS[Number(t)] : t);
    const xv = 'x';
    if (!hasVar(model, xv)) throw new CalcError('The model must use x as the independent variable');
    const params = solveVars(model).filter((v) => v !== xv);
    if (!params.length) throw new CalcError('The model has no parameters to fit (use a, b, c …)');
    const lctx = { ...ctx, symbolic: false };
    const grads = params.map((p) => simplify(derivative(model, p, lctx), lctx));
    if (grads.some((g) => params.some((p) => hasVar(g, p))))
      throw new CalcError('The model must be linear in its parameters (like a + b x + c sin(x))');
    const zero = Object.fromEntries(params.map((p) => [p, 0]));
    const { xs, ys } = fitData(data);
    if (xs.length < params.length) throw new CalcError(`Need at least ${params.length} data points`);
    const A = xs.map((x) => grads.map((g) => numeric(g, { [xv]: x }, lctx)));
    const b = ys.map((y, i) => y - numeric(model, { ...zero, [xv]: xs[i] }, lctx));
    // normal equations AᵀA c = Aᵀb
    const m = params.length;
    const AtA = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0)));
    const Atb = Array.from({ length: m }, (_, i) => A.reduce((s, r, k) => s + r[i] * b[k], 0));
    const c = solveDense(AtA, Atb);
    const env = Object.fromEntries(params.map((p, i) => [p, c[i]]));
    const pred = xs.map((x) => numeric(model, { ...env, [xv]: x }, lctx));
    const mean = ys.reduce((s, y) => s + y, 0) / ys.length;
    const ssRes = ys.reduce((s, y, i) => s + (y - pred[i]) ** 2, 0), ssTot = ys.reduce((s, y) => s + (y - mean) ** 2, 0);
    const r2 = ssTot ? 1 - ssRes / ssTot : 1;
    return { formula: simplify(substitute(model, env), lctx), params: env, r2 };
  }

  // ---------- a N / a X: minimum / maximum ----------
  function extremum(node, x, args, env, ctx, sign) {
    const f = (v) => sign * numeric(node, { ...env, [x]: v }, ctx);
    let lo, hi;
    if (args.length >= 2) { [lo, hi] = args; if (!(hi > lo)) throw new CalcError('Interval must be low < high'); }
    else {
      // Start from a guess: walk downhill to bracket a minimum.
      const g = args[0] ?? 0;
      let step = 0.1 * (1 + Math.abs(g)), a = g, fa = f(a), b = g + step, fb = f(b);
      if (fb > fa) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; step = -step; }
      let c = b + 1.618 * (b - a), fc = f(c), n = 0;
      while (fc < fb && n++ < 200) { a = b; fa = fb; b = c; fb = fc; c = b + 1.618 * (b - a); fc = f(c); }
      if (n >= 200 || !Number.isFinite(fc)) throw new CalcError(`No ${sign > 0 ? 'minimum' : 'maximum'} found near ${g}`);
      [lo, hi] = a < c ? [a, c] : [c, a];
    }
    // golden-section search
    const R = (Math.sqrt(5) - 1) / 2;
    let a = lo, b = hi, c = b - R * (b - a), d = a + R * (b - a), fc = f(c), fd = f(d);
    for (let i = 0; i < 200 && Math.abs(b - a) > 1e-12 * (1 + Math.abs(c) + Math.abs(d)); i++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - R * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + R * (b - a); fd = f(d); }
    }
    let xm = (a + b) / 2;
    // polish with Newton on f′ when the derivative exists
    try {
      const d1 = simplify(derivative(node, x, ctx), { ...ctx, symbolic: false });
      const d2 = simplify(derivative(d1, x, ctx), { ...ctx, symbolic: false });
      for (let i = 0; i < 20; i++) {
        const g1 = numeric(d1, { ...env, [x]: xm }, ctx), g2 = numeric(d2, { ...env, [x]: xm }, ctx);
        if (!Number.isFinite(g1) || !Number.isFinite(g2) || g2 === 0) break;
        const nx = xm - g1 / g2;
        if (!Number.isFinite(nx) || nx < lo || nx > hi) break;   // stay inside the original bracket
        if (Math.abs(nx - xm) < 1e-15 * (1 + Math.abs(xm))) { xm = nx; break; }
        xm = nx;
      }
    } catch (_) { /* not differentiable: keep the golden-section answer */ }
    return { x: xm, y: sign * f(xm) };
  }

  // ---------- a S on a vector of equations: systems ----------
  const VEC = (items) => ({ k: 'vec', items });
  const asZero = (e) => (e.k === 'call' && e.f === 'eq' ? C('sub', e.args[0], e.args[1]) : e);
  // Cramer's rule for small linear systems with symbolic coefficients: each unknown comes out as
  // one tidy fraction (b Q / (a + b)) instead of the nested mess Gaussian elimination leaves behind.
  function detNode(M, ctx) {
    const n = M.length;
    if (n === 1) return M[0][0];
    if (n === 2) return C('sub', C('mul', M[0][0], M[1][1]), C('mul', M[0][1], M[1][0]));
    let acc = null;
    for (let j = 0; j < n; j++) {
      if (isNum(M[0][j], 0)) continue;
      const minor = M.slice(1).map((r) => r.filter((_, k) => k !== j));
      const t = C('mul', M[0][j], detNode(minor, ctx));
      acc = acc === null ? (j % 2 ? C('neg', t) : t) : C(j % 2 ? 'sub' : 'add', acc, t);
    }
    return acc === null ? N(0) : acc;
  }
  // signed terms of an expanded sum, each as [numeric coefficient, rest or null]
  function termsOf(n, s = 1, out = []) {
    if (n.k === 'call' && n.f === 'add') { termsOf(n.args[0], s, out); termsOf(n.args[1], s, out); return out; }
    if (n.k === 'call' && n.f === 'sub') { termsOf(n.args[0], s, out); termsOf(n.args[1], -s, out); return out; }
    if (n.k === 'call' && n.f === 'neg') return termsOf(n.args[0], -s, out);
    const fs = [];
    const flat = (m) => { if (m.k === 'call' && m.f === 'mul') { flat(m.args[0]); flat(m.args[1]); } else fs.push(m); };
    flat(n);
    let c = s; const rest = [];
    for (const f of fs) { if (f.k === 'num') c *= f.v; else if (f.k === 'call' && f.f === 'neg') { c = -c; rest.push(f.args[0]); } else rest.push(f); }
    // a b Q, not Q b a: lowercase letters first, then capitals, then Greek
    const key = (m) => { const s = E.formulaToString(m, String); return (/^[a-z]/.test(s) ? '0' : /^[A-Z]/.test(s) ? '1' : '2') + s; };
    rest.sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
    out.push([c, rest.length ? rest.reduce((x, y) => C('mul', x, y)) : null]);
    return out;
  }
  const gcd = (x, y) => { x = Math.abs(x); y = Math.abs(y); while (y > 1e-9) [x, y] = [y, x % y]; return x; };
  function rebuild(ts) {
    let acc = null;
    for (const [c, r] of ts) {
      if (c === 0) continue;
      const mag = Math.abs(c);
      const t = r === null ? N(mag) : mag === 1 ? r : C('mul', N(mag), r);
      acc = acc === null ? (c < 0 ? C('neg', t) : t) : C(c < 0 ? 'sub' : 'add', acc, t);
    }
    return acc === null ? N(0) : acc;
  }
  function tidyRatio(num, den, ctx) {
    const tn = termsOf(expand(simplify(num, ctx), ctx)), td = termsOf(expand(simplify(den, ctx), ctx));
    const all = [...tn, ...td].map(([c]) => c).filter((c) => c !== 0);
    if (!all.length || td.every(([c]) => c === 0)) return null;
    if (!all.every((c) => Number.isInteger(c))) return null;
    let g = all.reduce(gcd);
    const lead = td.find(([c]) => c !== 0)[0];
    if (lead < 0) g = -g;   // keep the denominator's first term positive
    const scale = (ts) => ts.map(([c, r]) => [c / g, r]);
    const n2 = rebuild(scale(tn)), d2 = rebuild(scale(td));
    return isNum(d2, 1) ? n2 : C('div', n2, d2);
  }
  function cramer(A, b, ctx) {
    const D = detNode(A, ctx);
    if (isNum(simplify(expand(simplify(D, ctx), ctx), ctx), 0)) return null;
    const out = [];
    for (let i = 0; i < A.length; i++) {
      const Ai = A.map((row, r) => row.map((x, c) => (c === i ? b[r] : x)));
      const t = tidyRatio(detNode(Ai, ctx), D, ctx);
      if (!t) return null;
      out.push(t);
    }
    return out;
  }
  function solveSystem(eqs, vars, ctx, all) {
    const fs = eqs.items.map((e) => simplify(asZero(e), ctx));
    const grads = fs.map((f) => vars.map((v) => simplify(derivative(f, v, ctx), ctx)));
    const linear = grads.every((row) => row.every((g) => !vars.some((v) => hasVar(g, v))));
    if (linear && fs.length === vars.length) {
      // A x = b, solved exactly (works with symbolic coefficients too)
      const zero = Object.fromEntries(vars.map((v) => [v, 0]));
      const A = VEC(grads.map((r) => VEC(r)));
      const b = VEC(fs.map((f) => simplify(C('neg', substitute(f, zero)), ctx)));
      const symbolicCoef = [...grads.flat(), ...b.items].some((g) => g.k !== 'num');
      if (symbolicCoef && vars.length <= 4) {
        let xs = null;
        try { xs = cramer(grads, b.items, ctx); } catch (e) { if (!(e instanceof CalcError)) throw e; }
        if (xs) return [VEC(vars.map((v, i) => C('eq', V(v), xs[i])))];
      }
      let xs;
      try { xs = simplify(C('div', b, A), ctx); } catch (e) {
        if (/Singular/.test(e.message)) throw new CalcError('No unique solution — the equations are dependent or inconsistent');
        throw e;
      }
      return [VEC(vars.map((v, i) => C('eq', V(v), xs.items[i])))];
    }
    const sets = eliminate(fs, vars, ctx, 0);
    if (!sets.length) throw new CalcError('No solution');
    return (all ? sets : sets.slice(0, 1)).map((sol) => VEC(vars.map((v) => C('eq', V(v), sol[v] || V(v)))));
  }
  // Solve one equation for one variable, substitute into the rest, repeat; linear pairs first.
  function eliminate(fs, vars, ctx, depth) {
    if (depth > 8) throw new CalcError('System too complicated');
    const live = [];
    for (const f of fs) {
      const g = simplify(f, ctx);
      if (!vars.some((v) => hasVar(g, v))) {
        if (g.k === 'num' && Math.abs(g.v) > 1e-9 * 1) return [];   // contradiction: this branch has no solution
        continue;                                                    // identity
      }
      live.push(g);
    }
    if (!vars.length || !live.length) return [{}];
    const pairs = [];
    live.forEach((f) => vars.forEach((v) => {
      if (!hasVar(f, v)) return;
      const lin = !hasVar(simplify(derivative(f, v, ctx), ctx), v);
      pairs.push({ f, v, score: (lin ? 0 : 10) + JSON.stringify(f).length / 1e4 });
    }));
    pairs.sort((p, q) => p.score - q.score);
    for (const { f, v } of pairs) {
      let sols;
      try { sols = E.solve(f, v, ctx); } catch (e) { if (e instanceof CalcError) continue; throw e; }
      const rest = live.filter((g) => g !== f), others = vars.filter((w) => w !== v);
      const out = [];
      let ok = true;
      for (const sol of sols) {
        let parts;
        try { parts = eliminate(rest.map((g) => simplify(substitute(g, { [v]: sol }), ctx)), others, ctx, depth + 1); }
        catch (e) { if (e instanceof CalcError) { ok = false; break; } throw e; }
        for (const part of parts) out.push({ ...part, [v]: simplify(substitute(sol, part), ctx) });
      }
      if (!ok) continue;
      const seen = new Set();
      return out.filter((o) => { const k = JSON.stringify(o); if (seen.has(k)) return false; seen.add(k); return true; });
    }
    throw new CalcError("Can't solve this system symbolically — try a R on one equation at a time");
  }

  // ---------- Calc methods ----------
  const P = Calc.prototype;
  P.taylorTop = function (x, a, order) {
    Calc.checkName(x);
    this.mapTop((t) => taylor(t, x, toNode(a), order, this.ctx));
  };
  P.factorTop = function (x) {
    Calc.checkName(x);
    this.mapTop((t) => factorPoly(t, x, this.ctx));
  };
  P.fitTop = function (model) {
    let info;
    this.mapTop((t) => { info = fit(model, t, this.ctx); return info.formula; });
    return info;
  };
  P.sumTop = function (x, lo, hi, product) {
    Calc.checkName(x);
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) throw new CalcError('Limits must be integers');
    if (hi - lo > 100000) throw new CalcError('Range too long (max 100000 terms)');
    this.mapTop((t) => {
      let acc = N(product ? 1 : 0);
      for (let k = lo; k <= hi; k++) acc = simplify(C(product ? 'mul' : 'add', acc, substitute(t, { [x]: k })), this.ctx);
      return acc;
    });
  };
  P.extremumTop = function (x, args, max) {
    Calc.checkName(x);
    const env = { ...this.vars };
    delete env[x];
    let r;
    this.mapTop((t) => {
      r = extremum(t, x, args, env, this.ctx, max ? -1 : 1);
      return { k: 'vec', items: [N(r.x), N(r.y)] };
    });
    return r;
  };

  // a S with a vector of equations on the stack solves the system; vars like "x, y" or "[x, y]"
  const solveOne = P.solveTop;
  P.solveTop = function (x, all = false) {
    const t = this.top();
    if (!(isFormula(t) && t.k === 'vec')) return solveOne.call(this, x, all);
    const vars = String(x).replace(/[[\]]/g, '').split(',').map((v) => v.trim()).filter(Boolean);
    vars.forEach((v) => Calc.checkName(v));
    return this.transact(() => {
      this.commitEntry();
      const sets = solveSystem(this.top(), vars, this.ctx, all);
      this.stack.pop();
      this.stack.push(...sets);
      return sets.length;
    });
  };

  const api = { taylor, factorPoly, fit, extremum, solveSystem, POLY_MODELS };
  E.Algebra = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcAlgebra = api;
})(typeof window !== 'undefined' ? window : globalThis);
