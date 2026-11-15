/* engine.js — RPN stack engine for an Emacs-Calc-style calculator.
 * Pure logic, no DOM. Works in the browser (window.CalcEngine) and in Node (module.exports).
 * Stack convention: stack[stack.length-1] is level 1 (the top), like Calc's "1:" line.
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
      if ('+-*/^%(),!'.includes(ch)) { toks.push({ t: ch }); i++; continue; }
      if (ch === '×') { toks.push({ t: '*' }); i++; continue; }
      if (ch === '÷') { toks.push({ t: '/' }); i++; continue; }
      if (ch === '−') { toks.push({ t: '-' }); i++; continue; }
      if (ch === 'π') { toks.push({ t: 'id', v: 'pi' }); i++; continue; }
      throw new CalcError(`Unexpected character "${ch}"`);
    }
    return toks;
  }

  // Returns an AST. Grammar (lowest → highest precedence):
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

    function expr() {
      let node = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = next().t;
        node = { k: 'call', f: op === '+' ? 'add' : 'sub', args: [node, term()] };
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
          const f = tok.t === '*' ? 'mul' : tok.t === '/' ? 'div' : 'mod';
          node = { k: 'call', f, args: [node, unary()] };
        } else if (tok.t === 'num' || tok.t === 'id' || tok.t === '(' || tok.t === 'stk') {
          node = { k: 'call', f: 'mul', args: [node, unary()] };   // implicit: 2pi, 3(x+1)
        } else break;
      }
      return node;
    }
    function unary() {
      if (peek() && peek().t === '-') { next(); return { k: 'call', f: 'neg', args: [unary()] }; }
      if (peek() && peek().t === '+') { next(); return unary(); }
      return power();
    }
    function power() {
      const base = postfix();
      if (peek() && peek().t === '^') { next(); return { k: 'call', f: 'pow', args: [base, unary()] }; }
      return base;
    }
    function postfix() {
      let node = primary();
      while (peek() && peek().t === '!') { next(); node = { k: 'call', f: 'fact', args: [node] }; }
      return node;
    }
    function primary() {
      const tok = next();
      if (!tok) throw new CalcError('Unexpected end of formula');
      if (tok.t === 'num') return { k: 'num', v: tok.v };
      if (tok.t === 'stk') return { k: 'stk', v: tok.v };
      if (tok.t === '(') { const e = expr(); expect(')'); return e; }
      if (tok.t === 'id') {
        if (peek() && peek().t === '(' && FUNCS[tok.v]) {
          next();
          const args = [];
          if (peek() && peek().t !== ')') {
            args.push(expr());
            while (peek() && peek().t === ',') { next(); args.push(expr()); }
          }
          expect(')');
          return { k: 'call', f: tok.v, args };
        }
        return { k: 'var', v: tok.v };
      }
      throw new CalcError(`Unexpected "${tok.t}"`);
    }

    const ast = expr();
    if (p < toks.length) throw new CalcError(`Unexpected "${toks[p].v ?? toks[p].t}"`);
    return ast;
  }

  function maxStackRef(ast) {
    if (ast.k === 'stk') return ast.v;
    if (ast.k === 'call') return Math.max(0, ...ast.args.map(maxStackRef));
    return 0;
  }

  function evaluate(ast, ctx) {
    switch (ast.k) {
      case 'num': return ast.v;
      case 'stk': {
        const s = ctx.stack;
        if (ast.v > s.length) throw new CalcError(`$ refers past the stack (level ${ast.v})`);
        return s[s.length - ast.v];
      }
      case 'var':
        if (Object.prototype.hasOwnProperty.call(ctx.vars, ast.v)) return ctx.vars[ast.v];
        if (Object.prototype.hasOwnProperty.call(CONSTANTS, ast.v)) return CONSTANTS[ast.v];
        throw new CalcError(`Unknown variable "${ast.v}"`);
      case 'call': {
        const fn = FUNCS[ast.f];
        if (fn.n !== ast.args.length) throw new CalcError(`${ast.f} takes ${fn.n} argument${fn.n > 1 ? 's' : ''}`);
        const args = ast.args.map((a) => evaluate(a, ctx));
        return fn.f(...args, ctx);
      }
    }
    throw new CalcError('Bad formula');
  }

  // ---------- number display ----------
  function trimExp(s) {
    // "1.5000e+3" → "1.5e3"
    return s.replace(/\.?0+e/, 'e').replace('e+', 'e');
  }

  function format(x, mode) {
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

    // --- persistence ---
    serialize() { return JSON.stringify({ stack: this.stack, vars: this.vars, mode: this.mode }); }
    load(json) {
      try {
        const d = typeof json === 'string' ? JSON.parse(json) : json;
        if (Array.isArray(d.stack)) this.stack = d.stack.map(Number);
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
        const r = fn.f(...args, { angle: this.mode.angle });
        if (Number.isNaN(r)) throw new CalcError(`${fname}: result is not a real number`);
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
    algebraic(src) {
      const ast = parse(src);
      const used = maxStackRef(ast);
      this.transact(() => {
        this.commitEntry();
        const v = evaluate(ast, { stack: this.stack, vars: this.vars, angle: this.mode.angle });
        if (Number.isNaN(v)) throw new CalcError('Result is not a real number');
        if (used) this.stack.splice(this.stack.length - used, used);
        this.stack.push(v);
      });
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
    modeString() {
      const m = this.mode;
      const f = m.fmt === 'norm' ? (m.prec === 12 ? '' : `Norm ${m.prec}`) : `${m.fmt === 'fix' ? 'Fix' : 'Sci'} ${m.digits}`;
      return [m.angle === 'deg' ? 'Deg' : 'Rad', f].filter(Boolean).join(' ');
    }
  }

  const api = { Calc, CalcError, parse, evaluate, format, FUNCS, VARIANTS, CONSTANTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
