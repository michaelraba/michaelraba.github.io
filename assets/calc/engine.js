/* engine.js — RPN stack engine for an Emacs-Calc-style calculator.
 * Pure logic, no DOM. Works in the browser (window.CalcEngine) and in Node (module.exports).
 * Stack convention: stack[stack.length-1] is level 1 (the top), like Calc's "1:" line.
 * A stack value is either a plain number or a formula (an expression tree, see "Formulas" below).
 */
(function (root) {
  'use strict';

  class CalcError extends Error {}

  // ---------- math helpers ----------
  const G = 7;
  const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

  function gamma(z) {
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    let x = LANCZOS[0];
    for (let i = 1; i < G + 2; i++) x += LANCZOS[i] / (z + i);
    const t = z + G + 0.5;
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

  function nthRoot(x, n) {
    if (x < 0 && Number.isInteger(n) && n % 2 === 1) return -Math.pow(-x, 1 / n);
    return Math.pow(x, 1 / n);
  }

  // Calc-style mod: result takes the sign of the divisor.
  function mod(a, b) { return a - b * Math.floor(a / b); }

  const toRad = (x, ctx) => (ctx.angle === 'deg' ? (x * Math.PI) / 180 : x);
  const fromRad = (x, ctx) => (ctx.angle === 'deg' ? (x * 180) / Math.PI : x);
  // Clean up float noise like sin(180°) = 1.2e-16 → 0.
  const snap = (x) => (Math.abs(x) < 1e-14 ? 0 : x);

  // ---------- function table (shared by keypad and algebraic parser) ----------
  // f receives (args..., ctx). Arguments are in natural order: for binary ops, (level2, level1).
  const FUNCS = {
    add:   { n: 2, f: (a, b) => a + b },
    sub:   { n: 2, f: (a, b) => a - b },
    mul:   { n: 2, f: (a, b) => a * b },
    div:   { n: 2, f: (a, b) => { if (b === 0) throw new CalcError('Division by zero'); return a / b; } },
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
    fact:  { n: 1, f: (x) => factorial(x) },
    gamma: { n: 1, f: (x) => gamma(x) },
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
    choose:{ n: 2, f: (n, k) => choose(n, k) },
    deg:   { n: 1, f: (x) => (x * 180) / Math.PI },   // radians → degrees
    rad:   { n: 1, f: (x) => (x * Math.PI) / 180 },   // degrees → radians
  };

  const CONSTANTS = { pi: Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2 };

  // Calc's Inverse (I) and Hyperbolic (H) flags remap a command.
  // e.g. `I S` is arcsin, `H L` is log10, `I H L` is 10^x.
  const VARIANTS = {
    sin:  { I: 'asin',  H: 'sinh',  IH: 'asinh' },
    cos:  { I: 'acos',  H: 'cosh',  IH: 'acosh' },
    tan:  { I: 'atan',  H: 'tanh',  IH: 'atanh' },
    ln:   { I: 'exp',   H: 'log10', IH: 'exp10' },
    exp:  { I: 'ln',    H: 'exp10', IH: 'log10' },
    sqrt: { I: 'sq' },
    pow:  { I: 'root' },
  };

  // =====================================================================
  // Formulas. A formula is a tree of nodes:
  //   { k: 'num', v: 3 }   { k: 'var', v: 'x' }   { k: 'call', f: 'add', args: [...] }
  // 'eq' (a = b) is a call that only exists in formulas.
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
  // Replace variables using env (name → number or formula). Not recursive into the replacements.
  function substitute(n, env) {
    if (n.k === 'var' && Object.prototype.hasOwnProperty.call(env, n.v)) return toNode(env[n.v]);
    if (n.k === 'call') return { ...n, args: n.args.map((a) => substitute(a, env)) };
    return n;
  }

  // ---------- simplifier ----------
  // Splits a term into [coefficient, rest]:  3 x → [3, x],  -x → [-1, x],  x → [1, x],  5 → [5, null].
  function coef(n) {
    if (n.k === 'num') return [n.v, null];
    if (isCall(n, 'mul') && isNum(n.args[0])) return [n.args[0].v, n.args[1]];
    if (isCall(n, 'neg')) { const [c, r] = coef(n.args[0]); return [-c, r]; }
    return [1, n];
  }
  // Splits a factor into [base, exponent]:  x^3 → [x, 3],  x → [x, 1].
  const powParts = (n) => (isCall(n, 'pow') ? [n.args[0], n.args[1]] : [n, N(1)]);

  function simplify(n, ctx) {
    if (n.k !== 'call') return n;
    return simp1({ ...n, args: n.args.map((a) => simplify(a, ctx)) }, ctx);
  }

  // One rewrite step on a node whose arguments are already simplified.
  function simp1(n, ctx) {
    const S = (m) => simp1(m, ctx);
    const [a, b] = n.args;
    if (n.f === 'eq') return n;

    // Constant folding: f(numbers) → number.
    if (n.args.every((x) => x.k === 'num') && FUNCS[n.f]) {
      const r = FUNCS[n.f].f(...n.args.map((x) => x.v), ctx);
      if (Number.isNaN(r)) throw new CalcError(`${n.f}: result is not a real number`);
      return N(r);
    }

    switch (n.f) {
      case 'neg':
        if (isCall(a, 'neg')) return a.args[0];
        if (isCall(a, 'mul') && isNum(a.args[0])) return S(C('mul', N(-a.args[0].v), a.args[1]));
        return n;

      case 'add': {
        if (isNum(a, 0)) return b;
        if (isNum(b, 0)) return a;
        if (isCall(b, 'neg')) return S(C('sub', a, b.args[0]));
        if (isNum(b) && b.v < 0) return C('sub', a, N(-b.v));
        if (isNum(a)) return S(C('add', b, a));                       // x + 1, not 1 + x
        const [c1, r1] = coef(a), [c2, r2] = coef(b);
        if (r1 && r2 && same(r1, r2)) return S(C('mul', N(c1 + c2), r1));
        if (isCall(a, 'add') && isNum(a.args[1]) && isNum(b))
          return S(C('add', a.args[0], N(a.args[1].v + b.v)));         // (x + 1) + 2 → x + 3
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
        return n;
      }

      case 'mul': {
        if (isNum(a, 0) || isNum(b, 0)) return N(0);
        if (isNum(a, 1)) return b;
        if (isNum(b, 1)) return a;
        if (isNum(a, -1)) return S(C('neg', b));
        if (isNum(b) && !isNum(a)) return S(C('mul', b, a));          // 2 x, not x 2
        if (isCall(a, 'neg')) return S(C('neg', S(C('mul', a.args[0], b))));
        if (isCall(b, 'neg')) return S(C('neg', S(C('mul', a, b.args[0]))));
        if (isNum(a) && isCall(b, 'mul') && isNum(b.args[0]))
          return S(C('mul', N(a.v * b.args[0].v), b.args[1]));         // 2 (3 x) → 6 x
        if (!isNum(a) && isCall(b, 'mul') && isNum(b.args[0]))
          return S(C('mul', b.args[0], S(C('mul', a, b.args[1]))));    // x (3 y) → 3 x y
        if (isCall(a, 'mul') && isNum(a.args[0]))
          return S(C('mul', a.args[0], S(C('mul', a.args[1], b))));    // (3 x) y → 3 x y
        if (isCall(b, 'div') && isNum(b.args[0], 1)) return S(C('div', a, b.args[1]));  // a (1/b) → a/b
        const [b1, e1] = powParts(a), [b2, e2] = powParts(b);
        if (same(b1, b2)) return S(C('pow', b1, S(C('add', e1, e2)))); // x x^2 → x^3
        return n;
      }

      case 'div': {
        if (isNum(b, 1)) return a;
        if (isNum(a, 0)) return N(0);
        if (same(a, b)) return N(1);
        if (isCall(a, 'neg')) return S(C('neg', S(C('div', a.args[0], b))));
        if (isNum(a) && isCall(b, 'div')) return S(C('mul', S(C('div', a, b.args[0])), b.args[1]));
        const [b1, e1] = powParts(a), [b2, e2] = powParts(b);
        if (!isNum(b1) && same(b1, b2)) return S(C('pow', b1, S(C('sub', e1, e2))));  // x^3/x → x^2
        return n;
      }

      case 'pow':
        if (isNum(b, 0)) return N(1);
        if (isNum(b, 1)) return a;
        if (isNum(a, 1)) return N(1);
        if (isNum(a, 0) && isNum(b) && b.v > 0) return N(0);
        if (isCall(a, 'pow') && isNum(a.args[1]) && isNum(b))
          return S(C('pow', a.args[0], N(a.args[1].v * b.v)));          // (x^2)^3 → x^6
        if (isCall(a, 'sqrt') && isNum(b, 2)) return a.args[0];
        return n;

      case 'sq':  return S(C('pow', a, N(2)));
      case 'inv': return S(C('div', N(1), a));
      case 'ln':  return isCall(a, 'exp') ? a.args[0] : n;
      case 'exp': return isCall(a, 'ln') ? a.args[0] : n;
      default:    return n;
    }
  }

  // ---------- derivative ----------
  function derivative(n, x, ctx) {
    const D = (m) => derivative(m, x, ctx);
    if (!hasVar(n, x)) return N(0);
    if (n.k === 'var') return N(1);
    const [u, v] = n.args;
    // Trig works in the current angle mode, so d/dx sin(x) in degrees mode picks up a π/180 factor (as in Calc).
    const k = ctx.angle === 'deg' ? Math.PI / 180 : 1;
    const K = 1 / k;
    let outer;   // f'(u) for single-argument functions, multiplied by du/dx below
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
      default: throw new CalcError(`Can't differentiate ${n.f}`);
    }
    return C('mul', outer, D(u));
  }

  // Evaluate a formula to a number with the given variable bindings.
  function evalNumber(n, env, ctx) {
    const r = simplify(substitute(n, env), ctx);
    if (r.k !== 'num') {
      const left = [...freeVars(r)];
      throw new CalcError(left.length ? `No value for ${left.join(', ')}` : 'Not a number');
    }
    return r.v;
  }

  // Newton's method with a symbolic derivative; an equation a = b is solved as a - b = 0.
  function findRoot(n, x, guess, env, ctx) {
    const f = isCall(n, 'eq') ? C('sub', n.args[0], n.args[1]) : n;
    const df = simplify(derivative(f, x, ctx), ctx);
    let xi = guess;
    for (let i = 0; i < 100; i++) {
      const e = { ...env, [x]: xi };
      const fx = evalNumber(f, e, ctx);
      if (fx === 0) return xi;
      let d = evalNumber(df, e, ctx);
      if (!Number.isFinite(d) || d === 0) d = 1e-6;   // nudge off a flat spot
      const step = fx / d;
      xi -= step;
      if (!Number.isFinite(xi)) break;
      if (Math.abs(step) <= 1e-13 * (1 + Math.abs(xi))) return xi;
    }
    throw new CalcError('No root found — try another initial guess');
  }

  // ---------- algebraic-entry parser ----------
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
      if (ch === '×') { toks.push({ t: '*' }); i++; continue; }
      if (ch === '÷') { toks.push({ t: '/' }); i++; continue; }
      if (ch === '−') { toks.push({ t: '-' }); i++; continue; }
      if (ch === 'π') { toks.push({ t: 'id', v: 'pi' }); i++; continue; }
      throw new CalcError(`Unexpected character "${ch}"`);
    }
    return toks;
  }

  // Returns a formula tree. Grammar (lowest → highest precedence):
  //   top     := expr ('=' expr)?
  //   expr    := term (('+'|'-') term)*
  //   term    := unary (('*'|'/'|'%') unary | <implicit *> unary)*
  //   unary   := ('-'|'+') unary | power
  //   power   := postfix ('^' unary)?          (right-associative, so 2^-1 and 2^3^2 work)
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
        if (tok.t === '*' || tok.t === '/' || tok.t === '%') {
          next();
          node = C(tok.t === '*' ? 'mul' : tok.t === '/' ? 'div' : 'mod', node, unary());
        } else if (tok.t === 'num' || tok.t === 'id' || tok.t === '(' || tok.t === 'stk') {
          node = C('mul', node, unary());   // implicit: 2pi, 3(x+1), 2 x
        } else break;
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
  // Replace $-references with stack values, and named constants (pi, e, phi) with their values.
  function resolveRefs(n, stack) {
    if (n.k === 'stk') {
      if (n.v > stack.length) throw new CalcError(`$ refers past the stack (level ${n.v})`);
      return toNode(stack[stack.length - n.v]);
    }
    if (n.k === 'var' && Object.prototype.hasOwnProperty.call(CONSTANTS, n.v)) return N(CONSTANTS[n.v]);
    if (n.k === 'call') return { ...n, args: n.args.map((a) => resolveRefs(a, stack)) };
    return n;
  }

  // ---------- display ----------
  function trimExp(s) {
    // "1.5000e+3" → "1.5e3"
    return s.replace(/\.?0+e/, 'e').replace('e+', 'e');
  }

  function formatNumber(x, mode) {
    if (Number.isNaN(x)) return 'nan';
    if (x === Infinity) return 'inf';
    if (x === -Infinity) return '-inf';
    const { fmt, prec, digits } = mode;
    if (fmt === 'fix' && Math.abs(x) < 1e21) return x.toFixed(digits);
    if (fmt === 'sci') return x.toExponential(digits).replace('e+', 'e');
    // Normal: up to `prec` significant digits, switch to exponent form for very large/small.
    const ax = Math.abs(x);
    if (x !== 0 && (ax >= Math.pow(10, prec) || ax < 1e-5)) return trimExp(x.toExponential(prec - 1));
    const s = String(Number(x.toPrecision(prec)));
    return s.includes('e') ? trimExp(s) : s;
  }

  const PREC = { eq: 0, add: 1, sub: 1, mul: 2, div: 2, mod: 2, neg: 3, pow: 4, fact: 5 };
  function precOf(n) {
    if (n.k === 'num') return n.v < 0 ? 3 : 9;
    if (n.k === 'call' && n.f in PREC) return PREC[n.f];
    return 9;
  }

  // Formula → text that the parser reads back. Uses Calc's style: "2 x^2 + 3 x - 1".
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
      case 'mul': {
        const L = wrap(a, 2), R = wrap(b, 2);
        return /^[\d.\-]/.test(R) ? `${L} * ${R}` : `${L} ${R}`;
      }
      case 'div': return `${wrap(a, 2)} / ${wrap(b, 3)}`;
      case 'mod': return `${wrap(a, 2)} % ${wrap(b, 3)}`;
      case 'neg': return `-${wrap(a, 3)}`;
      case 'pow': return `${wrap(a, 5)}^${wrap(b, 3)}`;
      case 'fact': return `${wrap(a, 6)}!`;
      default: return `${n.f}(${n.args.map(str).join(', ')})`;
    }
  }

  function format(x, mode) {
    const fmtNum = (v) => formatNumber(v, mode);
    return isFormula(x) ? formulaToString(x, fmtNum) : fmtNum(x);
  }

  // ---------- the calculator state machine ----------
  class Calc {
    constructor(saved) {
      this.stack = [];
      this.vars = {};
      this.mode = { angle: 'deg', fmt: 'norm', prec: 12, digits: 4 };
      this.entry = '';
      this.flags = { I: false, H: false };
      this.undoStack = [];
      this.redoStack = [];
      this.message = '';
      if (saved) this.load(saved);
    }

    get ctx() { return { angle: this.mode.angle }; }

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
        fn();
      } catch (err) {
        Object.assign(this, before);
        this.entry = entry;   // keep what the user was typing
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
        // Toggle the exponent's sign, like Calc does while typing an exponent.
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

    // --- stack primitives ---
    need(n) { if (this.stack.length < n) throw new CalcError(`Too few elements on stack (need ${n})`); }
    top() { this.need(1); return this.stack[this.stack.length - 1]; }
    setTop(v) { this.stack[this.stack.length - 1] = v; }
    enter() {
      if (this.entry) { this.transact(() => this.commitEntry()); return; }
      this.transact(() => { this.need(1); this.stack.push(this.stack[this.stack.length - 1]); });
    }
    drop() { this.transact(() => { this.need(1); this.stack.pop(); }); }
    swap() {
      this.transact(() => {
        this.commitEntry(); this.need(2);
        const s = this.stack, n = s.length;
        [s[n - 1], s[n - 2]] = [s[n - 2], s[n - 1]];
      });
    }
    over() { this.transact(() => { this.commitEntry(); this.need(2); this.stack.push(this.stack[this.stack.length - 2]); }); }
    rollDown() { // 1:→3:, 3:→2:, 2:→1:  (top three)
      this.transact(() => { this.commitEntry(); this.need(3); const s = this.stack; s.splice(s.length - 3, 0, s.pop()); });
    }
    rollUp() {   // 3:→1:
      this.transact(() => { this.commitEntry(); this.need(3); const s = this.stack; s.push(s.splice(s.length - 3, 1)[0]); });
    }
    clear() { this.transact(() => { this.entry = ''; this.stack = []; }); }
    pick(level) { this.transact(() => { this.need(level); this.stack.push(this.stack[this.stack.length - level]); }); }
    dropLevel(level) { this.transact(() => { this.need(level); this.stack.splice(this.stack.length - level, 1); }); }
    push(v) { this.transact(() => { this.commitEntry(); this.stack.push(v); }); }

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
    apply(name) {
      const fname = this.resolve(name);
      const fn = FUNCS[fname];
      if (!fn) throw new CalcError(`Unknown command ${fname}`);
      this.transact(() => {
        this.commitEntry();
        this.need(fn.n);
        const args = this.stack.splice(this.stack.length - fn.n, fn.n);
        // Numbers in → number out; any formula in → simplified formula out (e.g. x then 2 * → 2 x).
        const r = fromNode(simplify(C(fname, ...args.map(toNode)), this.ctx));
        if (typeof r === 'number' && Number.isNaN(r)) throw new CalcError(`${fname}: result is not a real number`);
        this.stack.push(r);
      });
      return fname;
    }
    // Negate key: acts on the entry if typing, else on the top of stack.
    negate() {
      if (this.entry) { this.negateEntry(); return; }
      this.apply('neg');
    }

    // Algebraic entry: `'` in Calc. $, $$, ... refer to (and consume) stack levels.
    // Unknown names stay symbolic, so 'x^2+1 pushes the formula x^2 + 1.
    algebraic(src) {
      const ast = parse(src);
      const used = maxStackRef(ast);
      this.transact(() => {
        this.commitEntry();
        const r = fromNode(simplify(resolveRefs(ast, this.stack), this.ctx));
        if (used) this.stack.splice(this.stack.length - used, used);
        this.stack.push(r);
      });
    }

    // --- algebra (Calc's `a` prefix and `=`) ---
    topFormulaVars() {
      const t = this.top();
      return isFormula(t) ? [...freeVars(t)].sort() : [];
    }
    // `=`: substitute stored variables into the top formula and simplify.
    evalVars() {
      this.transact(() => {
        this.commitEntry();
        const t = this.top();
        if (isFormula(t)) this.setTop(fromNode(simplify(substitute(t, this.vars), this.ctx)));
      });
    }
    simplifyTop() {
      this.transact(() => {
        this.commitEntry();
        const t = this.top();
        if (isFormula(t)) this.setTop(fromNode(simplify(t, this.ctx)));
      });
    }
    // `a d`: replace the top formula with its derivative.
    differentiate(x) {
      Calc.checkName(x);
      this.transact(() => {
        this.commitEntry();
        this.setTop(fromNode(simplify(derivative(toNode(this.top()), x, this.ctx), this.ctx)));
      });
    }
    // `a R`: numeric root of the top formula (or equation) in x, starting from guess. Pushes the root.
    findRoot(x, guess) {
      Calc.checkName(x);
      let r;
      this.transact(() => {
        this.commitEntry();
        const t = this.top();
        if (!isFormula(t) || !hasVar(t, x)) throw new CalcError(`Top of stack doesn't contain ${x}`);
        const env = { ...this.vars };
        delete env[x];
        r = findRoot(t, x, guess, env, this.ctx);
        this.stack.push(r);
      });
      return r;
    }
    // Evaluate a short typed expression (like an initial guess "pi/2") to a number.
    numberFrom(src) {
      return evalNumber(resolveRefs(parse(src), this.stack), this.vars, this.ctx);
    }

    // --- variables ---
    static checkName(name) {
      if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name)) throw new CalcError('Bad variable name');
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
      if (!Object.prototype.hasOwnProperty.call(this.vars, name)) throw new CalcError(`No variable "${name}"`);
      this.push(this.vars[name]);
    }

    // --- modes (a digit count typed into the entry acts as Calc's numeric prefix) ---
    takePrefix(fallback) {
      const n = parseInt(this.entry, 10);
      this.entry = '';
      return Number.isInteger(n) && n >= 0 ? n : fallback;
    }
    setFormat(fmt) {
      if (fmt === 'norm') this.mode.prec = Math.min(17, Math.max(1, this.takePrefix(12)));
      else this.mode.digits = Math.min(15, this.takePrefix(this.mode.digits));
      this.mode.fmt = fmt;
    }
    toggleAngle() { this.mode.angle = this.mode.angle === 'deg' ? 'rad' : 'deg'; }

    format(x) { return format(x, this.mode); }
    // Full precision, for copying to the clipboard.
    exact(x) { return isFormula(x) ? formulaToString(x, String) : String(x); }
    modeString() {
      const m = this.mode;
      const f = m.fmt === 'norm' ? (m.prec === 12 ? '' : `Norm ${m.prec}`) : `${m.fmt === 'fix' ? 'Fix' : 'Sci'} ${m.digits}`;
      return [m.angle === 'deg' ? 'Deg' : 'Rad', f].filter(Boolean).join(' ');
    }
  }

  const api = {
    Calc, CalcError, parse, simplify, derivative, format, formulaToString, isFormula,
    FUNCS, VARIANTS, CONSTANTS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
