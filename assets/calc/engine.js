/* engine.js — math and stack engine for an Emacs-Calc-style calculator.
 * Pure logic, no DOM. Works in the browser (window.CalcEngine) and in Node (module.exports).
 * Stack convention: stack[stack.length-1] is level 1 (the top), like Calc's "1:" line.
 * A stack value is either a plain number or a formula (an expression tree, see "Formulas").
 */
(function (root) {
  'use strict';

  class CalcError extends Error {}

  // =====================================================================
  // Numeric helpers
  // =====================================================================
  const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

  function gamma(z) {
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    let x = LANCZOS[0];
    for (let i = 1; i < 9; i++) x += LANCZOS[i] / (z + i);
    const t = z + 7.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }

  function factorial(n) {
    if (Number.isInteger(n) && n >= 0) {
      if (n > 170) return Infinity;
      let r = 1;
      for (let i = 2; i <= n; i++) r *= i;
      return r;
    }
    return gamma(n + 1);
  }

  function choose(n, k) {
    if (!Number.isInteger(n) || !Number.isInteger(k)) throw new CalcError('choose: integers only');
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return Math.round(r);
  }

  function gcd(a, b) {
    if (!Number.isInteger(a) || !Number.isInteger(b)) throw new CalcError('gcd: integers only');
    a = Math.abs(a); b = Math.abs(b);
    while (b) [a, b] = [b, a % b];
    return a;
  }
  const lcm = (a, b) => (a === 0 || b === 0 ? 0 : Math.abs(a * b) / gcd(a, b));

  // erf: Taylor series near 0, continued fraction for erfc in the tails (~1e-14 relative).
  function erf(x) {
    const ax = Math.abs(x);
    if (ax < 3) {
      let term = x, sum = x;
      for (let n = 1; n < 200; n++) {
        term *= (-x * x) / n;
        const add = term / (2 * n + 1);
        sum += add;
        if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
      }
      return (2 / Math.sqrt(Math.PI)) * sum;
    }
    let k = ax;
    for (let n = 60; n >= 1; n--) k = ax + (n / 2) / k;
    const erfc = Math.exp(-ax * ax) / (Math.sqrt(Math.PI) * k);
    return Math.sign(x) * (1 - erfc);
  }

  function nthRoot(x, n) {
    if (x < 0 && Number.isInteger(n) && n % 2 === 1) return -Math.pow(-x, 1 / n);
    return Math.pow(x, 1 / n);
  }

  function isPrime(n) {
    if (!Number.isInteger(n) || n < 2) return false;
    if (n % 2 === 0) return n === 2;
    for (let i = 3; i * i <= n; i += 2) if (n % i === 0) return false;
    return true;
  }
  function primeFactors(n) {
    if (!Number.isInteger(n) || n < 2) throw new CalcError('Factors: integer ≥ 2 required');
    const out = [];
    for (let p = 2; p * p <= n; p += p === 2 ? 1 : 2) while (n % p === 0) { out.push(p); n /= p; }
    if (n > 1) out.push(n);
    return out;
  }

  // Calc-style mod: result takes the sign of the divisor.
  const mod = (a, b) => a - b * Math.floor(a / b);

  const toRad = (x, ctx) => (ctx.angle === 'deg' ? (x * Math.PI) / 180 : x);
  const fromRad = (x, ctx) => (ctx.angle === 'deg' ? (x * 180) / Math.PI : x);
  const snap = (x) => (Math.abs(x) < 1e-14 ? 0 : x);   // sin(180°) → 0, not 1.2e-16

  // =====================================================================
  // Function table (keypad, keyboard and formulas all use it)
  // f receives (args..., ctx); for binary ops args are (level 2, level 1).
  // =====================================================================
  const FUNCS = {
    add:   { n: 2, f: (a, b) => a + b },
    sub:   { n: 2, f: (a, b) => a - b },
    mul:   { n: 2, f: (a, b) => a * b },
    div:   { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return a / b; } },
    idiv:  { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return Math.floor(a / b); } },
    pow:   { n: 2, f: (a, b) => Math.pow(a, b) },
    root:  { n: 2, f: (a, b) => nthRoot(a, b) },
    mod:   { n: 2, f: (a, b) => mod(a, b) },
    neg:   { n: 1, f: (x) => -x },
    inv:   { n: 1, f: (x) => { if (x === 0) throw new CalcError('Division by zero'); return 1 / x; } },
    sqrt:  { n: 1, f: (x) => Math.sqrt(x) },
    sq:    { n: 1, f: (x) => x * x },
    abs:   { n: 1, f: (x) => Math.abs(x) },
    floor: { n: 1, f: (x) => Math.floor(x) },
    ceil:  { n: 1, f: (x) => Math.ceil(x) },
    round: { n: 1, f: (x) => Math.round(x) },
    trunc: { n: 1, f: (x) => Math.trunc(x) },
    fact:  { n: 1, f: (x) => factorial(x) },
    gamma: { n: 1, f: (x) => gamma(x) },
    erf:   { n: 1, f: (x) => erf(x) },
    ln:    { n: 1, f: (x) => Math.log(x) },
    exp:   { n: 1, f: (x) => Math.exp(x) },
    log10: { n: 1, f: (x) => Math.log10(x) },
    exp10: { n: 1, f: (x) => Math.pow(10, x) },
    log:   { n: 2, f: (x, b) => Math.log(x) / Math.log(b) },        // log(x, base)
    sin:   { n: 1, f: (x, c) => snap(Math.sin(toRad(x, c))) },
    cos:   { n: 1, f: (x, c) => snap(Math.cos(toRad(x, c))) },
    tan:   { n: 1, f: (x, c) => snap(Math.tan(toRad(x, c))) },
    asin:  { n: 1, f: (x, c) => fromRad(Math.asin(x), c) },
    acos:  { n: 1, f: (x, c) => fromRad(Math.acos(x), c) },
    atan:  { n: 1, f: (x, c) => fromRad(Math.atan(x), c) },
    atan2: { n: 2, f: (y, x, c) => fromRad(Math.atan2(y, x), c) },
    sinh:  { n: 1, f: Math.sinh },
    cosh:  { n: 1, f: Math.cosh },
    tanh:  { n: 1, f: Math.tanh },
    asinh: { n: 1, f: Math.asinh },
    acosh: { n: 1, f: Math.acosh },
    atanh: { n: 1, f: Math.atanh },
    hypot: { n: 2, f: (a, b) => Math.hypot(a, b) },
    min:   { n: 2, f: (a, b) => Math.min(a, b) },
    max:   { n: 2, f: (a, b) => Math.max(a, b) },
    choose:{ n: 2, f: (n, k) => choose(n, k) },
    gcd:   { n: 2, f: (a, b) => gcd(a, b) },
    lcm:   { n: 2, f: (a, b) => lcm(a, b) },
    deg:   { n: 1, f: (x) => (x * 180) / Math.PI },   // radians → degrees
    rad:   { n: 1, f: (x) => (x * Math.PI) / 180 },   // degrees → radians
  };
  // Operations whose result is exact for exact inputs, so symbolic mode still folds them.
  const EXACT_OPS = new Set(['add', 'sub', 'mul', 'div', 'idiv', 'neg', 'inv', 'sq', 'mod', 'abs', 'floor',
    'ceil', 'round', 'trunc', 'fact', 'choose', 'min', 'max', 'gcd', 'lcm']);

  const CONSTANTS = { pi: Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2 };

  // Calc's Inverse (I) and Hyperbolic (H) flags remap a command.
  const VARIANTS = {
    sin:   { I: 'asin',  H: 'sinh',  IH: 'asinh' },
    cos:   { I: 'acos',  H: 'cosh',  IH: 'acosh' },
    tan:   { I: 'atan',  H: 'tanh',  IH: 'atanh' },
    ln:    { I: 'exp',   H: 'log10', IH: 'exp10' },
    exp:   { I: 'ln',    H: 'exp10', IH: 'log10' },
    sqrt:  { I: 'sq' },
    pow:   { I: 'root' },
    floor: { I: 'ceil' },
    round: { I: 'trunc' },
  };

  // =====================================================================
  // Formulas: { k:'num', v } | { k:'var', v } | { k:'call', f, args }
  // 'eq' (a = b) only exists in formulas.
  // =====================================================================
  const N = (v) => ({ k: 'num', v });
  const V = (v) => ({ k: 'var', v });
  const C = (f, ...args) => ({ k: 'call', f, args });
  const isNum = (n, v) => n.k === 'num' && (v === undefined || n.v === v);
  const isCall = (n, f) => n.k === 'call' && n.f === f;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isFormula = (x) => typeof x === 'object' && x !== null;
  const toNode = (x) => (isFormula(x) ? x : N(x));
  const fromNode = (n) => (n.k === 'num' ? n.v : n);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  function hasVar(n, x) {
    if (n.k === 'var') return x === undefined || n.v === x;
    if (n.k === 'call') return n.args.some((a) => hasVar(a, x));
    return false;
  }
  function freeVars(n, out = new Set()) {
    if (n.k === 'var') out.add(n.v);
    if (n.k === 'call') n.args.forEach((a) => freeVars(a, out));
    return out;
  }
  // Variables a user would solve for: x first, then alphabetical; constants excluded.
  function solveVars(n) {
    return [...freeVars(n)].filter((v) => !has(CONSTANTS, v))
      .sort((a, b) => (a === 'x' ? -1 : b === 'x' ? 1 : a.localeCompare(b)));
  }
  function substitute(n, env) {
    if (n.k === 'var' && has(env, n.v)) return toNode(env[n.v]);
    if (n.k === 'call') return { ...n, args: n.args.map((a) => substitute(a, env)) };
    return n;
  }
  // Replace every occurrence of the sub-formula `old` (Calc's a b).
  function replaceExpr(n, old, rep) {
    if (same(n, old)) return rep;
    if (n.k === 'call') return { ...n, args: n.args.map((a) => replaceExpr(a, old, rep)) };
    return n;
  }

  // Fast numeric evaluation (used by root finding and numeric integration).
  function numeric(n, env, ctx) {
    if (n.k === 'num') return n.v;
    if (n.k === 'var') {
      if (has(env, n.v)) { const v = env[n.v]; return isFormula(v) ? numeric(v, env, ctx) : v; }
      if (has(CONSTANTS, n.v)) return CONSTANTS[n.v];
      throw new CalcError(`No value for ${n.v}`);
    }
    if (n.f === 'eq') return numeric(n.args[0], env, ctx) - numeric(n.args[1], env, ctx);
    return FUNCS[n.f].f(...n.args.map((a) => numeric(a, env, ctx)), ctx);
  }

  // ---------- simplifier ----------
  function coef(n) {   // 3 x → [3, x],  -x → [-1, x],  x → [1, x],  5 → [5, null]
    if (n.k === 'num') return [n.v, null];
    if (isCall(n, 'mul') && isNum(n.args[0])) return [n.args[0].v, n.args[1]];
    if (isCall(n, 'neg')) { const [c, r] = coef(n.args[0]); return [-c, r]; }
    return [1, n];
  }
  const powParts = (n) => (isCall(n, 'pow') ? [n.args[0], n.args[1]] : [n, N(1)]);

  function simplify(n, ctx) {
    if (n.k !== 'call') return n;
    return simp1({ ...n, args: n.args.map((a) => simplify(a, ctx)) }, ctx);
  }

  function simp1(n, ctx) {
    const S = (m) => simp1(m, ctx);
    const [a, b] = n.args;
    if (n.f === 'eq') return n;

    if (n.args.every((x) => x.k === 'num') && FUNCS[n.f]) {
      const r = FUNCS[n.f].f(...n.args.map((x) => x.v), ctx);
      if (Number.isNaN(r)) throw new CalcError(`${n.f}: result is not a real number`);
      // Symbolic mode (m s) keeps inexact results like sqrt(2) or sin(1) as formulas.
      if (!ctx.symbolic || EXACT_OPS.has(n.f) || Number.isInteger(r)) return N(r);
      return n;
    }

    switch (n.f) {
      case 'neg':
        if (isCall(a, 'neg')) return a.args[0];
        if (isCall(a, 'mul') && isNum(a.args[0])) return S(C('mul', N(-a.args[0].v), a.args[1]));
        if (isCall(a, 'sub')) return S(C('sub', a.args[1], a.args[0]));
        return n;

      case 'add': {
        if (isNum(a, 0)) return b;
        if (isNum(b, 0)) return a;
        if (isCall(b, 'neg')) return S(C('sub', a, b.args[0]));
        if (isNum(b) && b.v < 0) return C('sub', a, N(-b.v));
        if (isNum(a)) return S(C('add', b, a));
        const [c1, r1] = coef(a), [c2, r2] = coef(b);
        if (r1 && r2 && same(r1, r2)) return S(C('mul', N(c1 + c2), r1));
        if (r2 && c2 < 0) return S(C('sub', a, S(C('mul', N(-c2), r2))));
        if (isCall(a, 'add') && isNum(a.args[1]) && isNum(b)) return S(C('add', a.args[0], N(a.args[1].v + b.v)));
        if (isCall(a, 'sub') && isNum(a.args[1]) && isNum(b)) return S(C('add', a.args[0], N(b.v - a.args[1].v)));
        return n;
      }

      case 'sub': {
        if (isNum(b, 0)) return a;
        if (isNum(a, 0)) return S(C('neg', b));
        if (same(a, b)) return N(0);
        if (isCall(b, 'neg')) return S(C('add', a, b.args[0]));
        if (isNum(b) && b.v < 0) return S(C('add', a, N(-b.v)));
        const [c1, r1] = coef(a), [c2, r2] = coef(b);
        if (r1 && r2 && same(r1, r2)) return S(C('mul', N(c1 - c2), r1));
        if (r2 && c2 < 0) return S(C('add', a, S(C('mul', N(-c2), r2))));
        if (isCall(a, 'add') && isNum(a.args[1]) && isNum(b)) return S(C('add', a.args[0], N(a.args[1].v - b.v)));
        if (isCall(a, 'sub') && isNum(a.args[1]) && isNum(b)) return S(C('sub', a.args[0], N(a.args[1].v + b.v)));
        return n;
      }

      case 'mul': {
        if (isNum(a, 0) || isNum(b, 0)) return N(0);
        if (isNum(a, 1)) return b;
        if (isNum(b, 1)) return a;
        if (isNum(a, -1)) return S(C('neg', b));
        if (isNum(b) && !isNum(a)) return S(C('mul', b, a));
        if (isCall(a, 'neg')) return S(C('neg', S(C('mul', a.args[0], b))));
        if (isCall(b, 'neg')) return S(C('neg', S(C('mul', a, b.args[0]))));
        if (isNum(a) && isCall(b, 'mul') && isNum(b.args[0])) return S(C('mul', N(a.v * b.args[0].v), b.args[1]));
        if (!isNum(a) && isCall(b, 'mul') && isNum(b.args[0])) return S(C('mul', b.args[0], S(C('mul', a, b.args[1]))));
        if (isCall(a, 'mul') && isNum(a.args[0])) return S(C('mul', a.args[0], S(C('mul', a.args[1], b))));
        if (isCall(b, 'div') && isNum(b.args[0], 1)) return S(C('div', a, b.args[1]));
        if (isNum(a) && isCall(b, 'div') && isNum(b.args[0])) return S(C('div', N(a.v * b.args[0].v), b.args[1]));
        if (isNum(a) && isCall(b, 'div') && isNum(b.args[1])) {                 // 3 (x^3 / 3) → x^3
          const q = a.v / b.args[1].v;
          return Number.isInteger(q) ? S(C('mul', N(q), b.args[0])) : S(C('div', S(C('mul', a, b.args[0])), b.args[1]));
        }
        const [b1, e1] = powParts(a), [b2, e2] = powParts(b);
        if (same(b1, b2)) return S(C('pow', b1, S(C('add', e1, e2))));
        return n;
      }

      case 'div': {
        if (isNum(b, 1)) return a;
        if (isNum(b, -1)) return S(C('neg', a));
        if (isNum(a, 0)) return N(0);
        if (same(a, b)) return N(1);
        if (isCall(a, 'neg')) return S(C('neg', S(C('div', a.args[0], b))));
        if (isNum(a) && isCall(b, 'div')) return S(C('mul', S(C('div', a, b.args[0])), b.args[1]));
        if (isCall(a, 'mul') && isNum(a.args[0]) && isNum(b)) return S(C('mul', N(a.args[0].v / b.v), a.args[1]));
        if (isCall(a, 'mul') && isNum(a.args[0]) && isCall(b, 'mul') && isNum(b.args[0]))
          return S(C('mul', N(a.args[0].v / b.args[0].v), S(C('div', a.args[1], b.args[1]))));
        const [b1, e1] = powParts(a), [b2, e2] = powParts(b);
        if (!isNum(b1) && same(b1, b2)) return S(C('pow', b1, S(C('sub', e1, e2))));
        return n;
      }

      case 'pow':
        if (isNum(b, 0)) return N(1);
        if (isNum(b, 1)) return a;
        if (isNum(a, 1)) return N(1);
        if (isNum(a, 0) && isNum(b) && b.v > 0) return N(0);
        if (isCall(a, 'pow') && isNum(a.args[1]) && isNum(b)) return S(C('pow', a.args[0], N(a.args[1].v * b.v)));
        if (isCall(a, 'sqrt') && isNum(b, 2)) return a.args[0];
        if (isNum(b, 0.5)) return S(C('sqrt', a));
        return n;

      case 'sqrt': if (isCall(a, 'pow') && isNum(a.args[1], 2)) return S(C('abs', a.args[0])); return n;
      case 'sq':  return S(C('pow', a, N(2)));
      case 'inv': return S(C('div', N(1), a));
      case 'ln':  return isCall(a, 'exp') ? a.args[0] : n;
      case 'exp': return isCall(a, 'ln') ? a.args[0] : n;
      default:    return n;
    }
  }

  // ---------- polynomials ----------
  function trimPoly(p) {
    while (p.length > 1 && isNum(p[p.length - 1], 0)) p.pop();
    return p;
  }
  // Coefficient list [c0, c1, c2, ...] of n as a polynomial in x, or null if it isn't one.
  function toPoly(n, x, ctx) {
    const S = (m) => simplify(m, ctx);
    if (!hasVar(n, x)) return [n];
    if (n.k === 'var') return [N(0), N(1)];
    if (n.k !== 'call') return null;
    const [a, b] = n.args;
    const mulP = (p, q) => {
      const r = Array.from({ length: p.length + q.length - 1 }, () => N(0));
      p.forEach((pi, i) => q.forEach((qj, j) => { r[i + j] = S(C('add', r[i + j], C('mul', pi, qj))); }));
      return trimPoly(r);
    };
    switch (n.f) {
      case 'add': case 'sub': {
        const p = toPoly(a, x, ctx), q = toPoly(b, x, ctx);
        if (!p || !q) return null;
        const r = [];
        for (let i = 0; i < Math.max(p.length, q.length); i++) r.push(S(C(n.f, p[i] || N(0), q[i] || N(0))));
        return trimPoly(r);
      }
      case 'neg': { const p = toPoly(a, x, ctx); return p && p.map((c) => S(C('neg', c))); }
      case 'mul': { const p = toPoly(a, x, ctx), q = toPoly(b, x, ctx); return p && q ? mulP(p, q) : null; }
      case 'div': {
        if (hasVar(b, x)) return null;
        const p = toPoly(a, x, ctx);
        return p && p.map((c) => S(C('div', c, b)));
      }
      case 'sq': return toPoly(C('pow', a, N(2)), x, ctx);
      case 'pow': {
        if (!(isNum(b) && Number.isInteger(b.v) && b.v >= 0 && b.v <= 40)) return null;
        const p = toPoly(a, x, ctx);
        if (!p) return null;
        let r = [N(1)];
        for (let i = 0; i < b.v; i++) r = mulP(r, p);
        return r;
      }
      default: return null;
    }
  }
  function fromPoly(p, x, ctx) {
    let sum = null;
    for (let k = p.length - 1; k >= 0; k--) {
      const c = p[k];
      if (isNum(c, 0)) continue;
      const term = k === 0 ? c : C('mul', c, k === 1 ? V(x) : C('pow', V(x), N(k)));
      sum = sum ? C('add', sum, term) : term;
    }
    return simplify(sum || N(0), ctx);
  }

  // a x: multiply out products and integer powers of sums.
  function expand(n, ctx) {
    if (n.k !== 'call') return n;
    if (n.f === 'eq') return C('eq', expand(n.args[0], ctx), expand(n.args[1], ctx));
    for (const v of solveVars(n)) {
      const p = toPoly(n, v, ctx);
      if (p && p.length > 1) return fromPoly(p.map((c) => expand(c, ctx)), v, ctx);
    }
    const m = simplify({ ...n, args: n.args.map((a) => expand(a, ctx)) }, ctx);
    if (isCall(m, 'mul')) {
      const [a, b] = m.args;
      for (const [s, t] of [[a, b], [b, a]]) {
        if (isCall(t, 'add') || isCall(t, 'sub'))
          return simplify(C(t.f, expand(C('mul', s, t.args[0]), ctx), expand(C('mul', s, t.args[1]), ctx)), ctx);
      }
    }
    return m;
  }

  // ---------- calculus ----------
  function derivative(n, x, ctx) {
    const D = (m) => derivative(m, x, ctx);
    if (!hasVar(n, x)) return N(0);
    if (n.k === 'var') return N(1);
    const [u, v] = n.args;
    const k = ctx.angle === 'deg' ? Math.PI / 180 : 1;   // d/dx sin(x°) = (π/180) cos(x°), as in Calc
    const K = 1 / k;
    let outer;
    switch (n.f) {
      case 'add': return C('add', D(u), D(v));
      case 'sub': return C('sub', D(u), D(v));
      case 'neg': return C('neg', D(u));
      case 'mul': return C('add', C('mul', D(u), v), C('mul', u, D(v)));
      case 'div': return C('div', C('sub', C('mul', D(u), v), C('mul', u, D(v))), C('pow', v, N(2)));
      case 'pow':
        if (!hasVar(v, x)) return C('mul', C('mul', v, C('pow', u, C('sub', v, N(1)))), D(u));
        if (!hasVar(u, x)) return C('mul', C('mul', n, C('ln', u)), D(v));
        return C('mul', n, C('add', C('mul', D(v), C('ln', u)), C('div', C('mul', v, D(u)), u)));
      case 'log': return D(C('div', C('ln', u), C('ln', v)));
      case 'root': return D(C('pow', u, C('div', N(1), v)));
      case 'eq': return C('eq', D(u), D(v));
      case 'sin':   outer = C('mul', N(k), C('cos', u)); break;
      case 'cos':   outer = C('neg', C('mul', N(k), C('sin', u))); break;
      case 'tan':   outer = C('div', N(k), C('pow', C('cos', u), N(2))); break;
      case 'asin':  outer = C('div', N(K), C('sqrt', C('sub', N(1), C('pow', u, N(2))))); break;
      case 'acos':  outer = C('neg', C('div', N(K), C('sqrt', C('sub', N(1), C('pow', u, N(2)))))); break;
      case 'atan':  outer = C('div', N(K), C('add', N(1), C('pow', u, N(2)))); break;
      case 'sinh':  outer = C('cosh', u); break;
      case 'cosh':  outer = C('sinh', u); break;
      case 'tanh':  outer = C('div', N(1), C('pow', C('cosh', u), N(2))); break;
      case 'asinh': outer = C('div', N(1), C('sqrt', C('add', C('pow', u, N(2)), N(1)))); break;
      case 'acosh': outer = C('div', N(1), C('sqrt', C('sub', C('pow', u, N(2)), N(1)))); break;
      case 'atanh': outer = C('div', N(1), C('sub', N(1), C('pow', u, N(2)))); break;
      case 'ln':    outer = C('div', N(1), u); break;
      case 'exp':   outer = C('exp', u); break;
      case 'log10': outer = C('div', N(1), C('mul', N(Math.LN10), u)); break;
      case 'exp10': outer = C('mul', N(Math.LN10), C('exp10', u)); break;
      case 'sqrt':  outer = C('div', N(1), C('mul', N(2), C('sqrt', u))); break;
      case 'sq':    outer = C('mul', N(2), u); break;
      case 'inv':   outer = C('neg', C('div', N(1), C('pow', u, N(2)))); break;
      case 'abs':   outer = C('div', u, C('abs', u)); break;
      case 'erf':   outer = C('mul', N(2 / Math.sqrt(Math.PI)), C('exp', C('neg', C('pow', u, N(2))))); break;
      default: throw new CalcError(`Can't differentiate ${n.f}`);
    }
    return C('mul', outer, D(u));
  }

  // a i: symbolic antiderivative for the common cases.
  function integrate(n, x, ctx, expanded = false) {
    const I = (m) => integrate(m, x, ctx);
    const linear = (u) => {
      const p = toPoly(u, x, ctx);
      return p && p.length === 2 ? { a: p[1], b: p[0] } : null;
    };
    const K = ctx.angle === 'deg' ? 180 / Math.PI : 1;
    if (!hasVar(n, x)) return C('mul', n, V(x));
    if (n.k === 'var') return C('div', C('pow', n, N(2)), N(2));
    const [u, v] = n.args;
    let L;
    switch (n.f) {
      case 'add': return C('add', I(u), I(v));
      case 'sub': return C('sub', I(u), I(v));
      case 'neg': return C('neg', I(u));
      case 'mul':
        if (!hasVar(u, x)) return C('mul', u, I(v));
        if (!hasVar(v, x)) return C('mul', v, I(u));
        break;
      case 'div':
        if (!hasVar(v, x)) return C('div', I(u), v);
        if (!hasVar(u, x)) {
          if ((L = linear(v))) return C('div', C('mul', u, C('ln', v)), L.a);
          if (isCall(v, 'pow') && !hasVar(v.args[1], x)) return I(C('mul', u, C('pow', v.args[0], C('neg', v.args[1]))));
          if (isCall(v, 'sqrt')) return I(C('mul', u, C('pow', v.args[0], N(-0.5))));
        }
        break;
      case 'pow':
        if (!hasVar(v, x) && (L = linear(u))) {
          if (isNum(v, -1)) return C('div', C('ln', u), L.a);
          const n1 = C('add', v, N(1));
          return C('div', C('pow', u, n1), C('mul', L.a, n1));
        }
        if (!hasVar(u, x) && (L = linear(v))) return C('div', n, C('mul', L.a, C('ln', u)));
        break;
      case 'sq': return I(C('pow', u, N(2)));
      case 'inv': return I(C('div', N(1), u));
      case 'sqrt': if ((L = linear(u))) return C('div', C('pow', u, N(1.5)), C('mul', L.a, N(1.5))); break;
      case 'exp': if ((L = linear(u))) return C('div', n, L.a); break;
      case 'exp10': if ((L = linear(u))) return C('div', n, C('mul', L.a, N(Math.LN10))); break;
      case 'sin': if ((L = linear(u))) return C('neg', C('div', C('mul', N(K), C('cos', u)), L.a)); break;
      case 'cos': if ((L = linear(u))) return C('div', C('mul', N(K), C('sin', u)), L.a); break;
      case 'sinh': if ((L = linear(u))) return C('div', C('cosh', u), L.a); break;
      case 'cosh': if ((L = linear(u))) return C('div', C('sinh', u), L.a); break;
      case 'ln': if ((L = linear(u))) return C('div', C('sub', C('mul', u, C('ln', u)), u), L.a); break;
      default: break;
    }
    const p = toPoly(n, x, ctx);
    if (p) {
      return p.reduce((acc, c, k) =>
        C('add', acc, C('div', C('mul', c, C('pow', V(x), N(k + 1))), N(k + 1))), N(0));
    }
    if (!expanded) {
      const e = expand(n, ctx);
      if (!same(e, n)) return integrate(e, x, ctx, true);
    }
    throw new CalcError(`Can't integrate that symbolically — try a I (numeric)`);
  }

  // Adaptive Simpson's rule.
  function integrateNumeric(f, a, b, eps = 1e-10) {
    const simpson = (a, b, fa, fm, fb) => ((b - a) / 6) * (fa + 4 * fm + fb);
    function rec(a, b, fa, fm, fb, whole, eps, depth) {
      const m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2;
      const flm = f(lm), frm = f(rm);
      const left = simpson(a, m, fa, flm, fm), right = simpson(m, b, fm, frm, fb);
      if (depth <= 0 || Math.abs(left + right - whole) <= 15 * eps) return left + right + (left + right - whole) / 15;
      return rec(a, m, fa, flm, fm, left, eps / 2, depth - 1) + rec(m, b, fm, frm, fb, right, eps / 2, depth - 1);
    }
    const fa = f(a), fb = f(b), fm = f((a + b) / 2);
    const r = rec(a, b, fa, fm, fb, simpson(a, b, fa, fm, fb), eps, 40);
    if (!Number.isFinite(r)) throw new CalcError('Integral did not converge');
    return r;
  }

  function findRoot(n, x, guess, env, ctx) {
    const f = isCall(n, 'eq') ? C('sub', n.args[0], n.args[1]) : n;
    const df = simplify(derivative(f, x, ctx), { ...ctx, symbolic: false });
    let xi = guess;
    for (let i = 0; i < 100; i++) {
      const e = { ...env, [x]: xi };
      const fx = numeric(f, e, ctx);
      if (fx === 0) return xi;
      let d = numeric(df, e, ctx);
      if (!Number.isFinite(d) || d === 0) d = 1e-6;
      const step = fx / d;
      xi -= step;
      if (!Number.isFinite(xi)) break;
      if (Math.abs(step) <= 1e-13 * (1 + Math.abs(xi))) return xi;
    }
    throw new CalcError('No root found — try another initial guess');
  }

  // Real roots of a polynomial with numeric coefficients (Durand–Kerner).
  function polyRealRoots(coefs) {
    const c = coefs.slice();
    while (c.length > 1 && c[c.length - 1] === 0) c.pop();
    const n = c.length - 1;
    if (n < 1) throw new CalcError('Not a polynomial of degree ≥ 1');
    const lead = c[n];
    const a = c.map((v) => v / lead);   // monic
    const mul = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
    const div = (p, q) => { const d = q[0] * q[0] + q[1] * q[1]; return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d]; };
    const evalP = (z) => { let r = [1, 0]; for (let k = n - 1; k >= 0; k--) { r = mul(r, z); r[0] += a[k]; } return r; };
    let roots = Array.from({ length: n }, (_, k) => { const t = (2 * Math.PI * k) / n + 0.4; return [Math.cos(t) * 0.9, Math.sin(t) * 0.9]; });
    const scale = 1 + Math.max(...a.slice(0, n).map(Math.abs));
    roots = roots.map(([re, im]) => [re * scale, im * scale]);
    for (let it = 0; it < 2000; it++) {
      let delta = 0;
      roots = roots.map((z, i) => {
        let den = [1, 0];
        roots.forEach((w, j) => { if (j !== i) den = mul(den, [z[0] - w[0], z[1] - w[1]]); });
        const step = div(evalP(z), den);
        delta = Math.max(delta, Math.hypot(step[0], step[1]));
        return [z[0] - step[0], z[1] - step[1]];
      });
      if (delta < 1e-15 * scale) break;
    }
    const real = roots.filter(([re, im]) => Math.abs(im) < 1e-8 * (1 + Math.abs(re))).map(([re]) => snap(re));
    real.sort((p, q) => p - q);
    return { real, complex: n - real.length };
  }

  // a S: solve an equation (or formula = 0) for x. Returns a list of solution values.
  function solve(n, x, ctx) {
    const S = (m) => simplify(m, ctx);
    let L = isCall(n, 'eq') ? n.args[0] : n, R = isCall(n, 'eq') ? n.args[1] : N(0);
    if (!hasVar(L, x) && hasVar(R, x)) [L, R] = [R, L];
    if (!hasVar(L, x)) throw new CalcError(`No ${x} in the formula`);
    if (!hasVar(R, x)) {
      const r = isolate(L, R, x, ctx);
      if (r) return [r];
    }
    const p = toPoly(expand(S(C('sub', L, R)), ctx), x, ctx);
    if (p && p.length === 2) return [S(C('div', C('neg', p[0]), p[1]))];
    if (p && p.length === 3) {
      const [c, b, a] = p;
      const disc = S(C('sub', C('pow', b, N(2)), C('mul', C('mul', N(4), a), c)));
      if (isNum(disc) && disc.v < 0) throw new CalcError('No real solutions');
      const sq = S(C('sqrt', disc));
      const r1 = S(C('div', C('add', C('neg', b), sq), C('mul', N(2), a)));
      const r2 = S(C('div', C('sub', C('neg', b), sq), C('mul', N(2), a)));
      return isNum(disc, 0) || same(r1, r2) ? [r1] : [r1, r2];
    }
    throw new CalcError(`Can't solve for ${x} symbolically — try a R or a P`);
  }

  // Undo the operations around x one at a time: f(u) = R → u = f⁻¹(R).
  function isolate(L, R, x, ctx) {
    while (!(L.k === 'var' && L.v === x)) {
      if (L.k !== 'call') return null;
      const which = L.args.map((a) => hasVar(a, x));
      if (which.filter(Boolean).length !== 1) return null;
      const i = which.indexOf(true);
      const [a, b] = L.args;
      const u = L.args[i];
      switch (L.f) {
        case 'add': R = C('sub', R, i === 0 ? b : a); break;
        case 'sub': R = i === 0 ? C('add', R, b) : C('sub', a, R); break;
        case 'mul': R = C('div', R, i === 0 ? b : a); break;
        case 'div': R = i === 0 ? C('mul', R, b) : C('div', a, R); break;
        case 'neg': R = C('neg', R); break;
        case 'pow':
          if (i === 0) {
            if (isNum(b) && Number.isInteger(b.v) && b.v % 2 === 0) return null;   // even power: ± roots, use the polynomial path
            R = C('pow', R, C('div', N(1), b));
          } else R = C('div', C('ln', R), C('ln', a));
          break;
        case 'sq': return null;
        case 'sqrt': R = C('pow', R, N(2)); break;
        case 'exp': R = C('ln', R); break;
        case 'ln': R = C('exp', R); break;
        case 'exp10': R = C('log10', R); break;
        case 'log10': R = C('exp10', R); break;
        case 'inv': R = C('div', N(1), R); break;
        case 'sin': R = C('asin', R); break;
        case 'cos': R = C('acos', R); break;
        case 'tan': R = C('atan', R); break;
        case 'asin': R = C('sin', R); break;
        case 'acos': R = C('cos', R); break;
        case 'atan': R = C('tan', R); break;
        case 'sinh': R = C('asinh', R); break;
        case 'cosh': R = C('acosh', R); break;
        case 'tanh': R = C('atanh', R); break;
        default: return null;
      }
      L = u;
    }
    return simplify(R, ctx);
  }

  // =====================================================================
  // Parser for algebraic entry (')
  // =====================================================================
  function tokenize(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (num) { toks.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue; }
      const id = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i));
      if (id) { toks.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
      const dollars = /^\$+/.exec(src.slice(i));
      if (dollars) { toks.push({ t: 'stk', v: dollars[0].length }); i += dollars[0].length; continue; }
      if ('+-*/^%(),!='.includes(ch)) { toks.push({ t: ch }); i++; continue; }
      if (ch === '\\') { toks.push({ t: '\\' }); i++; continue; }
      if (ch === '×' || ch === '·') { toks.push({ t: '*' }); i++; continue; }
      if (ch === '÷') { toks.push({ t: '/' }); i++; continue; }
      if (ch === '−') { toks.push({ t: '-' }); i++; continue; }
      if (ch === 'π') { toks.push({ t: 'id', v: 'pi' }); i++; continue; }
      throw new CalcError(`Unexpected character "${ch}"`);
    }
    return toks;
  }

  //   top     := expr ('=' expr)?
  //   expr    := term (('+'|'-') term)*
  //   term    := unary (('*'|'/'|'%'|'\') unary | <implicit *> unary)*
  //   unary   := ('-'|'+') unary | power
  //   power   := postfix ('^' unary)?
  //   postfix := primary '!'*
  //   primary := num | $ | id | id '(' args ')' | '(' expr ')'
  function parse(src) {
    const toks = tokenize(src);
    let p = 0;
    const peek = () => toks[p];
    const next = () => toks[p++];
    const expect = (t) => {
      const tok = next();
      if (!tok || tok.t !== t) throw new CalcError(`Expected "${t}"`);
      return tok;
    };
    const OPS = { '*': 'mul', '/': 'div', '%': 'mod', '\\': 'idiv' };

    function top() {
      const lhs = expr();
      if (peek() && peek().t === '=') { next(); return C('eq', lhs, expr()); }
      return lhs;
    }
    function expr() {
      let node = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = next().t;
        node = C(op === '+' ? 'add' : 'sub', node, term());
      }
      return node;
    }
    function term() {
      let node = unary();
      for (;;) {
        const tok = peek();
        if (!tok) break;
        if (OPS[tok.t]) { next(); node = C(OPS[tok.t], node, unary()); }
        else if (tok.t === 'num' || tok.t === 'id' || tok.t === '(' || tok.t === 'stk') node = C('mul', node, unary());
        else break;
      }
      return node;
    }
    function unary() {
      if (peek() && peek().t === '-') { next(); return C('neg', unary()); }
      if (peek() && peek().t === '+') { next(); return unary(); }
      return power();
    }
    function power() {
      const base = postfix();
      if (peek() && peek().t === '^') { next(); return C('pow', base, unary()); }
      return base;
    }
    function postfix() {
      let node = primary();
      while (peek() && peek().t === '!') { next(); node = C('fact', node); }
      return node;
    }
    function primary() {
      const tok = next();
      if (!tok) throw new CalcError('Unexpected end of formula');
      if (tok.t === 'num') return N(tok.v);
      if (tok.t === 'stk') return { k: 'stk', v: tok.v };
      if (tok.t === '(') { const e = expr(); expect(')'); return e; }
      if (tok.t === 'id') {
        if (FUNCS[tok.v]) {
          if (!peek() || peek().t !== '(') throw new CalcError(`${tok.v} needs parentheses, e.g. ${tok.v}(x)`);
          next();
          const args = [];
          if (peek() && peek().t !== ')') {
            args.push(expr());
            while (peek() && peek().t === ',') { next(); args.push(expr()); }
          }
          expect(')');
          const fn = FUNCS[tok.v];
          if (fn.n !== args.length) throw new CalcError(`${tok.v} takes ${fn.n} argument${fn.n > 1 ? 's' : ''}`);
          return C(tok.v, ...args);
        }
        return V(tok.v);
      }
      throw new CalcError(`Unexpected "${tok.t}"`);
    }

    const ast = top();
    if (p < toks.length) throw new CalcError(`Unexpected "${toks[p].v ?? toks[p].t}"`);
    return ast;
  }

  function maxStackRef(n) {
    if (n.k === 'stk') return n.v;
    if (n.k === 'call') return Math.max(0, ...n.args.map(maxStackRef));
    return 0;
  }
  // $-refs → stack values; pi/e/phi → numbers unless in symbolic mode.
  function resolveRefs(n, stack, symbolic) {
    if (n.k === 'stk') {
      if (n.v > stack.length) throw new CalcError(`$ refers past the stack (level ${n.v})`);
      return toNode(stack[stack.length - n.v]);
    }
    if (n.k === 'var' && !symbolic && has(CONSTANTS, n.v)) return N(CONSTANTS[n.v]);
    if (n.k === 'call') return { ...n, args: n.args.map((a) => resolveRefs(a, stack, symbolic)) };
    return n;
  }

  // =====================================================================
  // Display: numbers, Normal / LaTeX / Big (HTML) languages
  // =====================================================================
  const trimExp = (s) => s.replace(/\.?0+e/, 'e').replace('e+', 'e');
  const groupDigits = (s) => s.replace(/^(-?)(\d+)/, (m, sign, int) => sign + int.replace(/\B(?=(\d{3})+(?!\d))/g, ','));

  function formatNumber(x, mode) {
    if (Number.isNaN(x)) return 'nan';
    if (x === Infinity) return 'inf';
    if (x === -Infinity) return '-inf';
    const { fmt, prec, digits } = mode;
    let s;
    if (fmt === 'fix' && Math.abs(x) < 1e21) s = x.toFixed(digits);
    else if (fmt === 'sci') s = x.toExponential(digits).replace('e+', 'e');
    else if (fmt === 'eng') {
      if (x === 0) s = '0';
      else {
        let e = Math.floor(Math.log10(Math.abs(x)) / 3) * 3;
        let m = Number((x / Math.pow(10, e)).toPrecision(digits + 1));
        if (Math.abs(m) >= 1000) { e += 3; m = Number((m / 1000).toPrecision(digits + 1)); }
        s = String(m) + (e ? `e${e}` : '');
      }
    } else {
      const ax = Math.abs(x);
      if (x !== 0 && (ax >= Math.pow(10, prec) || ax < 1e-5)) s = trimExp(x.toExponential(prec - 1));
      else { s = String(Number(x.toPrecision(prec))); if (s.includes('e')) s = trimExp(s); }
    }
    return mode.group && !s.includes('e') ? groupDigits(s) : s;
  }

  const PREC = { eq: 0, add: 1, sub: 1, mul: 2, div: 2, mod: 2, idiv: 2, neg: 3, pow: 4, fact: 5 };
  function precOf(n) {
    if (n.k === 'num') return n.v < 0 ? 3 : 9;
    if (n.k === 'call' && n.f in PREC) return PREC[n.f];
    return 9;
  }

  // Normal language: text the parser reads back. Calc style "2 x^2 + 3 x - 1".
  function formulaToString(n, fmtNum) {
    const str = (m) => formulaToString(m, fmtNum);
    const wrap = (m, minPrec) => (precOf(m) < minPrec ? `(${str(m)})` : str(m));
    if (n.k === 'num') return fmtNum(n.v);
    if (n.k === 'var') return n.v;
    const [a, b] = n.args;
    switch (n.f) {
      case 'eq':  return `${str(a)} = ${str(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} - ${wrap(b, 2)}`;
      case 'mul': { const L = wrap(a, 2), R = wrap(b, 2); return /^[\d.\-]/.test(R) ? `${L} * ${R}` : `${L} ${R}`; }
      case 'div': return `${wrap(a, 2)} / ${wrap(b, 3)}`;
      case 'mod': return `${wrap(a, 2)} % ${wrap(b, 3)}`;
      case 'idiv': return `${wrap(a, 2)} \\ ${wrap(b, 3)}`;
      case 'neg': return `-${wrap(a, 3)}`;
      case 'pow': return `${wrap(a, 5)}^${wrap(b, 3)}`;
      case 'fact': return `${wrap(a, 6)}!`;
      default: return `${n.f}(${n.args.map(str).join(', ')})`;
    }
  }

  const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda',
    'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'];
  const GREEK_CHARS = 'αβγδεζηθικλμνξπρστυφχψω';
  const LATEX_FN = { sin: '\\sin', cos: '\\cos', tan: '\\tan', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
    sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', gcd: '\\gcd', min: '\\min', max: '\\max' };

  function numToLatex(s) {
    const m = /^(-?[\d.,]+)e(-?\d+)$/.exec(s);
    return m ? `${m[1]} \\times 10^{${m[2]}}` : s;
  }

  function formulaToLatex(n, fmtNum) {
    const L = (m) => formulaToLatex(m, fmtNum);
    const wrap = (m, minPrec) => (precOf(m) < minPrec ? `\\left(${L(m)}\\right)` : L(m));
    if (n.k === 'num') return numToLatex(fmtNum(n.v));
    if (n.k === 'var') return GREEK.includes(n.v) ? `\\${n.v}` : n.v.length > 1 ? `\\mathrm{${n.v}}` : n.v;
    const [a, b] = n.args;
    const args = () => `\\left(${n.args.map(L).join(', ')}\\right)`;
    switch (n.f) {
      case 'eq':  return `${L(a)} = ${L(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} - ${wrap(b, 2)}`;
      case 'mul': { const A = wrap(a, 2), B = wrap(b, 2); return /^[\d.\-]/.test(B) ? `${A} \\cdot ${B}` : `${A} ${B}`; }
      case 'div': return `\\frac{${L(a)}}{${L(b)}}`;
      case 'mod': return `${wrap(a, 2)} \\bmod ${wrap(b, 3)}`;
      case 'idiv': return `\\left\\lfloor \\frac{${L(a)}}{${L(b)}} \\right\\rfloor`;
      case 'neg': return `-${wrap(a, 3)}`;
      case 'pow': { const B = wrap(a, 5); return a.k === 'var' || (isNum(a) && a.v >= 0) ? `${B}^{${L(b)}}` : `{${B}}^{${L(b)}}`; }
      case 'fact': return `${wrap(a, 6)}!`;
      case 'sqrt': return `\\sqrt{${L(a)}}`;
      case 'root': return `\\sqrt[${L(b)}]{${L(a)}}`;
      case 'abs': return `\\left|${L(a)}\\right|`;
      case 'floor': return `\\left\\lfloor ${L(a)} \\right\\rfloor`;
      case 'ceil': return `\\left\\lceil ${L(a)} \\right\\rceil`;
      case 'exp': return `e^{${L(a)}}`;
      case 'exp10': return `10^{${L(a)}}`;
      case 'log10': return `\\log_{10}${args()}`;
      case 'log': return `\\log_{${L(b)}}\\left(${L(a)}\\right)`;
      case 'choose': return `\\binom{${L(a)}}{${L(b)}}`;
      default: return `${LATEX_FN[n.f] || `\\operatorname{${n.f}}`}${args()}`;
    }
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Big language: HTML with stacked fractions, superscripts and radicals.
  function formulaToHTML(n, fmtNum) {
    const H = (m) => formulaToHTML(m, fmtNum);
    const wrap = (m, minPrec) => (precOf(m) < minPrec ? `<span class="f-p">(</span>${H(m)}<span class="f-p">)</span>` : H(m));
    if (n.k === 'num') {
      const s = fmtNum(n.v);
      const m = /^(-?[\d.,]+)e(-?\d+)$/.exec(s);
      return m ? `${esc(m[1])}×10<sup>${esc(m[2])}</sup>` : esc(s).replace(/^-/, '−');
    }
    if (n.k === 'var') {
      const g = GREEK.indexOf(n.v);
      return `<i>${g >= 0 ? GREEK_CHARS[g] : esc(n.v)}</i>`;
    }
    const [a, b] = n.args;
    const fn = (name) => `<span class="f-fn">${esc(name)}</span><span class="f-p">(</span>${n.args.map(H).join(', ')}<span class="f-p">)</span>`;
    switch (n.f) {
      case 'eq':  return `${H(a)} = ${H(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} − ${wrap(b, 2)}`;
      case 'mul': { const A = wrap(a, 2), B = wrap(b, 2); return isNum(b) || precOf(b) === 3 ? `${A}·${B}` : `${A}&thinsp;${B}`; }
      case 'div': return `<span class="f-frac"><span>${H(a)}</span><span>${H(b)}</span></span>`;
      case 'mod': return `${wrap(a, 2)} mod ${wrap(b, 3)}`;
      case 'idiv': return `⌊${H(C('div', a, b))}⌋`;
      case 'neg': return `−${wrap(a, 3)}`;
      case 'pow': return `${wrap(a, 5)}<sup>${H(b)}</sup>`;
      case 'fact': return `${wrap(a, 6)}!`;
      case 'sqrt': return `<span class="f-sqrt"><span class="f-rad">√</span><span class="f-under">${H(a)}</span></span>`;
      case 'root': return `<sup class="f-idx">${H(b)}</sup><span class="f-sqrt"><span class="f-rad">√</span><span class="f-under">${H(a)}</span></span>`;
      case 'abs': return `|${H(a)}|`;
      case 'exp': return `<i>e</i><sup>${H(a)}</sup>`;
      case 'exp10': return `10<sup>${H(a)}</sup>`;
      case 'log10': return fn('log₁₀');
      case 'asin': return fn('arcsin');
      case 'acos': return fn('arccos');
      case 'atan': return fn('arctan');
      default: return fn(n.f);
    }
  }

  function format(x, mode) {
    const fmtNum = (v) => formatNumber(v, mode);
    if (mode.lang === 'latex') return isFormula(x) ? formulaToLatex(x, fmtNum) : numToLatex(fmtNum(x));
    return isFormula(x) ? formulaToString(x, fmtNum) : fmtNum(x);
  }

  // =====================================================================
  // The calculator state machine
  // =====================================================================
  const DEFAULT_MODE = { angle: 'deg', fmt: 'norm', prec: 12, digits: 4, lang: 'normal', group: false, symbolic: false };

  class Calc {
    constructor(saved) {
      this.stack = [];
      this.vars = {};
      this.mode = { ...DEFAULT_MODE };
      this.entry = '';
      this.flags = { I: false, H: false };
      this.undoStack = [];
      this.redoStack = [];
      this.lastArgs = [];
      if (saved) this.load(saved);
    }

    get ctx() { return { angle: this.mode.angle, symbolic: this.mode.symbolic }; }

    // --- persistence ---
    serialize() { return JSON.stringify({ stack: this.stack, vars: this.vars, mode: this.mode }); }
    load(json) {
      try {
        const d = typeof json === 'string' ? JSON.parse(json) : json;
        const ok = (v) => typeof v === 'number' || (isFormula(v) && typeof v.k === 'string');
        if (Array.isArray(d.stack)) this.stack = d.stack.filter(ok);
        if (d.vars && typeof d.vars === 'object') this.vars = d.vars;
        if (d.mode) Object.assign(this.mode, d.mode);
      } catch (_) { /* ignore corrupt saves */ }
    }
    reset() { this.stack = []; this.vars = {}; this.mode = { ...DEFAULT_MODE }; this.entry = ''; }

    // --- undo ---
    snapshot() { return { stack: this.stack.slice(), vars: { ...this.vars } }; }
    checkpoint() {
      this.undoStack.push(this.snapshot());
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    undo() {
      if (this.entry) { this.entry = ''; return; }
      if (!this.undoStack.length) throw new CalcError('No more undo');
      this.redoStack.push(this.snapshot());
      Object.assign(this, this.undoStack.pop());
    }
    redo() {
      if (!this.redoStack.length) throw new CalcError('No more redo');
      this.undoStack.push(this.snapshot());
      Object.assign(this, this.redoStack.pop());
    }
    // Run a mutating action; on error, roll back so the stack never ends up half-modified.
    transact(fn) {
      const before = this.snapshot();
      const entry = this.entry;
      this.checkpoint();
      try {
        return fn();
      } catch (err) {
        Object.assign(this, before);
        this.entry = entry;
        this.undoStack.pop();
        throw err;
      }
    }

    // --- number entry ---
    typeChar(ch) {
      const e = this.entry;
      const [mant, exp] = e.split('e');
      if (ch === '.') {
        if (exp !== undefined || mant.includes('.')) return;
        this.entry = (e === '' || e === '-') ? e + '0.' : e + '.';
      } else if (ch === 'e') {
        if (exp !== undefined) return;
        this.entry = (mant === '' || mant === '-') ? mant + '1e' : e + 'e';
      } else if (/\d/.test(ch)) {
        if (exp === undefined && (mant === '0' || mant === '-0')) this.entry = mant.slice(0, -1) + ch;
        else this.entry = e + ch;
      }
    }
    negateEntry() {
      const e = this.entry;
      const idx = e.indexOf('e');
      if (idx >= 0) {
        const exp = e.slice(idx + 1);
        this.entry = e.slice(0, idx + 1) + (exp.startsWith('-') ? exp.slice(1) : '-' + exp);
      } else {
        this.entry = e.startsWith('-') ? e.slice(1) : '-' + e;
      }
    }
    commitEntry() {
      if (!this.entry) return false;
      let s = this.entry;
      if (s.endsWith('e') || s.endsWith('e-')) s = s.replace(/e-?$/, '');
      const v = Number(s);
      this.entry = '';
      if (s === '' || s === '-' || Number.isNaN(v)) return false;
      this.stack.push(v);
      return true;
    }
    backspace() {
      if (this.entry) { this.entry = this.entry.slice(0, -1); return; }
      this.drop();
    }

    // --- stack primitives (n = Calc's numeric prefix argument) ---
    need(n) { if (this.stack.length < n) throw new CalcError(`Too few elements on stack (need ${n})`); }
    top() { this.need(1); return this.stack[this.stack.length - 1]; }
    setTop(v) { this.stack[this.stack.length - 1] = v; }
    enter(n = 1) {   // RET: duplicate the top n entries
      if (this.entry) { this.transact(() => this.commitEntry()); return; }
      this.transact(() => { this.need(n); this.stack.push(...this.stack.slice(-n)); });
    }
    drop(n = 1) {    // DEL: pop n entries; C-u 0 DEL clears the stack
      this.transact(() => {
        this.commitEntry();
        if (n === 0) { this.stack = []; return; }
        this.need(n); this.stack.splice(-n, n);
      });
    }
    swap() { this.rollDown(2); }
    rollDown(n = 2) {   // TAB: top entry moves down to level n
      this.transact(() => { this.commitEntry(); this.need(n); const s = this.stack; s.splice(s.length - n, 0, s.pop()); });
    }
    rollUp(n = 3) {     // M-TAB: level n moves to the top
      this.transact(() => { this.commitEntry(); this.need(n); const s = this.stack; s.push(s.splice(s.length - n, 1)[0]); });
    }
    over(n = 2) { this.pick(n); }
    clear() { this.transact(() => { this.entry = ''; this.stack = []; }); }
    pick(level) { this.transact(() => { this.commitEntry(); this.need(level); this.stack.push(this.stack[this.stack.length - level]); }); }
    dropLevel(level) { this.transact(() => { this.need(level); this.stack.splice(this.stack.length - level, 1); }); }
    push(...vs) { this.transact(() => { this.commitEntry(); this.stack.push(...vs); }); }
    pushLastArgs() {
      if (!this.lastArgs.length) throw new CalcError('No last arguments');
      this.push(...this.lastArgs);
    }

    // --- operations ---
    resolve(name) {
      const v = VARIANTS[name];
      const { I, H } = this.flags;
      let resolved = name;
      if (v) {
        if (I && H && v.IH) resolved = v.IH;
        else if (I && !H && v.I) resolved = v.I;
        else if (H && !I && v.H) resolved = v.H;
      }
      this.flags = { I: false, H: false };
      return resolved;
    }
    // keep = Calc's K prefix: leave the arguments on the stack.
    apply(name, keep = false) {
      const fname = this.resolve(name);
      const fn = FUNCS[fname];
      if (!fn) throw new CalcError(`Unknown command ${fname}`);
      this.transact(() => {
        this.commitEntry();
        this.need(fn.n);
        const args = keep ? this.stack.slice(-fn.n) : this.stack.splice(this.stack.length - fn.n, fn.n);
        const r = fromNode(simplify(C(fname, ...args.map(toNode)), this.ctx));
        this.lastArgs = args;
        this.stack.push(r);
      });
      return fname;
    }
    negate() {
      if (this.entry) { this.negateEntry(); return; }
      this.apply('neg');
    }

    // ' : algebraic entry. $, $$ … consume stack levels. Unknown names stay symbolic.
    algebraic(src) {
      const ast = parse(src);
      const used = maxStackRef(ast);
      this.transact(() => {
        this.commitEntry();
        const r = fromNode(simplify(resolveRefs(ast, this.stack, this.mode.symbolic), this.ctx));
        if (used) this.stack.splice(this.stack.length - used, used);
        this.stack.push(r);
      });
    }
    // ` : replace the top entry with an edited version.
    editTop(src) {
      const ast = parse(src);
      this.transact(() => {
        this.need(1);
        this.setTop(fromNode(simplify(resolveRefs(ast, this.stack.slice(0, -1), this.mode.symbolic), this.ctx)));
      });
    }

    // --- algebra ---
    formulaVars() {
      const t = this.top();
      return isFormula(t) ? solveVars(t) : [];
    }
    mapTop(fn) {
      return this.transact(() => {
        this.commitEntry();
        const t = this.top();
        const r = fn(toNode(t));
        if (r !== undefined) this.setTop(fromNode(r));
      });
    }
    evalVars() { this.mapTop((t) => simplify(substitute(t, this.vars), this.ctx)); }         // =
    evalNumeric() {                                                                          // N
      const ctx = { ...this.ctx, symbolic: false };
      this.mapTop((t) => simplify(substitute(t, { ...CONSTANTS, ...this.vars }), ctx));
    }
    simplifyTop() { this.mapTop((t) => simplify(t, this.ctx)); }                              // a s
    expandTop() { this.mapTop((t) => expand(t, this.ctx)); }                                  // a x
    collectTop(x) {                                                                           // a c
      Calc.checkName(x);
      this.mapTop((t) => {
        const p = toPoly(t, x, this.ctx);
        if (!p) throw new CalcError(`Not a polynomial in ${x}`);
        return fromPoly(p, x, this.ctx);
      });
    }
    differentiate(x) {                                                                        // a d
      Calc.checkName(x);
      this.mapTop((t) => simplify(derivative(t, x, this.ctx), this.ctx));
    }
    integrateTop(x) {                                                                         // a i
      Calc.checkName(x);
      this.mapTop((t) => simplify(integrate(t, x, this.ctx), this.ctx));
    }
    integrateNumericTop(x, a, b) {                                                            // a I
      Calc.checkName(x);
      const env = { ...this.vars };
      delete env[x];
      this.mapTop((t) => N(integrateNumeric((v) => numeric(t, { ...env, [x]: v }, this.ctx), a, b)));
    }
    // a S (H a S for every solution): replace the formula with x = solution(s).
    solveTop(x, all = false) {
      Calc.checkName(x);
      return this.transact(() => {
        this.commitEntry();
        const sols = solve(toNode(this.top()), x, this.ctx);
        this.stack.pop();
        const eqs = (all ? sols : sols.slice(0, 1)).map((s) => C('eq', V(x), s));
        this.stack.push(...eqs);
        return sols.length;
      });
    }
    // a P: real roots of a polynomial; replaces the formula with the roots.
    polyRootsTop(x) {
      Calc.checkName(x);
      return this.transact(() => {
        this.commitEntry();
        const t = toNode(this.top());
        const f = isCall(t, 'eq') ? C('sub', t.args[0], t.args[1]) : t;
        const p = toPoly(expand(simplify(substitute(f, this.vars), { ...this.ctx, symbolic: false }), this.ctx), x, this.ctx);
        if (!p) throw new CalcError(`Not a polynomial in ${x}`);
        const nums = p.map((c) => numeric(c, {}, this.ctx));
        const { real, complex } = polyRealRoots(nums);
        this.stack.pop();
        this.stack.push(...real);
        return { real, complex };
      });
    }
    findRoot(x, guess) {                                                                      // a R
      Calc.checkName(x);
      return this.transact(() => {
        this.commitEntry();
        const t = this.top();
        if (!isFormula(t) || !hasVar(t, x)) throw new CalcError(`Top of stack doesn't contain ${x}`);
        const env = { ...this.vars };
        delete env[x];
        const r = findRoot(t, x, guess, env, this.ctx);
        this.stack.push(r);
        return r;
      });
    }
    substituteTop(oldSrc, newSrc) {                                                           // a b
      const old = parse(oldSrc), rep = parse(newSrc);
      this.mapTop((t) => simplify(replaceExpr(t, simplify(old, this.ctx), resolveRefs(rep, [], this.mode.symbolic)), this.ctx));
    }
    numberFrom(src) {
      return numeric(simplify(resolveRefs(parse(src), this.stack, false), { ...this.ctx, symbolic: false }), this.vars, this.ctx);
    }

    // --- variables ---
    static checkName(name) {
      if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name || '')) throw new CalcError(`Bad variable name "${name || ''}"`);
      if (FUNCS[name] || CONSTANTS[name]) throw new CalcError(`"${name}" is reserved`);
    }
    store(name, pop) {
      Calc.checkName(name);
      this.transact(() => {
        this.commitEntry(); this.need(1);
        this.vars[name] = pop ? this.stack.pop() : this.stack[this.stack.length - 1];
      });
    }
    recall(name) {
      if (!has(this.vars, name)) throw new CalcError(`No stored value for ${name}`);
      this.push(this.vars[name]);
    }
    unstore(name) {
      if (!has(this.vars, name)) throw new CalcError(`No stored value for ${name}`);
      this.transact(() => { delete this.vars[name]; });
    }
    exchange(name) {   // s x: swap the stored value with the top of stack
      Calc.checkName(name);
      if (!has(this.vars, name)) throw new CalcError(`No stored value for ${name}`);
      this.transact(() => { this.commitEntry(); this.need(1); const t = this.stack.pop(); this.stack.push(this.vars[name]); this.vars[name] = t; });
    }

    // --- modes ---
    toggleAngle() { this.mode.angle = this.mode.angle === 'deg' ? 'rad' : 'deg'; }

    format(x) { return format(x, this.mode); }
    html(x) {
      const fmtNum = (v) => formatNumber(v, this.mode);
      return isFormula(x) ? formulaToHTML(x, fmtNum) : formulaToHTML(N(x), fmtNum);
    }
    exact(x) { return isFormula(x) ? formulaToString(x, String) : String(x); }
    modeString() {
      const m = this.mode;
      const fmt = m.fmt === 'norm' ? (m.prec === 12 ? '' : `Norm ${m.prec}`) : `${{ fix: 'Fix', sci: 'Sci', eng: 'Eng' }[m.fmt]} ${m.digits}`;
      const lang = { normal: '', latex: 'LaTeX', big: 'Big' }[m.lang];
      return [m.angle === 'deg' ? 'Deg' : 'Rad', m.symbolic && 'Symb', fmt, m.group && 'Group', lang].filter(Boolean).join(' ');
    }
  }

  const api = {
    Calc, CalcError, parse, simplify, numeric, derivative, integrate, expand, solve, toPoly, format, formatNumber,
    formulaToString, formulaToLatex, formulaToHTML, isFormula, isPrime, primeFactors,
    FUNCS, VARIANTS, CONSTANTS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
