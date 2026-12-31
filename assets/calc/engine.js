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

  // log Γ(x), accurate for large x where Γ itself overflows.
  function lgamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    const z = x - 1;
    let s = LANCZOS[0];
    for (let i = 1; i < 9; i++) s += LANCZOS[i] / (z + i);
    const t = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(s);
  }

  // B(a, b) = Γ(a) Γ(b) / Γ(a + b)
  function beta(a, b) {
    if (a > 0 && b > 0) return Math.exp(lgamma(a) + lgamma(b) - lgamma(a + b));
    return (gamma(a) * gamma(b)) / gamma(a + b);
  }

  // Regularized incomplete gamma P(a, x) and Q(a, x) = 1 − P (series / continued fraction, as in Numerical Recipes).
  const FPMIN = 1e-300;
  function gammaSeries(a, x) {
    let ap = a, del = 1 / a, sum = del;
    for (let n = 0; n < 1000; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-16) break; }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  function gammaCF(a, x) {   // returns Q
    let b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d;
    for (let i = 1; i < 1000; i++) {
      const an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }
  function gammaP(a, x) {
    if (!(a > 0) || x < 0) throw new CalcError('gammaP: need a > 0 and x ≥ 0');
    if (x === 0) return 0;
    return x < a + 1 ? gammaSeries(a, x) : 1 - gammaCF(a, x);
  }
  function gammaQ(a, x) {
    if (!(a > 0) || x < 0) throw new CalcError('gammaQ: need a > 0 and x ≥ 0');
    if (x === 0) return 1;
    return x < a + 1 ? 1 - gammaSeries(a, x) : gammaCF(a, x);
  }

  // Regularized incomplete beta I_x(a, b).
  function betaCF(a, b, x) {
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 1000; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return h;
  }
  function betaI(x, a, b) {
    if (x < 0 || x > 1) throw new CalcError('betaI: x must be between 0 and 1');
    if (!(a > 0 && b > 0)) throw new CalcError('betaI: need a, b > 0');
    if (x === 0 || x === 1) return x;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betaCF(a, b, x)) / a : 1 - (bt * betaCF(b, a, 1 - x)) / b;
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

  // erfc without the cancellation of 1 − erf(x) in the tail.
  function erfc(x) {
    if (x < 0) return 2 - erfc(-x);
    if (x < 3) return 1 - erf(x);
    let k = x;
    for (let n = 60; n >= 1; n--) k = x + (n / 2) / k;
    return Math.exp(-x * x) / (Math.sqrt(Math.PI) * k);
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
  // Bitwise operations work on integers in a word of ctx.word bits (Calc's b w), two's complement.
  function bits(x, ctx) {
    if (!Number.isInteger(x)) throw new CalcError('Bitwise operations need integers');
    const w = BigInt(ctx.word || 32);
    const mask = (1n << w) - 1n;
    return [BigInt(x) & mask, w, mask];
  }
  const fromBits = (b) => Number(b);
  const bitOp = (f) => (a, b, ctx) => { const [x, , mask] = bits(a, ctx); const [y] = bits(b, ctx); return fromBits(f(x, y) & mask); };
  const shift = (x, n, ctx, kind) => {
    if (!Number.isInteger(n)) throw new CalcError('Shift count must be an integer');
    const [v, w, mask] = bits(x, ctx);
    const k = BigInt(Math.abs(n));
    if (kind === 'rot') {
      const r = ((BigInt(n) % w) + w) % w;
      return fromBits(((v << r) | (v >> (w - r))) & mask);
    }
    if (n < 0) return shift(x, -n, ctx, kind === 'lsh' ? 'rsh' : 'lsh');
    if (kind === 'lsh') return fromBits((v << k) & mask);
    if (kind === 'ash') {   // arithmetic: keeps the sign bit
      const neg = (v >> (w - 1n)) & 1n;
      let r = v >> k;
      if (neg) r |= (mask << (w - (k > w ? w : k))) & mask;
      return fromBits(r & mask);
    }
    return fromBits((v >> k) & mask);
  };

  const FUNCS = {
    and:   { n: 2, f: bitOp((x, y) => x & y) },
    or:    { n: 2, f: bitOp((x, y) => x | y) },
    xor:   { n: 2, f: bitOp((x, y) => x ^ y) },
    diff:  { n: 2, f: bitOp((x, y) => x & ~y) },
    not:   { n: 1, f: (a, ctx) => { const [x, , mask] = bits(a, ctx); return fromBits(~x & mask); } },
    lsh:   { n: 2, f: (a, n, ctx) => shift(a, n, ctx, 'lsh') },
    rsh:   { n: 2, f: (a, n, ctx) => shift(a, n, ctx, 'rsh') },
    ash:   { n: 2, f: (a, n, ctx) => shift(a, n, ctx, 'ash') },
    rot:   { n: 2, f: (a, n, ctx) => shift(a, n, ctx, 'rot') },
    clip:  { n: 1, f: (a, ctx) => fromBits(bits(a, ctx)[0]) },
    add:   { n: 2, f: (a, b) => a + b },
    sub:   { n: 2, f: (a, b) => a - b },
    mul:   { n: 2, f: (a, b) => a * b },
    div:   { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return a / b; } },
    idiv:  { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return Math.floor(a / b); } },
    percent: { n: 1, f: (x) => x / 100 },   // 25% (M-%)
    fdiv:  { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return a / b; } },   // : (fraction divide)
    conj:  { n: 1, f: (x) => x },
    arg:   { n: 1, f: (x, c) => (x < 0 ? (c.angle === 'deg' ? 180 : Math.PI) : 0) },
    re:    { n: 1, f: (x) => x },
    im:    { n: 1, f: () => 0 },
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
    fact:  { n: 1, f: (x) => {   // x! = Γ(x+1): poles at the negative integers (sin(πx) there is a hair off 0, not 0)
      if (Number.isInteger(x) && x < 0) throw new CalcError(`${x}! is undefined (Γ has a pole at ${x + 1})`);
      return factorial(x);
    } },
    gamma: { n: 1, f: (x) => {
      if (Number.isInteger(x) && x <= 0) throw new CalcError(`Γ(${x}) is undefined (a pole)`);
      if (Number.isInteger(x) && x <= 171) return factorial(x - 1);   // exact: Γ(5) = 24, not 23.999999999999996
      return gamma(x);
    } },
    erf:   { n: 1, f: (x) => erf(x) },
    erfc:  { n: 1, f: (x) => erfc(x) },
    beta:  { n: 2, f: (a, b) => beta(a, b) },
    betaI: { n: 3, f: (x, a, b) => betaI(x, a, b) },                        // regularized I_x(a,b)
    betaB: { n: 3, f: (x, a, b) => betaI(x, a, b) * beta(a, b) },           // unregularized B_x(a,b)
    gammaP:{ n: 2, f: (a, x) => gammaP(a, x) },                             // lower, regularized
    gammaQ:{ n: 2, f: (a, x) => gammaQ(a, x) },                             // upper, regularized
    gammag:{ n: 2, f: (a, x) => gammaP(a, x) * gamma(a) },                  // lower γ(a,x)
    gammaG:{ n: 2, f: (a, x) => gammaQ(a, x) * gamma(a) },                  // upper Γ(a,x)
    ln:    { n: 1, f: (x) => Math.log(x) },
    exp:   { n: 1, f: (x) => Math.exp(x) },
    log10: { n: 1, f: (x) => Math.log10(x) },
    exp10: { n: 1, f: (x) => Math.pow(10, x) },
    log:   { n: 2, f: (x, b) => Math.log(x) / Math.log(b) },        // log(x, base)
    sin:   { n: 1, f: (x, c) => snap(Math.sin(toRad(x, c))) },
    cos:   { n: 1, f: (x, c) => snap(Math.cos(toRad(x, c))) },
    tan:   { n: 1, f: (x, c) => {   // undefined where cos = 0 (90°, 270°, π/2 …), not 1.6e16 from rounding
      const r = toRad(x, c);
      if (snap(Math.cos(r)) === 0) throw new CalcError(`tan is undefined at ${c && c.angle === 'rad' ? 'odd multiples of π/2' : x + '°'} (cos = 0)`);
      return snap(Math.tan(r));
    } },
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
  const EXACT_OPS = new Set(['and', 'or', 'xor', 'diff', 'not', 'lsh', 'rsh', 'ash', 'rot', 'clip', 'add', 'sub', 'mul', 'div', 'fdiv', 'conj', 're', 'im', 'idiv', 'neg', 'inv', 'sq', 'mod', 'abs', 'floor',
    'ceil', 'round', 'trunc', 'fact', 'choose', 'min', 'max', 'gcd', 'lcm']);

  const CONSTANTS = { pi: Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2, i: { k: 'cplx', re: 0, im: 1 } };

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
    erf:   { I: 'erfc' },
    gammaP:{ I: 'gammaQ', H: 'gammag', IH: 'gammaG' },
    betaI: { H: 'betaB' },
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

  // Children of a node: call arguments or vector items.
  const kids = (n) => (n.k === 'call' ? n.args : n.k === 'vec' ? n.items : null);
  const withKids = (n, ks) => (n.k === 'call' ? { ...n, args: ks } : { ...n, items: ks });

  function hasVar(n, x) {
    if (n.k === 'var') return x === undefined || n.v === x;
    const ks = kids(n);
    return ks ? ks.some((a) => hasVar(a, x)) : false;
  }
  function freeVars(n, out = new Set()) {
    if (n.k === 'var') out.add(n.v);
    const ks = kids(n);
    if (ks) ks.forEach((a) => freeVars(a, out));
    return out;
  }
  // Variables a user would solve for: x first, then alphabetical; constants excluded.
  function solveVars(n) {
    return [...freeVars(n)].filter((v) => !has(CONSTANTS, v))
      .sort((a, b) => (a === 'x' ? -1 : b === 'x' ? 1 : a.localeCompare(b)));
  }
  function substitute(n, env) {
    if (n.k === 'var' && has(env, n.v)) return toNode(env[n.v]);
    const ks = kids(n);
    return ks ? withKids(n, ks.map((a) => substitute(a, env))) : n;
  }
  // Replace every occurrence of the sub-formula `old` (Calc's a b).
  function replaceExpr(n, old, rep) {
    if (same(n, old)) return rep;
    const ks = kids(n);
    return ks ? withKids(n, ks.map((a) => replaceExpr(a, old, rep))) : n;
  }

  // Fast real-number evaluation (root finding, numeric integration, plotting).
  function numeric(n, env, ctx) {
    if (n.k === 'num') return n.v;
    if (n.k === 'frac') return n.n / n.d;
    if (n.k === 'err') return n.x;
    if (n.k === 'var') {
      if (has(env, n.v)) { const v = env[n.v]; return isFormula(v) ? numeric(v, env, ctx) : v; }
      if (has(CONSTANTS, n.v) && typeof CONSTANTS[n.v] === 'number') return CONSTANTS[n.v];
      throw new CalcError(`No value for ${n.v}`);
    }
    if (n.k !== 'call') throw new CalcError('Not a real number');
    if (n.f === 'eq') return numeric(n.args[0], env, ctx) - numeric(n.args[1], env, ctx);
    if (!FUNCS[n.f]) throw new CalcError(`${n.f} is not a real-valued function`);
    return FUNCS[n.f].f(...n.args.map((a) => numeric(a, env, ctx)), ctx);
  }

  // =====================================================================
  // Values beyond plain numbers: fractions, complex numbers, vectors
  //   { k:'frac', n, d }   exact rational (d > 1, lowest terms)
  //   { k:'cplx', re, im } complex number (im ≠ 0)
  //   { k:'vec', items }   vector; a matrix is a vector of equal-length vectors
  // =====================================================================
  const VEC = (items) => ({ k: 'vec', items });
  const isVec = (n) => n.k === 'vec';
  const isMat = (n) => isVec(n) && n.items.length > 0 && n.items.every(isVec) &&
    n.items.every((r) => r.items.length === n.items[0].items.length);
  const isScalar = (n) => n.k === 'num' || n.k === 'frac' || n.k === 'cplx' || n.k === 'err';
  const isExact = (n) => (n.k === 'num' && Number.isInteger(n.v)) || n.k === 'frac';
  const isReal = (n) => n.k === 'num' || n.k === 'frac';
  const ratParts = (n) => (n.k === 'frac' ? [n.n, n.d] : [n.v, 1]);
  const toReal = (n) => (n.k === 'frac' ? n.n / n.d : n.v);
  const toC = (n) => (n.k === 'cplx' ? [n.re, n.im] : [toReal(n), 0]);

  function igcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }
  function mkFrac(n, d) {
    if (d === 0) throw new CalcError('Division by zero');
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return N(n / d);   // too big to stay exact
    if (d < 0) { n = -n; d = -d; }
    const g = igcd(n, d) || 1;
    n /= g; d /= g;
    return d === 1 ? N(n) : { k: 'frac', n, d };
  }
  // Error form x +/- s (Calc): a value with an independent standard deviation.
  function mkErr(x, s) {
    s = Math.abs(s);
    return s === 0 ? N(x) : { k: 'err', x, s };
  }
  // ∂f/∂(each argument), where a simple formula exists; others use a central difference.
  const ERRD = {
    add: () => [1, 1], sub: () => [1, -1], mul: (a, b) => [b, a],
    div: (a, b) => [1 / b, -a / (b * b)], fdiv: (a, b) => [1 / b, -a / (b * b)],
    neg: () => [-1], inv: (a) => [-1 / (a * a)], sq: (a) => [2 * a], sqrt: (a) => [0.5 / Math.sqrt(a)],
    pow: (a, b) => [b * Math.pow(a, b - 1), Math.pow(a, b) * Math.log(Math.abs(a))],
    exp: (a) => [Math.exp(a)], ln: (a) => [1 / a], abs: (a) => [Math.sign(a)],
  };
  // First-order propagation, errors assumed independent — the same model Calc uses.
  function errApply(f, args, ctx) {
    if (args.some((a) => a.k === 'cplx')) throw new CalcError('Error forms can’t be combined with complex numbers');
    if (f === 'fdiv') f = 'div';
    if (!FUNCS[f]) throw new CalcError(`${f} doesn't take error forms`);
    const xs = args.map((a) => (a.k === 'err' ? a.x : toReal(a)));
    const ss = args.map((a) => (a.k === 'err' ? a.s : 0));
    const fn = (...v) => FUNCS[f].f(...v, ctx);
    const val = fn(...xs);
    if (Number.isNaN(val)) throw new CalcError(`${f}: result is not a real number`);
    const grads = ERRD[f] ? ERRD[f](...xs) : null;
    let v2 = 0;
    xs.forEach((x, i) => {
      if (!ss[i]) return;
      let g = grads ? grads[i] : NaN;
      if (!Number.isFinite(g)) {
        const h = 1e-6 * Math.max(1, Math.abs(x));
        const up = xs.slice(), dn = xs.slice();
        up[i] = x + h; dn[i] = x - h;
        g = (fn(...up) - fn(...dn)) / (2 * h);
      }
      v2 += (g * ss[i]) ** 2;
    });
    return mkErr(val, Math.sqrt(v2));
  }

  function mkC(re, im) {
    const tol = 1e-14 * Math.max(Math.abs(re), Math.abs(im));
    if (Math.abs(im) <= tol) return N(re);   // e^(iπ) → -1, not (-1, 1.2e-16)
    if (Math.abs(re) <= tol) re = 0;
    return { k: 'cplx', re, im };
  }
  // Continued-fraction approximation (c F).
  function toFraction(x, tol = 1e-12) {
    if (Number.isInteger(x)) return N(x);
    let h0 = 1, h1 = 0, k0 = 0, k1 = 1, b = x;
    for (let i = 0; i < 64; i++) {
      const a = Math.floor(b);
      [h0, h1] = [a * h0 + h1, h0];
      [k0, k1] = [a * k0 + k1, k0];
      if (Math.abs(x - h0 / k0) <= tol * Math.abs(x) || !Number.isSafeInteger(h0 * 2)) break;
      b = 1 / (b - a);
      if (!Number.isFinite(b)) break;
    }
    return mkFrac(h0, k0);
  }

  // Exact rational arithmetic; returns null when the result can't stay exact.
  // Integer ÷ integer only becomes a fraction in fraction mode (m f), as in Calc; fdiv (:) always does.
  function ratApply(f, args, ctx) {
    const anyFrac = args.some((a) => a.k === 'frac');
    const [[n1, d1], [n2, d2] = [0, 1]] = args.map(ratParts);
    switch (f) {
      case 'add': return mkFrac(n1 * d2 + n2 * d1, d1 * d2);
      case 'sub': return mkFrac(n1 * d2 - n2 * d1, d1 * d2);
      case 'mul': return mkFrac(n1 * n2, d1 * d2);
      case 'fdiv': if (n2 === 0) throw new CalcError('Division by zero'); return mkFrac(n1 * d2, d1 * n2);
      case 'div': if (!anyFrac && !ctx.frac) return null; if (n2 === 0) throw new CalcError('Division by zero'); return mkFrac(n1 * d2, d1 * n2);
      case 'inv': if (!anyFrac && !ctx.frac) return null; if (n1 === 0) throw new CalcError('Division by zero'); return mkFrac(d1, n1);
      case 'neg': return mkFrac(-n1, d1);
      case 'abs': return mkFrac(Math.abs(n1), d1);
      case 'sq': return mkFrac(n1 * n1, d1 * d1);
      case 'pow': {
        if (d2 !== 1) return null;
        const k = n2;
        if (k < 0 && !anyFrac && !ctx.frac) return null;
        if (Math.abs(k) > 1000) return null;
        const pn = Math.pow(n1, Math.abs(k)), pd = Math.pow(d1, Math.abs(k));
        return k >= 0 ? mkFrac(pn, pd) : mkFrac(pd, pn);
      }
      case 'sqrt': {
        if (n1 < 0) return null;
        const a = Math.round(Math.sqrt(n1)), b = Math.round(Math.sqrt(d1));
        return a * a === n1 && b * b === d1 ? mkFrac(a, b) : null;
      }
      case 'floor': return anyFrac ? N(Math.floor(n1 / d1)) : null;
      case 'ceil':  return anyFrac ? N(Math.ceil(n1 / d1)) : null;
      case 'round': return anyFrac ? N(Math.round(n1 / d1)) : null;
      case 'trunc': return anyFrac ? N(Math.trunc(n1 / d1)) : null;
      case 'min': return n1 * d2 <= n2 * d1 ? args[0] : args[1];
      case 'max': return n1 * d2 >= n2 * d1 ? args[0] : args[1];
      case 're': case 'conj': return args[0];
      case 'im': return N(0);
      default: return null;
    }
  }

  // Complex versions of functions, on [re, im] pairs.
  const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cdiv = (a, b) => {
    const q = b[0] * b[0] + b[1] * b[1];
    if (q === 0) throw new CalcError('Division by zero');
    return [(a[0] * b[0] + a[1] * b[1]) / q, (a[1] * b[0] - a[0] * b[1]) / q];
  };
  const cexp = ([a, b]) => [Math.exp(a) * Math.cos(b), Math.exp(a) * Math.sin(b)];
  const cln = ([a, b]) => {
    if (a === 0 && b === 0) throw new CalcError('ln(0) is undefined');
    return [Math.log(Math.hypot(a, b)), Math.atan2(b, a)];
  };
  const csqrt = ([a, b]) => {
    const r = Math.hypot(a, b);
    const re = Math.sqrt((r + a) / 2), im = Math.sqrt((r - a) / 2);
    return [re, b < 0 ? -im : im];
  };
  function cpow(z, w) {
    if (w[1] === 0 && Number.isInteger(w[0]) && Math.abs(w[0]) <= 64) {   // exact-ish repeated squaring
      let k = Math.abs(w[0]), r = [1, 0], base = z;
      while (k) { if (k & 1) r = cmul(r, base); base = cmul(base, base); k >>= 1; }
      return w[0] < 0 ? cdiv([1, 0], r) : r;
    }
    if (z[0] === 0 && z[1] === 0) return [0, 0];
    return cexp(cmul(w, cln(z)));
  }
  const I1 = [0, 1];
  const casin = (z) => cmul([0, -1], cln(cadd(cmul(I1, z), csqrt(csub([1, 0], cmul(z, z))))));
  const catan = (z) => cmul([0, 0.5], csub(cln(csub([1, 0], cmul(I1, z))), cln(cadd([1, 0], cmul(I1, z)))));
  const degIn = (z, ctx) => (ctx.angle === 'deg' ? [z[0] * Math.PI / 180, z[1] * Math.PI / 180] : z);
  const degOut = (z, ctx) => (ctx.angle === 'deg' ? [z[0] * 180 / Math.PI, z[1] * 180 / Math.PI] : z);
  const csin = ([a, b]) => [Math.sin(a) * Math.cosh(b), Math.cos(a) * Math.sinh(b)];
  const ccos = ([a, b]) => [Math.cos(a) * Math.cosh(b), -Math.sin(a) * Math.sinh(b)];
  const csinh = ([a, b]) => [Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b)];
  const ccosh = ([a, b]) => [Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b)];
  const CF = {
    add: cadd, sub: csub, mul: cmul, div: cdiv, fdiv: cdiv,
    neg: ([a, b]) => [-a, -b],
    inv: (z) => cdiv([1, 0], z),
    sq: (z) => cmul(z, z),
    pow: cpow,
    root: (z, n) => cpow(z, cdiv([1, 0], n)),
    sqrt: csqrt,
    exp: cexp,
    ln: cln,
    log10: (z) => cdiv(cln(z), [Math.LN10, 0]),
    exp10: (z) => cexp(cmul(z, [Math.LN10, 0])),
    log: (z, b) => cdiv(cln(z), cln(b)),
    abs: ([a, b]) => [Math.hypot(a, b), 0],
    sin: (z, c) => csin(degIn(z, c)),
    cos: (z, c) => ccos(degIn(z, c)),
    tan: (z, c) => cdiv(csin(degIn(z, c)), ccos(degIn(z, c))),
    asin: (z, c) => degOut(casin(z), c),
    acos: (z, c) => degOut(csub([Math.PI / 2, 0], casin(z)), c),
    atan: (z, c) => degOut(catan(z), c),
    sinh: csinh,
    cosh: ccosh,
    tanh: (z) => cdiv(csinh(z), ccosh(z)),
    conj: ([a, b]) => [a, -b],
    arg: ([a, b], c) => [c.angle === 'deg' ? Math.atan2(b, a) * 180 / Math.PI : Math.atan2(b, a), 0],
    re: ([a]) => [a, 0],
    im: ([, b]) => [b, 0],
  };

  // f applied to scalar values (numbers, fractions, complex) → a value node.
  function scalarApply(f, args, ctx) {
    if (args.some((a) => a.k === 'err')) return errApply(f, args, ctx);
    if (args.every(isExact)) {
      const r = ratApply(f, args, ctx);
      if (r) return r;
    }
    if (f === 'fdiv') f = 'div';
    if (!args.some((a) => a.k === 'cplx')) {
      if (!FUNCS[f]) throw new CalcError(`Unknown function ${f}`);
      const r = FUNCS[f].f(...args.map(toReal), ctx);
      if (!Number.isNaN(r)) return N(r);
      // sqrt(-4), ln(-1), asin(2) … have complex answers (as in Calc)
      if (!CF[f]) throw new CalcError(`${f}: result is not a real number`);
    }
    if (!CF[f]) throw new CalcError(`${f} doesn't take complex numbers`);
    const [re, im] = CF[f](...args.map(toC), ctx);
    return mkC(re, im);
  }

  // ---------- vectors and matrices (entries may be formulas) ----------
  function dims(m) { return [m.items.length, m.items[0].items.length]; }
  function vecOps(ctx) {
    const S = (x) => simplify(x, ctx);
    const add = (a, b) => S(C('add', a, b));
    const sub = (a, b) => S(C('sub', a, b));
    const mul = (a, b) => S(C('mul', a, b));
    const div = (a, b) => S(C('div', a, b));
    const sum = (xs) => xs.reduce((acc, x) => add(acc, x), N(0));
    const dot = (u, v) => {
      if (u.items.length !== v.items.length) throw new CalcError('Dimension error: vectors differ in length');
      return sum(u.items.map((x, i) => mul(x, v.items[i])));
    };
    const transpose = (m) => {
      if (!isMat(m)) return VEC(m.items.map((x) => VEC([x])));   // row vector → column matrix
      const [r, c] = dims(m);
      return VEC(Array.from({ length: c }, (_, j) => VEC(Array.from({ length: r }, (_, i) => m.items[i].items[j]))));
    };
    const matmul = (a, b) => {
      const bt = transpose(b);
      if (dims(a)[1] !== dims(b)[0]) throw new CalcError('Dimension error: columns of A ≠ rows of B');
      return VEC(a.items.map((row) => VEC(bt.items.map((col) => dot(row, col)))));
    };
    const identity = (n) => VEC(Array.from({ length: n }, (_, i) => VEC(Array.from({ length: n }, (_, j) => N(i === j ? 1 : 0)))));
    const isZero = (x) => isNum(x, 0);
    const magnitude = (x) => (isReal(x) ? Math.abs(toReal(x)) : x.k === 'cplx' ? Math.hypot(x.re, x.im) : null);
    function det(m) {
      if (!isMat(m)) throw new CalcError('det needs a square matrix');
      const [r, c] = dims(m);
      if (r !== c) throw new CalcError('det needs a square matrix');
      const a = m.items.map((row) => row.items);
      if (r === 1) return a[0][0];
      if (r === 2) return sub(mul(a[0][0], a[1][1]), mul(a[0][1], a[1][0]));
      if (r <= 4 || !a.flat().every(isScalar)) {   // cofactor expansion: exact and works on formulas
        let total = N(0);
        for (let j = 0; j < r; j++) {
          if (isZero(a[0][j])) continue;
          const minor = VEC(a.slice(1).map((row) => VEC(row.filter((_, k) => k !== j))));
          const t = mul(a[0][j], det(minor));
          total = j % 2 ? sub(total, t) : add(total, t);
        }
        return total;
      }
      return gauss(m, null).det;
    }
    // Gauss–Jordan elimination with partial pivoting; exact when the entries are exact.
    function gauss(m, rhs) {
      const exCtx = { ...ctx, frac: true };
      const X = (x) => simplify(x, exCtx);
      const n = m.items.length;
      if (!isMat(m) || dims(m)[1] !== n) throw new CalcError('Need a square matrix');
      const A = m.items.map((row, i) => [...row.items, ...(rhs ? rhs[i] : [])]);
      let d = N(1);
      for (let col = 0; col < n; col++) {
        let piv = -1, best = -1;
        for (let r = col; r < n; r++) {
          const mag = magnitude(A[r][col]);
          if (mag === null) { if (!isZero(A[r][col]) && piv < 0) piv = r; }
          else if (mag > best && mag > 1e-300) { best = mag; piv = r; }
        }
        if (piv < 0) return { singular: true, det: N(0) };
        if (piv !== col) { [A[piv], A[col]] = [A[col], A[piv]]; d = X(C('neg', d)); }
        const p = A[col][col];
        d = X(C('mul', d, p));
        A[col] = A[col].map((x) => X(C('div', x, p)));
        for (let r = 0; r < n; r++) {
          if (r === col || isZero(A[r][col])) continue;
          const f = A[r][col];
          A[r] = A[r].map((x, k) => X(C('sub', x, C('mul', f, A[col][k]))));
        }
      }
      return { singular: false, det: d, rows: A.map((row) => row.slice(n)) };
    }
    // Integer inputs give exact fractions inside elimination; outside fraction mode, show them as decimals (as Calc does).
    const settle = (x) => (ctx.frac ? x : floatify(x));
    function inverse(m) {
      const n = m.items.length;
      const g = gauss(m, identity(n).items.map((r) => r.items));
      if (g.singular) throw new CalcError('Singular matrix');
      return settle(VEC(g.rows.map((r) => VEC(r))));
    }
    function solveLinear(m, b) {   // A x = b   (b vector or matrix)
      const n = m.items.length;
      const rhs = isMat(b) ? b.items.map((r) => r.items) : b.items.map((x) => [x]);
      if (rhs.length !== n) throw new CalcError('Dimension error: right-hand side size ≠ matrix size');
      const g = gauss(m, rhs);
      if (g.singular) throw new CalcError('Singular matrix');
      const out = isMat(b) ? VEC(g.rows.map((r) => VEC(r))) : VEC(g.rows.map((r) => r[0]));
      return settle(out);
    }
    function mpow(m, k) {
      if (!isMat(m) || dims(m)[0] !== dims(m)[1]) throw new CalcError('Matrix power needs a square matrix');
      let base = k < 0 ? inverse(m) : m, r = identity(m.items.length);
      k = Math.abs(k);
      while (k) { if (k & 1) r = matmul(r, base); base = matmul(base, base); k >>= 1; }
      return r;
    }
    return { S, add, sub, mul, div, sum, dot, transpose, matmul, identity, det, inverse, solveLinear, mpow };
  }

  // Elementwise with broadcasting: [1,2] + 3 → [4,5]
  function elementwise(f, args, ctx) {
    const lens = args.filter(isVec).map((v) => v.items.length);
    if (lens.some((l) => l !== lens[0])) throw new CalcError('Dimension error: vectors differ in length');
    return VEC(Array.from({ length: lens[0] }, (_, i) =>
      simplify(C(f, ...args.map((a) => (isVec(a) ? a.items[i] : a))), ctx)));
  }

  // f where at least one argument is a vector/matrix.
  function vecApply(f, args, ctx) {
    const O = vecOps(ctx);
    const [a, b] = args;
    switch (f) {
      case 'mul':
        if (isVec(a) && isVec(b)) {
          if (isMat(a) && isMat(b)) return O.matmul(a, b);
          if (isMat(a)) {
            if (dims(a)[1] !== b.items.length) throw new CalcError('Dimension error');
            return VEC(a.items.map((row) => O.dot(row, b)));
          }
          if (isMat(b)) {
            if (dims(b)[0] !== a.items.length) throw new CalcError('Dimension error');
            return VEC(O.transpose(b).items.map((col) => O.dot(a, col)));
          }
          return O.dot(a, b);
        }
        return elementwise(f, args, ctx);
      case 'div': case 'fdiv':
        if (isVec(b)) {
          if (!isMat(b)) throw new CalcError('Can only divide by a scalar or a square matrix');
          if (isVec(a)) return O.solveLinear(b, a);            // b A /  solves A x = b  (Calc convention)
          return O.mul(a, O.inverse(b));
        }
        return elementwise(f, args, ctx);
      case 'pow':
        if (isMat(a) && isNum(b) && Number.isInteger(b.v)) return O.mpow(a, b.v);
        return elementwise(f, args, ctx);
      case 'inv':
        if (isMat(a)) return O.inverse(a);
        throw new CalcError('Inverse needs a square matrix');
      case 'abs': {   // Frobenius norm
        const flat = flatten(a);
        return O.S(C('sqrt', flat.reduce((acc, x) => C('add', acc, C('sq', C('abs', x))), N(0))));
      }
      default:
        if (FUNCS[f] || CF[f]) return elementwise(f, args, ctx);
        throw new CalcError(`${f} doesn't take vectors`);
    }
  }
  const flatten = (v) => (isVec(v) ? v.items.flatMap(flatten) : [v]);
  function floatify(n) {
    if (n.k === 'frac') return N(n.n / n.d);
    const ks = kids(n);
    return ks ? withKids(n, ks.map(floatify)) : n;
  }
  function deepMap(n, fn) {
    const ks = kids(n);
    return ks ? withKids(n, ks.map((k) => deepMap(k, fn))) : fn(n);
  }

  // Vector-level functions (usable in formulas too, e.g. 'det([[1,2],[3,4]]) ).
  // f returns a node, or null to keep the call symbolic (argument isn't a vector yet).
  function statsList(v, ctx) {
    if (!isVec(v)) return null;
    const xs = flatten(v);
    if (!xs.length) throw new CalcError('Empty vector');
    return xs;
  }
  const VFUNCS = {
    det:   { n: 1, f: (m, ctx) => (isVec(m) ? vecOps(ctx).det(m) : null) },
    trn:   { n: 1, f: (m, ctx) => (isVec(m) ? vecOps(ctx).transpose(m) : null) },
    tr:    { n: 1, f: (m, ctx) => (isMat(m) ? vecOps(ctx).sum(m.items.map((r, i) => r.items[i])) : null) },
    idn:   { n: 1, f: (k, ctx) => (isNum(k) && Number.isInteger(k.v) && k.v > 0 ? vecOps(ctx).identity(k.v) : null) },
    index: { n: 1, f: (k) => (isNum(k) && Number.isInteger(k.v) && k.v >= 0 ? VEC(Array.from({ length: k.v }, (_, i) => N(i + 1))) : null) },
    vlen:  { n: 1, f: (v) => (isVec(v) ? N(v.items.length) : null) },
    diag:  { n: 1, f: (v) => (isVec(v) && !isMat(v) ? VEC(v.items.map((x, i) => VEC(v.items.map((_, j) => (i === j ? x : N(0)))))) : null) },
    cross: { n: 2, f: (a, b, ctx) => {
      if (!isVec(a) || !isVec(b)) return null;
      if (a.items.length !== 3 || b.items.length !== 3) throw new CalcError('Cross product needs 3-vectors');
      const O = vecOps(ctx), [x1, y1, z1] = a.items, [x2, y2, z2] = b.items;
      return VEC([O.sub(O.mul(y1, z2), O.mul(z1, y2)), O.sub(O.mul(z1, x2), O.mul(x1, z2)), O.sub(O.mul(x1, y2), O.mul(y1, x2))]);
    } },
    vconcat: { n: 2, f: (a, b) => VEC([...(isVec(a) && !isMat(a) ? a.items : isMat(a) ? a.items : [a]), ...(isVec(b) && !isMat(b) ? b.items : isMat(b) ? b.items : [b])]) },
    vsum:  { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && vecOps(ctx).sum(xs); } },
    vprod: { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && xs.reduce((acc, x) => vecOps(ctx).mul(acc, x), N(1)); } },
    vcount:{ n: 1, f: (v) => { const xs = statsList(v); return xs && N(xs.length); } },
    vmax:  { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && xs.reduce((m, x) => simplify(C('max', m, x), ctx)); } },
    vmin:  { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && xs.reduce((m, x) => simplify(C('min', m, x), ctx)); } },
    vmean: { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && vecOps(ctx).div(vecOps(ctx).sum(xs), N(xs.length)); } },
    vmedian: { n: 1, f: (v) => {
      const xs = statsList(v);
      if (!xs) return null;
      if (!xs.every(isReal)) throw new CalcError('Median needs real numbers');
      const s = xs.map(toReal).sort((p, q) => p - q), m = s.length >> 1;
      return N(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
    } },
    vgmean: { n: 1, f: (v, ctx) => { const xs = statsList(v); return xs && simplify(C('pow', vecOps(ctx).mul(N(1), xs.reduce((a, x) => C('mul', a, x), N(1))), N(1 / xs.length)), ctx); } },
    vvar:  { n: 1, f: (v) => variance(v, 1) },
    vpvar: { n: 1, f: (v) => variance(v, 0) },
    vsdev: { n: 1, f: (v) => { const r = variance(v, 1); return r && N(Math.sqrt(r.v)); } },
    vpsdev:{ n: 1, f: (v) => { const r = variance(v, 0); return r && N(Math.sqrt(r.v)); } },
  };
  function variance(v, ddof) {
    const xs = statsList(v);
    if (!xs) return null;
    if (!xs.every(isReal)) throw new CalcError('Needs real numbers');
    const r = xs.map(toReal);
    if (r.length - ddof <= 0) throw new CalcError('Need at least 2 values');
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    return N(r.reduce((a, x) => a + (x - mean) ** 2, 0) / (r.length - ddof));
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
    if (n.k === 'vec') return VEC(n.items.map((a) => simplify(a, ctx)));
    if (n.k !== 'call') return n;
    return simp1({ ...n, args: n.args.map((a) => simplify(a, ctx)) }, ctx);
  }
  // In symbolic mode, keep a call unevaluated unless its result is exact.
  const exactResult = (r) => (r.k === 'num' && Number.isInteger(r.v)) || r.k === 'frac' ||
    (r.k === 'cplx' && Number.isInteger(r.re) && Number.isInteger(r.im)) || r.k === 'vec';

  // ---------- canonical sums and products ----------
  // Like Calc: break a sum into terms and a product into factors, merge like terms / repeated
  // factors wherever they are (x + 1 + x → 2 x + 1, x y x → x^2 y), keep coefficients exact.
  const coefCtx = (ctx) => ({ ...ctx, frac: true, symbolic: false });
  const cOp = (f, a, b, ctx) => simplify(b === undefined ? C(f, a) : C(f, a, b), coefCtx(ctx));
  const isRealConst = (n) => n.k === 'num' || n.k === 'frac';

  function prodParts(n, ctx) {
    let coef = N(1);
    const factors = [];
    const addFactor = (base, ex) => {
      const key = JSON.stringify(base);
      const f = factors.find((x) => x.key === key);
      if (!f) { factors.push({ key, base, exp: ex }); return; }
      f.exp = isNum(f.exp) && isNum(ex) ? N(f.exp.v + ex.v) : simplify(C('add', f.exp, ex), ctx);
    };
    (function walk(m, e) {
      if (isScalar(m)) { coef = cOp('mul', coef, e === 1 ? m : cOp('pow', m, N(e), ctx), ctx); return; }
      if (m.k === 'call') {
        const [a, b] = m.args;
        if (m.f === 'mul') { walk(a, e); walk(b, e); return; }
        if (m.f === 'div') { walk(a, e); walk(b, -e); return; }
        if (m.f === 'neg') { coef = cOp('neg', coef, undefined, ctx); walk(a, e); return; }
        if (m.f === 'pow' && isNum(b) && Number.isInteger(b.v) && isCall(a, 'mul')) { walk(a, e * b.v); return; }   // (x y)^2
        if (m.f === 'pow' && isNum(b)) { addFactor(a, N(b.v * e)); return; }
        if (m.f === 'pow') { addFactor(a, e === 1 ? b : simplify(C('mul', N(e), b), ctx)); return; }
      }
      addFactor(m, N(e));
    })(n, 1);
    return { coef, factors: factors.filter((f) => !isNum(f.exp, 0)) };
  }

  function buildProduct({ coef, factors }, ctx, keepExact = false) {
    const num = [], den = [];
    // function calls go after everything else: x^2 ln(x), x atan(x) — but (a + b) x keeps its order
    const isFn = (f) => f.base.k === 'call' && !['add', 'sub', 'mul', 'div', 'pow', 'neg'].includes(f.base.f);
    factors = [...factors.filter((f) => !isFn(f)), ...factors.filter(isFn)];
    for (const f of factors) {
      if (isNum(f.exp) && f.exp.v < 0) den.push(f.exp.v === -1 ? f.base : C('pow', f.base, N(-f.exp.v)));
      else num.push(isNum(f.exp, 1) ? f.base : C('pow', f.base, f.exp));
    }
    if (!num.length && !den.length) return coef.k === 'frac' && !ctx.frac && !keepExact ? N(coef.n / coef.d) : coef;
    const prod = (list) => list.reduce((acc, x) => (acc ? C('mul', acc, x) : x), null);
    let cNum = coef, cDen = null;
    if (coef.k === 'frac') { cNum = N(coef.n); cDen = N(coef.d); }
    let top = prod(num), bot = prod(den);
    if (cDen) bot = bot ? C('mul', cDen, bot) : cDen;
    if (!top) top = cNum;
    else if (isNum(cNum, -1)) top = C('neg', top);
    else if (!isNum(cNum, 1)) top = C('mul', cNum, top);
    return bot ? C('div', top, bot) : top;
  }
  const canonProd = (n, ctx) => buildProduct(prodParts(n, ctx), ctx);

  function canonSum(n, ctx) {
    const terms = [];
    (function flat(m, sign) {
      if (isCall(m, 'add')) { flat(m.args[0], sign); flat(m.args[1], sign); return; }
      if (isCall(m, 'sub')) { flat(m.args[0], sign); flat(m.args[1], -sign); return; }
      if (isCall(m, 'neg')) { flat(m.args[0], -sign); return; }
      const p = prodParts(m, ctx);
      if (sign < 0) p.coef = cOp('neg', p.coef, undefined, ctx);
      terms.push(p);
    })(n, 1);
    const groups = [];
    for (const t of terms) {
      const key = t.factors.map((f) => `${f.key}^${JSON.stringify(f.exp)}`).sort().join('|');
      const g = groups.find((x) => x.key === key);
      if (g) g.coef = cOp('add', g.coef, t.coef, ctx);
      else groups.push({ key, coef: t.coef, factors: t.factors });
    }
    const live = groups.filter((g) => !isNum(g.coef, 0));
    if (!live.length) return N(0);
    // Terms keep the order they first appeared in (Calc doesn't reorder sums when simplifying).
    let acc = null;
    for (const g of live) {
      const neg = isRealConst(g.coef) && (g.coef.k === 'frac' ? g.coef.n < 0 : g.coef.v < 0);
      const mag = neg ? cOp('neg', g.coef, undefined, ctx) : g.coef;
      const t = buildProduct({ coef: mag, factors: g.factors }, ctx);
      if (!acc) acc = neg ? (isScalar(t) ? cOp('neg', t, undefined, ctx) : C('neg', t)) : t;
      else acc = C(neg ? 'sub' : 'add', acc, t);
    }
    return acc;
  }

  function simp1(n, ctx) {
    const S = (m) => simp1(m, ctx);
    if (n.f === 'eq') return n;
    // Percentages (Calc's M-%): x + 10% = 1.1 x, x − 10% = 0.9 x; otherwise p% is just p/100.
    if (n.f === 'percent') return n;
    const pct = (m) => isCall(m, 'percent') && isScalar(m.args[0]);
    if ((n.f === 'add' || n.f === 'sub') && pct(n.args[1]) && !pct(n.args[0])) {
      const p = scalarApply('div', [n.args[1].args[0], N(100)], ctx);
      return S(C('mul', n.args[0], S(C(n.f, N(1), p))));
    }
    if (n.args.some(pct)) n = { ...n, args: n.args.map((m) => (pct(m) ? scalarApply('div', [m.args[0], N(100)], ctx) : m)) };
    const [a, b] = n.args;

    if (n.f === 'errform') {
      if (a.k === 'err' && isReal(b)) return mkErr(a.x, Math.hypot(a.s, toReal(b)));
      return isReal(a) && isReal(b) ? mkErr(toReal(a), toReal(b)) : n;
    }
    // Complex numbers written with formula parts, e.g. (x, 2) or (r; θ)
    if (n.f === 'cplxof' || n.f === 'polar') {
      if (!a.k || !isReal(a) || !isReal(b)) return n;
      if (n.f === 'cplxof') return mkC(toReal(a), toReal(b));
      const t = toRad(toReal(b), ctx);
      return mkC(toReal(a) * Math.cos(t), toReal(a) * Math.sin(t));
    }
    // Vector-level functions (det, trn, vmean …)
    if (VFUNCS[n.f]) {
      if (n.args.length !== VFUNCS[n.f].n) return n;
      const r = VFUNCS[n.f].f(...n.args, ctx);
      return r || n;
    }
    // Anything with a vector argument: elementwise, dot/matrix products, inverse, solve …
    if (n.args.some(isVec) && (FUNCS[n.f] || n.f === 'fdiv')) {
      if (n.args.every((x) => isVec(x) ? flatten(x).every(isScalar) : isScalar(x)) || ['mul', 'div', 'pow', 'inv', 'add', 'sub', 'neg', 'fdiv'].includes(n.f))
        return vecApply(n.f, n.args, ctx);
      return n;
    }
    // Numbers, fractions and complex numbers fold to a value.
    if (n.args.every(isScalar) && (FUNCS[n.f] || n.f === 'fdiv')) {
      const r = scalarApply(n.f, n.args, ctx);
      // Symbolic mode (m s) keeps inexact results like sqrt(2) or sin(1) as formulas.
      if (!ctx.symbolic || EXACT_OPS.has(n.f) || exactResult(r)) return r;
      // Γ(½) = √π, exactly
      if (n.f === 'gamma' && (isNum(a, 0.5) || (a.k === 'frac' && a.n === 1 && a.d === 2))) return S(C('sqrt', V('pi')));
      // ln(1/2) = −ln 2, ln(1:4) = −ln 4: tidier symbolic answers
      if (n.f === 'ln' && isNum(a) && a.v > 0 && a.v < 1 && Number.isInteger(Math.round(1e9 / a.v) / 1e9)) return S(C('neg', C('ln', N(Math.round(1 / a.v)))));
      if (n.f === 'ln' && a.k === 'frac' && a.n === 1 && a.d > 1) return S(C('neg', C('ln', N(a.d))));
      return n;
    }

    switch (n.f) {
      case 'neg':
        if (isCall(a, 'neg')) return a.args[0];
        if (isCall(a, 'mul') && isNum(a.args[0])) return S(C('mul', N(-a.args[0].v), a.args[1]));
        if (isCall(a, 'sub')) return S(C('sub', a.args[1], a.args[0]));
        if (isCall(a, 'mul') || isCall(a, 'div')) return canonProd(n, ctx);   // -( -x / y ) → x / y
        return n;

      case 'add': {
        if (isNum(a, 0)) return b;
        if (isNum(b, 0)) return a;
        if (isCall(b, 'neg')) return S(C('sub', a, b.args[0]));
        if (isNum(b) && b.v < 0) return C('sub', a, N(-b.v));
        if (isScalar(a) && !isScalar(b)) return S(C('add', b, a));
        const [c1, r1] = coef(a), [c2, r2] = coef(b);
        if (r1 && r2 && same(r1, r2)) return S(C('mul', N(c1 + c2), r1));
        if (r2 && c2 < 0) return S(C('sub', a, S(C('mul', N(-c2), r2))));
        if (isCall(a, 'add') && isNum(a.args[1]) && isNum(b)) return S(C('add', a.args[0], N(a.args[1].v + b.v)));
        if (isCall(a, 'sub') && isNum(a.args[1]) && isNum(b)) return S(C('add', a.args[0], N(b.v - a.args[1].v)));
        return canonSum(n, ctx);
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
        return canonSum(n, ctx);
      }

      case 'mul': {
        if (isNum(a, 0) || isNum(b, 0)) return N(0);
        if (isNum(a, 1)) return b;
        if (isNum(b, 1)) return a;
        if (isNum(a, -1)) return S(C('neg', b));
        if (isScalar(b) && !isScalar(a)) return S(C('mul', b, a));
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
        return canonProd(n, ctx);
      }

      case 'div': {
        if (isNum(b, 1)) return a;
        if (isNum(b, -1)) return S(C('neg', a));
        if (isNum(a, 0)) return N(0);
        if (same(a, b)) return N(1);
        if (isCall(a, 'neg')) return S(C('neg', S(C('div', a.args[0], b))));
        if (isNum(a) && isCall(b, 'div')) return S(C('mul', S(C('div', a, b.args[0])), b.args[1]));
        if (isCall(a, 'mul') && isNum(a.args[0]) && isNum(b)) {
          // (6 x) / 3 → 2 x, (1.5 x) / 2 → 0.75 x, but keep (2 x) / 3 exact like Calc
          const q = a.args[0].v / b.v;
          if (Number.isInteger(q) || !Number.isInteger(a.args[0].v) || !Number.isInteger(b.v))
            return S(C('mul', N(q), a.args[1]));
        }
        if (isCall(a, 'mul') && isNum(a.args[0]) && isCall(b, 'mul') && isNum(b.args[0]))
          return S(C('mul', N(a.args[0].v / b.args[0].v), S(C('div', a.args[1], b.args[1]))));
        const [b1, e1] = powParts(a), [b2, e2] = powParts(b);
        if (!isNum(b1) && same(b1, b2)) return S(C('pow', b1, S(C('sub', e1, e2))));
        return canonProd(n, ctx);
      }

      case 'pow':
        if (isNum(b, 0)) return N(1);
        if (isNum(b, 1)) return a;
        if (isNum(b) && b.v < 0 && !isScalar(a) && !isVec(a))             // x^-2 → 1 / x^2 (as Calc shows it)
          return S(C('div', N(1), b.v === -1 ? a : C('pow', a, N(-b.v))));
        if (isNum(a, 1)) return N(1);
        if (isNum(a, 0) && isNum(b) && b.v > 0) return N(0);
        if (isCall(a, 'pow') && isNum(a.args[1]) && isNum(b)) return S(C('pow', a.args[0], N(a.args[1].v * b.v)));
        if (isCall(a, 'sqrt') && isNum(b, 2)) return a.args[0];
        if (isNum(b, 0.5) || (b.k === 'frac' && b.n === 1 && b.d === 2)) return S(C('sqrt', a));
        return n;

      case 'sqrt': if (isCall(a, 'pow') && isNum(a.args[1], 2)) return S(C('abs', a.args[0])); return n;
      case 'sin': case 'tan': case 'sinh': case 'tanh': case 'asin': case 'atan':   // odd functions
        return isCall(a, 'neg') ? S(C('neg', S(C(n.f, a.args[0])))) : n;
      case 'cos': case 'cosh':                                                    // even functions
        return isCall(a, 'neg') ? S(C(n.f, a.args[0])) : n;
      case 'sq':  return S(C('pow', a, N(2)));
      case 'inv': return S(C('div', N(1), a));
      case 'ln':
        if (isCall(a, 'exp')) return a.args[0];
        if (isNum(a) && a.v > 0 && a.v < 1 && Number.isInteger(1 / a.v)) return S(C('neg', C('ln', N(1 / a.v))));   // ln(1/2) = −ln 2
        if (a.k === 'frac' && a.n === 1 && a.d > 1) return S(C('neg', C('ln', N(a.d))));
        return n;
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
    if (n.k === 'vec') return VEC(n.items.map((a) => expand(a, ctx)));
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
    if (n.k === 'vec') return VEC(n.items.map(D));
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
      case 'erfc':  outer = C('neg', C('mul', N(2 / Math.sqrt(Math.PI)), C('exp', C('neg', C('pow', u, N(2)))))); break;
      default: throw new CalcError(`Can't differentiate ${n.f}`);
    }
    return C('mul', outer, D(u));
  }

  // a i: symbolic antiderivative. Tries, in order: linearity and constant factors, a table of
  // standard forms, trig identities, rational functions (partial fractions), u-substitution,
  // integration by parts (LIATE), and finally expanding. Each attempt returns null if it can't help.
  const CANT_INTEGRATE = "Can't integrate that symbolically — try a I (numeric)";
  function integrate(n, x, ctx, depth = 0) {
    const r = tryIntegrate(simplify(n, ctx), x, ctx, depth);
    if (!r) throw new CalcError(CANT_INTEGRATE);
    return r;
  }
  function tryIntegrate(n, x, ctx, depth) {
    if (depth > 10) return null;
    const I = (m, v = x) => {
      try { return integrate(m, v, ctx, depth + 1); } catch (e) { if (e instanceof CalcError) return null; throw e; }
    };
    const S = (m) => simplify(m, ctx);
    const linear = (u) => {
      const p = toPoly(u, x, ctx);
      return p && p.length === 2 && !hasVar(p[1], x) ? { a: p[1], b: p[0] } : null;
    };
    const K = ctx.angle === 'deg' ? 180 / Math.PI : 1;   // trig in degrees: ∫ sin(x°) dx = −(180/π) cos(x°)
    const kA = 1 / K;                                     // inverse trig returns degrees: ∫ 1/(1+x²) = (π/180) atan°(x)

    if (n.k === 'vec') { const items = n.items.map((m) => I(m)); return items.every(Boolean) ? VEC(items) : null; }
    if (!hasVar(n, x)) return C('mul', n, V(x));
    if (n.k === 'var') return C('div', C('pow', n, N(2)), N(2));
    if (n.k !== 'call') return null;
    const [u, v] = n.args;
    let L;
    switch (n.f) {
      case 'add': case 'sub': { const a = I(u), b = I(v); return a && b ? C(n.f, a, b) : null; }
      case 'neg': { const a = I(u); return a && C('neg', a); }
      case 'eq': return null;
      default: break;
    }

    // Constant factors come out: ∫ c f = c ∫ f
    const pp = prodParts(n, ctx);
    const constF = pp.factors.filter((f) => !hasVar(f.base, x) && !hasVar(f.exp, x));
    if (!isNum(pp.coef, 1) || constF.length) {
      const varPart = buildProduct({ coef: N(1), factors: pp.factors.filter((f) => !constF.includes(f)) }, ctx);
      if (!same(varPart, n)) {
        const r = I(varPart);
        return r && C('mul', buildProduct({ coef: pp.coef, factors: constF }, ctx, true), r);
      }
    }

    // ---- table of single-factor forms ----
    switch (n.f) {
      case 'pow':
        if (!hasVar(v, x) && (L = linear(u))) {
          if (isNum(v, -1)) return C('div', C('ln', u), L.a);
          const n1 = C('add', v, N(1));
          return C('div', C('pow', u, n1), C('mul', L.a, n1));
        }
        if (!hasVar(u, x) && (L = linear(v))) return C('div', n, C('mul', L.a, C('ln', u)));
        break;
      case 'div':
        if (!hasVar(u, x) && (L = linear(v))) return C('div', C('mul', u, C('ln', v)), L.a);
        break;
      case 'sq': return I(C('pow', u, N(2)));
      case 'inv': return I(C('div', N(1), u));
      case 'sqrt': if ((L = linear(u))) return C('div', C('pow', u, N(1.5)), C('mul', L.a, N(1.5))); break;
      case 'exp': if ((L = linear(u))) return C('div', n, L.a); break;
      case 'exp10': if ((L = linear(u))) return C('div', n, C('mul', L.a, N(Math.LN10))); break;
      case 'sin': if ((L = linear(u))) return C('neg', C('div', C('mul', N(K), C('cos', u)), L.a)); break;
      case 'cos': if ((L = linear(u))) return C('div', C('mul', N(K), C('sin', u)), L.a); break;
      case 'tan': if ((L = linear(u))) return C('neg', C('div', C('mul', N(K), C('ln', C('cos', u))), L.a)); break;
      case 'sinh': if ((L = linear(u))) return C('div', C('cosh', u), L.a); break;
      case 'cosh': if ((L = linear(u))) return C('div', C('sinh', u), L.a); break;
      case 'tanh': if ((L = linear(u))) return C('div', C('ln', C('cosh', u)), L.a); break;
      case 'ln': if ((L = linear(u))) return C('div', C('sub', C('mul', u, C('ln', u)), u), L.a); break;
      default: break;
    }
    const varFactors = pp.factors;   // all depend on x here

    // 1/cos(u)^2 → tan(u);  1/sin(u)^2 → −1/tan(u)
    if (varFactors.length === 1 && isNum(varFactors[0].exp, -2) && (isCall(varFactors[0].base, 'cos') || isCall(varFactors[0].base, 'sin'))) {
      const b = varFactors[0].base;
      if ((L = linear(b.args[0])))
        return b.f === 'cos' ? C('div', C('mul', N(K), C('tan', b.args[0])), L.a) : C('neg', C('div', N(K), C('mul', L.a, C('tan', b.args[0]))));
    }

    // 1/sqrt(c ± d x²): asin / asinh / acosh
    if (varFactors.length === 1) {
      const f = varFactors[0];
      let base = null;
      if (isCall(f.base, 'sqrt') && isNum(f.exp, -1)) base = f.base.args[0];
      else if (isNum(f.exp, -0.5)) base = f.base;
      const q = base && toPoly(base, x, ctx);
      if (q && q.length === 3 && isNum(q[1], 0) && isReal(q[0]) && isReal(q[2])) {
        const c = toReal(q[0]), d = toReal(q[2]);
        if (d < 0 && c > 0) return C('div', C('mul', N(kA), C('asin', C('mul', N(Math.sqrt(-d / c)), V(x)))), N(Math.sqrt(-d)));
        if (d > 0 && c > 0) return C('div', C('asinh', C('mul', N(Math.sqrt(d / c)), V(x))), N(Math.sqrt(d)));
        if (d > 0 && c < 0) return C('div', C('acosh', C('mul', N(Math.sqrt(-d / c)), V(x))), N(Math.sqrt(d)));
      }
    }

    // ---- trig identities: squares and products of sin/cos with linear arguments ----
    const trig = (f) => (isCall(f.base, 'sin') || isCall(f.base, 'cos')) && linear(f.base.args[0]);
    if (varFactors.length === 1 && isNum(varFactors[0].exp, 2) && trig(varFactors[0])) {
      const { base } = varFactors[0], w = base.args[0];
      const cos2 = C('cos', C('mul', N(2), w));
      return I(C('div', base.f === 'sin' ? C('sub', N(1), cos2) : C('add', N(1), cos2), N(2)));   // sin² = (1 − cos 2u)/2
    }
    if (varFactors.length === 2 && varFactors.every((f) => isNum(f.exp, 1) && trig(f))) {
      let [p, q] = varFactors.map((f) => f.base);
      if (p.f === 'cos' && q.f === 'sin') [p, q] = [q, p];
      const A = p.args[0], B = q.args[0], sum = C('add', A, B), dif = C('sub', A, B);
      let r;
      if (p.f === 'sin' && q.f === 'cos') r = C('add', C('sin', sum), C('sin', dif));
      else if (p.f === 'sin') r = C('sub', C('cos', dif), C('cos', sum));
      else r = C('add', C('cos', dif), C('cos', sum));
      return I(C('div', r, N(2)));
    }

    // ---- e^(ax) sin(bx), e^(ax) cos(bx): the closed form (by parts twice) ----
    if (varFactors.length === 2 && varFactors.every((f) => isNum(f.exp, 1))) {
      const ex = varFactors.find((f) => isCall(f.base, 'exp')), tr = varFactors.find((f) => trig(f));
      const le = ex && linear(ex.base.args[0]), lt = tr && linear(tr.base.args[0]);
      if (le && lt && isReal(le.a) && isReal(lt.a)) {
        const a = toReal(le.a), b = toReal(lt.a) / K, w = tr.base.args[0];   // b per radian
        const s = C('sin', w), c = C('cos', w);
        const inner = tr.base.f === 'sin' ? C('sub', C('mul', N(a), s), C('mul', N(b), c)) : C('add', C('mul', N(a), c), C('mul', N(b), s));
        return C('div', C('mul', ex.base, inner), N(a * a + b * b));
      }
    }

    // ---- rational functions: polynomial division, then partial fractions ----
    const rat = tryRational(n, x, ctx, kA);
    if (rat) return rat;

    // ---- polynomial ----
    const poly = toPoly(n, x, ctx);
    if (poly) {
      const terms = poly.map((c, k) => C('div', C('mul', niceCoef(c), C('pow', V(x), N(k + 1))), N(k + 1))).reverse();
      return terms.reduce((acc, t) => C('add', acc, t));
    }

    // ---- u-substitution: ∫ f(g(x)) g′(x) dx = F(g(x)) ----
    const seen = new Set(), cands = [];
    (function collect(m) {
      if (m.k !== 'call') return;
      for (const a of m.args) {
        if (hasVar(a, x) && !(a.k === 'var')) { const k = JSON.stringify(a); if (!seen.has(k)) { seen.add(k); cands.push(a); } }
        collect(a);
      }
      if (m !== n && hasVar(m, x)) { const k = JSON.stringify(m); if (!seen.has(k)) { seen.add(k); cands.push(m); } }
    })(n);
    const U = '_u';
    for (const g of cands) {
      let dg;
      try { dg = S(derivative(g, x, ctx)); } catch (e) { if (e instanceof CalcError) continue; throw e; }
      if (isNum(dg, 0)) continue;
      const q = S(replaceExpr(S(C('div', n, dg)), g, V(U)));
      if (hasVar(q, x)) continue;
      const F = I(q, U);
      if (F) return substitute(F, { [U]: g });
    }

    // ---- integration by parts, choosing u by LIATE (log, inverse trig, algebraic, trig, exp) ----
    const rank = (f) => {
      const b = f.base;
      if (isCall(b, 'ln') || isCall(b, 'log10')) return 0;
      if (['asin', 'acos', 'atan', 'asinh', 'atanh'].some((g) => isCall(b, g))) return 1;
      if (isNum(f.exp) && f.exp.v > 0 && Number.isInteger(f.exp.v) && toPoly(b, x, ctx)) return 2;
      return 9;
    };
    const ranked = varFactors.map((f) => ({ f, r: rank(f) })).filter((o) => o.r < 9).sort((p, q) => p.r - q.r);
    if (ranked.length && (varFactors.length > 1 || ranked[0].r < 2)) {
      const uf = ranked[0].f;
      const uNode = buildProduct({ coef: N(1), factors: [uf] }, ctx);
      const dv = buildProduct({ coef: N(1), factors: varFactors.filter((f) => f !== uf) }, ctx);
      const vI = I(dv);
      if (vI) {
        const rest = I(S(C('mul', vI, derivative(uNode, x, ctx))));
        if (rest) return C('sub', C('mul', uNode, vI), rest);
      }
    }

    // ---- last resort: multiply out and try again ----
    const e = expand(n, ctx);
    if (!same(e, n)) return I(e);
    return null;
  }

  // 0.5 → 1:2 when a float coefficient is really a simple fraction (keeps x^2 / 4 instead of 0.25 x^2)
  function niceCoef(c) {
    if (c.k !== 'num' || Number.isInteger(c.v)) return c;
    const f = toFraction(c.v, 1e-12);
    return f.k === 'frac' && f.d <= 10000 && Math.abs(f.n / f.d - c.v) <= 1e-12 * Math.abs(c.v) ? f : c;
  }
  // Spread number factors over sums: 0.5 (x − sin(2x)/2) → x/2 − sin(2x)/4
  function distribute(n, ctx) {
    const ks = kids(n);
    if (!ks) return n;
    n = withKids(n, ks.map((k) => distribute(k, ctx)));
    const scal = (m) => isScalar(m) && m.k !== 'cplx' && m.k !== 'err';
    if (isCall(n, 'mul') && scal(n.args[0]) && (isCall(n.args[1], 'add') || isCall(n.args[1], 'sub'))) {
      const [c, t] = n.args;
      return C(t.f, distribute(C('mul', c, t.args[0]), ctx), distribute(C('mul', c, t.args[1]), ctx));
    }
    if (isCall(n, 'div') && scal(n.args[1]) && (isCall(n.args[0], 'add') || isCall(n.args[0], 'sub'))) {
      const [t, c] = n.args;
      return C(t.f, distribute(C('div', t.args[0], c), ctx), distribute(C('div', t.args[1], c), ctx));
    }
    return n;
  }

  // ∫ P(x)/Q(x) dx with numeric coefficients: divide, then partial fractions over distinct real
  // roots of Q, or the ln + atan form when Q is an irreducible quadratic.
  function tryRational(n, x, ctx, kA) {
    const pp = prodParts(n, ctx);
    const den = pp.factors.filter((f) => isNum(f.exp) && f.exp.v < 0);
    if (!den.length) return null;
    const numNode = buildProduct({ coef: pp.coef, factors: pp.factors.filter((f) => !den.includes(f)) }, ctx);
    const denNode = buildProduct({ coef: N(1), factors: den.map((f) => ({ ...f, exp: N(-f.exp.v) })) }, ctx);
    const P = toPoly(expand(numNode, ctx), x, ctx), Q = toPoly(expand(denNode, ctx), x, ctx);
    if (!P || !Q || Q.length < 2) return null;
    const val = (c) => { try { const v = numeric(c, {}, ctx); return Number.isFinite(v) ? v : null; } catch (_) { return null; } };
    let p = P.map(val), q = Q.map(val);
    if (p.some((v) => v === null) || q.some((v) => v === null)) return null;
    // long division p = s q + r
    const s = new Array(Math.max(1, p.length - q.length + 1)).fill(0);
    const r = p.slice();
    for (let k = r.length - q.length; k >= 0; k--) {
      const t = r[k + q.length - 1] / q[q.length - 1];
      s[k] = t;
      for (let j = 0; j < q.length; j++) r[k + j] -= t * q[j];
    }
    r.length = Math.max(1, q.length - 1);
    const nice = (v) => { const f = toFraction(v, 1e-10); return Math.abs((f.k === 'frac' ? f.n / f.d : f.v) - v) <= 1e-9 * Math.max(1, Math.abs(v)) ? f : N(v); };
    const X = V(x);
    let out = s.map((c, k) => (c ? C('div', C('mul', nice(c), C('pow', X, N(k + 1))), N(k + 1)) : null)).filter(Boolean).reverse()
      .reduce((acc, t) => C('add', acc, t), N(0));
    const evalP = (cs, z) => cs.reduce((acc, c, i) => acc + c * z ** i, 0);
    const degQ = q.length - 1;
    if (r.every((c) => Math.abs(c) < 1e-14)) return out;
    if (degQ === 2) {
      const [c0, b, a] = q, D = 4 * a * c0 - b * b;
      if (D > 0) {   // (p1 x + p0)/(a x² + b x + c): (p1/2a) ln Q + atan term
        const p1 = r[1] || 0, p0 = r[0];
        const k1 = p1 / (2 * a), k2 = p0 - (p1 * b) / (2 * a), sd = Math.sqrt(D);
        if (k1) out = C('add', out, C('mul', nice(k1), C('ln', denNode)));
        if (k2) out = C('add', out, C('mul', N((2 * k2 * kA) / sd), C('atan', C('div', C('add', C('mul', N(2 * a), X), N(b)), N(sd)))));
        return out;
      }
    }
    const { real } = polyRealRoots(q);
    if (real.length !== degQ) return null;
    for (let i = 1; i < real.length; i++) if (Math.abs(real[i] - real[i - 1]) < 1e-7 * (1 + Math.abs(real[i]))) return null;   // repeated root
    const dq = q.slice(1).map((c, i) => c * (i + 1));
    for (const root of real) {
      const A = evalP(r, root) / evalP(dq, root);
      out = C('add', out, C('mul', nice(A), C('ln', C('sub', X, nice(root)))));
    }
    return out;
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
      if (isNum(S(b), 0)) {   // a x^2 + c = 0:  x = ±sqrt(-c/a), tidier than the quadratic formula
        const r = S(C('sqrt', S(C('div', C('neg', c), a))));
        return isNum(r, 0) ? [r] : [r, S(C('neg', r))];
      }
      const disc = S(C('sub', C('pow', b, N(2)), C('mul', C('mul', N(4), a), c)));
      const sq = S(C('sqrt', disc));   // a negative discriminant gives complex roots
      const r1 = S(C('div', C('add', C('neg', b), sq), C('mul', N(2), a)));
      const r2 = S(C('div', C('sub', C('neg', b), sq), C('mul', N(2), a)));
      return isNum(disc, 0) || same(r1, r2) ? [r1] : [r1, r2];
    }
    // not a polynomial, but x appears once under an even power (e^(−n²/2N) = …): the principal (positive) root
    if (!hasVar(R, x)) { const r = isolate(L, R, x, ctx, true); if (r) return [r]; }
    throw new CalcError(`Can't solve for ${x} symbolically — try a R or a P`);
  }

  // Undo the operations around x one at a time: f(u) = R → u = f⁻¹(R).
  function isolate(L, R, x, ctx, evenOk = false) {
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
            if (isNum(b) && Number.isInteger(b.v) && b.v % 2 === 0 && !evenOk) return null;   // even power: ± roots, use the polynomial path
            // an exact exponent (1/3, not 0.3333…) for a whole-number power
            R = C('pow', R, isNum(b) && Number.isInteger(b.v) ? mkFrac(1, b.v) : C('div', N(1), b));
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
  function parseRadix(digits, r) {
    if (!(r >= 2 && r <= 36)) throw new CalcError('Radix must be 2–36');
    const [ip, fp = ''] = digits.toLowerCase().split('.');
    const val = (ch) => { const d = parseInt(ch, 36); if (!(d < r)) throw new CalcError(`"${ch}" isn't a base-${r} digit`); return d; };
    let v = 0;
    for (const ch of ip) v = v * r + val(ch);
    let scale = 1 / r;
    for (const ch of fp) { v += val(ch) * scale; scale /= r; }
    return v;
  }
  function tokenize(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      const rad = /^(\d+)#([0-9A-Za-z]+(?:\.[0-9A-Za-z]*)?)/.exec(src.slice(i));
      if (rad) { toks.push({ t: 'num', v: parseRadix(rad[2], Number(rad[1])) }); i += rad[0].length; continue; }
      const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (num) { toks.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue; }
      const id = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i));
      if (id) { toks.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
      const dollars = /^\$+/.exec(src.slice(i));
      if (dollars) { toks.push({ t: 'stk', v: dollars[0].length }); i += dollars[0].length; continue; }
      if (src.startsWith('+/-', i)) { toks.push({ t: '+/-' }); i += 3; continue; }
      if (ch === '±') { toks.push({ t: '+/-' }); i++; continue; }
      if ('+-*/^%(),!=[];:'.includes(ch)) { toks.push({ t: ch }); i++; continue; }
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
  // Close brackets the user left open at the end ("[1, 2" → "[1, 2]"); handy on a phone.
  function autoClose(src) {
    const open = [];
    for (const ch of src) {
      if (ch === '(' || ch === '[') open.push(ch === '(' ? ')' : ']');
      else if ((ch === ')' || ch === ']') && open.length && open[open.length - 1] === ch) open.pop();
    }
    return src + open.reverse().join('');
  }
  function parse(src) {
    const toks = tokenize(autoClose(src));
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
      while (peek() && (peek().t === '+' || peek().t === '-' || peek().t === '+/-')) {
        const op = next().t;
        node = C(op === '+' ? 'add' : op === '-' ? 'sub' : 'errform', node, term());
      }
      return node;
    }
    function term() {
      let node = unary();
      for (;;) {
        const tok = peek();
        if (!tok) break;
        if (OPS[tok.t]) { next(); node = C(OPS[tok.t], node, unary()); }
        else if (tok.t === 'num' || tok.t === 'id' || tok.t === '(' || tok.t === 'stk' || tok.t === '[') node = C('mul', node, unary());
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
      const operand = (t) => t && ['num', 'id', '(', 'stk', '['].includes(t.t);
      for (;;) {
        if (peek() && peek().t === '!') { next(); node = C('fact', node); continue; }
        if (peek() && peek().t === '%' && !operand(toks[p + 1])) { next(); node = C('percent', node); continue; }   // 25%
        break;
      }
      return node;
    }
    function primary() {
      const tok = next();
      if (!tok) throw new CalcError('Unexpected end of formula');
      if (tok.t === 'num') {
        // 1:3 is an exact fraction
        if (peek() && peek().t === ':' && toks[p + 1] && toks[p + 1].t === 'num') {
          next();
          const d = next().v;
          if (!Number.isInteger(tok.v) || !Number.isInteger(d)) throw new CalcError('Fractions need integers, like 1:3');
          return mkFrac(tok.v, d);
        }
        return N(tok.v);
      }
      if (tok.t === 'stk') return { k: 'stk', v: tok.v };
      if (tok.t === '(') {
        const e = expr();
        if (peek() && peek().t === ',') { next(); const im = expr(); expect(')'); return C('cplxof', e, im); }   // (3, 4)
        if (peek() && peek().t === ';') { next(); const th = expr(); expect(')'); return C('polar', e, th); }  // (5; 53.13)
        expect(')');
        return e;
      }
      if (tok.t === '[') {   // [1, 2, 3]   or   [1, 2; 3, 4] for a matrix
        const rows = [[]];
        if (peek() && peek().t === ']') { next(); return VEC([]); }
        for (;;) {
          rows[rows.length - 1].push(top());
          const t = next();
          if (!t) throw new CalcError('Missing ]');
          if (t.t === ']') break;
          if (t.t === ';') { rows.push([]); continue; }
          if (t.t !== ',') throw new CalcError('Expected , or ] in vector');
        }
        return rows.length > 1 ? VEC(rows.map((r) => VEC(r))) : VEC(rows[0]);
      }
      if (tok.t === 'id') {
        if (tok.v === 'sdev' && peek() && peek().t === '(') {   // sdev(x, s) = x +/- s
          next(); const x = expr(); expect(','); const sd = expr(); expect(')');
          return C('errform', x, sd);
        }
        // rad and deg are also unit names, so without parentheses they're plain names (as in Calc)
        if ((tok.v === 'rad' || tok.v === 'deg') && (!peek() || peek().t !== '(')) return V(tok.v);
        if (FUNCS[tok.v] || VFUNCS[tok.v]) {
          if (!peek() || peek().t !== '(') throw new CalcError(`${tok.v} needs parentheses, e.g. ${tok.v}(x)`);
          next();
          const args = [];
          if (peek() && peek().t !== ')') {
            args.push(expr());
            while (peek() && peek().t === ',') { next(); args.push(expr()); }
          }
          expect(')');
          const fn = FUNCS[tok.v] || VFUNCS[tok.v];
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
    const ks = kids(n);
    if (ks) return Math.max(0, ...ks.map(maxStackRef));
    return 0;
  }
  // $-refs → stack values; pi/e/phi → numbers unless in symbolic mode.
  function resolveRefs(n, stack, symbolic) {
    if (n.k === 'stk') {
      if (n.v > stack.length) throw new CalcError(`$ refers past the stack (level ${n.v})`);
      return toNode(stack[stack.length - n.v]);
    }
    if (n.k === 'var' && has(CONSTANTS, n.v) && (!symbolic || n.v === 'i')) return toNode(CONSTANTS[n.v]);
    const ks = kids(n);
    if (ks) return withKids(n, ks.map((a) => resolveRefs(a, stack, symbolic)));
    return n;
  }

  // =====================================================================
  // Display: numbers, Normal / LaTeX / Big (HTML) languages
  // =====================================================================
  const trimExp = (s) => s.replace(/\.?0+e/, 'e').replace('e+', 'e');
  const groupDigits = (s) => s.replace(/^(-?)(\d+)/, (m, sign, int) => sign + int.replace(/\B(?=(\d{3})+(?!\d))/g, ','));

  function formatRadix(x, r, mode) {
    const sign = x < 0 ? '-' : '';
    const a = Math.abs(x);
    let s;
    if (Number.isInteger(a)) s = a.toString(r);
    else {
      const digits = Math.ceil((mode.prec * Math.LN10) / Math.log(r));
      const [ip, fp = ''] = a.toString(r).split('.');
      s = `${ip}.${fp.slice(0, digits)}`.replace(/\.?0+$/, '');
    }
    return `${sign}${r}#${s.toUpperCase()}`;
  }

  function formatNumber(x, mode) {
    if (Number.isNaN(x)) return 'nan';
    if (mode.radix && mode.radix !== 10 && Number.isFinite(x)) return formatRadix(x, mode.radix, mode);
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

  const PREC = { percent: 5, eq: 0, errform: 1, add: 1, sub: 1, mul: 2, div: 2, mod: 2, idiv: 2, neg: 3, pow: 4, fact: 5 };
  function precOf(n) {
    if (n.k === 'num') return n.v < 0 ? 3 : 9;
    if (n.k === 'frac') return n.n < 0 ? 3 : 9;
    if (n.k === 'err') return 1;
    if (n.k === 'call' && n.f in PREC) return PREC[n.f];
    return 9;
  }

  // [real, imaginary] or polar [r, θ] parts, formatted.
  function cplxParts(n, fmtNum) {
    if (fmtNum.polar) {
      const r = Math.hypot(n.re, n.im), t = Math.atan2(n.im, n.re);
      return { polar: true, a: fmtNum(r), b: fmtNum(fmtNum.angle === 'rad' ? t : (t * 180) / Math.PI) };
    }
    return { polar: false, a: fmtNum(n.re), b: fmtNum(n.im) };
  }

  // Normal language: text the parser reads back. Calc style "2 x^2 + 3 x - 1".
  function formulaToString(n, fmtNum) {
    const str = (m) => formulaToString(m, fmtNum);
    const wrap = (m, minPrec) => (precOf(m) < minPrec ? `(${str(m)})` : str(m));
    if (n.k === 'num') return fmtNum(n.v);
    if (n.k === 'var') return n.v;
    if (n.k === 'frac') return `${n.n}:${n.d}`;
    if (n.k === 'err') return `${fmtNum(n.x)} +/- ${fmtNum(n.s)}`;
    if (n.k === 'cplx') { const c = cplxParts(n, fmtNum); return `(${c.a}${c.polar ? ';' : ','} ${c.b})`; }
    if (n.k === 'vec') return `[${n.items.map(str).join(', ')}]`;
    const [a, b] = n.args;
    switch (n.f) {
      case 'errform': return `${wrap(a, 2)} +/- ${wrap(b, 2)}`;
      case 'percent': return `${wrap(a, 6)}%`;
      case 'cplxof': return `(${str(a)}, ${str(b)})`;
      case 'polar': return `(${str(a)}; ${str(b)})`;
      case 'eq':  return `${str(a)} = ${str(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} - ${wrap(b, 2)}`;
      case 'mul': { const L = wrap(a, 2), R = wrap(b, 2); return /^[\d.\-]/.test(R) ? `${L} * ${R}` : `${L} ${R}`; }
      case 'div': return `${wrap(a, 2)} / ${wrap(b, 3)}`;
      case 'mod': return `${wrap(a, 2)} % ${wrap(b, 3)}`;
      case 'idiv': return `${wrap(a, 2)} \\ ${wrap(b, 3)}`;
      case 'neg': return isCall(a, 'mul') || isCall(a, 'div') ? `-${str(a)}` : `-${wrap(a, 3)}`;
      case 'pow': return `${wrap(a, 5)}^${b.k === 'frac' ? `(${str(b)})` : wrap(b, 3)}`;   // x^(1:3), not x^1:3
      case 'fact': return `${wrap(a, 6)}!`;
      default: return `${n.f}(${n.args.map(str).join(', ')})`;
    }
  }

  const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda',
    'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'];
  const GREEK_CHARS = 'αβγδεζηθικλμνξπρστυφχψω';
  const LATEX_FN = { sin: '\\sin', cos: '\\cos', tan: '\\tan', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
    sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', gcd: '\\gcd', min: '\\min', max: '\\max',
    gamma: '\\Gamma', beta: '\\mathrm{B}', erf: '\\operatorname{erf}', erfc: '\\operatorname{erfc}' };

  function numToLatex(s) {
    const m = /^(-?[\d.,]+)e(-?\d+)$/.exec(s);
    return m ? `${m[1]} \\times 10^{${m[2]}}` : s;
  }

  function formulaToLatex(n, fmtNum) {
    const L = (m) => formulaToLatex(m, fmtNum);
    const wrap = (m, minPrec) => (precOf(m) < minPrec ? `\\left(${L(m)}\\right)` : L(m));
    if (n.k === 'num') return numToLatex(fmtNum(n.v));
    if (n.k === 'var') return GREEK.includes(n.v) ? `\\${n.v}` : n.v.length > 1 ? `\\mathrm{${n.v}}` : n.v;
    if (n.k === 'frac') return `${n.n < 0 ? '-' : ''}\\frac{${Math.abs(n.n)}}{${n.d}}`;
    if (n.k === 'err') return `${numToLatex(fmtNum(n.x))} \\pm ${numToLatex(fmtNum(n.s))}`;
    if (n.k === 'cplx') {
      const c = cplxParts(n, fmtNum);
      if (c.polar) return `${numToLatex(c.a)} \\angle ${numToLatex(c.b)}${fmtNum.angle === 'rad' ? '' : '^{\\circ}'}`;
      if (n.re === 0) return `${numToLatex(c.b)} i`;
      return n.im < 0 ? `${numToLatex(c.a)} - ${numToLatex(fmtNum(-n.im))} i` : `${numToLatex(c.a)} + ${numToLatex(c.b)} i`;
    }
    if (n.k === 'vec') {
      if (isMat(n)) return `\\begin{bmatrix} ${n.items.map((r) => r.items.map(L).join(' & ')).join(' \\\\ ')} \\end{bmatrix}`;
      return `\\left[ ${n.items.map(L).join(', ')} \\right]`;
    }
    const [a, b] = n.args;
    const args = () => `\\left(${n.args.map(L).join(', ')}\\right)`;
    switch (n.f) {
      case 'cplxof': return `\\left(${L(a)}, ${L(b)}\\right)`;
      case 'errform': return `${wrap(a, 2)} \\pm ${wrap(b, 2)}`;
      case 'percent': return `${wrap(a, 6)}\\%`;
      case 'polar': return `${L(a)} \\angle ${L(b)}`;
      case 'eq':  return `${L(a)} = ${L(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} - ${wrap(b, 2)}`;
      case 'mul': { const A = wrap(a, 2), B = wrap(b, 2); return /^[\d.\-]/.test(B) ? `${A} \\cdot ${B}` : B.startsWith('\\mathrm') ? `${A}\\,${B}` : `${A} ${B}`; }   // 1080\,GB: units get a thin space
      case 'div': return `\\frac{${L(a)}}{${L(b)}}`;
      case 'mod': return `${wrap(a, 2)} \\bmod ${wrap(b, 3)}`;
      case 'idiv': return `\\left\\lfloor \\frac{${L(a)}}{${L(b)}} \\right\\rfloor`;
      case 'neg': return isCall(a, 'mul') || isCall(a, 'div') ? `-${L(a)}` : `-${wrap(a, 3)}`;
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
    if (n.k === 'err') return `${esc(fmtNum(n.x)).replace(/^-/, '−')} ± ${esc(fmtNum(n.s))}`;
    if (n.k === 'frac') return `${n.n < 0 ? '−' : ''}<span class="f-frac"><span>${Math.abs(n.n)}</span><span>${n.d}</span></span>`;
    if (n.k === 'cplx') {
      const c = cplxParts(n, fmtNum);
      const num = (t) => esc(t).replace(/^-/, '−');
      if (c.polar) return `${num(c.a)}∠${num(c.b)}${fmtNum.angle === 'rad' ? '' : '°'}`;
      if (n.re === 0) return `${num(c.b)}<i>i</i>`;
      return n.im < 0 ? `${num(c.a)} − ${esc(fmtNum(-n.im))}<i>i</i>` : `${num(c.a)} + ${num(c.b)}<i>i</i>`;
    }
    if (n.k === 'vec') {
      if (isMat(n)) {
        const rows = n.items.map((r) => `<tr>${r.items.map((x) => `<td>${H(x)}</td>`).join('')}</tr>`).join('');
        return `<span class="f-mat"><table>${rows}</table></span>`;
      }
      return `[${n.items.map(H).join(', ')}]`;
    }
    const [a, b] = n.args;
    const fn = (name) => `<span class="f-fn">${esc(name)}</span><span class="f-p">(</span>${n.args.map(H).join(', ')}<span class="f-p">)</span>`;
    switch (n.f) {
      case 'cplxof': return `(${H(a)}, ${H(b)})`;
      case 'errform': return `${wrap(a, 2)} ± ${wrap(b, 2)}`;
      case 'percent': return `${wrap(a, 6)}%`;
      case 'polar': return `${H(a)}∠${H(b)}`;
      case 'eq':  return `${H(a)} = ${H(b)}`;
      case 'add': return `${wrap(a, 1)} + ${wrap(b, 1)}`;
      case 'sub': return `${wrap(a, 1)} − ${wrap(b, 2)}`;
      case 'mul': { const A = wrap(a, 2), B = wrap(b, 2); return isNum(b) || precOf(b) === 3 ? `${A}·${B}` : `${A}&thinsp;${B}`; }
      case 'div': return `<span class="f-frac"><span>${H(a)}</span><span>${H(b)}</span></span>`;
      case 'mod': return `${wrap(a, 2)} mod ${wrap(b, 3)}`;
      case 'idiv': return `⌊${H(C('div', a, b))}⌋`;
      case 'neg': return isCall(a, 'mul') || isCall(a, 'div') ? `−${H(a)}` : `−${wrap(a, 3)}`;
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
      case 'gamma': return fn('Γ');
      case 'beta': return fn('B');
      default: return fn(n.f);
    }
  }

  function numFormatter(mode) {
    const f = (v) => formatNumber(v, mode);
    f.polar = !!mode.polar;
    f.angle = mode.angle;
    return f;
  }
  function format(x, mode) {
    const fmtNum = numFormatter(mode);
    if (mode.lang === 'latex') return isFormula(x) ? formulaToLatex(x, fmtNum) : numToLatex(fmtNum(x));
    return isFormula(x) ? formulaToString(x, fmtNum) : fmtNum(x);
  }

  // =====================================================================
  // The calculator state machine
  // =====================================================================
  const DEFAULT_MODE = { angle: 'deg', fmt: 'norm', prec: 12, digits: 4, lang: 'normal', group: false, symbolic: false, frac: false, polar: false, radix: 10, word: 32, algebraic: false };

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

    get ctx() { return { angle: this.mode.angle, symbolic: this.mode.symbolic, frac: this.mode.frac, word: this.mode.word }; }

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
    snapshot() { return { stack: this.stack.slice(), vars: { ...this.vars }, mode: { ...this.mode } }; }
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
        Object.assign(this, before);   // (mode included; nothing a failed command did survives)
        this.entry = entry;
        this.undoStack.pop();
        throw err;
      }
    }

    // --- number entry ---
    typeChar(ch) {
      if (ch === 'p') {
        if (this.entry && !this.entry.includes('+/-') && /\d/.test(this.entry)) this.entry += ' +/- ';
        return;
      }
      if (this.entry.includes('#')) {     // radix entry: 16#FF
        if (/[0-9A-Za-z.]/.test(ch) && ch.length === 1) this.entry += ch;
        return;
      }
      if (ch === '#') {
        const r = Number(this.entry);
        if (/^\d+$/.test(this.entry) && r >= 2 && r <= 36) this.entry += '#';
        return;
      }
      if (this.entry.includes('+/-')) {   // typing the error part
        const [lhs, rhs] = this.entry.split(' +/- ');
        const save = this.entry;
        this.entry = rhs || '';
        this.typeChar(ch);
        const r = this.entry;
        this.entry = save.includes(' +/- ') ? `${lhs} +/- ${r}` : save;
        return;
      }
      const e = this.entry;
      const [mant, exp] = e.split('e');
      if (ch === ':') {
        if (!/^-?\d+$/.test(e)) return;   // only after a plain integer
        this.entry = e + ':';
        return;
      }
      if (e.includes(':')) { if (/\d/.test(ch)) this.entry = e + ch; return; }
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
      if (this.entry.includes('#')) { this.entry = this.entry.startsWith('-') ? this.entry.slice(1) : '-' + this.entry; return; }
      if (this.entry.includes(' +/- ')) {   // while typing the error part, n / _ act on it (e.g. its exponent)
        const [lhs, rhs] = this.entry.split(' +/- ');
        if (rhs) { this.entry = rhs; this.negateEntry(); this.entry = `${lhs} +/- ${this.entry}`; }
        return;
      }
      const e = this.entry;
      const idx = e.indexOf('e');
      if (e.includes(':')) { this.entry = e.startsWith('-') ? e.slice(1) : '-' + e; return; }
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
      if (s.includes('#')) {
        const [r, digits] = s.replace(/^-/, '').split('#');
        this.entry = '';
        if (!digits) return false;
        const v = parseRadix(digits, Number(r));
        this.stack.push(s.startsWith('-') ? -v : v);
        return true;
      }
      if (s.includes('+/-')) {
        const [a, b] = s.split('+/-').map((t) => t.trim().replace(/e-?$/, ''));
        this.entry = '';
        if (!a || Number.isNaN(Number(a))) return false;
        this.stack.push(fromNode(b && !Number.isNaN(Number(b)) ? mkErr(Number(a), Number(b)) : N(Number(a))));
        return true;
      }
      if (s.includes(':')) {
        const [a, b] = s.split(':');
        this.entry = '';
        if (!b) { this.stack.push(Number(a)); return true; }
        this.stack.push(fromNode(mkFrac(Number(a), Number(b))));
        return true;
      }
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
      const fn = FUNCS[fname] || VFUNCS[fname];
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
    // s l: give several variables values at once (name = value, …) in the formula on top, without storing them.
    // If no free variables are left, the result is worked out as a number.
    letVars(assign) {
      const env = {};
      for (const [name, src] of assign) { Calc.checkName(name); env[name] = simplify(parse(src), this.ctx); }
      const toNum = (r) => {
        if ([...freeVars(r)].some((v) => !has(CONSTANTS, v))) return r;
        let x; try { x = numeric(r, {}, this.ctx); } catch (_) { return r; }
        return typeof x === 'number' && Number.isFinite(x) ? { k: 'num', v: x } : r;
      };
      this.mapTop((t) => {
        const r = simplify(substitute(t, env), this.ctx);
        // an equation such as  r = (355 / (4 pi))^(1/3): work out each side that has no variables left
        // ... and inside a vector, e.g. the [x = …, y = …] that a S gives for a system
        const fin = (n) => (n.k === 'vec' ? { ...n, items: n.items.map(fin) }
          : n.k === 'call' && n.f === 'eq' ? { ...n, args: n.args.map(toNum) } : toNum(n));
        return fin(r);
      });
    }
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
      this.mapTop((t) => simplify(distribute(simplify(integrate(t, x, this.ctx), this.ctx), this.ctx), this.ctx));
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
    // --- vectors (v / V) ---
    takeCount(n, what) {
      if (!Number.isInteger(n) || n < 0) throw new CalcError(`${what}: need a non-negative whole number`);
      return n;
    }
    pack(n) {                                                                                 // v p
      this.transact(() => {
        this.commitEntry();
        this.takeCount(n, 'Pack');
        this.need(n);
        const items = this.stack.splice(this.stack.length - n, n).map(toNode);
        this.stack.push(VEC(items));
      });
    }
    unpack() {                                                                                // v u
      this.transact(() => {
        this.commitEntry();
        const t = this.top();
        if (!isFormula(t) || t.k !== 'vec') throw new CalcError('Top of stack is not a vector');
        this.stack.pop();
        this.stack.push(...t.items.map(fromNode));
      });
    }
    buildVector(n) {                                                                          // v b
      this.transact(() => {
        this.commitEntry();
        this.takeCount(n, 'Build');
        const x = toNode(this.top());
        this.setTop(VEC(Array.from({ length: n }, () => x)));
      });
    }
    pushVFunc(name, n) {   // v x (index), v i (identity)
      this.takeCount(n, name);
      this.push(fromNode(simplify(C(name, N(n)), this.ctx)));
    }
    part(kind, n) {                                                                           // v r, v c
      this.mapTop((t) => {
        if (!isVec(t)) throw new CalcError('Top of stack is not a vector');
        if (kind === 'row' || !isMat(t)) {
          if (n < 1 || n > t.items.length) throw new CalcError(`No element ${n}`);
          return t.items[n - 1];
        }
        if (n < 1 || n > t.items[0].items.length) throw new CalcError(`No column ${n}`);
        return VEC(t.items.map((r) => r.items[n - 1]));
      });
    }
    // V R: reduce a vector with a binary function, e.g. + → sum
    reduceTop(fname) {
      if (!FUNCS[fname] || FUNCS[fname].n !== 2) throw new CalcError(`${fname} is not a two-argument function`);
      this.mapTop((t) => {
        if (!isVec(t) || !t.items.length) throw new CalcError('Top of stack is not a vector');
        return t.items.reduce((acc, x) => simplify(C(fname, acc, x), this.ctx));
      });
    }
    // V M: apply a one-argument function to every element
    mapVector(fname) {
      if (!FUNCS[fname] || FUNCS[fname].n !== 1) throw new CalcError(`${fname} is not a one-argument function`);
      this.mapTop((t) => {
        if (!isVec(t)) throw new CalcError('Top of stack is not a vector');
        return deepMap(t, (x) => simplify(C(fname, x), this.ctx));
      });
    }

    // --- percentages ---
    percentTop() {                                                                            // M-%
      this.mapTop((t) => C('percent', t));
    }
    toPercentTop() {                                                                          // c %
      this.mapTop((t) => C('percent', simplify(C('mul', t, N(100)), this.ctx)));
    }
    percentChange() {                                                                         // b %
      this.transact(() => {
        this.commitEntry(); this.need(2);
        const [oldV, newV] = this.stack.splice(-2, 2).map(toNode);
        this.stack.push(fromNode(C('percent', simplify(C('mul', C('div', C('sub', newV, oldV), oldV), N(100)), this.ctx))));
      });
    }

    // --- conversions (c) ---
    floatTop() { this.mapTop((t) => floatify(t)); }                                         // c f
    fractionTop() {                                                                           // c F
      this.mapTop((t) => deepMap(t, (x) => (x.k === 'num' ? toFraction(x.v) : x)));
    }
    cleanTop() {                                                                              // c c
      const p = Math.max(1, this.mode.prec - 2);
      // Entries negligible next to the largest one in the same vector/complex number become 0.
      this.mapTop((t) => {
        let big = 0;
        deepMap(t, (x) => { if (x.k === 'num') big = Math.max(big, Math.abs(x.v)); if (x.k === 'cplx') big = Math.max(big, Math.abs(x.re), Math.abs(x.im)); return x; });
        const tiny = t.k === 'num' ? 0 : big * Math.pow(10, -p);
        const clean = (v) => (Math.abs(v) < tiny ? 0 : Number(v.toPrecision(p)));
        return deepMap(t, (x) => {
        if (x.k === 'num') return N(clean(x.v));
        if (x.k === 'cplx') {
          const m = Math.max(Math.abs(x.re), Math.abs(x.im)) * Math.pow(10, -p);
          return mkC(Math.abs(x.re) < m ? 0 : clean(x.re), Math.abs(x.im) < m ? 0 : clean(x.im));
        }
        return x;
        });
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
      const fmtNum = numFormatter(this.mode);
      return isFormula(x) ? formulaToHTML(x, fmtNum) : formulaToHTML(N(x), fmtNum);
    }
    tex(x) { return format(x, { ...this.mode, lang: 'latex' }); }   // for the 2-D pretty display
    exact(x) { return isFormula(x) ? formulaToString(x, String) : String(x); }
    modeString() {
      const m = this.mode;
      const fmt = m.fmt === 'norm' ? (m.prec === 12 ? '' : `Norm ${m.prec}`) : `${{ fix: 'Fix', sci: 'Sci', eng: 'Eng' }[m.fmt]} ${m.digits}`;
      const lang = { normal: '', latex: 'LaTeX', big: 'Big' }[m.lang];
      const radix = m.radix && m.radix !== 10 ? ({ 2: 'Bin', 8: 'Oct', 16: 'Hex' }[m.radix] || `Radix${m.radix}`) : '';
      return [m.algebraic && 'Alg', m.angle === 'deg' ? 'Deg' : 'Rad', m.symbolic && 'Symb', m.frac && 'Frac', m.polar && 'Polar', radix, m.word !== 32 && `w${m.word}`, fmt, m.group && 'Group', lang]
        .filter(Boolean).join(' ');
    }
  }

  const api = {
    Calc, CalcError, parse, simplify, numeric, mkErr, substitute, freeVars, hasVar, solveVars, fromPoly, polyRealRoots, findRoot, parseRadix, mkFrac, toFraction, VFUNCS, lgamma, beta, betaI, gammaP, gammaQ, erfc, derivative, integrate, expand, solve, toPoly, format, formatNumber,
    formulaToString, formulaToLatex, formulaToHTML, isFormula, isPrime, primeFactors,
    FUNCS, VARIANTS, CONSTANTS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
