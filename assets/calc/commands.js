/* commands.js — Emacs Calc keymap and key dispatcher.
 * Keys are Emacs-style strings: "a", "A", "RET", "DEL", "TAB", "SPC", "ESC", "C-k", "M-RET", "M-TAB".
 * No DOM here: the UI passes in a small `ui` object, so key sequences can be tested in Node.
 *
 * ui = { say(msg, isError), copy(text) → Promise, paste() → Promise<string>,
 *        showKeyboard(on), toggleTrail(), changed() }
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.CalcEngine;
  const { CalcError, isPrime, primeFactors } = E;

  // ---------------------------------------------------------------------
  // Keymap
  // ---------------------------------------------------------------------
  const KEYMAP = {};
  const COMMANDS = {};   // name → binding, for M-x

  function prefix(key, label) { KEYMAP[key] = { label, prefix: true, map: {} }; }

  // bind('a d', 'calc-derivative', 'd/dx', fn, opts)
  function bind(seq, name, label, run, opts = {}) {
    const keys = seq.split(' ');
    let map = KEYMAP;
    for (const k of keys.slice(0, -1)) map = map[k].map;
    const b = { name, label, run, keys: seq, ...opts };
    map[keys[keys.length - 1]] = b;
    if (!COMMANDS[name]) COMMANDS[name] = b;
  }

  const op = (fname) => (d) => d.calc.apply(fname, d.takeKeep());
  const say = (d, msg) => d.ui.say(msg);

  // Ask for a variable, defaulting to the formula's only variable (Calc does the same).
  function withVar(d, label, fn) {
    const vars = d.calc.formulaVars();
    if (vars.length === 1) return fn(vars[0]);
    d.ask(`${label}: `, (v) => fn(v.trim()), { initial: vars[0] || 'x', complete: vars });
  }
  const varNames = (d) => Object.keys(d.calc.vars);

  prefix('a', 'algebra');
  prefix('d', 'display');
  prefix('m', 'modes');
  prefix('s', 'store');
  prefix('r', 'recall');
  prefix('f', 'func');
  prefix('k', 'comb');
  prefix('c', 'convert');
  prefix('t', 'trail');
  prefix('g', 'graph');
  prefix('v', 'vector');
  KEYMAP.V = KEYMAP.v;          // Calc: v and V are the same prefix
  prefix('u', 'units/stats');
  prefix('b', 'bits');
  prefix('C-x', 'macro');

  // --- arithmetic ---
  bind('+', 'calc-plus', '+', op('add'));
  bind('-', 'calc-minus', '−', op('sub'));
  bind('*', 'calc-times', '×', op('mul'));
  bind('/', 'calc-divide', '÷', op('div'));
  bind('^', 'calc-power', 'yˣ', op('pow'));
  bind('%', 'calc-mod', 'mod', op('mod'));
  bind('\\', 'calc-idiv', 'idiv', op('idiv'));
  bind('&', 'calc-inv', '1/x', op('inv'));
  bind('n', 'calc-change-sign', '±', (d) => (d.keep ? op('neg')(d) : d.calc.negate()));
  bind('Q', 'calc-sqrt', '√', op('sqrt'));
  bind('A', 'calc-abs', '|x|', op('abs'));
  bind('!', 'calc-factorial', 'n!', op('fact'));
  bind('F', 'calc-floor', 'floor', op('floor'));
  bind('R', 'calc-round', 'round', op('round'));
  bind('S', 'calc-sin', 'sin', op('sin'));
  bind('C', 'calc-cos', 'cos', op('cos'));
  bind('T', 'calc-tan', 'tan', op('tan'));
  bind('L', 'calc-ln', 'ln', op('ln'));
  bind('E', 'calc-exp', 'eˣ', op('exp'));
  bind('B', 'calc-log', 'log_b', op('log'));
  bind('P', 'calc-pi', 'π', (d) => {
    const name = d.calc.flags.H ? 'e' : 'pi';
    d.calc.flags = { I: false, H: false };
    d.calc.push(d.calc.mode.symbolic ? { k: 'var', v: name } : E.CONSTANTS[name]);
  });

  // --- flags ---
  bind('I', 'calc-inverse', 'Inv', (d) => { d.calc.flags.I = !d.calc.flags.I; }, { keepFlags: true });
  bind('H', 'calc-hyperbolic', 'Hyp', (d) => { d.calc.flags.H = !d.calc.flags.H; }, { keepFlags: true });
  bind('K', 'calc-keep-args', 'Keep', (d) => { d.keep = !d.keep; }, { keepFlags: true });

  // --- stack ---
  bind('RET', 'calc-enter', 'enter', (d, n) => d.calc.enter(n ?? 1));
  bind('SPC', 'calc-enter', 'enter', (d, n) => d.calc.enter(n ?? 1));
  bind('DEL', 'calc-pop', 'drop', (d, n) => d.calc.drop(n ?? 1));
  bind('TAB', 'calc-roll-down', 'swap', (d, n) => d.calc.rollDown(n ?? 2));
  bind('M-TAB', 'calc-roll-up', 'roll↑', (d, n) => d.calc.rollUp(n ?? 3));
  bind('C-j', 'calc-over', 'over', (d, n) => d.calc.over(n ?? 2));
  bind('M-RET', 'calc-last-args', 'last args', (d) => d.calc.pushLastArgs());
  bind('U', 'calc-undo', 'undo', (d) => d.calc.undo(), { noTrail: true });
  bind('C-_', 'calc-undo', 'undo', (d) => d.calc.undo(), { noTrail: true });
  bind('D', 'calc-redo', 'redo', (d) => d.calc.redo(), { noTrail: true });

  // --- entry, editing, evaluation ---
  bind("'", 'calc-algebraic-entry', 'alg', (d) => d.ask('Algebraic: ', (s) => d.calc.algebraic(s)));
  bind('`', 'calc-edit', 'edit', (d) => d.ask('Edit: ', (s) => d.calc.editTop(s), { initial: d.calc.exact(d.calc.top()) }));
  bind('=', 'calc-evaluate', 'eval', (d) => d.calc.evalVars());
  bind('N', 'calc-eval-num', 'N', (d) => d.calc.evalNumeric());

  // --- kill / yank / copy (C-k, C-y, M-w) ---
  bind('C-k', 'calc-kill', 'kill', (d) => {
    const t = d.calc.top();
    d.killRing.push(t);
    d.ui.copy(d.calc.mode.lang === 'latex' ? d.calc.format(t) : d.calc.exact(t));
    d.calc.drop(1);
  });
  // Pasting LaTeX: turn \frac{a}{b}, \sqrt{x}, x^{2}, \cdot, \left( … into Calc's algebraic syntax.
  function latexToAlgebraic(src) {
    let s = String(src).trim();
    s = s.replace(/^\$\$?|\$\$?$/g, '').replace(/^\\\(|\\\)$/g, '').replace(/^\\\[|\\\]$/g, '').trim();
    // matrices first: \begin{bmatrix} a & b \\ c & d \end{bmatrix}
    s = s.replace(/\\begin\{[bpv]?matrix\}([\s\S]*?)\\end\{[bpv]?matrix\}/g, (_, body) =>
      '[' + body.split(/\\\\/).map((r) => '[' + r.split('&').map((x) => x.trim()).join(', ') + ']').join(', ') + ']');
    // read one {group} (or a single char) starting at i; returns [contents, next index]
    const group = (str, i) => {
      while (str[i] === ' ') i++;
      if (str[i] !== '{') return [str[i] || '', i + 1];
      let depth = 0, j = i;
      for (; j < str.length; j++) {
        if (str[j] === '{') depth++;
        else if (str[j] === '}' && --depth === 0) break;
      }
      return [str.slice(i + 1, j), j + 1];
    };
    const conv = (str) => {
      let out = '';
      for (let i = 0; i < str.length;) {
        if (str.startsWith('\\frac', i) || str.startsWith('\\dfrac', i) || str.startsWith('\\tfrac', i)) {
          i += str.startsWith('\\frac', i) ? 5 : 6;
          const [a, i1] = group(str, i); const [b, i2] = group(str, i1);
          out += /^\s*\d+\s*$/.test(a) && /^\s*\d+\s*$/.test(b) ? `(${a.trim()}:${b.trim()})` : `((${conv(a)})/(${conv(b)}))`; i = i2; continue;   // \frac{1}{2} stays an exact 1:2
        }
        if (str.startsWith('\\sqrt', i)) {
          i += 5;
          let idx = null;
          if (str[i] === '[') { const j = str.indexOf(']', i); idx = str.slice(i + 1, j); i = j + 1; }
          const [a, i1] = group(str, i);
          out += idx ? `((${conv(a)})^(1/(${conv(idx)})))` : `sqrt(${conv(a)})`; i = i1; continue;
        }
        if (str.startsWith('\\binom', i)) {
          i += 6; const [a, i1] = group(str, i); const [b, i2] = group(str, i1);
          out += `choose(${conv(a)}, ${conv(b)})`; i = i2; continue;
        }
        if (str.startsWith('\\mathrm', i) || str.startsWith('\\operatorname', i) || str.startsWith('\\text', i) || str.startsWith('\\mathit', i)) {
          i += str.startsWith('\\operatorname', i) ? 13 : str.startsWith('\\text', i) ? 5 : 7;
          const [a, i1] = group(str, i); out += a.replace(/\s+/g, ''); i = i1; continue;
        }
        if (str[i] === '^' || str[i] === '_') {
          const op = str[i]; const [a, i1] = group(str, i + 1);
          out += op === '^' ? `^(${conv(a)})` : `_${a.replace(/[^A-Za-z0-9]/g, '')}`; i = i1; continue;
        }
        if (str[i] === '\\') {
          const m = /^\\([A-Za-z]+|.)/.exec(str.slice(i));
          const w = m[1]; i += m[0].length;
          const MAP = { cdot: '*', times: '*', div: '/', left: '', right: '', pi: 'pi', infty: 'inf', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ',
            ln: 'ln', log: 'log10', exp: 'exp', sin: 'sin', cos: 'cos', tan: 'tan', arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
            sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', pm: '+/-', lfloor: 'floor(', rfloor: ')', lceil: 'ceil(', rceil: ')', '{': '(', '}': ')', '%': '%', bmod: ' mod ' };
          out += w in MAP ? MAP[w] : w;   // Greek letters: \alpha → alpha
          continue;
        }
        if (str[i] === '{') { out += '('; i++; continue; }
        if (str[i] === '}') { out += ')'; i++; continue; }
        out += str[i++];
      }
      return out;
    };
    return conv(s).replace(/\|([^|]+)\|/g, 'abs($1)').replace(/\s+/g, ' ').trim();
  }
  const looksLatex = (t) => /\\[A-Za-z]|\$|\{|\^\{/.test(t);
  // JSON objects from an API or a config file: {"latency_ms": [ … ]} pastes the array;
  // {"a": 1, "b": 2} pastes the values as a vector; {"x": [..], "y": [..]} pastes the rows as a matrix.
  // (Plain JSON arrays and numbers are Calc syntax already.)
  function fromJSONObject(text) {
    let v;
    try { v = JSON.parse(text); } catch (_) { return null; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const keys = Object.keys(v), vals = Object.values(v);
    const numeric = (x) => typeof x === 'number' || (Array.isArray(x) && x.every(numeric));
    if (!keys.length || !vals.every(numeric)) return null;
    if (vals.length === 1 && Array.isArray(vals[0])) return { src: JSON.stringify(vals[0]), note: `"${keys[0]}"` };
    return { src: JSON.stringify(vals), note: keys.map((k) => `"${k}"`).join(', ') };
  }
  const fromClipboard = (text) => (looksLatex(text) ? latexToAlgebraic(text) : text.trim());
  const pasteText = (d, text) => {
    const j = fromJSONObject(text.trim());
    if (j) { d.calc.algebraic(j.src); say(d, `Pasted JSON ${j.note}`); return; }
    d.calc.algebraic(fromClipboard(text));
  };
  const copyTop = (d) => {
    const t = d.calc.top();
    d.killRing.push(t);
    // numbers and vectors copy as shown (12 digits: 0.833333333333, not 0.8333333333333348); formulas copy exactly
    const plain = (x) => typeof x === 'number' || (x && x.k === 'num') || (x && x.k === 'vec' && x.items.every(plain));
    const text = d.calc.mode.lang === 'latex' || plain(t) ? d.calc.format(t) : d.calc.exact(t);
    d.ui.copy(text);
    say(d, `Copied ${text}`);
  };
  const pasteClip = (d) => {
    const fallback = () => {
      if (!d.killRing.length) throw new CalcError('Nothing to yank');
      d.calc.push(d.killRing[d.killRing.length - 1]);
    };
    return d.ui.paste().then((text) => (text && text.trim() ? pasteText(d, text) : fallback()), fallback);
  };
  // Vim-style too: y y copies, p pastes (precision moved to M-p; P is still π; while typing a number, p is still ±).
  prefix('y', 'yank…');
  bind('y y', 'calc-vim-yank-line', 'copy', (d) => copyTop(d));
  bind('y i', 'calc-copy-image', 'copy image', (d) => { if (d.ui.copyImage) d.ui.copyImage(); });   // the typeset formula, as a PNG
  bind('p', 'calc-vim-put', 'paste', (d) => pasteClip(d));
  bind('M-w', 'calc-copy-as-kill', 'copy', (d) => copyTop(d));
  bind('C-y', 'calc-yank', 'yank', (d) => {
    const fallback = () => {
      if (!d.killRing.length) throw new CalcError('Nothing to yank');
      d.calc.push(d.killRing[d.killRing.length - 1]);
    };
    return d.ui.paste().then((text) => (text && text.trim() ? pasteText(d, text) : fallback()), fallback);
  });

  // --- misc ---
  bind('x', 'calc-execute-extended-command', 'M-x', (d) => d.mx());
  bind('M-x', 'calc-execute-extended-command', 'M-x', (d) => d.mx());
  bind('q', 'calc-quit', 'hide', (d) => d.ui.showKeyboard(false), { noTrail: true });
  bind('?', 'calc-help', 'help', (d) => (d.ui.help ? d.ui.help() : say(d,
    'Prefixes: a algebra · d display · m modes · s store · r recall · f functions · k combinatorics · c convert · t trail. ' +
    "' formula · = eval · N numeric · U undo · C-u n arg · M-x command")), { noTrail: true });
  bind('M-p', 'calc-precision', 'prec', (d, n) => {   // precision (Emacs Calc has it on p; here p pastes)
    const set = (v) => { const p = parseInt(v, 10); if (!(p >= 1 && p <= 17)) throw new CalcError('Precision must be 1–17'); d.calc.mode.prec = p; d.calc.mode.fmt = 'norm'; };
    if (n != null) set(n); else d.ask('Precision: ', set, { initial: String(d.calc.mode.prec) });
  });

  // --- a: algebra ---
  bind('a s', 'calc-simplify', 'simplify', (d) => d.calc.simplifyTop());
  bind('a e', 'calc-simplify-extended', 'simplify', (d) => d.calc.simplifyTop());
  bind('a x', 'calc-expand', 'expand', (d) => d.calc.expandTop());
  bind('a c', 'calc-collect', 'collect', (d) => withVar(d, 'Collect terms involving', (v) => d.calc.collectTop(v)));
  bind('a d', 'calc-derivative', 'd/dx', (d) => withVar(d, 'Differentiate with respect to', (v) => d.calc.differentiate(v)));
  bind('a i', 'calc-integral', '∫ dx', (d) => withVar(d, 'Integration variable', (v) => d.calc.integrateTop(v)));
  bind('a I', 'calc-num-integral', '∫ₐᵇ num', (d) => {
    const v0 = d.calc.formulaVars()[0] || 'x';
    d.ask('Integrate — variable, from, to: ', (s) => {
      const [v, a, b] = s.split(',').map((t) => t.trim());
      if (b === undefined) throw new CalcError('Type: variable, from, to   (e.g. x, 0, 1)');
      d.calc.integrateNumericTop(v, d.calc.numberFrom(a), d.calc.numberFrom(b));
    }, { initial: `${v0}, 0, 1` });
  });
  bind('a S', 'calc-solve-for', 'solve', (d) => {
    const all = d.calc.flags.H;
    d.calc.flags = { I: false, H: false };
    const t = d.calc.top();
    if (E.isFormula(t) && t.k === 'vec') {   // a system: solve for all its variables at once
      const vars = d.calc.formulaVars();
      d.ask('Solve for variables: ', (vs) => {
        const n = d.calc.solveTop(vs, all);
        if (n > 1) say(d, `${n} solution sets`);
      }, { initial: vars.slice(0, t.items.length).join(', ') });
      return;
    }
    withVar(d, 'Variable to solve for', (v) => {
      const n = d.calc.solveTop(v, all);
      if (n > 1 && !all) say(d, `${n} solutions — use H a S to get all of them`);
    });
  });
  bind('a P', 'calc-poly-roots', 'poly roots', (d) => withVar(d, 'Polynomial roots in', (v) => {
    const { real, complex } = d.calc.polyRootsTop(v);
    say(d, `${real.length} real root${real.length === 1 ? '' : 's'}${complex ? `, ${complex} complex (not shown)` : ''}`);
  }));
  bind('a R', 'calc-find-root', 'root', (d) => {
    const v0 = d.calc.formulaVars()[0];
    if (!v0) throw new CalcError('Put a formula like x^2 - 2 on the stack first');
    d.ask('Root — variable, initial guess: ', (s) => {
      const [v, g] = s.split(',').map((t) => t.trim());
      const r = d.calc.findRoot(v, g ? d.calc.numberFrom(g) : 1);
      say(d, `${v} = ${d.calc.format(r)}`);
    }, { initial: `${v0}, 1` });
  });
  bind('a b', 'calc-substitute', 'subst', (d) => {
    d.ask('Substitute old: ', (oldSrc) => {
      d.ask(`Substitute new for ${oldSrc}: `, (newSrc) => d.calc.substituteTop(oldSrc, newSrc));
    }, { initial: d.calc.formulaVars()[0] || '' });
  });

  // --- d: display ---
  const setFmt = (fmt, label) => (d, n) => {
    const m = d.calc.mode;
    const done = (v) => {
      const k = parseInt(v, 10);
      if (!(k >= 0 && k <= 15)) throw new CalcError('Digits must be 0–15');
      m.fmt = fmt; m.digits = k;
    };
    if (n != null) done(n);
    else if (fmt === 'fix') d.ask(`${label} digits: `, done, { initial: String(m.digits) });
    else done(Math.min(15, m.prec - 1));
  };
  bind('d n', 'calc-normal-notation', 'normal', (d, n) => {
    const m = d.calc.mode;
    m.fmt = 'norm';
    if (n != null) m.prec = Math.min(17, Math.max(1, n));
  });
  bind('d f', 'calc-fix-notation', 'fix', setFmt('fix', 'Fix'));
  bind('d s', 'calc-sci-notation', 'sci', setFmt('sci', 'Sci'));
  bind('d e', 'calc-eng-notation', 'eng', setFmt('eng', 'Eng'));
  bind('d g', 'calc-group-digits', 'group 1,000', (d) => { d.calc.mode.group = !d.calc.mode.group; });
  bind('d N', 'calc-normal-language', 'normal lang', (d) => { d.calc.mode.lang = 'normal'; });
  bind('d L', 'calc-latex-language', 'LaTeX', (d) => { d.calc.mode.lang = 'latex'; say(d, 'LaTeX language mode — M-w copies LaTeX'); });
  bind('d T', 'calc-tex-language', 'TeX', (d) => { d.calc.mode.lang = 'latex'; });
  bind('d B', 'calc-big-language', 'Big', (d) => { d.calc.mode.lang = 'big'; });
  bind('d SPC', 'calc-refresh', 'refresh', () => {});

  // --- m: modes ---
  bind('m d', 'calc-degrees-mode', 'degrees', (d) => { d.calc.mode.angle = 'deg'; });
  bind('m r', 'calc-radians-mode', 'radians', (d) => { d.calc.mode.angle = 'rad'; });
  bind('m s', 'calc-symbolic-mode', 'symbolic', (d) => {
    d.calc.mode.symbolic = !d.calc.mode.symbolic;
    say(d, d.calc.mode.symbolic ? 'Symbolic mode: sqrt(2), pi stay exact — N gives numbers' : 'Numeric mode');
  });
  bind('m m', 'calc-save-modes', 'save', (d) => say(d, 'Modes are saved automatically'));

  // --- s: store, r: recall ---
  // s l: let — several variables at once, e.g.  V = 355, k = 2  (not stored; Emacs Calc's s l takes one at a time)
  bind('s l', 'calc-let', 'let vars', (d) => {
    const free = d.calc.formulaVars().filter((v) => !(v in E.CONSTANTS));
    if (!free.length) throw new CalcError('No variables in the formula on top of the stack');
    d.ask('Let (name = value, …): ', (s) => {
      const assign = [];
      for (const part of s.split(',')) {
        if (!part.trim()) continue;
        const m = part.match(/^\s*([A-Za-z_][A-Za-z0-9_']*)\s*:?=\s*(.+?)\s*$/);
        if (!m) throw new CalcError('Type: name = value, …   (e.g. V = 355, k = 2)');
        assign.push([m[1], m[2]]);
      }
      if (!assign.length) throw new CalcError('Type: name = value, …   (e.g. V = 355, k = 2)');
      d.calc.letVars(assign);
    }, { initial: free.map((v) => `${v} = `).join(', ') });
  });
  bind('s s', 'calc-store', 'store', (d) => d.ask('Store: ', (v) => d.calc.store(v.trim(), false), { complete: varNames(d) }));
  bind('s t', 'calc-store-into', 'store & pop', (d) => d.ask('Store into: ', (v) => d.calc.store(v.trim(), true), { complete: varNames(d) }));
  bind('s r', 'calc-recall', 'recall', (d) => d.ask('Recall: ', (v) => d.calc.recall(v.trim()), { complete: varNames(d) }));
  bind('s u', 'calc-unstore', 'unstore', (d) => d.ask('Unstore: ', (v) => d.calc.unstore(v.trim()), { complete: varNames(d) }));
  bind('s x', 'calc-store-exchange', 'exchange', (d) => d.ask('Exchange with: ', (v) => d.calc.exchange(v.trim()), { complete: varNames(d) }));
  bind('s v', 'calc-list-variables', 'list vars', (d) => {
    const e = Object.entries(d.calc.vars);
    say(d, e.length ? e.map(([k, v]) => `${k} = ${d.calc.format(v)}`).join('   ') : 'No stored variables');
  }, { noTrail: true });
  for (let i = 0; i <= 9; i++) {
    bind(`s ${i}`, `calc-store-q${i}`, `→q${i}`, (d) => d.calc.store(`q${i}`, false));
    bind(`r ${i}`, `calc-recall-q${i}`, `q${i}`, (d) => d.calc.recall(`q${i}`));
  }

  // --- f: functions ---
  bind('f h', 'calc-hypot', 'hypot', op('hypot'));
  bind('f n', 'calc-min', 'min', op('min'));
  bind('f x', 'calc-max', 'max', op('max'));
  bind('f g', 'calc-gamma', 'Γ', op('gamma'));
  bind('f T', 'calc-arctan2', 'atan2', op('atan2'));
  bind('f e', 'calc-erf', 'erf', op('erf'));
  bind('f b', 'calc-beta', 'B(a,b)', op('beta'));
  bind('f B', 'calc-inc-beta', 'I_x(a,b)', op('betaI'));
  bind('f G', 'calc-inc-gamma', 'P(a,x)', op('gammaP'));
  bind('f c', 'calc-ceiling', 'ceil', op('ceil'));
  bind('f t', 'calc-trunc', 'trunc', op('trunc'));

  // --- k: combinatorics ---
  bind('k c', 'calc-choose', 'nCr', op('choose'));
  bind('k g', 'calc-gcd', 'gcd', op('gcd'));
  bind('k l', 'calc-lcm', 'lcm', op('lcm'));
  bind('k p', 'calc-prime-test', 'prime?', (d) => {
    const t = d.calc.top();
    say(d, `${d.calc.format(t)} is ${isPrime(t) ? '' : 'not '}prime`);
  }, { noTrail: true });
  bind('k f', 'calc-prime-factors', 'factors', (d) => {
    const t = d.calc.top();
    say(d, `${d.calc.format(t)} = ${primeFactors(t).join(' · ')}`);
  }, { noTrail: true });
  bind('k r', 'calc-random', 'random', (d) => {
    d.calc.transact(() => {
      d.calc.commitEntry();
      const m = d.calc.stack.pop();
      if (!(typeof m === 'number')) throw new CalcError('random: number needed');
      d.calc.stack.push(Number.isInteger(m) && m > 0 ? Math.floor(Math.random() * m) : Math.random() * m);
    });
  });

  // --- k: probability distributions (stack: parameters, then the random variable; I = lower tail, H = inverse) ---
  const dist = (L) => (d) => { if (!E.Probability) throw new CalcError('Probability module not loaded'); d.calc.applyDist(L); };
  bind('k N', 'calc-utpn', 'normal', dist('n'));
  bind('k T', 'calc-utpt', 'Student t', dist('t'));
  bind('k C', 'calc-utpc', 'chi²', dist('c'));
  bind('k F', 'calc-utpf', 'F dist', dist('f'));
  bind('k B', 'calc-utpb', 'binomial', dist('b'));
  bind('k P', 'calc-utpp', 'Poisson', dist('p'));
  // --- k: more number theory ---
  bind('k n', 'calc-next-prime', 'next prime', op('nextprime'));
  bind('k t', 'calc-totient', 'totient', op('totient'));
  bind('k m', 'calc-moebius', 'Möbius', op('moebius'));
  bind('k d', 'calc-double-factorial', 'n!!', op('dfact'));
  bind('k s', 'calc-stirling-number', 'Stirling', op('stir1'));
  bind('k b', 'calc-bernoulli-number', 'Bernoulli', (d) => d.calc.bernoulliTop());
  bind('k e', 'calc-euler-number', 'Euler', op('euler'));

  // --- c: convert ---
  bind('c d', 'calc-to-degrees', 'r→deg', op('deg'));
  bind('c r', 'calc-to-radians', 'd→rad', op('rad'));
  bind('c f', 'calc-float', 'float', (d) => d.calc.floatTop());
  bind('c F', 'calc-fraction', '→ frac', (d) => d.calc.fractionTop());
  bind('c c', 'calc-clean', 'clean', (d) => d.calc.cleanTop());
  bind('c p', 'calc-polar', 'polar', (d) => { d.calc.mode.polar = !d.calc.mode.polar; });

  // --- t: trail ---
  bind('t d', 'calc-trail-display', 'show trail', (d) => d.ui.toggleTrail(), { noTrail: true });

  // --- percentages ---
  bind('M-%', 'calc-percent', '%', (d) => d.calc.percentTop());
  bind('c %', 'calc-convert-percent', '→ %', (d) => d.calc.toPercentTop());
  bind('b %', 'calc-percent-change', '% change', (d) => d.calc.percentChange());
  bind('m a', 'calc-algebraic-mode', 'alg mode', (d) => {
    d.calc.mode.algebraic = !d.calc.mode.algebraic;
    say(d, d.calc.mode.algebraic ? 'Algebraic mode: digits, ( and [ start a formula — type 2+3*4 RET' : 'Algebraic mode off (RPN)');
  });

  // --- fractions, complex numbers ---
  bind(':', 'calc-fdiv', 'a:b', op('fdiv'));
  bind('J', 'calc-conj', 'conj', op('conj'));
  bind('G', 'calc-argument', 'arg', op('arg'));
  bind('f r', 'calc-re', 're', op('re'));
  bind('f i', 'calc-im', 'im', op('im'));
  bind('m f', 'calc-frac-mode', 'frac mode', (d) => {
    d.calc.mode.frac = !d.calc.mode.frac;
    say(d, d.calc.mode.frac ? 'Fraction mode: 1/3 gives 1:3' : 'Fraction mode off: 1/3 gives 0.333…');
  });
  bind('m p', 'calc-polar-mode', 'polar', (d) => { d.calc.mode.polar = !d.calc.mode.polar; });
  // ( and [ start a complex number or vector, typed in the minibuffer
  bind('(', 'calc-begin-complex', '( , )', (d) => d.ask('Algebraic: ', (s) => d.calc.algebraic(s), { initial: '(' }));
  bind('[', 'calc-begin-vector', '[ ]', (d) => d.ask('Algebraic: ', (s) => d.calc.algebraic(s), { initial: '[' }));

  // --- v / V: vectors and matrices ---
  // Commands that need a count use the prefix argument (C-u 3 v p) or ask for it.
  function count(d, n, label, fn) {
    if (n != null) return fn(n);
    d.ask(`${label}: `, (t) => {
      const k = parseInt(t, 10);
      if (!(k >= 0)) throw new CalcError(`${label}: type a whole number`);
      fn(k);
    });
  }
  bind('|', 'calc-concat', 'concat', op('vconcat'));
  bind('v p', 'calc-pack', 'pack', (d, n) => count(d, n, 'Pack how many', (k) => d.calc.pack(k)));
  bind('v u', 'calc-unpack', 'unpack', (d) => d.calc.unpack());
  bind('v x', 'calc-index', 'index', (d, n) => count(d, n, 'Size of vector', (k) => d.calc.pushVFunc('index', k)));
  bind('v i', 'calc-ident', 'identity', (d, n) => count(d, n, 'Size of matrix', (k) => d.calc.pushVFunc('idn', k)));
  bind('v b', 'calc-build-vector', 'build', (d, n) => count(d, n, 'Number of copies', (k) => d.calc.buildVector(k)));
  bind('v r', 'calc-mrow', 'row', (d, n) => count(d, n, 'Row number', (k) => d.calc.part('row', k)));
  bind('v c', 'calc-mcol', 'column', (d, n) => count(d, n, 'Column number', (k) => d.calc.part('col', k)));
  bind('v d', 'calc-diag', 'diag', op('diag'));
  bind('v t', 'calc-transpose', 'transpose', op('trn'));
  bind('v S', 'calc-sort', 'sort', (d) => {   // V S sorts a vector (I V S: largest first), as in Calc
    const rev = d.calc.flags.I;
    d.calc.flags = { I: false, H: false };
    d.calc.mapTop((t) => {
      if (!t || t.k !== 'vec') throw new CalcError('Sort needs a vector on top');
      if (!t.items.every((x) => x.k === 'num')) throw new CalcError('Sort works on vectors of plain numbers');
      const items = [...t.items].sort((p, q) => (rev ? q.v - p.v : p.v - q.v));
      return { ...t, items };
    });
  });
  bind('v l', 'calc-vlength', 'length', op('vlen'));
  bind('v D', 'calc-mdet', 'det', op('det'));
  bind('v T', 'calc-mtrace', 'trace', op('tr'));
  bind('v C', 'calc-cross', 'cross', op('cross'));
  // V R / V M: Calc asks for an operator key; type a key (+ * Q S …) or a function name.
  const KEYFN = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '^': 'pow', '%': 'mod', ':': 'fdiv',
    Q: 'sqrt', S: 'sin', C: 'cos', T: 'tan', L: 'ln', E: 'exp', A: 'abs', '&': 'inv', n: 'neg', '!': 'fact',
    F: 'floor', R: 'round', J: 'conj', G: 'arg' };
  const fnFrom = (t) => KEYFN[t.trim()] || t.trim();
  bind('v R', 'calc-reduce', 'reduce', (d) => d.ask('Reduce with (+ * max …): ', (t) => d.calc.reduceTop(fnFrom(t)), { initial: '+' }));
  bind('v M', 'calc-map', 'map', (d) => d.ask('Map (Q S L … or a name): ', (t) => d.calc.mapVector(fnFrom(t))));

  // --- u: statistics on a vector (Calc's u M, u S …) ---
  const statsCmd = (base, variants = {}) => (d) => {
    const { I, H } = d.calc.flags;
    d.calc.flags = { I: false, H: false };
    const name = (I && H && variants.IH) || (I && !H && variants.I) || (H && !I && variants.H) || base;
    d.calc.apply(name, d.takeKeep());
  };
  bind('u M', 'calc-vector-mean', 'mean', statsCmd('vmean', { H: 'vmedian' }));
  bind('u S', 'calc-vector-sdev', 'std dev', statsCmd('vsdev', { I: 'vpsdev', H: 'vvar', IH: 'vpvar' }));
  // --- u: units (lower-case keys; the upper-case ones above are statistics, as in Calc) ---
  const unitNames = (d) => [...Object.keys(E.Units ? E.Units.UNITS : {}), ...Object.keys(d.calc.userUnits || {})];
  bind('u c', 'calc-convert-units', 'convert', (d) => d.ask('New units: ', (t) => d.calc.convertUnits(t), { complete: unitNames(d) }));
  bind('u s', 'calc-simplify-units', 'simplify', (d) => d.calc.simplifyUnits());
  bind('u b', 'calc-base-units', '→ SI base', (d) => d.calc.baseUnits());
  bind('u t', 'calc-convert-temperature', 'temperature', (d) =>
    d.ask('New temperature units (K degC degF degR): ', (t) => d.calc.convertTemp(t), { complete: ['K', 'degC', 'degF', 'degR'] }));
  bind('u r', 'calc-remove-units', 'strip units', (d) => d.calc.removeUnits());
  bind('u x', 'calc-extract-units', 'units only', (d) => d.calc.extractUnits());
  bind('u v', 'calc-view-units-table', 'table', (d) => d.ui.showPanel('Units', E.Units.tableRows(d.calc)), { noTrail: true });
  bind('u d', 'calc-define-unit', 'define', (d) =>
    d.ask('Define unit name (value = top of stack): ', (n) => { d.calc.defineUnit(n.trim()); say(d, `Defined unit ${n.trim()}`); }), { noTrail: true });
  bind('u u', 'calc-undefine-unit', 'undefine', (d) =>
    d.ask('Undefine unit: ', (n) => { d.calc.undefineUnit(n.trim()); say(d, `Removed unit ${n.trim()}`); }, { complete: Object.keys(d.calc.userUnits || {}) }), { noTrail: true });

  bind('u G', 'calc-vector-geometric-mean', 'geo mean', statsCmd('vgmean'));
  bind('u #', 'calc-vector-count', 'count', statsCmd('vcount'));
  bind('u +', 'calc-vector-sum', 'sum', statsCmd('vsum'));
  bind('u *', 'calc-vector-prod', 'product', statsCmd('vprod'));
  bind('u X', 'calc-vector-max', 'max', statsCmd('vmax'));
  bind('u N', 'calc-vector-min', 'min', statsCmd('vmin'));

  // --- g: graphics (Calc uses gnuplot; we draw on a canvas) ---
  const TRIG = /"f":"(sin|cos|tan|asin|acos|atan|atan2)"/;
  function curvesFrom(d, v) {
    const t = d.calc.top();
    if (!E.isFormula(t)) return [{ node: { k: 'num', v: t }, label: d.calc.exact(t) }];
    if (t.k === 'call' && t.f === 'eq') {
      const [l, r] = t.args;
      if (l.k === 'var' && l.v !== v) return [{ node: r, label: d.calc.exact(t) }];   // y = f(x)
      return [{ node: l, label: d.calc.exact(l) }, { node: r, label: d.calc.exact(r) }];  // f(x) = g(x)
    }
    return [{ node: t, label: d.calc.exact(t) }];
  }
  function plotVar(d, nodes) {
    const vars = new Set();
    for (const n of nodes) for (const v of E.isFormula(n) ? JSON.stringify(n).match(/"k":"var","v":"[^"]+"/g) || [] : [])
      vars.add(v.slice(15, -1));
    const free = [...vars].filter((v) => !(v in E.CONSTANTS) && !(v in d.calc.vars));
    return free.includes('x') ? 'x' : free[0] || [...vars][0] || 'x';
  }
  function draw(d) {
    const g = d.graph;
    const env = { ...d.calc.vars };
    delete env[g.v];
    d.ui.plot({ curves: g.curves, v: g.v, xmin: g.xmin, xmax: g.xmax, ymin: g.ymin, ymax: g.ymax,
      env, calcCtx: d.calc.ctx, grid: g.grid, key: g.key });
  }
  function askRange(d, then) {
    const g = d.graph;
    const mentions = (v) => g.curves.some((c) => JSON.stringify(c.node).includes(`"k":"var","v":"${v}"`));
    const v = g.v && mentions(g.v) ? g.v : plotVar(d, g.curves.map((c) => c.node));
    let lo = g.xmin, hi = g.xmax;
    if (lo == null || v !== g.v) {
      const deg = d.calc.mode.angle === 'deg' && g.curves.some((c) => TRIG.test(JSON.stringify(c.node)));
      [lo, hi] = deg ? [-360, 360] : [-10, 10];
    }
    d.ask('Plot — variable, from, to: ', (s) => {
      const [name, a, b] = s.split(',').map((t) => t.trim());
      if (b === undefined) throw new CalcError('Type: variable, from, to   (e.g. x, -10, 10)');
      const xmin = d.calc.numberFrom(a), xmax = d.calc.numberFrom(b);
      if (!(xmax > xmin)) throw new CalcError('"to" must be larger than "from"');
      Object.assign(g, { v: name, xmin, xmax });
      draw(d);
      then && then();
    }, { initial: `${v}, ${lo}, ${hi}` });
  }
  bind('g f', 'calc-graph-fast', 'plot', (d) => {
    const v = plotVar(d, [d.calc.top()]);
    d.graph.curves = curvesFrom(d, v);
    d.graph.ymin = d.graph.ymax = null;
    askRange(d, () => d.ui.say('Drag to pan · pinch to zoom · hold to trace · C-g closes'));
  }, { noTrail: true });
  // g F: a 3-D surface z = f(x, y) of the formula on top of the stack.
  bind('g F', 'calc-graph-fast-3d', '3-D plot', (d) => {
    const t = d.calc.top();
    if (!E.isFormula(t)) throw new CalcError('Put a formula in two variables on the stack first');
    const vars = d.calc.formulaVars().filter((v) => !(v in E.CONSTANTS) && !(v in d.calc.vars));
    const [a = 'x', b = 'y'] = vars;
    d.ask('3-D plot — x, from, to, y, from, to: ', (s) => {
      const p = s.split(',').map((x) => x.trim());
      if (p.length < 6) throw new CalcError('Type: x, from, to, y, from, to   (e.g. x, -3, 3, y, -3, 3)');
      const [xv, x0, x1, yv, y0, y1] = p;
      const xmin = d.calc.numberFrom(x0), xmax = d.calc.numberFrom(x1), ymin = d.calc.numberFrom(y0), ymax = d.calc.numberFrom(y1);
      if (!(xmax > xmin) || !(ymax > ymin)) throw new CalcError('Each "to" must be larger than its "from"');
      const env = { ...d.calc.vars }; delete env[xv]; delete env[yv];
      const node = t.k === 'call' && t.f === 'eq' ? t.args[1] : t;
      d.ui.plot3d({ node, label: d.calc.exact(t), xv, xmin, xmax, yv, ymin, ymax, env, calcCtx: d.calc.ctx });
      d.ui.say('Drag to rotate · pinch to zoom · C-g closes');
    }, { initial: `${a}, -3, 3, ${b}, -3, 3` });
  }, { noTrail: true });
  bind('g a', 'calc-graph-add', '+curve', (d) => {
    const v = d.graph.curves.length && d.graph.v ? d.graph.v : plotVar(d, [d.calc.top()]);
    d.graph.curves.push(...curvesFrom(d, v));
    d.ui.say(`${d.graph.curves.length} curve${d.graph.curves.length > 1 ? 's' : ''} — g p plots them`);
    if (d.ui.plotOpen()) draw(d);
  }, { noTrail: true });
  bind('g p', 'calc-graph-plot', 'plot all', (d) => {
    if (!d.graph.curves.length) throw new CalcError('No curves yet — g a adds the formula on the stack');
    askRange(d);
  }, { noTrail: true });
  bind('g d', 'calc-graph-delete', 'del curve', (d) => {
    if (!d.graph.curves.length) throw new CalcError('No curves');
    d.graph.curves.pop();
    if (d.ui.plotOpen()) { if (d.graph.curves.length) draw(d); else d.ui.closePlot(); }
  }, { noTrail: true });
  bind('g c', 'calc-graph-clear', 'clear', (d) => { Object.assign(d.graph, { curves: [], v: null, xmin: null, xmax: null, ymin: null, ymax: null }); d.ui.closePlot(); d.ui.say('Plot cleared'); }, { noTrail: true });
  bind('g r', 'calc-graph-range-x', 'x range', (d) => {
    if (!d.graph.curves.length) throw new CalcError('Nothing plotted yet — g f');
    askRange(d);
  }, { noTrail: true });
  bind('g R', 'calc-graph-range-y', 'y range', (d) => {
    const g = d.graph;
    d.ask('y range — from, to (empty = auto): ', (s) => {
      if (!s.trim()) { g.ymin = g.ymax = null; }
      else {
        const [a, b] = s.split(',').map((t) => d.calc.numberFrom(t.trim()));
        if (!(b > a)) throw new CalcError('"to" must be larger than "from"');
        g.ymin = a; g.ymax = b;
      }
      if (g.curves.length && g.xmin != null) draw(d);
    }, { initial: g.ymin != null ? `${g.ymin}, ${g.ymax}` : '' });
  }, { noTrail: true });
  bind('g g', 'calc-graph-grid', 'grid', (d) => { d.graph.grid = !d.graph.grid; if (d.ui.plotOpen()) draw(d); }, { noTrail: true });
  bind('g k', 'calc-graph-key', 'legend', (d) => { d.graph.key = !d.graph.key; if (d.ui.plotOpen()) draw(d); }, { noTrail: true });
  bind('g P', 'calc-graph-print', 'save png', (d) => {
    if (!d.ui.plotOpen()) throw new CalcError('No plot showing');
    d.ui.sharePlot();
  }, { noTrail: true });

  // --- d 2 / d 8 / d 6 / d 0 / d r: display radix ---
  const setRadix = (r) => (d) => { d.calc.mode.radix = r; };
  bind('d 2', 'calc-binary-radix', 'binary', setRadix(2));
  bind('d 8', 'calc-octal-radix', 'octal', setRadix(8));
  bind('d 6', 'calc-hex-radix', 'hex', setRadix(16));
  bind('d 0', 'calc-decimal-radix', 'decimal', setRadix(10));
  bind('d r', 'calc-radix', 'radix', (d, n) => {
    const set = (v) => { const r = parseInt(v, 10); if (!(r >= 2 && r <= 36)) throw new CalcError('Radix must be 2–36'); d.calc.mode.radix = r; };
    if (n != null) set(n); else d.ask('Display radix (2–36): ', set, { initial: String(d.calc.mode.radix || 10) });
  });

  // --- b: bitwise operations on integers in a word of b w bits ---
  bind('b w', 'calc-word-size', 'word size', (d, n) => {
    const set = (v) => {
      const w = parseInt(v, 10);
      if (!(w >= 1 && w <= 53)) throw new CalcError('Word size must be 1–53 bits here (JavaScript numbers are exact to 53 bits)');
      d.calc.mode.word = w;
      say(d, `Word size ${w} bits`);
    };
    if (n != null) set(n); else d.ask('Word size (bits): ', set, { initial: String(d.calc.mode.word || 32) });
  });
  bind('b a', 'calc-and', 'and', op('and'));
  bind('b o', 'calc-or', 'or', op('or'));
  bind('b x', 'calc-xor', 'xor', op('xor'));
  bind('b d', 'calc-diff', 'diff', op('diff'));
  bind('b n', 'calc-not', 'not', op('not'));
  bind('b c', 'calc-clip', 'clip', op('clip'));
  // shifts take the count from the prefix argument (default 1), like Calc
  const shiftCmd = (fname) => (d, n) => d.calc.mapTop((t) => E.simplify({ k: 'call', f: fname, args: [t, { k: 'num', v: n ?? 1 }] }, d.calc.ctx));
  bind('b l', 'calc-lshift-binary', 'shift ←', shiftCmd('lsh'));
  bind('b r', 'calc-rshift-binary', 'shift →', shiftCmd('rsh'));
  bind('b R', 'calc-rshift-arith', 'arith →', shiftCmd('ash'));
  bind('b t', 'calc-rotate-binary', 'rotate', shiftCmd('rot'));

  // --- more algebra: Taylor, factor, fit, sums, min/max ---
  bind('a t', 'calc-taylor', 'Taylor', (d, n) => {
    const v0 = d.calc.formulaVars()[0] || 'x';
    d.ask('Taylor — variable[=point], order: ', (t) => {
      const [lhs, ord] = t.split(',').map((x) => x.trim());
      const [v, at] = lhs.split('=').map((x) => x.trim());
      const order = ord ? parseInt(ord, 10) : 5;
      const point = at ? d.calc.numberFrom(at) : 0;
      d.calc.taylorTop(v, point, order);
    }, { initial: `${v0}, ${n ?? 5}` });
  });
  bind('a f', 'calc-factor', 'factor', (d) => withVar(d, 'Factor in', (v) => d.calc.factorTop(v)));
  bind('a F', 'calc-curve-fit', 'fit', (d) => d.ask('Fit model (a + b x, a + b x + c x^2 …, or 1–4 = polynomial degree): ', (m) => {
    const info = d.calc.fitTop(m);
    const ps = Object.entries(info.params).map(([k, v]) => `${k} = ${d.calc.format(v)}`).join('  ');
    say(d, `${ps}   R² = ${info.r2.toFixed(6)}`);
  }, { initial: '1' }));
  const rangeCmd = (product) => (d) => {
    const v0 = d.calc.formulaVars()[0] || 'k';
    d.ask(`${product ? 'Product' : 'Sum'} — variable, from, to: `, (t) => {
      const [v, a, b] = t.split(',').map((x) => x.trim());
      if (b === undefined) throw new CalcError('Type: variable, from, to   (e.g. k, 1, 10)');
      d.calc.sumTop(v, d.calc.numberFrom(a), d.calc.numberFrom(b), product);
    }, { initial: `${v0}, 1, 10` });
  };
  bind('a +', 'calc-summation', 'Σ sum', rangeCmd(false));
  bind('a *', 'calc-product', 'Π product', rangeCmd(true));
  const extCmd = (max) => (d) => {
    const v0 = d.calc.formulaVars()[0] || 'x';
    d.ask(`${max ? 'Maximize' : 'Minimize'} — variable, guess (or low, high): `, (t) => {
      const [v, ...rest] = t.split(',').map((x) => x.trim());
      const nums = rest.filter(Boolean).map((x) => d.calc.numberFrom(x));
      const r = d.calc.extremumTop(v, nums, max);
      say(d, `${max ? 'max' : 'min'} at ${v} = ${d.calc.format(r.x)}, value ${d.calc.format(r.y)}`);
    }, { initial: `${v0}, 0` });
  };
  bind('a N', 'calc-find-minimum', 'minimize', extCmd(false));
  bind('a X', 'calc-find-maximum', 'maximize', extCmd(true));

  // --- keyboard macros: C-x ( … C-x ) records, X (or C-x e) replays; C-u n X repeats n times ---
  bind('C-x (', 'calc-start-kbd-macro', 'record', (d) => {
    if (d.recording) throw new CalcError('Already defining a keyboard macro');
    d.recording = []; say(d, 'Defining keyboard macro… (C-x ) to finish)');
  }, { noTrail: true, keepFlags: true });
  bind('C-x )', 'calc-end-kbd-macro', 'stop', (d) => {
    if (!d.recording) throw new CalcError('Not defining a keyboard macro');
    const keys = d.recording.slice(0, -2);   // drop the C-x ) that ended it
    d.recording = null;
    d.calc.macro = keys;
    say(d, `Keyboard macro defined (${keys.length} key${keys.length === 1 ? '' : 's'}) — X runs it`);
  }, { noTrail: true, keepFlags: true });
  const runMacro = (d, n) => {
    if (!d.calc.macro || !d.calc.macro.length) throw new CalcError('No keyboard macro defined — C-x ( to start one');
    if (d.replaying) throw new CalcError('A macro can’t call itself');
    d.replaying = true;
    try {
      for (let i = 0; i < (n ?? 1); i++) for (const key of d.calc.macro) d.handle(key);
    } finally { d.replaying = false; }
  };
  bind('X', 'calc-call-last-kbd-macro', 'run macro', runMacro, { noTrail: true });
  bind('C-x e', 'calc-call-last-kbd-macro', 'run macro', runMacro, { noTrail: true });

  // GUI-only helpers (no Calc key; reachable through M-x and the keypad)
  COMMANDS['calc-reset'] = { name: 'calc-reset', label: 'reset', noTrail: true, run: (d) =>
    d.ask('Clear stack, variables and modes? (yes or no) ', (a) => {
      if (/^y/i.test(a.trim())) { d.calc.reset(); d.trail.length = 0; say(d, 'Reset'); }
    }) };
  COMMANDS['calc-toggle-angle'] = { name: 'calc-toggle-angle', label: 'Deg/Rad', noTrail: true,
    run: (d) => { d.calc.toggleAngle(); } };

  // ---------------------------------------------------------------------
  // Dispatcher: turns key presses into commands, like Emacs' command loop
  // ---------------------------------------------------------------------
  class Dispatcher {
    constructor(calc, ui) {
      this.calc = calc;
      this.ui = ui;
      this.seq = [];           // keys of a pending prefix, e.g. ['a']
      this.map = KEYMAP;       // keymap the next key is looked up in
      this.arg = null;         // numeric prefix argument as typed ("3", "-", "")
      this.argActive = false;  // collecting digits after C-u
      this.keep = false;       // K
      this.mini = null;        // active minibuffer prompt
      this.trail = [];
      this.history = calc.history || (calc.history = []);   // minibuffer history (M-p / M-n), saved with the state
      this.recording = null;   // keys of a macro being defined
      this.replaying = false;
      this.killRing = [];
      this.message = '';
      this.graph = { curves: [], v: null, xmin: null, xmax: null, ymin: null, ymax: null, grid: true, key: true };
      this.error = false;
    }

    // --- public: one key press ---
    feed(key) {
      if (this.recording && !this.replaying) this.recording.push(key);
      try {
        const r = this.handle(key);
        if (r && typeof r.then === 'function') r.then(() => this.ui.changed(), (e) => this.fail(e));
      } catch (err) {
        this.fail(err);
      }
      this.ui.changed();
    }
    fail(err) {
      this.resetPrefix();
      if (err instanceof CalcError) this.ui.say(err.message, true);
      else { this.ui.say('Error: ' + err.message, true); console.error(err); }
      this.ui.changed();
    }
    // Text from the keypad while a prompt is open (e.g. "sin(").
    insertText(text) {
      if (!this.mini) return;
      if (this.recording && !this.replaying) this.recording.push(...[...text].map((ch) => (ch === ' ' ? 'SPC' : ch)));
      this.mini.text += text;
      this.ui.changed();
    }

    // What the UI should show
    get pending() { return this.seq.length ? { keys: this.seq.join(' '), map: this.map } : null; }
    get argString() { return this.argActive || this.arg != null ? `C-u ${this.arg || ''}`.trim() : ''; }
    // Caption for a key in the current context (the keyboard shows these on each key)
    lookup(key) { return this.mini ? null : this.map[key] || null; }

    resetPrefix() { this.seq = []; this.map = KEYMAP; this.arg = null; this.argActive = false; }
    takeKeep() { const k = this.keep; this.keep = false; return k; }

    ask(prompt, done, opts = {}) {
      this.mini = { prompt, text: opts.initial || '', done, complete: opts.complete || null, hint: opts.hint || '', hpos: null };
      if (!opts.quiet) this.ui.showKeyboard(true);
    }
    mx() {
      const names = Object.keys(COMMANDS).sort();
      this.ask('M-x ', (name) => {
        name = name.trim();
        const b = COMMANDS[name] || COMMANDS['calc-' + name];
        if (!b) throw new CalcError(`No command ${name}`);
        return this.exec(b, name);
      }, { initial: 'calc-', complete: names });
    }
    runCommand(name) {
      try {
        const r = this.exec(COMMANDS[name], name);
        if (r && typeof r.then === 'function') r.then(() => this.ui.changed(), (e) => this.fail(e));
      } catch (err) { this.fail(err); }
      this.ui.changed();
    }

    handle(key) {
      if (this.mini) return this.miniKey(key);
      if (key === 'C-g' || key === 'ESC') {
        const had = this.seq.length || this.argActive || this.calc.entry;
        if (!had && this.ui.plotOpen && this.ui.plotOpen()) { this.ui.closePlot(); return null; }
        this.resetPrefix(); this.calc.entry = ''; this.keep = false; this.calc.flags = { I: false, H: false };
        if (had) this.ui.say('Quit');
        return null;
      }

      // Numeric prefix argument: C-u 3, C-u -, M-3
      if (key === 'C-u') { this.argActive = true; this.arg = ''; return null; }
      const metaDigit = /^M-(\d)$/.exec(key);
      if (metaDigit) { this.argActive = true; this.arg = (this.arg || '') + metaDigit[1]; return null; }
      if (this.argActive) {
        if (/^\d$/.test(key) || (key === '-' && this.arg === '')) { this.arg += key; return null; }
        this.argActive = false;
      }

      // Number entry (only outside a prefix): digits, '.', '_' for minus, 'e' for exponent
      const c = this.calc;
      if (!this.seq.length && c.mode.algebraic && !c.entry && (/^\d$/.test(key) || ['.', '(', '['].includes(key))) {
        this.ask('Algebraic: ', (src) => c.algebraic(src), { initial: key, quiet: true });   // m a: formulas without '
        return null;
      }
      if (!this.seq.length) {
        if (/^\d$/.test(key) || key === '.') { c.typeChar(key); return null; }
        if (key === '_') { if (c.entry) c.negateEntry(); else c.entry = '-'; return null; }
        if (key === 'e') { c.typeChar('e'); return null; }
        if (c.entry && key === ':' && /^-?\d+$/.test(c.entry)) { c.typeChar(':'); return null; }
        if (c.entry && key === 'p' && !c.entry.includes('#')) { c.typeChar('p'); return null; }
        if (key === '#' && /^\d+$/.test(c.entry)) { c.typeChar('#'); return null; }               // 16#
        if (c.entry.includes('#') && /^[0-9A-Za-z.]$/.test(key)) { c.typeChar(key); return null; }  // 16#FF   // 9.81 p 0.02 → 9.81 +/- 0.02
        if (c.entry) {
          if (key === 'DEL') { c.entry = c.entry.slice(0, -1); return null; }
          if (key === 'n') { c.negateEntry(); return null; }
        }
      }

      const b = this.map[key];
      if (!b) {
        const keys = [...this.seq, key].join(' ');
        this.resetPrefix();
        throw new CalcError(`${keys} is undefined`);
      }
      if (b.prefix) { this.seq.push(key); this.map = b.map; return null; }
      const keys = [...this.seq, key].join(' ');
      return this.exec(b, keys);
    }

    exec(b, keys) {
      const raw = this.arg;
      this.resetPrefix();
      let n = null;
      if (raw != null) n = raw === '' ? 4 : raw === '-' ? -1 : parseInt(raw, 10);   // like Emacs: bare C-u = 4
      const c = this.calc;
      if (!b.keepFlags && c.entry) {
        c.transact(() => c.commitEntry());
        this.trail.push({ tag: '', value: c.stack[c.stack.length - 1] });
        if (b.name === 'calc-enter' && n == null) return null;   // RET just finishes the number
      }

      const before = c.stack.length ? c.stack[c.stack.length - 1] : undefined;
      const lenBefore = c.stack.length;
      const modeBefore = { ...c.mode };
      const finish = () => {
        // A mode change (d 6, m f, …) gets its own undo step, as in Calc.
        if (!b.noTrail && JSON.stringify(modeBefore) !== JSON.stringify(c.mode)) {
          c.undoStack.push({ stack: c.stack.slice(), vars: { ...c.vars }, mode: modeBefore });
          c.redoStack = [];
        }
        if (!b.keepFlags) { c.flags = { I: false, H: false }; if (b.name !== 'calc-keep-args') this.keep = false; }
        const after = c.stack.length ? c.stack[c.stack.length - 1] : undefined;
        if (!b.noTrail && c.stack.length && (after !== before || c.stack.length !== lenBefore)) {
          this.trail.push({ tag: b.label || keys, value: after });
          if (this.trail.length > 500) this.trail.shift();
        }
      };
      const r = b.run(this, n);
      if (r && typeof r.then === 'function') return r.then(finish);
      finish();
      return r;
    }

    // --- minibuffer editing ---
    miniKey(key) {
      const m = this.mini;
      if (key === 'C-g' || key === 'ESC') { this.mini = null; this.ui.say('Quit'); return null; }
      if (key === 'RET') {
        this.mini = null;
        const t = m.text.trim();
        if (t) {   // newest last; a reused entry moves to the end instead of repeating
          const i = this.history.indexOf(t);
          if (i >= 0) this.history.splice(i, 1);
          this.history.push(t);
          if (this.history.length > 100) this.history.shift();
        }
        return m.done(m.text);   // done may open another prompt (a b asks twice)
      }
      if (key === 'M-p' || key === 'M-n') {   // previous / next history entry
        if (!this.history.length) return null;
        if (m.hpos === null) { m.saved = m.text; m.hpos = this.history.length; }
        m.hpos = Math.max(0, Math.min(this.history.length, m.hpos + (key === 'M-p' ? -1 : 1)));
        m.text = m.hpos === this.history.length ? m.saved : this.history[m.hpos];
        return null;
      }
      if (key === 'DEL') { m.text = m.text.slice(0, -1); return null; }
      if (key === 'SPC') { m.text += ' '; return null; }
      if (key === 'C-a' || key === 'C-k') { if (key === 'C-k') m.text = ''; return null; }
      if (key === 'C-u') { m.text = ''; return null; }
      if (key === 'TAB' && m.complete) {
        const hits = m.complete.filter((s) => s.startsWith(m.text));
        if (hits.length === 1) m.text = hits[0];
        else if (hits.length > 1) {
          let p = hits[0];
          for (const h of hits) while (!h.startsWith(p)) p = p.slice(0, -1);
          m.text = p;
          this.ui.say(hits.slice(0, 12).join('  ') + (hits.length > 12 ? '  …' : ''));
        }
        return null;
      }
      if (key === 'C-y') return this.ui.paste().then((t) => { if (this.mini === m) m.text += t || ''; });
      if ([...key].length === 1) { m.text += key; return null; }
      return null;   // ignore other chords inside the prompt
    }
  }

  // Save the last keyboard macro with the rest of the state.
  const P = E.Calc.prototype;
  if (!P.__macroPatched) {
    const ser = P.serialize, load = P.load;
    P.serialize = function () {
      const o = JSON.parse(ser.call(this));
      if (this.macro) o.macro = this.macro;
      if (this.history && this.history.length) o.history = this.history.slice(-100);
      return JSON.stringify(o);
    };
    P.load = function (json) {
      load.call(this, json);
      try {
        const d = typeof json === 'string' ? JSON.parse(json) : json;
        if (d && Array.isArray(d.macro)) this.macro = d.macro;
        if (d && Array.isArray(d.history)) this.history = d.history;
      } catch (_) { /* ignore */ }
    };
    P.__macroPatched = true;
  }

  const api = { KEYMAP, COMMANDS, Dispatcher };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcCommands = api;
})(typeof window !== 'undefined' ? window : globalThis);
