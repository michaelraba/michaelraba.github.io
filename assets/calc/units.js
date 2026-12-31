/* units.js — Calc's units: a unit is just a variable in a formula (2 ft*lbf),
 * and the u commands convert (u c), simplify (u s), go to SI base units (u b), etc.
 * Factors are exact SI definitions (NIST SP 811) where one exists.
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.CalcEngine;
  const { Calc, CalcError, simplify } = E;

  const N = (v) => ({ k: 'num', v });
  const V = (v) => ({ k: 'var', v });
  const C = (f, ...args) => ({ k: 'call', f, args });
  const isFormula = (x) => typeof x === 'object' && x !== null;
  const toNode = (x) => (isFormula(x) ? x : N(x));
  const fromNode = (n) => (n.k === 'num' ? n.v : n);

  // dimension exponents: [m, kg, s, A, K, mol, cd, bit] (information gets its own dimension, so B and bit convert)
  const BASE = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd', 'bit'];
  const D = (m = 0, kg = 0, s = 0, A = 0, K = 0, mol = 0, cd = 0, bit = 0) => [m, kg, s, A, K, mol, cd, bit];
  const NONE = D();

  const lbf = 4.4482216152605, lb = 0.45359237, ft = 0.3048, inch = 0.0254, gal = 3.785411784e-3, mi = 1609.344;

  // name: [factor to SI, dims, description, prefixable]
  const TABLE = {
    Length: {
      m: [1, D(1), 'meter', true], in: [inch, D(1), 'inch'], ft: [ft, D(1), 'foot'], yd: [0.9144, D(1), 'yard'],
      mi: [mi, D(1), 'mile'], nmi: [1852, D(1), 'nautical mile'], mil: [inch / 1000, D(1), 'thousandth of an inch'],
      mu: [1e-6, D(1), 'micron'], Ang: [1e-10, D(1), 'angstrom'], au: [149597870700, D(1), 'astronomical unit'],
      lyr: [9460730472580800, D(1), 'light year'], pc: [3.0856775814913673e16, D(1), 'parsec'],
    },
    Area: { hect: [1e4, D(2), 'hectare'], acre: [4046.8564224, D(2), 'acre'], barn: [1e-28, D(2), 'barn'] },
    Volume: {
      L: [1e-3, D(3), 'liter', true], gal: [gal, D(3), 'US gallon'], qt: [gal / 4, D(3), 'US quart'],
      pt: [gal / 8, D(3), 'US pint'], cup: [gal / 16, D(3), 'US cup'], floz: [gal / 128, D(3), 'US fluid ounce'],
      tbsp: [gal / 256, D(3), 'tablespoon'], tsp: [gal / 768, D(3), 'teaspoon'], galUK: [4.54609e-3, D(3), 'imperial gallon'],
      cc: [1e-6, D(3), 'cubic centimeter'],
    },
    Time: {
      s: [1, D(0, 0, 1), 'second', true], min: [60, D(0, 0, 1), 'minute'], hr: [3600, D(0, 0, 1), 'hour'],
      day: [86400, D(0, 0, 1), 'day'], wk: [604800, D(0, 0, 1), 'week'], yr: [31557600, D(0, 0, 1), 'year (365.25 d)'],
      Hz: [1, D(0, 0, -1), 'hertz', true],
    },
    Speed: {
      mph: [mi / 3600, D(1, 0, -1), 'miles per hour'], kph: [1000 / 3600, D(1, 0, -1), 'km per hour'],
      knot: [1852 / 3600, D(1, 0, -1), 'knot'], c: [299792458, D(1, 0, -1), 'speed of light'],
      ga: [9.80665, D(1, 0, -2), 'standard gravity (acceleration)'],
    },
    Mass: {
      g: [1e-3, D(0, 1), 'gram', true], lb: [lb, D(0, 1), 'pound (mass)'], oz: [lb / 16, D(0, 1), 'ounce'],
      ton: [2000 * lb, D(0, 1), 'short ton'], t: [1000, D(0, 1), 'metric ton'], slug: [lbf / ft, D(0, 1), 'slug'],
      grain: [6.479891e-5, D(0, 1), 'grain'],
    },
    Force: {
      N: [1, D(1, 1, -2), 'newton', true], dyn: [1e-5, D(1, 1, -2), 'dyne'], lbf: [lbf, D(1, 1, -2), 'pound force'],
      kgf: [9.80665, D(1, 1, -2), 'kilogram force'], kip: [1000 * lbf, D(1, 1, -2), 'kip (1000 lbf)'],
      ozf: [lbf / 16, D(1, 1, -2), 'ounce force'],
    },
    Energy: {
      J: [1, D(2, 1, -2), 'joule', true], erg: [1e-7, D(2, 1, -2), 'erg'], cal: [4.1868, D(2, 1, -2), 'calorie (IT)', true],
      calth: [4.184, D(2, 1, -2), 'thermochemical calorie'], Cal: [4186.8, D(2, 1, -2), 'food Calorie'],
      Btu: [1055.05585262, D(2, 1, -2), 'British thermal unit (IT)'], eV: [1.602176634e-19, D(2, 1, -2), 'electron volt', true],
    },
    Power: {
      W: [1, D(2, 1, -3), 'watt', true], hp: [745.69987158227022, D(2, 1, -3), 'horsepower (mechanical)'],
      hpm: [735.49875, D(2, 1, -3), 'metric horsepower'],
    },
    Pressure: {
      Pa: [1, D(-1, 1, -2), 'pascal', true], bar: [1e5, D(-1, 1, -2), 'bar', true], atm: [101325, D(-1, 1, -2), 'atmosphere'],
      psi: [lbf / inch ** 2, D(-1, 1, -2), 'pound per square inch'], ksi: [1000 * lbf / inch ** 2, D(-1, 1, -2), '1000 psi'],
      torr: [101325 / 760, D(-1, 1, -2), 'torr'], mmHg: [133.322387415, D(-1, 1, -2), 'mm of mercury'],
      inHg: [3386.389, D(-1, 1, -2), 'inch of mercury'], inH2O: [249.08891, D(-1, 1, -2), 'inch of water'],
    },
    Electrical: {
      A: [1, D(0, 0, 0, 1), 'ampere', true], C: [1, D(0, 0, 1, 1), 'coulomb', true], V: [1, D(2, 1, -3, -1), 'volt', true],
      ohm: [1, D(2, 1, -3, -2), 'ohm', true], S: [1, D(-2, -1, 3, 2), 'siemens', true], F: [1, D(-2, -1, 4, 2), 'farad', true],
      H: [1, D(2, 1, -2, -2), 'henry', true], T: [1, D(0, 1, -2, -1), 'tesla', true], Wb: [1, D(2, 1, -2, -1), 'weber', true],
    },
    Temperature: {
      K: [1, D(0, 0, 0, 0, 1), 'kelvin', true], degC: [1, D(0, 0, 0, 0, 1), 'degree Celsius (u t for absolute)'],
      degF: [5 / 9, D(0, 0, 0, 0, 1), 'degree Fahrenheit (u t for absolute)'], degR: [5 / 9, D(0, 0, 0, 0, 1), 'degree Rankine'],
    },
    Angle: {
      rad: [1, NONE, 'radian'], deg: [Math.PI / 180, NONE, 'degree'], arcmin: [Math.PI / 10800, NONE, 'arc minute'],
      arcsec: [Math.PI / 648000, NONE, 'arc second'], grad: [Math.PI / 200, NONE, 'grad'], rev: [2 * Math.PI, NONE, 'revolution'],
      rpm: [2 * Math.PI / 60, D(0, 0, -1), 'revolutions per minute'],
    },
    Information: {   // decimal prefixes (kB = 1000 B, Mbit, Gbps); the binary ones are their own units
      bit: [1, D(0, 0, 0, 0, 0, 0, 0, 1), 'bit', true], B: [8, D(0, 0, 0, 0, 0, 0, 0, 1), 'byte (8 bits)', true],
      KiB: [8 * 1024, D(0, 0, 0, 0, 0, 0, 0, 1), 'kibibyte (1024 B)'], MiB: [8 * 1024 ** 2, D(0, 0, 0, 0, 0, 0, 0, 1), 'mebibyte'],
      GiB: [8 * 1024 ** 3, D(0, 0, 0, 0, 0, 0, 0, 1), 'gibibyte'], TiB: [8 * 1024 ** 4, D(0, 0, 0, 0, 0, 0, 0, 1), 'tebibyte'],
      bps: [1, D(0, 0, -1, 0, 0, 0, 0, 1), 'bit per second', true],
    },
    Other: {
      mol: [1, D(0, 0, 0, 0, 0, 1), 'mole', true], cd: [1, D(0, 0, 0, 0, 0, 0, 1), 'candela', true],
      Nav: [6.02214076e23, D(0, 0, 0, 0, 0, -1), 'Avogadro constant'],
    },
  };
  const UNITS = {};
  for (const [cat, list] of Object.entries(TABLE)) for (const [name, [f, d, desc, pre]] of Object.entries(list)) UNITS[name] = { f, d, desc, pre: !!pre, cat };

  const PREFIX = { Y: 1e24, Z: 1e21, E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 1e1, D: 1e1,
    d: 1e-1, c: 1e-2, m: 1e-3, u: 1e-6, 'µ': 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, a: 1e-18, z: 1e-21, y: 1e-24 };
  const TEMPS = { K: [1, 0], degC: [1, 273.15], degF: [5 / 9, 459.67 * 5 / 9], degR: [5 / 9, 0] };   // K = a·v + b

  // Look up a unit, with SI prefixes on prefixable units (km, MPa, mL, µs …). Returns { f, d } or null.
  function lookup(name, calc) {
    if (calc && calc.userUnits && calc.userUnits[name]) return calc.userUnits[name];
    if (UNITS[name]) return UNITS[name];
    for (const p of ['da', ...Object.keys(PREFIX)]) {
      if (name.length > p.length && name.startsWith(p)) {
        const u = UNITS[name.slice(p.length)];
        if (u && u.pre) return { f: u.f * PREFIX[p], d: u.d, desc: `${p}-${u.desc}` };
      }
    }
    return null;
  }
  const isUnit = (name, calc) => !!lookup(name, calc);

  // Split a product/quotient into a coefficient and unit factors: 2.5 ft*lbf/s → coef 2.5, units [[ft,1],[lbf,1],[s,-1]]
  function analyze(node, calc) {
    const units = [], rest = [];
    (function walk(n, e) {
      if (n.k === 'var' && isUnit(n.v, calc)) { units.push([n.v, e]); return; }
      if (n.k === 'call') {
        const [a, b] = n.args;
        if (n.f === 'mul') { walk(a, e); walk(b, e); return; }
        if (n.f === 'div') { walk(a, e); walk(b, -e); return; }
        if (n.f === 'neg') { rest.push([N(-1), 1]); walk(a, e); return; }
        if (n.f === 'inv') { walk(a, -e); return; }
        if (n.f === 'sqrt') { walk(a, e / 2); return; }
        if (n.f === 'sq') { walk(a, 2 * e); return; }
        if (n.f === 'pow' && b.k === 'num' && unitOnly(a, calc)) { walk(a, e * b.v); return; }
      }
      rest.push([n, e]);
    })(node, 1);
    // combine repeated units: ft ft → ft^2
    const merged = [];
    for (const [u, e] of units) {
      const m = merged.find((x) => x[0] === u);
      if (m) m[1] += e; else merged.push([u, e]);
    }
    const coef = rest.reduce((acc, [n, e]) => C('mul', acc, e === 1 ? n : C('pow', n, N(e))), N(1));
    return { coef: simplify(coef, calc.ctx), units: merged.filter(([, e]) => e !== 0) };
  }
  function unitOnly(n, calc) {
    if (n.k === 'var') return isUnit(n.v, calc);
    if (n.k === 'call' && ['mul', 'div'].includes(n.f)) return n.args.every((a) => unitOnly(a, calc));
    if (n.k === 'call' && n.f === 'pow') return unitOnly(n.args[0], calc) && n.args[1].k === 'num';
    return false;
  }
  function measure(units, calc) {
    let f = 1;
    const d = NONE.slice();
    for (const [u, e] of units) {
      const x = lookup(u, calc);
      f *= Math.pow(x.f, e);
      x.d.forEach((k, i) => { d[i] += k * e; });
    }
    return { f, d: d.map((v) => Math.round(v * 1e9) / 1e9) };
  }
  const sameDims = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  function dimsText(d) {
    const parts = d.map((e, i) => (e ? (e === 1 ? BASE[i] : `${BASE[i]}^${e}`) : '')).filter(Boolean);
    return parts.length ? parts.join(' ') : 'dimensionless';
  }
  function unitsNode(units) {
    const num = units.filter(([, e]) => e > 0), den = units.filter(([, e]) => e < 0);
    const prod = (list, sign) => list.reduce((acc, [u, e]) => {
      const t = Math.abs(e) === 1 ? V(u) : C('pow', V(u), N(sign * e));
      return acc ? C('mul', acc, t) : t;
    }, null);
    const top = prod(num, 1), bot = prod(den, -1);
    if (!bot) return top || N(1);
    return C('div', top || N(1), bot);
  }
  const baseUnits = (d) => d.map((e, i) => [BASE[i], e]).filter(([, e]) => e);

  // Apply fn to each term of a sum (Calc converts sums term by term).
  function eachTerm(n, fn) {
    if (n.k === 'call' && (n.f === 'add' || n.f === 'sub')) return C(n.f, eachTerm(n.args[0], fn), eachTerm(n.args[1], fn));
    if (n.k === 'call' && n.f === 'neg') return C('neg', eachTerm(n.args[0], fn));
    if (n.k === 'vec') return { k: 'vec', items: n.items.map((x) => eachTerm(x, fn)) };
    if (n.k === 'call' && n.f === 'eq') return C('eq', eachTerm(n.args[0], fn), eachTerm(n.args[1], fn));
    return fn(n);
  }

  function convert(node, targetSrc, calc) {
    const t = targetSrc.trim();
    let target;
    if (/^(si|base)$/i.test(t)) target = null;
    else {
      // a bare unit name is the unit, even when it's also a function's name (min, the minute)
      const tn = /^[A-Za-z\u00b5]+$/.test(t) && isUnit(t, calc) ? V(t) : E.parse(t);
      const ta = analyze(tn, calc);
      if (!ta.units.length) throw new CalcError(`"${t}" isn't a unit I know — u v lists them`);
      target = { node: unitsNode(ta.units), m: measure(ta.units, calc), k: ta.coef };
    }
    return eachTerm(node, (term) => {
      const a = analyze(term, calc);
      const src = measure(a.units, calc);
      const tgt = target || { node: unitsNode(baseUnits(src.d)), m: { f: 1, d: src.d }, k: N(1) };
      if (!sameDims(src.d, tgt.m.d))
        throw new CalcError(`Incompatible units: ${dimsText(src.d)} vs ${dimsText(tgt.m.d)}`);
      const scale = C('div', N(src.f / tgt.m.f), tgt.k);
      return C('mul', C('mul', a.coef, scale), tgt.node);
    });
  }

  // u s: merge units of the same kind (km*m → 1000 m^2), cancel ft/in → 12, convert a sum to its first term's units.
  function simplifyUnits(node, calc) {
    if (node.k === 'call' && (node.f === 'add' || node.f === 'sub')) {
      const terms = [];
      (function flat(n, sign) {
        if (n.k === 'call' && n.f === 'add') { flat(n.args[0], sign); flat(n.args[1], sign); return; }
        if (n.k === 'call' && n.f === 'sub') { flat(n.args[0], sign); flat(n.args[1], -sign); return; }
        terms.push(sign > 0 ? n : C('neg', n));
      })(node, 1);
      const first = analyze(terms[0], calc);
      if (first.units.length) {
        const fm = measure(first.units, calc);
        if (terms.every((x) => sameDims(measure(analyze(x, calc).units, calc).d, fm.d))) {
          const target = unitsNode(first.units);
          const coefs = terms.map((x) => { const a = analyze(x, calc); return C('mul', a.coef, N(measure(a.units, calc).f / fm.f)); });
          return C('mul', coefs.reduce((s, c) => C('add', s, c)), target);
        }
      }
    }
    return eachTerm(node, (term) => {
      const a = analyze(term, calc);
      let coef = a.coef;
      const out = [];
      for (const [u, e] of a.units) {
        const um = measure([[u, 1]], calc);
        const prev = out.find(([v]) => sameDims(measure([[v, 1]], calc).d, um.d));
        if (prev) { coef = C('mul', coef, N(Math.pow(um.f / measure([[prev[0], 1]], calc).f, e))); prev[1] += e; }
        else out.push([u, e]);
      }
      const kept = out.filter(([, e]) => e !== 0);
      const m = measure(kept, calc);
      if (kept.length && sameDims(m.d, NONE) && !kept.every(([u]) => sameDims(lookup(u, calc).d, NONE)))
        return C('mul', coef, N(m.f));   // dimensionless: ft/in → 12
      return C('mul', coef, unitsNode(kept));
    });
  }

  // u t: absolute temperature conversion (32 degF → 0 degC)
  function convertTemp(node, targetName, calc) {
    const tgt = TEMPS[targetName.trim()];
    if (!tgt) throw new CalcError('Temperature units: K, degC, degF, degR');
    const a = analyze(toNode(node), calc);
    if (a.units.length !== 1 || a.units[0][1] !== 1 || !TEMPS[a.units[0][0]])
      throw new CalcError('u t needs a single temperature like 20 degC');
    const src = TEMPS[a.units[0][0]];
    const scale = src[0] / tgt[0], offset = (src[1] - tgt[1]) / tgt[0];
    return C('mul', C('add', C('mul', a.coef, N(scale)), N(offset)), V(targetName.trim()));
  }

  // ---------- Calc methods ----------
  const P = Calc.prototype;
  P.convertUnits = function (target) { this.mapTop((t) => simplify(convert(t, target, this), this.ctx)); };
  P.simplifyUnits = function () { this.mapTop((t) => simplify(simplifyUnits(t, this), this.ctx)); };
  P.baseUnits = function () { this.convertUnits('si'); };
  P.convertTemp = function (target) { this.mapTop((t) => simplify(convertTemp(t, target, this), this.ctx)); };
  P.removeUnits = function () {
    this.mapTop((t) => simplify(eachTerm(t, (term) => analyze(term, this).coef), this.ctx));
  };
  P.extractUnits = function () {
    this.mapTop((t) => {
      let first = null;
      eachTerm(t, (term) => { if (!first) first = analyze(term, this).units; return term; });
      if (!first || !first.length) throw new CalcError('No units in that formula');
      return unitsNode(first);
    });
  };
  P.defineUnit = function (name) {
    if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name || '')) throw new CalcError(`Bad unit name "${name}"`);
    const a = analyze(toNode(this.top()), this);
    const k = E.numeric(simplify(a.coef, { ...this.ctx, symbolic: false }), {}, this.ctx);
    const m = measure(a.units, this);
    this.userUnits = { ...(this.userUnits || {}), [name]: { f: k * m.f, d: m.d, desc: `user: ${this.exact(this.top())}`, cat: 'Yours' } };
  };
  P.undefineUnit = function (name) {
    if (!this.userUnits || !this.userUnits[name]) throw new CalcError(`${name} isn't a unit you defined`);
    const u = { ...this.userUnits };
    delete u[name];
    this.userUnits = u;
  };
  // keep user-defined units across sessions
  const ser = P.serialize, load = P.load;
  P.serialize = function () { const o = JSON.parse(ser.call(this)); o.userUnits = this.userUnits || {}; return JSON.stringify(o); };
  P.load = function (json) {
    load.call(this, json);
    try { const d = typeof json === 'string' ? JSON.parse(json) : json; if (d && d.userUnits) this.userUnits = d.userUnits; } catch (_) { /* ignore */ }
  };

  // Rows for the units table (u v)
  function tableRows(calc) {
    const rows = [];
    const user = Object.entries((calc && calc.userUnits) || {});
    if (user.length) { rows.push({ head: 'Yours' }); user.forEach(([n, u]) => rows.push({ tag: n, text: u.desc })); }
    for (const [cat, list] of Object.entries(TABLE)) {
      rows.push({ head: cat });
      for (const [name, [f, d, desc, pre]] of Object.entries(list))
        rows.push({ tag: name, text: `${desc}${pre ? ' · prefixes ok' : ''} = ${Number(f.toPrecision(10))} ${dimsText(d) === 'dimensionless' ? '' : dimsText(d)}`.trim() });
    }
    rows.push({ head: 'Prefixes' });
    rows.push({ tag: '', text: 'Y Z E P T G M k h da · d c m u(µ) n p f a z y   e.g. km, MPa, mL, µs, kN' });
    return rows;
  }

  // Units look upright (not italic) in Big and LaTeX display
  if (E.hooks) E.hooks.isUnit = (name) => isUnit(name, null);

  const api = { UNITS, lookup, isUnit, analyze, measure, convert, tableRows, dimsText };
  E.Units = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcUnits = api;
})(typeof window !== 'undefined' ? window : globalThis);
