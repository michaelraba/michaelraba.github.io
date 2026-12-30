/* probability.js — Calc's probability distributions (k B, k C, k F, k N, k P, k T) and
 * number-theory functions (k n, k t, k m, k d, k s, k b, k e).
 *
 * As in Calc:
 *   utpX = upper tail, ltpX = lower tail (I k X).  In formulas the random variable comes first:
 *   utpn(x, mean, sd); on the stack it is pushed last (mean, sd, x  k N).
 *   Discrete upper tails include x: utpb(x, n, p) = P(X ≥ x), utpp(n, mean) = P(N ≥ n).
 *   utpt(t, v) is Calc's two-sided value P(|T| > t)  (so utpt(0, v) = 1).
 * Extension (not in Calc): H k X gives the inverse of the upper tail — the critical value x
 * with utpX(x, …) = p — e.g. 10 RET 0.05 H k T → 2.228 (two-sided 95 % t value, 10 d.o.f.).
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.CalcEngine;
  const { Calc, CalcError, FUNCS, VARIANTS, betaI, gammaP, gammaQ, erfc, lgamma, isPrime, primeFactors, mkFrac, simplify } = E;

  const need = (ok, msg) => { if (!ok) throw new CalcError(msg); };
  const posInt = (n, what) => need(Number.isInteger(n) && n >= 0, `${what} must be a whole number ≥ 0`);

  // ---------- upper / lower tails ----------
  const DIST = {
    // normal: x, mean, sd
    n: { args: ['x', 'mean', 'sd'],
      utp: (x, m, s) => { need(s > 0, 'Standard deviation must be > 0'); return 0.5 * erfc((x - m) / (s * Math.SQRT2)); },
      ltp: (x, m, s) => { need(s > 0, 'Standard deviation must be > 0'); return 0.5 * erfc(-(x - m) / (s * Math.SQRT2)); } },
    // chi-square: x, degrees of freedom
    c: { args: ['x', 'dof'],
      utp: (x, v) => { need(v > 0, 'Degrees of freedom must be > 0'); return x <= 0 ? 1 : gammaQ(v / 2, x / 2); },
      ltp: (x, v) => { need(v > 0, 'Degrees of freedom must be > 0'); return x <= 0 ? 0 : gammaP(v / 2, x / 2); } },
    // Student t (two-sided, as Calc): t, dof
    t: { args: ['t', 'dof'],
      utp: (t, v) => { need(v > 0, 'Degrees of freedom must be > 0'); return betaI(v / (v + t * t), v / 2, 0.5); },
      ltp: (t, v) => { need(v > 0, 'Degrees of freedom must be > 0'); return t === 0 ? 0 : betaI((t * t) / (v + t * t), 0.5, v / 2); } },
    // F: F, numerator dof, denominator dof
    f: { args: ['F', 'v1', 'v2'],
      utp: (F, a, b) => { need(a > 0 && b > 0, 'Degrees of freedom must be > 0'); return F <= 0 ? 1 : betaI(b / (b + a * F), b / 2, a / 2); },
      ltp: (F, a, b) => { need(a > 0 && b > 0, 'Degrees of freedom must be > 0'); return F <= 0 ? 0 : betaI((a * F) / (b + a * F), a / 2, b / 2); } },
    // binomial: x successes or more, n trials, probability p
    b: { args: ['x', 'n', 'p'],
      utp: (x, n, p) => {
        need(p >= 0 && p <= 1, 'p must be between 0 and 1'); posInt(n, 'n');
        x = Math.ceil(x);
        if (x <= 0) return 1;
        if (x > n) return 0;
        return p === 0 ? 0 : p === 1 ? 1 : betaI(p, x, n - x + 1);
      },
      ltp: (x, n, p) => 1 - DIST.b.utp(x, n, p) },
    // Poisson: n events or more, mean
    p: { args: ['n', 'mean'],
      utp: (k, m) => { need(m > 0, 'Mean must be > 0'); k = Math.ceil(k); return k <= 0 ? 1 : gammaP(k, m); },
      ltp: (k, m) => { need(m > 0, 'Mean must be > 0'); k = Math.ceil(k); return k <= 0 ? 0 : gammaQ(k, m); } },
  };

  // Inverse of the upper tail: x with utp(x, …) = p (bisection on a monotone function, then polish).
  function inverseUtp(letter, p, params) {
    need(p > 0 && p < 1, 'Probability must be between 0 and 1');
    const f = (x) => DIST[letter].utp(x, ...params) - p;   // decreasing in x
    let lo, hi;
    if (letter === 'n') { const [m, s] = params; lo = m - 40 * s; hi = m + 40 * s; }
    else { lo = 0; hi = 1; while (f(hi) > 0 && hi < 1e12) hi *= 2; }
    for (let i = 0; i < 300 && hi - lo > 1e-15 * Math.max(1, Math.abs(hi)); i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  for (const [L, d] of Object.entries(DIST)) {
    FUNCS[`utp${L}`] = { n: d.args.length, f: (...a) => d.utp(...a.slice(0, d.args.length)) };
    FUNCS[`ltp${L}`] = { n: d.args.length, f: (...a) => d.ltp(...a.slice(0, d.args.length)) };
    if (L !== 'b' && L !== 'p')   // continuous ones have a well-defined inverse
      FUNCS[`inv${L}`] = { n: d.args.length, f: (...a) => inverseUtp(L, a[0], a.slice(1, d.args.length)) };
    VARIANTS[`utp${L}`] = { I: `ltp${L}`, ...(L !== 'b' && L !== 'p' ? { H: `inv${L}` } : {}) };
  }

  // ---------- number theory ----------
  function nextPrime(n, dir) {
    need(Number.isFinite(n), 'Need a number');
    let k = dir > 0 ? Math.floor(n) + 1 : Math.ceil(n) - 1;
    if (dir < 0 && k < 2) throw new CalcError('No prime below that');
    while (!isPrime(k)) k += dir;
    return k;
  }
  function totient(n) {
    posInt(n, 'n'); need(n >= 1, 'n must be ≥ 1');
    if (n === 1) return 1;
    let r = n;
    for (const p of new Set(primeFactors(n))) r = (r / p) * (p - 1);
    return r;
  }
  function moebius(n) {
    posInt(n, 'n'); need(n >= 1, 'n must be ≥ 1');
    if (n === 1) return 1;
    const f = primeFactors(n);
    return new Set(f).size !== f.length ? 0 : f.length % 2 ? -1 : 1;
  }
  function doubleFactorial(n) {
    posInt(n, 'n');
    let r = 1;
    for (let k = n; k > 1; k -= 2) r *= k;
    return r;
  }
  // Stirling numbers: first kind (unsigned: permutations of n with m cycles), second kind (partitions into m sets)
  function stirling(n, m, kind) {
    posInt(n, 'n'); posInt(m, 'm');
    let row = [1n];
    for (let i = 1; i <= n; i++) {
      const nx = new Array(i + 1).fill(0n);
      for (let k = 1; k <= i; k++) {
        const a = row[k - 1] || 0n, b = row[k] || 0n;
        nx[k] = kind === 1 ? a + BigInt(i - 1) * b : a + BigInt(k) * b;
      }
      row = nx;
    }
    return Number(row[m] || 0n);
  }
  // exact rationals with BigInt
  const bg = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
  const rat = (n, d) => { if (d < 0n) { n = -n; d = -d; } const g = bg(n, d) || 1n; return [n / g, d / g]; };
  const toNode = ([n, d]) => (d === 1n ? Number(n) : Number.isSafeInteger(Number(n)) && Number.isSafeInteger(Number(d)) ? mkFrac(Number(n), Number(d)) : Number(n) / Number(d));
  function bernoulli(n) {   // Akiyama–Tanigawa, B1 = −1/2 (as Calc)
    posInt(n, 'n'); need(n <= 200, 'n up to 200');
    if (n === 1) return [-1n, 2n];
    if (n % 2 && n > 1) return [0n, 1n];
    const a = [];
    for (let m = 0; m <= n; m++) {
      a[m] = [1n, BigInt(m + 1)];
      for (let j = m; j >= 1; j--) {
        const [p, q] = a[j - 1], [r, s] = a[j];
        a[j - 1] = rat(BigInt(j) * (p * s - r * q), q * s);
      }
    }
    return a[0];
  }
  function euler(n) {
    posInt(n, 'n'); need(n <= 200, 'n up to 200');
    if (n % 2) return 0n;
    const e = [1n];
    const C = (a, b) => { let r = 1n; for (let i = 1n; i <= b; i++) r = (r * (a - b + i)) / i; return r; };
    for (let m = 2; m <= n; m += 2) {
      let s = 0n;
      for (let k = 0; k < m; k += 2) s += C(BigInt(m), BigInt(k)) * e[k];
      e[m] = -s;
    }
    return e[n];
  }

  Object.assign(FUNCS, {
    nextprime: { n: 1, f: (x) => nextPrime(x, 1) },
    prevprime: { n: 1, f: (x) => nextPrime(x, -1) },
    totient:   { n: 1, f: totient },
    moebius:   { n: 1, f: moebius },
    dfact:     { n: 1, f: doubleFactorial },
    stir1:     { n: 2, f: (n, m) => stirling(n, m, 1) },
    stir2:     { n: 2, f: (n, m) => stirling(n, m, 2) },
    euler:     { n: 1, f: (n) => Number(euler(n)) },
  });
  VARIANTS.nextprime = { I: 'prevprime' };
  VARIANTS.stir1 = { H: 'stir2' };

  // ---------- Calc methods ----------
  const P = Calc.prototype;
  // k X: the random variable is on top of the stack, the parameters below it (Calc's order).
  P.applyDist = function (letter) {
    const base = `utp${letter}`;
    const name = this.resolve(base);
    const n = FUNCS[name].n;
    this.transact(() => {
      this.commitEntry();
      this.need(n);
      const args = this.stack.splice(this.stack.length - n, n);
      const ordered = [args[n - 1], ...args.slice(0, n - 1)];   // x first, as in utpn(x, m, s)
      const node = simplify({ k: 'call', f: name, args: ordered.map((a) => (typeof a === 'object' ? a : { k: 'num', v: a })) }, this.ctx);
      this.lastArgs = args;
      this.stack.push(node.k === 'num' ? node.v : node);
    });
    return name;
  };
  P.bernoulliTop = function () {
    this.mapTop((t) => {
      need(t.k === 'num', 'Need a whole number');
      const v = toNode(bernoulli(t.v));
      return typeof v === 'object' ? v : { k: 'num', v };
    });
  };

  const api = { DIST, inverseUtp, bernoulli, euler, stirling, totient, moebius, nextPrime };
  E.Probability = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcProbability = api;
})(typeof window !== 'undefined' ? window : globalThis);
