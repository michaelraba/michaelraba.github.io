/* app.js — UI glue: stack display, mode line, echo area / minibuffer / which-key,
 * calculator keypad, full Emacs keyboard (swipe in from the left edge), trail, persistence.
 */
(function () {
  'use strict';
  const { Calc } = window.CalcEngine;
  const { Dispatcher, KEYMAP } = window.CalcCommands;
  const STORAGE_KEY = 'pocket-calc-state-v1';

  const $ = (id) => document.getElementById(id);
  const stackEl = $('stack'), trailEl = $('trail'), echoEl = $('echo'), padEl = $('pad');
  const keypadEl = $('keypad'), kbdEl = $('kbd');
  const modeEl = $('mode'), flagsEl = $('flags'), argEl = $('arg'), sideEl = $('side');

  // ---------- state ----------
  const calc = new Calc(loadState());
  let layer = 'main';          // keypad layer
  let kbdOn = false;           // full keyboard showing
  let kbdAuto = false;         // keyboard was opened by a prompt and should close with it
  let trailOn = false;
  let panel = null;           // { title, rows } shown over the stack (u v)
  let message = '', messageIsError = false, messageTimer = null;

  const ui = {
    say(msg, isError) {
      message = msg; messageIsError = !!isError;
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => { message = ''; render(); }, isError ? 5000 : 4000);
    },
    help() { openHelp(); },
    copyImage() { copyFormulaImage(); },
    // During a demo the clipboard is a pretend one shown in the panel, so a demo never touches yours.
    copy(text) {
      if (demoClip != null) { demoClip = text; showDemoClip('copied'); return Promise.resolve(); }
      return navigator.clipboard ? navigator.clipboard.writeText(text).catch(() => {}) : Promise.resolve();
    },
    paste() {
      if (demoClip != null) { showDemoClip('pasted'); return Promise.resolve(demoClip); }
      return navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject(new Error('no clipboard'));
    },
    showKeyboard(on) {
      if (on && !kbdOn) kbdAuto = !!disp.mini;
      if (!on) kbdAuto = false;
      kbdOn = on;
    },
    toggleTrail() { trailOn = !trailOn; panel = null; },
    showPanel(title, rows) { panel = { title, rows }; trailOn = false; },
    plot(spec) { plotter3d.hide(); plotter.show(spec); },
    plot3d(spec) { plotter.hide(); plotter3d.show(spec); },
    plotOpen() { return plotter.open || plotter3d.open; },
    closePlot() { plotter.hide(); plotter3d.hide(); },
    sharePlot() { plotter.share(); },
    changed() { render(); saveState(); },
  };
  const disp = new Dispatcher(calc, ui);
  const plotter = new window.CalcPlotter($('stack-wrap'), { onClose: () => { plotter.hide(); render(); }, say: (m) => { ui.say(m); render(); } });
  const plotter3d = new window.CalcPlotter3D($('stack-wrap'), { onClose: () => { plotter3d.hide(); render(); }, say: (m) => { ui.say(m); render(); } });

  // ---------- calculator keypad ----------
  // A unit key attaches the unit to the number being typed / on the stack (5 → 5 ft), or types it in a prompt.
  function unitKey(name) {
    return { l: name, c: 'var', stay: true, fn: () => {
      if (disp.mini) { disp.insertText(name); return; }
      const keys = calc.entry || calc.stack.length ? ["'", '$', 'SPC', ...name, 'RET'] : ["'", ...name, 'RET'];
      keys.forEach((key) => disp.feed(key));
    } };
  }
  // 16# / 2# start a radix number; A–F type hex digits (digits 0–9 from the main keypad work too)
  function radixPrefix(r) {
    if (disp.mini) { disp.insertText(`${r}#`); return; }
    calc.entry = '';
    [...String(r), '#'].forEach((key) => disp.feed(key));
  }
  function hexKey(ch) {
    return { l: ch, c: 'num', stay: true, fn: () => {
      if (disp.mini) { disp.insertText(ch); return; }
      if (!calc.entry.includes('#')) { ui.say('Start with 16# first'); return; }
      disp.feed(ch);
    } };
  }
  // ± : while typing a number → 9.81 +/- …; in a prompt → " +/- "
  function plusMinus() {
    if (disp.mini) { disp.insertText(' +/- '); return; }
    if (calc.entry) { disp.feed('p'); return; }
    ui.say('Type a number first, then ± and its uncertainty');
  }
  // keys: Emacs keys to feed; text: what to insert while a prompt is open; layer: switch keypad layer;
  // cmd: run a named command; flag: highlight when that flag is on.
  const k = (l, keys, extra = {}) => ({ l, keys: keys.split(' '), ...extra });
  const BACK = { l: '◂ back', layer: 'main', c: 'prefix' };
  const IKEY = k('I', 'I', { c: 'flag', flag: 'I', text: null });
  const HKEY = k('H', 'H', { c: 'flag', flag: 'H', text: null });
  const LAYERS = {
    main: [
      [IKEY, k("' alg", "'", { c: 'fn' }), { l: 'a…', layer: 'a', c: 'prefix' }, { l: 'v…', layer: 'v', c: 'prefix' },
       k('undo', 'U', { c: 'fn', text: null })],
      [{ l: 'f…', layer: 'f', c: 'prefix' }, { l: 't…', layer: 't', c: 'prefix' }, { l: 's…', layer: 's', c: 'prefix' },
       { l: 'm…', layer: 'm', c: 'prefix' }, { l: 'u…', layer: 'u', c: 'prefix' }],
      [k('7', '7', { c: 'num' }), k('8', '8', { c: 'num' }), k('9', '9', { c: 'num' }), k('÷', '/', { c: 'op' }),
       k({ n: 'yˣ', I: 'ⁿ√y' }, '^', { c: 'op' })],
      [k('4', '4', { c: 'num' }), k('5', '5', { c: 'num' }), k('6', '6', { c: 'num' }), k('×', '*', { c: 'op' }),
       k({ n: '√x', I: 'x²' }, 'Q', { c: 'op', text: 'sqrt(' })],
      [k('1', '1', { c: 'num' }), k('2', '2', { c: 'num' }), k('3', '3', { c: 'num' }), k('−', '-', { c: 'op' }),
       k('1/x', '&', { c: 'op', text: '1/' })],
      [k('0', '0', { c: 'num' }), k('.', '.', { c: 'num' }), k('EEX', 'e', { c: 'fn' }), k('+', '+', { c: 'op' }),
       k('±', 'n', { c: 'op', text: '-' })],
      [k('swap', 'TAB', { c: 'fn' }), k('⌫', 'DEL', { c: 'fn' }), k('ENTER', 'RET', { c: 'enter', span: 2 }), { l: '⌨', kbd: true, c: 'prefix' }],
    ],
    a: [
      [k('= eval', '=', { c: 'op', text: '=' }), k('simp', 'a s', { c: 'op' }), k('d/dx', 'a d', { c: 'op' }),
       k('∫ dx', 'a i', { c: 'op' }), BACK],
      [k('solve', 'a S', { c: 'op' }), k('expand', 'a x', { c: 'op' }), k('collect', 'a c', { c: 'op' }),
       k('root', 'a R', { c: 'op' }), k('∫ num', 'a I', { c: 'op' })],
      [k('x', "' x RET", { c: 'var', text: 'x' }), k('y', "' y RET", { c: 'var', text: 'y' }), k('z', "' z RET", { c: 'var', text: 'z' }),
       k('subst', 'a b', { c: 'op' }), k('poly roots', 'a P', { c: 'op' })],
      [k('Taylor', 'a t', { c: 'op' }), k('factor', 'a f', { c: 'op' }), k('fit', 'a F', { c: 'op' }),
       k('Σ sum', 'a +', { c: 'op' }), k('min', 'a N', { c: 'op' })],
      [k('plot', 'g f', { c: 'op' }), k('+curve', 'g a', { c: 'op' }), k('plot all', 'g p', { c: 'op' }),
       k('x range', 'g r', { c: 'fn' }), k('clear plot', 'g c', { c: 'danger' })],
    ],
    v: [
      [IKEY, HKEY, k('[ ]', '[', { c: 'fn', text: '[' }), k('( , )', '(', { c: 'fn', text: '(' }), BACK],
      [k('pack', 'v p', { c: 'fn' }), k('unpack', 'v u', { c: 'fn' }), k('concat', '|', { c: 'fn', text: null }),
       k('length', 'v l', { c: 'fn' }), k('index', 'v x', { c: 'fn' })],
      [k('det', 'v D', { c: 'op', text: 'det(' }), k('inverse', '&', { c: 'op', text: 'inv(' }), k('transp', 'v t', { c: 'op', text: 'trn(' }),
       k('trace', 'v T', { c: 'op', text: 'tr(' }), k('ident', 'v i', { c: 'op' })],
      [k({ n: 'mean', H: 'median' }, 'u M', { c: 'op', text: 'vmean(' }), k({ n: 'std dev', I: 'pop sd', H: 'variance', IH: 'pop var' }, 'u S', { c: 'op', text: 'vsdev(' }),
       k('sum', 'u +', { c: 'op', text: 'vsum(' }), k('max', 'u X', { c: 'op', text: 'vmax(' }), k('cross', 'v C', { c: 'op', text: 'cross(' })],
      [k('conj', 'J', { c: 'op', text: 'conj(' }), k('arg', 'G', { c: 'op', text: 'arg(' }), k('re', 'f r', { c: 'op', text: 're(' }),
       k('im', 'f i', { c: 'op', text: 'im(' }), k('a:b', ':', { c: 'op', text: ':' })],
    ],
    u: [
      [k('convert', 'u c', { c: 'op' }), k('simp', 'u s', { c: 'op' }), k('→ SI', 'u b', { c: 'op' }), k('temp', 'u t', { c: 'op' }), BACK],
      [k('strip', 'u r', { c: 'fn' }), k('units of', 'u x', { c: 'fn' }), k('table', 'u v', { c: 'fn' }), k('define', 'u d', { c: 'fn' }),
       { l: '+/-', c: 'op', fn: plusMinus }],
      ['m', 'ft', 'in', 'N', 'lbf'].map(unitKey),
      ['Pa', 'psi', 'kg', 'lb', 's'].map(unitKey),
      ['J', 'W', 'hp', 'degC', 'degF'].map(unitKey),
    ],
    t: [
      [IKEY, HKEY, k('π', 'P', { c: 'fn', text: 'pi' }), { l: 'Deg/Rad', cmd: 'calc-toggle-angle', c: 'fn' }, BACK],
      [k({ n: 'sin', I: 'asin', H: 'sinh', IH: 'asinh' }, 'S', { c: 'op', text: 'sin(' }),
       k({ n: 'cos', I: 'acos', H: 'cosh', IH: 'acosh' }, 'C', { c: 'op', text: 'cos(' }),
       k({ n: 'tan', I: 'atan', H: 'tanh', IH: 'atanh' }, 'T', { c: 'op', text: 'tan(' }),
       k('atan2', 'f T', { c: 'op', text: 'atan2(' }), k('hypot', 'f h', { c: 'op', text: 'hypot(' })],
      [k('r→deg', 'c d', { c: 'op' }), k('d→rad', 'c r', { c: 'op' })],
    ],
    f: [
      [IKEY, HKEY, k({ n: 'ln', I: 'eˣ', H: 'log₁₀', IH: '10ˣ' }, 'L', { c: 'op', text: 'ln(' }),
       k({ n: 'eˣ', I: 'ln', H: '10ˣ', IH: 'log₁₀' }, 'E', { c: 'op', text: 'exp(' }), BACK],
      [k('log_b', 'B', { c: 'op', text: 'log(' }), k('n!', '!', { c: 'op' }), k('Γ', 'f g', { c: 'op', text: 'gamma(' }),
       k('nCr', 'k c', { c: 'op', text: 'choose(' }), k('mod', '%', { c: 'op' })],
      [k('|x|', 'A', { c: 'op', text: 'abs(' }), k('floor', 'F', { c: 'op', text: 'floor(' }), k('ceil', 'f c', { c: 'op', text: 'ceil(' }),
       k('round', 'R', { c: 'op', text: 'round(' }), k('e', 'H P', { c: 'fn', text: 'e' })],
      [k('min', 'f n', { c: 'op', text: 'min(' }), k('gcd', 'k g', { c: 'op', text: 'gcd(' }), k('lcm', 'k l', { c: 'op', text: 'lcm(' }),
       k('prime?', 'k p', { c: 'fn' }), k('factors', 'k f', { c: 'fn' })],
      [k('B(a,b)', 'f b', { c: 'op', text: 'beta(' }), k({ n: 'Iₓ(a,b)', H: 'Bₓ(a,b)' }, 'f B', { c: 'op', text: 'betaI(' }),
       k({ n: 'P(a,x)', I: 'Q(a,x)', H: 'γ(a,x)', IH: 'Γ(a,x)' }, 'f G', { c: 'op', text: 'gammaP(' }),
       k({ n: 'erf', I: 'erfc' }, 'f e', { c: 'op', text: 'erf(' }), k('max', 'f x', { c: 'op', text: 'max(' })],
      [k({ n: 'norm', I: 'norm ↓', H: 'norm⁻¹' }, 'k N', { c: 'op', text: 'utpn(' }),
       k({ n: 't (2-side)', I: 't ↓', H: 't⁻¹' }, 'k T', { c: 'op', text: 'utpt(' }),
       k({ n: 'χ²', I: 'χ² ↓', H: 'χ²⁻¹' }, 'k C', { c: 'op', text: 'utpc(' }),
       k({ n: 'binom', I: 'binom ↓' }, 'k B', { c: 'op', text: 'utpb(' }), { l: 'more…', layer: 'k', c: 'prefix' }],
    ],
    k: [
      [IKEY, HKEY, k({ n: 'Poisson', I: 'Poisson ↓' }, 'k P', { c: 'op', text: 'utpp(' }),
       k({ n: 'F dist', I: 'F ↓', H: 'F⁻¹' }, 'k F', { c: 'op', text: 'utpf(' }), BACK],
      [k({ n: 'next prime', I: 'prev prime' }, 'k n', { c: 'op', text: 'nextprime(' }), k('totient', 'k t', { c: 'op', text: 'totient(' }),
       k('Möbius', 'k m', { c: 'op', text: 'moebius(' }), k('n!!', 'k d', { c: 'op', text: 'dfact(' }),
       k({ n: 'Stirling₁', H: 'Stirling₂' }, 'k s', { c: 'op', text: 'stir1(' })],
      [k('Bernoulli', 'k b', { c: 'op' }), k('Euler', 'k e', { c: 'op', text: 'euler(' }), k('prime?', 'k p', { c: 'fn' }),
       k('factors', 'k f', { c: 'fn' }), k('random', 'k r', { c: 'fn' })],
      [{ l: 'Stack: parameters first, then x  ·  ↑ upper tail (Calc utp), ↓ = I lower tail, ⁻¹ = H critical value', c: 'hint', span: 5 }],
    ],
    s: [
      [k('dup', 'RET', { c: 'fn' }), k('over', 'C-j', { c: 'fn' }), k('swap', 'TAB', { c: 'fn' }), k('drop', 'DEL', { c: 'fn' }), BACK],
      [k('roll↓', 'C-u 3 TAB', { c: 'fn' }), k('roll↑', 'M-TAB', { c: 'fn' }), k('clear', 'C-u 0 DEL', { c: 'danger' }),
       k('copy', 'M-w', { c: 'fn' }), k('paste', 'C-y', { c: 'fn' })],
      [k('sto', 's s', { c: 'op' }), k('sto+pop', 's t', { c: 'op' }), k('rcl', 's r', { c: 'op' }),
       k('vars', 's v', { c: 'fn' }), k('redo', 'D', { c: 'fn' })],
      [k('last args', 'M-RET', { c: 'fn' }), k('keep K', 'K', { c: 'flag', flag: 'K' }), k('edit `', '`', { c: 'fn' }),
       k('trail', 't d', { c: 'fn' }), k('M-x', 'x', { c: 'fn' })],
      [k('● record', 'C-x (', { c: 'danger' }), k('■ stop', 'C-x )', { c: 'fn' }), k('▶ macro', 'X', { c: 'op' })],
    ],
    m: [
      [k('Deg', 'm d', { c: 'fn' }), k('Rad', 'm r', { c: 'fn' }), k('Symb', 'm s', { c: 'fn' }), k('N num', 'N', { c: 'op' }), BACK],
      [k('Norm', 'd n', { c: 'fn' }), k('Fix', 'd f', { c: 'fn' }), k('Sci', 'd s', { c: 'fn' }), k('Eng', 'd e', { c: 'fn' }),
       k('1,000', 'd g', { c: 'fn' })],
      [k('Normal', 'd N', { c: 'fn' }), k('Big', 'd B', { c: 'fn' }), k('LaTeX', 'd L', { c: 'fn' }),
       k('precision', 'M-p', { c: 'fn' }), { l: 'reset', cmd: 'calc-reset', c: 'danger' }],
      [k('Frac', 'm f', { c: 'fn' }), k('Polar', 'm p', { c: 'fn' }), k('→ frac', 'c F', { c: 'op' }), k('→ float', 'c f', { c: 'op' }),
       k('clean', 'c c', { c: 'op' })],
      [k('Dec', 'd 0', { c: 'fn' }), k('Hex', 'd 6', { c: 'fn' }), k('Bin', 'd 2', { c: 'fn' }), k('Oct', 'd 8', { c: 'fn' }),
       { l: 'bits…', layer: 'b', c: 'prefix' }],
      [k('Alg mode', 'm a', { c: 'fn' }), k('x%', 'M-%', { c: 'op', text: '%' }), k('→ %', 'c %', { c: 'op' }), k('% change', 'b %', { c: 'op' }),
       k('undo', 'U', { c: 'fn' })],
    ],
    b: [
      [k('and', 'b a', { c: 'op', text: 'and(' }), k('or', 'b o', { c: 'op', text: 'or(' }), k('xor', 'b x', { c: 'op', text: 'xor(' }),
       k('not', 'b n', { c: 'op', text: 'not(' }), BACK],
      [k('shift ←', 'b l', { c: 'op' }), k('shift →', 'b r', { c: 'op' }), k('arith →', 'b R', { c: 'op' }),
       k('rotate', 'b t', { c: 'op' }), k('clip', 'b c', { c: 'op' })],
      [{ l: '16#', c: 'fn', stay: true, fn: () => radixPrefix(16) }, ...['A', 'B', 'C'].map(hexKey), k('word', 'b w', { c: 'fn' })],
      [{ l: '2#', c: 'fn', stay: true, fn: () => radixPrefix(2) }, ...['D', 'E', 'F'].map(hexKey), k('Hex', 'd 6', { c: 'fn' })],
    ],
  };
  const LAYER_NAMES = { main: '', k: 'k- distributions & numbers', b: 'b- bits & radix', u: 'u- units', v: 'v- vectors, stats, complex', a: 'a- algebra', t: 'trig', f: 'f- functions', s: 's- stack & store', m: 'm- modes & display' };

  function keypadLabel(def) {
    if (typeof def.l === 'string') return def.l;
    const { I, H } = calc.flags;
    return (I && H && def.l.IH) || (I && !H && def.l.I) || (H && !I && def.l.H) || def.l.n;
  }

  function pressKeypad(def) {
    if (def.kbd) { ui.showKeyboard(true); render(); return; }
    if (def.fn) { def.fn(); if (!def.stay) layer = 'main'; render(); return; }   // unit keys stay so you can chain ft, lbf …
    if (def.layer) { layer = def.layer === layer ? 'main' : def.layer; render(); return; }
    if (def.cmd) { disp.runCommand(def.cmd); return; }
    if (!def.keys) return;
    if (disp.mini) {
      // In a prompt, the keypad types text: digits/operators as themselves, functions as "sin(" …
      if (def.text !== undefined) { if (def.text !== null) disp.insertText(def.text); return; }
      if (def.keys.length === 1) { disp.feed(def.keys[0]); return; }
      return;
    }
    def.keys.forEach((key) => disp.feed(key));
    if (layer !== 'main' && !def.flag) layer = 'main';   // layers are one-shot, like Calc prefixes
    render();
  }

  let keypadDefs = [];
  function renderKeypad() {
    const rows = LAYERS[layer];
    keypadDefs = [];
    const html = [];
    keypadEl.style.gridTemplateRows = `repeat(${rows.length}, 1fr)`;
    keypadEl.dataset.layer = layer;
    for (const row of rows) for (const def of row) {
      const i = keypadDefs.push(def) - 1;
      const on = (def.flag === 'K' && disp.keep) || (def.flag && calc.flags[def.flag]);
      const cls = `key ${def.c || 'num'}${on ? ' on' : ''}${def.kbd ? ' special' : ''}`;
      const style = def.span ? ` style="grid-column: span ${def.span}"` : '';
      html.push(def.c === 'hint'
        ? `<div class="${cls}"${style}>${esc(keypadLabel(def))}</div>`
        : `<button type="button" class="${cls}" data-i="${i}"${style}>${esc(keypadLabel(def))}</button>`);
    }
    keypadEl.innerHTML = html.join('');
  }
  keypadEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]');
    if (!b) return;
    haptic();
    pressKeypad(keypadDefs[Number(b.dataset.i)]);
  });

  // ---------- full keyboard ----------
  // The round ⌨ key is sized by its cell's width; tell CSS how tall a row of keys is so it can't outgrow it.
  const rowHeight = () => requestAnimationFrame(() => {
    const k = kbdEl.querySelector('.kb:not(.special)');
    if (k && k.offsetHeight) kbdEl.style.setProperty('--kb-row-h', k.offsetHeight + 'px');
  });
  try { new ResizeObserver(rowHeight).observe(padEl); } catch (_) { /* old browsers: the CSS default applies */ }
  new MutationObserver(rowHeight).observe(kbdEl, { childList: true });
  const keyboard = new window.CalcKeyboard(kbdEl, {
    onKey: (key) => disp.feed(key),
    caption: (key) => disp.lookup(key),
    onCalc: () => { ui.showKeyboard(false); render(); },
    haptic,
  });

  // ---------- rendering ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let prettyHTML = () => null;   // set up with the 2-D switch below
  let trailBtn = null;           // the TRAIL button, top left
  function renderStack() {
    const s = calc.stack;
    const big = calc.mode.lang === 'big';
    const html = [];
    if (!s.length) html.push('<div class="row empty">    .</div>');
    s.forEach((v, i) => {
      const level = s.length - i;
      const mat = typeof v === 'object' && v.k === 'vec' && v.items.length && v.items.every((r) => r.k === 'vec') && calc.mode.lang !== 'latex';
      const tex = prettyHTML(v);
      const val = tex != null ? tex : big || mat ? calc.html(v) : esc(calc.format(v));
      html.push(`<div class="row${big ? ' big' : ''}${mat && tex == null ? ' matrow' : ''}${tex != null ? ' tex' : ''}" data-level="${level}"><span class="lvl">${level}:</span><span class="val">${val}</span></div>`);
    });
    stackEl.innerHTML = html.join('');
    // Shrink a wide matrix to fit the screen (down to about half size, then it scrolls).
    stackEl.querySelectorAll('.row.matrow .val').forEach((val) => {
      const m = val.querySelector('.f-mat');
      if (!m) return;
      const avail = val.clientWidth, w = m.scrollWidth;
      if (w > avail && avail > 0) m.style.fontSize = `${Math.max(0.45, (0.82 * avail) / w).toFixed(3)}em`;
    });
    stackEl.scrollTop = stackEl.scrollHeight;
    requestAnimationFrame(() => { stackEl.scrollTop = stackEl.scrollHeight; });   // again once typeset rows have their height
  }

  function renderTrail() {
    trailEl.hidden = !trailOn && !panel;
    if (panel) {
      const rows = panel.rows.map((r) => (r.head
        ? `<div class="thead sub">${esc(r.head)}</div>`
        : `<div class="trow"><span class="ttag">${esc(r.tag)}</span><span class="tval">${esc(r.text)}</span></div>`));
      trailEl.innerHTML = `<div class="thead">${esc(panel.title)} <span>(tap to close)</span></div>${rows.join('')}`;
      trailEl.scrollTop = 0;
      return;
    }
    if (trailBtn) trailBtn.classList.toggle('on', trailOn);
    if (!trailOn) return;
    const rows = disp.trail.slice(-200).map((e) => {
      const tex = prettyHTML(e.value);
      return `<div class="trow"><span class="ttag">${esc(e.tag)}</span><span class="tval${tex != null ? ' tex' : ''}">${tex != null ? tex : esc(calc.format(e.value))}</span></div>`;
    });
    trailEl.innerHTML = `<div class="thead">*Calc Trail* <span>(every operation, oldest first · t d or tap to close)</span></div>${rows.join('') || '<div class="trow empty">empty</div>'}`;
    trailEl.scrollTop = trailEl.scrollHeight;
  }

  function sortKeys(keys) {
    const rank = (k) => (/^[a-z]$/.test(k) ? 0 : /^[A-Z]$/.test(k) ? 1 : /^\d$/.test(k) ? 2 : 3);
    return keys.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }

  function renderEcho() {
    echoEl.classList.remove('error', 'whichkey');
    const m = disp.mini;
    if (m) {
      let hint = '';
      if (m.complete && m.complete.length) {
        const hits = m.complete.filter((s) => s.startsWith(m.text)).slice(0, 8);
        if (hits.length) hint = `<div class="hint">${hits.map(esc).join('  ')}${hits.length === 8 ? '  …' : ''}  · TAB completes</div>`;
      }
      if (!hint && disp.history.length) hint = '<div class="hint">M-p / M-n: earlier entries</div>';
      echoEl.innerHTML = `<span class="prompt">${esc(m.prompt)}</span><span>${esc(m.text)}</span><span class="cursor"></span>${hint}`;
      return;
    }
    const p = disp.pending;
    if (p) {
      echoEl.classList.add('whichkey');
      const items = sortKeys(Object.keys(p.map)).map((key) => {
        const b = p.map[key];
        return `<span class="wk"><b>${esc(key)}</b> ${esc(b.label)}${b.prefix ? '…' : ''}</span>`;
      });
      echoEl.innerHTML = `<span class="prompt">${esc(p.keys)}-</span> ${items.join('')}<span class="wk dim"><b>C-g</b> quit</span>`;
      return;
    }
    if (calc.entry) {
      echoEl.innerHTML = `<span class="prompt">Calc: </span><span>${esc(calc.entry)}</span><span class="cursor"></span>`;
      return;
    }
    echoEl.textContent = message;
    if (messageIsError && message) echoEl.classList.add('error');
  }

  function renderStatus() {
    modeEl.textContent = calc.modeString();
    flagsEl.textContent = [calc.flags.I && 'Inv', calc.flags.H && 'Hyp', disp.keep && 'Keep', disp.recording && 'Def'].filter(Boolean).join(' ');
    argEl.textContent = disp.argString;
    sideEl.textContent = kbdOn ? '⌨ emacs' : LAYER_NAMES[layer];
  }

  let prevMini = null;
  function render() {
    // A keyboard that a prompt opened closes again when the prompt is done.
    if (prevMini && !disp.mini && kbdAuto) { kbdOn = false; kbdAuto = false; }
    prevMini = disp.mini;
    padEl.classList.toggle('kbd-on', kbdOn);
    renderStack();
    renderTrail();
    renderStatus();
    renderEcho();
    if (kbdOn) keyboard.render();
    renderKeypad();
  }

  // ---------- persistence ----------
  function loadState() { try { return localStorage.getItem(STORAGE_KEY); } catch (_) { return null; } }
  function saveState() { try { localStorage.setItem(STORAGE_KEY, calc.serialize()); } catch (_) { /* private mode */ } }

  // ---------- haptics (iOS 18+: clicking an <input switch> gives a light tick) ----------
  function haptic() {
    try {
      if (navigator.vibrate) { navigator.vibrate(8); return; }
      const label = document.createElement('label');
      label.ariaHidden = 'true';
      label.style.display = 'none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      label.appendChild(input);
      document.head.appendChild(label);
      label.click();
      label.remove();
    } catch (_) { /* best effort */ }
  }

  // ---------- gestures ----------
  // Sideways swipe across the key area (keypad or keyboard) toggles the full keyboard.
  // It starts away from the screen edges, so the browser's back/forward swipe still works.
  let swipe = null, swallowClick = false;
  padEl.addEventListener('pointerdown', (ev) => {
    const w = window.innerWidth;
    swipe = ev.clientX > 30 && ev.clientX < w - 30 ? { x: ev.clientX, y: ev.clientY } : null;
  });
  padEl.addEventListener('pointermove', (ev) => {
    if (!swipe) return;
    const dx = ev.clientX - swipe.x, dy = ev.clientY - swipe.y;
    if (Math.abs(dy) > 45) { swipe = null; return; }
    if (Math.abs(dx) > 70) {
      swipe = null;
      swallowClick = true;           // the finger lifted on a key; don't press it
      ui.showKeyboard(!kbdOn);
      haptic();
      render();
    }
  });
  padEl.addEventListener('pointerup', () => { swipe = null; setTimeout(() => { swallowClick = false; }, 0); });
  padEl.addEventListener('pointercancel', () => { swipe = null; });
  padEl.addEventListener('click', (ev) => { if (swallowClick) { ev.stopPropagation(); ev.preventDefault(); swallowClick = false; } }, true);
  $('modeline').addEventListener('click', () => { ui.showKeyboard(!kbdOn); render(); });
  trailEl.addEventListener('click', () => { trailOn = false; panel = null; render(); });
  // (if the trail is showing when the panel above closes, keep the button in step)

  // Stack rows: tap to copy that level to the top, swipe left to delete it.
  let drag = null;
  stackEl.addEventListener('pointerdown', (ev) => {
    const row = ev.target.closest('.row[data-level]');
    if (!row || ev.clientX < 28) return;
    drag = { row, x: ev.clientX, y: ev.clientY, dx: 0 };
  });
  stackEl.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    drag.dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (Math.abs(dy) > 12 && Math.abs(drag.dx) < 12) { cancelDrag(); return; }
    if (drag.dx < 0) {
      drag.row.style.transform = `translateX(${drag.dx}px)`;
      drag.row.classList.toggle('doomed', drag.dx < -70);
    }
  });
  function cancelDrag() {
    if (drag) { drag.row.style.transform = ''; drag.row.classList.remove('doomed'); }
    drag = null;
  }
  stackEl.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    const { row, dx } = drag;
    const dy = ev.clientY - drag.y;
    const level = Number(row.dataset.level);
    cancelDrag();
    try {
      if (dx < -70) { haptic(); calc.dropLevel(level); }
      else if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && !disp.mini) { haptic(); calc.pick(level); }
    } catch (err) { ui.say(err.message, true); }
    ui.changed();
  });
  stackEl.addEventListener('pointercancel', cancelDrag);

  // ---------- hardware keyboard: real Emacs keys ----------
  function emacsKey(ev) {
    if (ev.metaKey) return null;   // leave ⌘ shortcuts to the browser
    const named = { Enter: 'RET', Backspace: 'DEL', Delete: 'DEL', Tab: 'TAB', Escape: 'ESC', ' ': 'SPC' };
    let key = named[ev.key];
    if (!key) {
      if (ev.altKey && ev.code.startsWith('Key')) key = ev.shiftKey ? ev.code.slice(3) : ev.code.slice(3).toLowerCase();
      else if (ev.altKey && ev.code.startsWith('Digit')) key = ev.code.slice(5);
      else if (ev.key.length === 1) key = ev.key;
      else return null;
    }
    if (ev.ctrlKey) key = 'C-' + (key.length === 1 ? key.toLowerCase() : key);
    if (ev.altKey) key = 'M-' + key;
    return key;
  }
  // Clicking the calculator always gives the page keyboard focus, even if the
  // address bar or DevTools had it before.
  const appEl = document.getElementById('app');
  appEl.tabIndex = -1;
  appEl.style.outline = 'none';
  document.addEventListener('pointerdown', () => {
    window.focus();
    const a = document.activeElement;
    if (!a || a === document.body || !appEl.contains(a)) appEl.focus({ preventScroll: true });
    if (keyDebug) setTimeout(() => keyLog('click, page focus=' + document.hasFocus()), 0);
  }, true);
  // Open the page with ?keys to see every key the page receives on the echo line.
  const keyDebug = /[?&]keys\b/.test(location.search);
  let keyLogEl = null;
  function keyLog(line) {
    if (!keyLogEl) {
      keyLogEl = document.createElement('pre');
      keyLogEl.style.cssText = 'position:fixed;top:0;left:0;right:0;margin:0;padding:6px 8px;font:12px ui-monospace,monospace;background:#000c;color:#7f7;z-index:9999;pointer-events:none;white-space:pre-wrap';
      document.body.appendChild(keyLogEl);
    }
    keyLogEl.textContent = (line + '\n' + keyLogEl.textContent).split('\n').slice(0, 8).join('\n');
  }
  if (keyDebug) setTimeout(() => keyLog('key test on (page focus=' + document.hasFocus() + ') - click the calculator, then type'), 0);
  let demoActive = false;   // while a demo runs it owns the keyboard (a key pauses it)
  let helpOpen = false;     // while the ? panel is open, typing goes to its search box
  window.addEventListener('keydown', (ev) => {
    if (document.getElementById('welcome')) return;   // the welcome card handles keys while open
    if (demoActive || helpOpen) return;
    const key = emacsKey(ev);
    if (keyDebug) keyLog(`key=${ev.key} code=${ev.code} shift=${ev.shiftKey} -> ${key || '(ignored)'}`);
    if (!key) return;
    ev.preventDefault();
    disp.feed(key);
  }, true);

  // ---------- metal textures, drawn at the screen's real pixel density ----------
  // CSS stripes smear on non-Retina screens; these are exactly one device pixel fine.
  function metalTextures() {
    const dpr = Math.max(1, Math.min(3, Math.round((window.devicePixelRatio || 1) * 2) / 2));
    const make = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      draw(c.getContext('2d'), c.width, c.height);
      return { url: `url(${c.toDataURL('image/png')})`, size: `${w}px ${h}px` };
    };
    // Milled keys: fine horizontal streaks, one device pixel tall, of random length.
    const key = make(240, 120, (g, W, H) => {
      for (let y = 0; y < H; y++) {
        let x = -Math.random() * 60;
        while (x < W) {
          const len = 12 + Math.random() * 110, a = Math.random() * 0.075;
          g.fillStyle = Math.random() < 0.55 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 0.55})`;
          g.fillRect(x, y, len, 1);
          x += len;
        }
      }
    });
    // Body: fine bead-blasted grain.
    const body = make(160, 160, (g, W, H) => {
      const img = g.createImageData(W, H), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random() < 0.5 ? 255 : 0;
        d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = Math.random() * (v ? 16 : 11);
      }
      g.putImageData(img, 0, 0);
    });
    const s = document.documentElement.style;
    s.setProperty('--brush-key', key.url); s.setProperty('--brush-key-size', key.size);
    s.setProperty('--brush-body', body.url); s.setProperty('--brush-body-size', body.size);
  }
  try { metalTextures(); } catch (_) { /* fall back to plain gradients */ }
  // Moving the window to a screen with a different density redraws them.
  try {
    let mq = null;
    const watch = () => {
      if (mq) mq.removeEventListener('change', onDpr);
      mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener('change', onDpr);
    };
    function onDpr() { try { metalTextures(); } catch (_) { /* ignore */ } watch(); }
    watch();
  } catch (_) { /* ignore */ }

  // ---------- skin switch (flat Doom / skeuomorphic) ----------
  const SKIN_KEY = 'calc-skin';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  function applySkin(skeuo) {
    document.documentElement.classList.toggle('skeuo', skeuo);
    if (metaTheme) metaTheme.setAttribute('content', skeuo ? '#e3e5e7' : '#21242b');
  }
  let skeuo = false;
  skeuo = true;   // default: the aluminum look (Graphite palette)
  try { skeuo = localStorage.getItem(SKIN_KEY) !== 'flat'; } catch (_) { /* ignore */ }
  applySkin(skeuo);
  const sw = document.createElement('label');
  sw.id = 'skin-switch'; sw.className = 'toggle';
  sw.title = 'Aluminum';
  sw.innerHTML = '<input type="checkbox" aria-label="Aluminum look"><span class="track"><span class="knob"></span></span>';
  const swInput = sw.querySelector('input');
  swInput.checked = skeuo;
  swInput.addEventListener('change', () => {
    haptic();
    applySkin(swInput.checked);
    try { localStorage.setItem(SKIN_KEY, swInput.checked ? 'skeuo' : 'flat'); } catch (_) { /* ignore */ }
    swInput.blur();   // keep typing going to the calculator
  });
  // Taps on the switch shouldn't count as taps on the stack below it.
  sw.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  document.getElementById('stack-wrap').appendChild(sw);

  const PALETTES = [['graphite', 'Graphite'], ['true-summer', 'True Summer'], ['light-summer', 'Light Summer'], ['true-winter', 'True Winter']];
  const PAL_KEY = 'calc-palette';
  let palIdx = 0;
  try { palIdx = Math.max(0, PALETTES.findIndex(([id]) => id === localStorage.getItem(PAL_KEY))); } catch (_) { /* ignore */ }
  const setPalette = (i) => { palIdx = i; document.documentElement.dataset.palette = PALETTES[i][0]; dot.title = 'Palette: ' + PALETTES[i][1]; };
  const dot = document.createElement('button');
  dot.id = 'palette-dot'; dot.type = 'button'; dot.setAttribute('aria-label', 'Change palette');
  dot.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  dot.addEventListener('click', () => {
    haptic();
    setPalette((palIdx + 1) % PALETTES.length);
    try { localStorage.setItem(PAL_KEY, PALETTES[palIdx][0]); } catch (_) { /* ignore */ }
    ui.say('Palette: ' + PALETTES[palIdx][1]); render();
    dot.blur();
  });
  setPalette(palIdx);
  document.getElementById('stack-wrap').appendChild(dot);

  // ---------- key-switch sounds ----------
  const KS = window.KeySounds;
  const SOUND_KEY = 'calc-switch-sound';
  if (KS) KS.profile = 'red';   // default: Cherry MX Red
  try { const v = localStorage.getItem(SOUND_KEY); if (KS && KS.profiles.includes(v)) KS.profile = v; } catch (_) { /* ignore */ }
  const sk = document.createElement('button');
  sk.id = 'sound-key'; sk.type = 'button'; sk.setAttribute('aria-label', 'Key switch sound');
  sk.innerHTML = '<span class="stem"></span>';
  const showSound = () => { sk.dataset.sw = KS ? KS.profile : 'off'; sk.title = 'Switches: ' + (KS ? KS.names[KS.profile] : 'Off'); };
  sk.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  sk.addEventListener('click', () => {
    if (!KS) return;
    haptic();
    const i = KS.profiles.indexOf(KS.profile);
    KS.profile = KS.profiles[(i + 1) % KS.profiles.length];
    try { localStorage.setItem(SOUND_KEY, KS.profile); } catch (_) { /* ignore */ }
    showSound();
    KS.press(); setTimeout(() => KS.release(), 90);   // a sample of the new switch
    ui.say('Switches: ' + KS.names[KS.profile]); render();
    sk.blur();
  });
  showSound();
  document.getElementById('stack-wrap').appendChild(sk);

  // ---------- 2-D pretty print: the stack typeset by KaTeX ----------
  // KaTeX (assets/calc/katex) loads the first time the switch is turned on.
  const PRETTY_KEY = 'calc-pretty';
  let pretty = true, katexState = 'none';   // none | loading | ready | failed
  try { pretty = localStorage.getItem(PRETTY_KEY) !== 'off'; } catch (_) { /* ignore */ }
  function loadKatex() {
    if (katexState !== 'none') return;
    katexState = 'loading';
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'katex/katex.min.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = 'katex/katex.min.js';
    js.onload = () => { katexState = 'ready'; render(); };
    js.onerror = () => { katexState = 'failed'; ui.say('2-D display: couldn’t load KaTeX'); render(); };
    document.head.appendChild(js);
  }
  const ps = document.createElement('label');
  ps.id = 'pretty-switch'; ps.className = 'toggle';
  ps.title = '2-D pretty print';
  ps.innerHTML = '<span class="tlabel">2D</span><input type="checkbox" aria-label="2-D pretty print"><span class="track"><span class="knob"></span></span>';
  const psInput = ps.querySelector('input');
  psInput.checked = pretty;
  psInput.addEventListener('change', () => {
    haptic();
    pretty = psInput.checked;
    try { localStorage.setItem(PRETTY_KEY, pretty ? 'on' : 'off'); } catch (_) { /* ignore */ }
    if (pretty) loadKatex();
    ui.say(pretty ? '2-D pretty print on' : '2-D pretty print off'); render();
    psInput.blur();
  });
  ps.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  document.getElementById('stack-wrap').appendChild(ps);
  if (pretty) loadKatex();
  // One stack entry typeset, or null to fall back to the normal display.
  prettyHTML = (v) => {
    if (!pretty || katexState !== 'ready' || !window.katex) return null;
    try { return window.katex.renderToString(calc.tex(v), { throwOnError: false, displayMode: false, output: 'html' }); }
    catch (_) { return null; }
  };

  // ---------- (i): what this is, and the demos ----------
  const info = document.createElement('button');
  info.id = 'info-btn'; info.type = 'button'; info.setAttribute('aria-label', 'About this calculator');
  info.title = 'About · demos'; info.textContent = 'i';
  info.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  info.addEventListener('click', () => { haptic(); info.blur(); showWelcome(); });
  document.getElementById('stack-wrap').appendChild(info);

  // ---------- TRAIL: every operation the calculator did, like Emacs Calc's *Calc Trail* (t d) ----------
  trailBtn = document.createElement('button');
  trailBtn.id = 'trail-btn'; trailBtn.type = 'button';
  trailBtn.title = 'Trail: every operation so far (t d)'; trailBtn.setAttribute('aria-label', 'Show the trail of operations');
  trailBtn.innerHTML = '<span class="led"></span>TRAIL';
  trailBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  trailBtn.addEventListener('click', () => { haptic(); trailBtn.blur(); ui.toggleTrail(); render(); });
  document.getElementById('stack-wrap').appendChild(trailBtn);

  // ---------- CLR: clears the whole stack, but only on a second tap (undo brings it back) ----------
  const clr = document.createElement('button');
  clr.id = 'clear-btn'; clr.type = 'button';
  clr.title = 'Clear the stack: tap twice'; clr.setAttribute('aria-label', 'Clear the stack (tap twice)');
  clr.innerHTML = '<span class="led"></span>CLR';
  let armTimer = 0;
  const disarm = () => { clearTimeout(armTimer); clr.classList.remove('armed'); };
  clr.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  clr.addEventListener('click', () => {
    clr.blur(); haptic();
    if (!clr.classList.contains('armed')) {
      clr.classList.add('armed');
      if (KS) KS.cue('arm');
      ui.say('Tap CLR again to clear the stack'); render();
      armTimer = setTimeout(disarm, 2500);
      return;
    }
    disarm();
    try { calc.drop(0); } catch (err) { ui.say(err.message, true); return; }
    if (KS) KS.cue('clear');
    clr.classList.remove('flash'); void clr.offsetWidth; clr.classList.add('flash');   // the LED blinks twice
    ui.changed(); ui.say('Stack cleared · undo brings it back'); render();
  });
  clr.addEventListener('animationend', () => clr.classList.remove('flash'));
  document.getElementById('stack-wrap').appendChild(clr);

  // ---------- ?: "how do I …" — search the how-tos and every key binding ----------
  const helpBtn = document.createElement('button');
  helpBtn.id = 'help-btn'; helpBtn.type = 'button'; helpBtn.textContent = '?';
  helpBtn.title = 'How do I…? (?)'; helpBtn.setAttribute('aria-label', 'Search for how to do something');
  helpBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  helpBtn.addEventListener('click', () => { haptic(); helpBtn.blur(); if (helpOpen) closeHelp(); else openHelp(); });
  document.getElementById('stack-wrap').appendChild(helpBtn);

  // ---------- copy the top of the stack as a picture of the typeset formula (y i, or double-tap TeX) ----------
  // MathJax (assets/calc/mathjax, loaded on first use) turns the LaTeX into a self-contained SVG; that is
  // drawn onto a white canvas at 2× and put on the clipboard as a PNG, ready to paste into a message or slides.
  let mjLoad = null;
  function loadMathJax() {
    if (mjLoad) return mjLoad;
    mjLoad = new Promise((resolve, reject) => {
      window.MathJax = { startup: { typeset: false }, svg: { fontCache: 'none' } };
      const s = document.createElement('script');
      s.src = 'mathjax/tex-svg.js';
      s.onload = () => window.MathJax.startup.promise.then(resolve, reject);
      s.onerror = () => { mjLoad = null; reject(new Error('couldn\u2019t load MathJax')); };
      document.head.appendChild(s);
    });
    return mjLoad;
  }
  async function formulaPng(tex) {
    await loadMathJax();
    const svg = window.MathJax.tex2svg(tex, { display: true }).querySelector('svg');
    const ex = 13, pad = 18, scale = 2;   // 1 ex ≈ 13 px: about a 28 px formula
    const w = parseFloat(svg.getAttribute('width')) * ex, h = parseFloat(svg.getAttribute('height')) * ex;
    svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('style', 'color:#111');
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('couldn\u2019t draw the formula')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml); });
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((w + 2 * pad) * scale); cv.height = Math.ceil((h + 2 * pad) * scale);
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, pad * scale, pad * scale, w * scale, h * scale);
    return new Promise((ok) => cv.toBlob(ok, 'image/png'));
  }
  function copyFormulaImage() {
    if (!calc.stack.length) { ui.say('Nothing on the stack to copy', true); render(); return; }
    const tex = calc.tex(calc.top());
    const png = formulaPng(tex);
    ui.say('Typesetting\u2026'); render();
    const done = () => { ui.say('Copied the formula as an image'); render(); };
    const fallback = () => png.then((blob) => {   // no image clipboard here: download it instead
      const u = URL.createObjectURL(blob), lnk = document.createElement('a');
      lnk.href = u; lnk.download = 'formula.png'; document.body.appendChild(lnk); lnk.click(); lnk.remove();
      setTimeout(() => URL.revokeObjectURL(u), 4000);
      ui.say('This browser can\u2019t copy images, so it was saved as formula.png'); render();
    }).catch((e) => { ui.say(e.message, true); render(); });
    try {
      if (navigator.clipboard && navigator.clipboard.write && window.ClipboardItem) {
        // Safari needs the ClipboardItem made right away, inside the tap, with the image still on its way
        navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).then(done, fallback);
      } else fallback();
    } catch (_) { fallback(); }
  }

  // ---------- phones: a pocket strip of the things that are fiddly on glass (copy, paste, TeX, undo, drop) ----------
  // Teenage-Engineering-ish: tiny flat keys, one orange accent, a blip per key. Double-tap the handle to fold it.
  const STRIP_KEY = 'calc-pocket-strip';
  if (matchMedia('(pointer: coarse)').matches) {
    const strip = document.createElement('div');
    strip.id = 'pocket';
    const KEYS = [
      ['copy', 'COPY', 'Copy the top of the stack', 660],
      ['paste', 'PASTE', 'Paste from the clipboard', 880, true],
      ['tex', 'TeX', 'Copy the top as LaTeX (double-tap: as an image)', 740],
      ['undo', 'UNDO', 'Undo', 520],
      ['drop', 'DROP', 'Drop the top item', 440],
    ];
    strip.innerHTML = '<button type="button" class="pk-handle" aria-label="Pocket keys (double-tap to fold)" title="double-tap to fold"><i></i><i></i><i></i></button>' +
      '<div class="pk-keys">' + KEYS.map(([id, l, t, , acc]) => `<button type="button" class="pk${acc ? ' acc' : ''}" data-k="${id}" title="${t}" aria-label="${t}"><span class="pk-dot"></span>${l}</button>`).join('') + '</div>';
    let open = true;
    try { open = localStorage.getItem(STRIP_KEY) !== 'closed'; } catch (_) { /* ignore */ }
    const setOpen = (v) => {
      open = v; strip.classList.toggle('open', v); document.documentElement.classList.toggle('pocket-open', v);
      try { localStorage.setItem(STRIP_KEY, v ? 'open' : 'closed'); } catch (_) { /* ignore */ }
    };
    setOpen(open);
    const blip = (f, kind) => { if (KS && KS.cue) KS.cue(kind || 'blip', f); };
    strip.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    let lastTap = 0, tapTimer = 0;
    strip.querySelector('.pk-handle').addEventListener('click', (ev) => {
      ev.currentTarget.blur();
      const now = Date.now();
      if (now - lastTap < 380) {   // double tap: fold / unfold
        clearTimeout(tapTimer); lastTap = 0; haptic();
        setOpen(!open); blip(open ? 990 : 330, open ? 'unfold' : 'fold');
        return;
      }
      lastTap = now;
      tapTimer = setTimeout(() => { ui.say('Double-tap the handle to ' + (open ? 'fold' : 'unfold') + ' the pocket keys'); render(); }, 400);
    });
    strip.querySelectorAll('.pk').forEach((b) => b.addEventListener('click', () => {
      b.blur(); haptic();
      const k = b.dataset.k, f = (KEYS.find(([id]) => id === k) || [])[3];
      blip(f);
      b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
      if (disp.mini) disp.feed('C-g');
      if (k === 'tex') {   // a second tap within 380 ms copies a picture of the typeset formula instead
        const now = Date.now();
        if (now - (b._last || 0) < 380) { b._last = 0; blip(1110); copyFormulaImage(); return; }
        b._last = now;
      }
      if (k === 'copy') { disp.feed('y'); disp.feed('y'); }
      else if (k === 'paste') disp.feed('p');
      else if (k === 'tex') { const l = calc.mode.lang; calc.mode.lang = 'latex'; disp.feed('y'); disp.feed('y'); calc.mode.lang = l; }
      else if (k === 'undo') disp.feed('U');
      else if (k === 'drop') disp.feed('DEL');
      render();
    }));
    document.getElementById('stack-wrap').appendChild(strip);
  }
  // Press on the way down, release on the way up, like a real switch.
  let soundKey = null;
  padEl.addEventListener('pointerdown', (ev) => {
    if (!KS || KS.profile === 'off') return;
    const b = ev.target.closest('button');
    if (!b) return;
    soundKey = b; KS.press();
  }, true);
  const soundUp = () => { if (soundKey && KS) KS.release(); soundKey = null; };
  padEl.addEventListener('pointerup', soundUp, true);
  padEl.addEventListener('pointercancel', () => { soundKey = null; }, true);

  // ---------- backlight: the pressed key glows, then fades ----------
  // Keys are re-rendered after each press, so remember which one is lit and re-apply.
  let lit = null, litTimer = null;   // { box: 'keypad'|'kbd', i }
  const applyLit = () => {
    padEl.querySelectorAll('.lit').forEach((b) => b.classList.remove('lit'));
    if (!lit) return;
    const b = (lit.box === 'kbd' ? kbdEl : keypadEl).querySelector(`[data-i="${lit.i}"]`);
    if (b) b.classList.add('lit');
  };
  new MutationObserver(() => { if (lit) applyLit(); }).observe(padEl, { childList: true, subtree: true });
  function lightUp(b, hold) {
    if (!b || b.dataset.i == null) return;
    clearTimeout(litTimer);
    lit = { box: kbdEl.contains(b) ? 'kbd' : 'keypad', i: b.dataset.i };
    applyLit();
    if (!hold) litTimer = setTimeout(() => { lit = null; applyLit(); }, 140);
  }
  padEl.addEventListener('pointerdown', (ev) => lightUp(ev.target.closest('button'), true), true);
  const unlight = () => { clearTimeout(litTimer); litTimer = setTimeout(() => { lit = null; applyLit(); }, 120); };
  padEl.addEventListener('pointerup', unlight, true);
  padEl.addEventListener('pointercancel', unlight, true);
  // Hardware keys light the matching on-screen key, when there is one.
  const HW_LABEL = { '*': '×', '/': '÷', '-': '−', Enter: kbdOn ? 'RET' : 'ENTER', Backspace: '⌫' };
  window.addEventListener('keydown', (ev) => {
    if (demoActive || helpOpen || ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const box = kbdOn ? kbdEl : keypadEl;
    const want = ev.key === 'Enter' ? (kbdOn ? 'RET' : 'ENTER') : (HW_LABEL[ev.key] || ev.key);
    const alts = [want, ev.key];
    const b = [...box.querySelectorAll('button[data-i]')].find((x) => {
      const t = (x.querySelector('.kl') || x).textContent.trim();
      return alts.includes(t) || (ev.key.length === 1 && t.toLowerCase() === ev.key.toLowerCase() && x.querySelector('.kl'));
    });
    if (b) lightUp(b, true);
  }, true);
  window.addEventListener('keyup', () => { if (lit) unlight(); }, true);
  // Your real keyboard too: down on keydown, up on keyup; no machine-gun on auto-repeat.
  const soundDown = new Set();
  window.addEventListener('keydown', (ev) => {
    if (demoActive || helpOpen || !KS || KS.profile === 'off' || ev.repeat || ev.metaKey || document.getElementById('welcome')) return;
    if (!emacsKey(ev) || /^(Shift|Control|Alt|Meta|CapsLock)/.test(ev.key)) return;
    soundDown.add(ev.code); KS.press();
  }, true);
  window.addEventListener('keyup', (ev) => {
    if (soundDown.delete(ev.code) && KS) KS.release();
  }, true);

  // ---------- first-run welcome ----------
  const WELCOME_KEY = 'calc-welcome-seen';
  // The demo: the delta of a call option, Black–Scholes.  Δ = N(d₁),
  //   d₁ = (ln(S/K) + (r + σ²/2)·T) / (σ·√T)   with S=105, K=100, r=5%, σ=20%, T=½.
  // Each piece is wrapped in data-s="step" so the demo can highlight it while it's computed.
  const fr = (n, d) => `<span class="f-frac"><span>${n}</span><span>${d}</span></span>`;
  const par = (x) => `<span class="wel-par big">(</span>${x}<span class="wel-par big">)</span>`;
  const hx = (s, x) => `<span class="hx" data-s="${s}">${x}</span>`;
  const sp = '\u00a0', op = (o) => sp + o + sp;
  const DELTA_HEAD = 'Call delta \u00b7 Black\u2013Scholes \u00b7 S 105 \u00b7 K 100 \u00b7 r 5% \u00b7 \u03c3 20% \u00b7 T \u00bd';
  const DELTA_EXPR = hx(11, 'N' + par(hx(10, fr(
    hx(7, hx(2, 'ln' + par(hx(1, fr('105', '100')))) + op('+') +
          hx(6, par(hx(5, '0.05' + op('+') + hx(4, fr(hx(3, '0.2\u00b2'), '2')))) + op('\u00b7') + '0.5')),
    hx(9, '0.2' + op('\u00b7') + hx(8, '\u221a0.5'))))));
  // [step to highlight, subtitle, keys, what the narrator says]
  const DELTA = [
    [0, 'Here\'s the delta of a call option, straight out of Black-Scholes. On a regular calculator, you\'d be juggling ten parentheses. With RPN, you don\'t type a single one. You just work from the inside out, and the stack keeps track of everything.', [],
        'Here\'s the delta of a call option, straight out of Black-Scholes. On a regular calculator, you\'d be juggling ten parentheses. With RPN, you don\'t type a single one. You just work from the inside out, and the stack keeps track of everything.'],
    [1, 'First, spot over strike: 105 ENTER 100 ÷', ['1', '0', '5', 'RET', '1', '0', '0', '/'],
        'First, spot over strike. One-oh-five, enter, one hundred, divide.'],
    [2, 'Take the natural log. Then just leave it there. We\'ll come back for it.', ['L'],
        'Take the natural log. Then just leave it there. We\'ll come back for it.'],
    [3, 'Next, volatility squared: 0.2 ENTER 2 yˣ', ['.', '2', 'RET', '2', '^'],
        'Next, volatility squared. Point two, enter, two, power.'],
    [4, 'Cut it in half.', ['2', '/'],
        'Cut it in half.'],
    [5, 'Add the risk-free rate, 5%.', ['.', '0', '5', '+'],
        'Add the risk-free rate, five percent.'],
    [6, 'Multiply by the time, half a year.', ['.', '5', '*'],
        'Multiply by the time, half a year.'],
    [7, 'Now hit plus. That log we parked is right underneath, so that\'s the top of the fraction.', ['+'],
        'Now hit plus. That log we parked is right underneath, so that\'s the top of the fraction.'],
    [8, 'Now the bottom. The square root of time.', ['.', '5', 'Q'],
        'Now the bottom. The square root of time.'],
    [9, 'Times the volatility.', ['.', '2', '*'],
        'Times the volatility.'],
    [10, 'Divide. That\'s d₁, about 0.59.', ['/'],
        'Divide. That\'s d-one, about point five nine.'],
    [11, 'For the delta, slide a 0 and a 1 underneath with two swaps: the mean and the standard deviation. Then the normal distribution (I k N). 0.72: the shares you\'d hold to hedge one call.', ['0', 'TAB', '1', 'TAB', 'I', 'k', 'N'],
        'For the delta, slide a zero and a one underneath with two swaps. That\'s the mean and the standard deviation. Then run the normal distribution. Point seven two. That\'s how many shares you\'d hold to hedge one call.'],
    [12, '31 keystrokes, zero parentheses, and you saw every step along the way. That\'s the beauty of RPN.', [],
        'Thirty-one keystrokes, zero parentheses, and you saw every step along the way. That\'s the beauty of RPN.'],
  ];
  // The second demo: is this shaft going to yield?  von Mises stress and a safety factor (Shigley).
  //   n = Sy / √(σx² − σxσy + σy² + 3τ²)   with σx = 80, σy = 20, τ = 30 MPa, Sy = 250 MPa.
  const rad = (x) => `<span class="f-sqrt"><span class="f-rad">\u221a</span><span class="f-under">${x}</span></span>`;
  const STRESS_HEAD = 'Safety factor \u00b7 von Mises \u00b7 \u03c3x 80 \u00b7 \u03c3y 20 \u00b7 \u03c4 30 \u00b7 Sy 250 MPa';
  const STRESS_EXPR = 'n' + op('=') + hx(6, fr('250', hx(5, rad(
    hx(1, '80\u00b2') + op('\u2212') + hx(2, '80\u00b720') + op('+') + hx(3, '20\u00b2') + op('+') + hx(4, '3\u00b730\u00b2')))));
  const STRESS = [
    [0, 'Now a machine design problem: is this shaft going to yield? On a regular calculator you\'d be writing squares and square roots on scratch paper. Here, the stack is the scratch paper.', [],
        'Now a machine design problem. Is this shaft going to yield? On a regular calculator, you\'d be writing squares and square roots on scratch paper. Here, the stack is the scratch paper.'],
    [1, 'Bending stress, 80: 80 ENTER ENTER \u00d7. The second ENTER copies it, so that\'s 80\u00b2.', ['8', '0', 'RET', 'RET', '*'],
        'Bending stress, eighty. Eighty, enter, enter, times. The second enter copies it, so that\'s eighty squared.'],
    [2, 'The cross term: 80 ENTER 20 \u00d7, then minus.', ['8', '0', 'RET', '2', '0', '*', '-'],
        'The cross term. Eighty, enter, twenty, times, then minus.'],
    [3, 'Twenty squared, the same trick, then plus.', ['2', '0', 'RET', 'RET', '*', '+'],
        'Twenty squared, the same trick, then plus.'],
    [4, 'Shear stress, 30. Square it, times 3, and add it in.', ['3', '0', 'RET', 'RET', '*', '3', '*', '+'],
        'Shear stress, thirty. Square it, times three, and add it in.'],
    [5, 'Square root, then N for the number: the von Mises stress, about 89 MPa.', ['Q', 'N'],
        'Square root. That\'s the von Mises stress, about eighty-nine megapascals.'],
    [6, 'Yield strength 250: type it, swap so the two are in the right order, divide, and N.', ['2', '5', '0', 'TAB', '/', 'N'],
        'The yield strength is two-fifty. Type it, swap, so the two are in the right order, and divide.'],
    [7, 'A safety factor of 2.8. The shaft is fine, and you never wrote down a single number.', [],
        'A safety factor of two point eight. The shaft is fine, and you never wrote down a single number.'],
  ];
  // The third demo: algebraic entry, a 2-D graph, the root finder and a 3-D graph.
  //   IRR: the rate where  −1000 + 300/(1+r) + 400/(1+r)² + 500/(1+r)³ = 0   (≈ 8.9%)
  //   then a bond's price over yield and maturity:  P = 100/(1+y)ⁿ + 5·(1 − 1/(1+y)ⁿ)/y
  const typed = (t) => [...t].map((ch) => (ch === ' ' ? 'SPC' : ch));
  const IRR_HEAD = 'Return on an investment \u00b7 pay 1000, get 300, 400, 500 \u00b7 then a bond\u2019s price surface';
  const r1 = () => hx(1, '1 + r');
  const IRR_EXPR = '<div>' + hx(6, hx(4, '\u22121000' + op('+') + fr('300', r1()) + op('+') +
      hx(3, fr('400', '(' + r1() + ')\u00b2') + op('+') + fr('500', '(' + r1() + ')\u00b3'))) + op('=') + '0') + '</div>' +
    '<div style="margin-top:6px">' + hx(7, 'P(y, n)' + op('=') + fr('100', '(1 + y)\u207f') + op('+') + '5\u00b7' + fr('1 \u2212 (1 + y)\u207b\u207f', 'y')) + '</div>';
  // Algebraic entry only puts the variables on the stack ('r, 'y, 'n); everything else is RPN.
  const IRR = [
    [0, 'A return calculation: pay 1000 today, get 300, 400 and 500 back over three years. The return is the rate where this equals zero, and we\'ll build it entirely on the stack.', [],
        'Here\'s a return calculation. Pay a thousand today, and get three hundred, four hundred, and five hundred back over three years. The return is the rate where this equals zero, and we\'ll build it entirely on the stack.'],
    [1, 'Algebra only for the variable: \'r ENTER 1 +. That\'s 1 + r, typed once.', ["'", 'r', 'RET', '1', '+'],
        'Algebra only for the variable. Apostrophe r, enter, one, plus. That\'s one plus r, typed once.'],
    [1, 'ENTER ENTER: three copies, one for each year.', ['RET', 'RET'],
        'Enter, enter. Now there are three copies, one for each year.'],
    [3, '500 swap \u00f7, 400 + swap \u00f7. Each copy gets used right where we need it.', ['5', '0', '0', 'TAB', '/', '4', '0', '0', '+', 'TAB', '/'],
        'Five hundred, swap, divide. Add four hundred, swap, divide again. Each copy gets used right where we need it.'],
    [4, '300 + swap \u00f7, 1000 \u2212. The whole formula, and we never typed 1 + r again.', ['3', '0', '0', '+', 'TAB', '/', '1', '0', '0', '0', '-'],
        'Add three hundred, swap, divide, and take off the thousand. That\'s the whole formula, and we never typed one plus r again.'],
    [4, 'Graph it: g f, rate from 0 to 30%. It crosses zero a little under 10%.', ['g', 'f', 'C-u', ...typed('r, 0, 0.3'), 'RET'],
        'Graph it. G, F, rate from zero to thirty percent. It crosses zero a little under ten percent.', { compact: true, hold: 1800 }],
    [6, 'Solve for it: a R, starting from 10%. 8.9%: the internal rate of return.', ['C-g', 'a', 'R', 'C-u', ...typed('r, 0.1'), 'RET'],
        'Solve for it. A, R, starting from ten percent. Eight point nine percent. That\'s the internal rate of return.'],
    [7, 'A bond\'s price, the same way: \'y 1 + \'n ^, ENTER to copy it, 100 over one copy, 1/x of the other for the coupons, \u00d7 5, \u00f7 y, +.',
        ["'", 'y', 'RET', '1', '+', "'", 'n', 'RET', '^', 'RET', '1', '0', '0', 'TAB', '/', 'TAB', '&', '1', 'TAB', '-', '5', '*', "'", 'y', 'RET', '/', '+'],
        'Now a bond\'s price, built the same way. One plus y, to the n, and enter to copy it. A hundred over one copy, one over the other for the coupons, times five, over y, and add.'],
    [7, 'In 3-D (g F): price over yield and years to maturity. Long bonds swing much harder when rates move.', ['g', 'F', 'C-u', ...typed('y, 0.01, 0.1, n, 1, 30'), 'RET'],
        'And in three dimensions: price over yield and years to maturity. Long bonds swing much harder when rates move. That\'s duration, and you can see it.', { compact: true, hold: 2500 }],
    [9, 'Algebra for the variables, RPN for everything else, and two graphs, all on the same stack.', ['C-g'],
        'Algebra for the variables, R P N for everything else, and two graphs, all on the same stack.'],
  ];
  // The fourth demo: a soda can that uses the least metal, all symbolic until the very end.
  //   cost = 2πk·r² (lids, k = lid metal cost ratio) + 2π·r·h (side),  V = πr²h  →  r = ∛(V/(2πk)),  h = 4r for k = 2
  const cbrt = (x) => `<span class="f-sqrt"><span class="f-rad">\u221b</span><span class="f-under">${x}</span></span>`;
  const CAN_HEAD = 'Design a soda can \u00b7 355 ml \u00b7 lids cost twice the walls \u00b7 least metal \u00b7 all symbolic';
  const CAN_EXPR = '<div>cost' + op('=') + hx(3, hx(1, '2\u03c0k\u00b7r\u00b2') + op('+') + hx(2, '2\u03c0\u00b7r\u00b7h')) +
      op('') + op('') + hx(4, 'h' + op('=') + fr('V', '\u03c0r\u00b2')) + '</div>' +
    '<div style="margin-top:6px">' + hx(5, fr('d cost', 'dr') + op('=') + '0') + op('\u21d2') + hx(6, 'r' + op('=') + cbrt(fr('V', '2\u03c0k'))) +
      op('') + hx(7, 'V = 355, k = 2') + '</div>';
  const CAN = [
    [0, 'Design a soda can: it holds 355 ml, and the lids use thicker metal than the walls. What shape costs the least? All symbolic, numbers only at the very end.', [],
        'Let\'s design a soda can. It holds three hundred fifty-five milliliters, and the lids use thicker metal than the walls, so they cost more. What shape costs the least? We\'ll do it all symbolically, and plug in numbers only at the very end.'],
    [1, 'Lids first: \'r ENTER ENTER \u00d7 is r\u00b2. Times k, the lid cost, then 2 \u00d7 \u03c0 \u00d7.', ["'", 'r', 'RET', 'RET', '*', "'", 'k', 'RET', '*', '2', '*', 'P', '*'],
        'Lids first. Apostrophe r, enter, enter, times. That\'s r squared. Times k, the lid cost. Then two, times, pi, times.'],
    [2, 'The side: r \u00d7 h \u00d7 2\u03c0, then plus. That\'s the cost of the metal.', ["'", 'r', 'RET', "'", 'h', 'RET', '*', '2', '*', 'P', '*', '+'],
        'The side. R, times h, times two pi. Then plus. That\'s the cost of the metal.'],
    [4, 'The volume fixes the height: V \u00f7 \u03c0r\u00b2, and store it as h (s t h).', ["'", 'V', 'RET', 'P', '/', "'", 'r', 'RET', 'RET', '*', '/', 's', 't', 'h', 'RET'],
        'The volume fixes the height. V, over pi r squared. Store it as h.'],
    [3, 'Equals (=) substitutes it. Now the cost depends on r alone.', ['='],
        'Equals substitutes it in. Now the cost depends on r alone.', { hold: 600 }],
    [5, 'Differentiate with respect to r: a d.', ['a', 'd', 'C-u', 'r', 'RET'],
        'Differentiate with respect to r. A, D.', { hold: 600 }],
    [5, 'Clear the fraction: \'r ENTER ENTER \u00d7 \u00d7, then expand (a x).', ["'", 'r', 'RET', 'RET', '*', '*', 'a', 'x'],
        'Clear the fraction. R, enter, enter, times, times. Then expand.', { hold: 600 }],
    [6, 'Solve for r: a S. The best radius, still fully symbolic.', ['a', 'S', 'C-u', 'r', 'RET'],
        'Solve for r. A, S. That\'s the best radius, and it\'s still fully symbolic.', { hold: 900 }],
    [7, 'Now the numbers, all at once (s l): V = 355, k = 2. r = 3.05 cm.', ['s', 'l', 'C-u', ...typed('V = 355, k = 2'), 'RET'],
        'Now the numbers, all at once. S, L. V is three fifty-five, and k is two. Three point oh five centimeters.', { hold: 600 }],
    [7, 'And the height: \'h =, then s l again. 12.2 cm, four times the radius: why real cans are tall and thin.', ["'", 'h', 'RET', '=', 's', 'l', 'C-u', ...typed('V = 355, r = 3.0456'), 'RET'],
        'And the height. H, equals, then the same trick. Twelve point two centimeters. That\'s four times the radius, which is why real soda cans are tall and thin.', { hold: 600 }],
    [8, 'Symbols the whole way: one derivative, one solve, and numbers only at the end.', [],
        'Symbols the whole way. One derivative, one solve, and numbers only at the end.'],
  ];
  // Lagrange multipliers: two power plants share the load at the least fuel cost.
  //   min a x² + b y²  subject to  x + y = Q   →   ∇ℒ = 0 with ℒ = a x² + b y² − λ(x + y − Q)
  // "'C RET 12 /" → ["'", 'C', 'RET', '1', '2', '/']: named keys stay whole, everything else is typed letter by letter.
  const KEYNAMES = new Set(['RET', 'TAB', 'DEL', 'SPC', 'C-u', 'C-g']);
  const ks = (s) => s.split(' ').flatMap((t) => (KEYNAMES.has(t) ? [t] : [...t]));
  const LAG_HEAD = 'Two power plants \u00b7 share Q megawatts \u00b7 least fuel cost \u00b7 Lagrange multipliers, all symbolic';
  const LAG_EXPR = '<div>min' + op('') + hx(1, '<i>a</i><i>x</i>\u00b2 + <i>b</i><i>y</i>\u00b2') + op('') + 'subject to' + op('') + hx(2, '<i>x</i> + <i>y</i> = <i>Q</i>') + '</div>' +
    '<div style="margin-top:6px">' + hx(3, '\u2112' + op('=') + '<i>a</i><i>x</i>\u00b2 + <i>b</i><i>y</i>\u00b2 \u2212 <i>\u03bb</i>(<i>x</i> + <i>y</i> \u2212 <i>Q</i>)') + '</div>' +
    '<div style="margin-top:6px">' + hx(4, '\u2207\u2112 = 0:' + op('') + fr('\u2202\u2112', '\u2202<i>x</i>') + ',' + op('') + fr('\u2202\u2112', '\u2202<i>y</i>') + ',' + op('') + fr('\u2202\u2112', '\u2202<i>\u03bb</i>')) +
      op('\u21d2') + hx(5, '<i>x</i>, <i>y</i>, <i>\u03bb</i>') + op('') + hx(6, 'a = 2, b = 3, Q = 100') + '</div>';
  const LAG = [
    [0, 'Two power plants share a load of Q megawatts. Fuel cost grows with the square of output. How should they split it? Lagrange multipliers, all symbolic.', [],
        'Two power plants have to supply Q megawatts between them. Each one\'s fuel cost grows with the square of its output. How should they split the load to spend the least? We\'ll use Lagrange multipliers, and keep everything symbolic until the very end.'],
    [1, 'The cost: \'a \u00d7 x\u00b2, plus b \u00d7 y\u00b2.', ks("'a RET 'x RET 2 ^ * 'b RET 'y RET 2 ^ * +"),
        'The cost. A, times x squared. Plus b, times y squared.'],
    [2, 'The constraint, written as zero: x + y \u2212 Q.', ks("'x RET 'y RET + 'Q RET -"),
        'The constraint, written so it equals zero. X plus y, minus Q.'],
    [3, 'Times \u03bb, then subtract. That\'s the Lagrangian \u2112.', ks("'lambda RET * -"),
        'Times lambda, then subtract. That\'s the Lagrangian.', { hold: 600 }],
    [4, 'The gradient, one piece at a time. ENTER keeps a copy; a d x.', ['RET', 'a', 'd', 'C-u', 'x', 'RET'],
        'Now the gradient, one piece at a time. Enter keeps a copy. A, D, with respect to x.', { hold: 500 }],
    [4, 'Swap the copy back up, ENTER, a d y.', ['TAB', 'RET', 'a', 'd', 'C-u', 'y', 'RET'],
        'Swap the copy back up. Enter, and A, D, with respect to y.', { hold: 500 }],
    [4, 'Swap again; a d \u03bb gives back the constraint.', ['TAB', 'a', 'd', 'C-u', ...typed('lambda'), 'RET'],
        'Swap again, and A, D, with respect to lambda. That just gives back the constraint.', { hold: 600 }],
    [4, 'Pack the three into one vector: v p 3.', ['v', 'p', '3', 'RET'],
        'Pack all three into one vector. V, P, three.', { hold: 600 }],
    [5, 'Set the gradient to zero and solve for x, y and \u03bb together: a S.', ['a', 'S', 'C-u', ...typed('x, y, lambda'), 'RET'],
        'Set the gradient to zero, and solve for x, y, and lambda all at once. A, S. The cheaper plant carries more of the load.', { hold: 1800, compact: true }],
    [6, 'Now the numbers (s l): a = 2, b = 3, Q = 100. 60 MW and 40 MW.', ['s', 'l', 'C-u', ...typed('a = 2, b = 3, Q = 100'), 'RET'],
        'Now the numbers. S, L. A is two, b is three, and Q is a hundred megawatts. Sixty and forty.', { hold: 900 }],
    [6, '\u03bb = 240 is the marginal cost: what the last megawatt costs. On a power grid, that\'s the price of electricity.', [],
        'And lambda is two forty. That\'s the marginal cost, what one more megawatt would cost. On a real power grid, that\'s the price of electricity.'],
  ];
  // The porous-medium equation u_t = (u²)_xx and its Barenblatt solution, a weak (H¹, not C¹) solution.
  const it = (s) => `<i>${s}</i>`;
  const PME_HEAD = 'Spreading under crowding \u00b7 a nonlinear PDE \u00b7 weak solutions \u00b7 all symbolic';
  const PME_EXPR = '<div>' + hx(1, it('u\u209c') + op('=') + '(' + it('u') + '\u00b2)' + it('\u2093\u2093')) + op('') +
      '<small style="opacity:.7">diffusivity 2' + it('u') + ': nonlinear</small></div>' +
    '<div style="margin-top:6px">' + hx(2, it('u') + op('=') + fr(it('C') + ' \u2212 ' + fr(it('x') + '\u00b2', '12' + it('s') + '\u00b2'), it('s'))) + op(',') + it('t') + op('=') + it('s') + '\u00b3' +
      op('') + hx(4, 'edge' + op('') + it('x') + op('=') + '\u221a(12' + it('Cs') + '\u00b2)') + '</div>' +
    '<div style="margin-top:6px">' + hx(3, '\u222c' + op('') + it('u\u03c6\u209c') + op('+') + it('u') + '\u00b2' + it('\u03c6\u2093\u2093') + op('=') + '0') + op('') +
      hx(5, it('u') + op('\u2208') + it('H') + '\u00b9,' + op('') + it('u') + op('\u2209') + it('C') + '\u00b9') + '</div>' +
    '<div style="margin-top:6px">' + hx(6, '3-D:' + op('') + it('u') + '(' + it('x') + ',' + op('') + it('t') + ')') + op('') + hx(7, it('C') + op('=') + '1,' + op('') + it('t') + op('=') + '2') + '</div>';
  const PME = [
    [0, 'A density u that spreads faster where it\'s crowded: water in soil, gas in rock, animals avoiding crowds. u\u209c = (u\u00b2)\u2093\u2093 is nonlinear. Find the solution, check it, and see why it\'s only a weak one.', [],
        'Here\'s a nonlinear PDE from a graduate course, with a real use. Something spreads, but it spreads faster where it\'s crowded. Water soaking through soil, gas moving through rock, a population that avoids its own crowds. We\'ll find the solution, check it, and see why it\'s only a weak solution.'],
    [2, 'The candidate: (C \u2212 x\u00b2/12s\u00b2)/s, with time t = s\u00b3 to keep the powers whole. s s u stores it.', ks("'C RET 'x RET 2 ^ 12 / 's RET 2 ^ / - 's RET / s s u RET"),
        'Our candidate. C, minus x squared over twelve s squared, all over s. Time is s cubed, so the powers stay whole numbers. S, S, u stores it.'],
    [1, 'The right side: square it, then a d x twice. ENTER keeps the flux (u\u00b2)\u2093 for later.', ks('RET RET * a d C-u x RET RET a d C-u x RET'),
        'The right side. Square it, then A, D, x, twice. Enter keeps a copy of the first derivative. That\'s the flux, and we\'ll need it.'],
    [1, 'The left side: since t = s\u00b3, u\u209c is d/ds \u00f7 3s\u00b2.', ks("'u RET = a d C-u s RET 3 's RET 2 ^ * /"),
        'The left side. Since t is s cubed, the time derivative is d by d s, over three s squared.'],
    [1, 'Subtract and expand: 0. It solves the PDE wherever u > 0.', ['TAB', '-', 'a', 'x'],
        'Subtract, and expand. Zero. It solves the equation wherever u is positive.', { hold: 700 }],
    [4, 'Where is the edge? u = 0 at x = \u221a(12Cs\u00b2). Past it, u is just 0: unlike heat, it spreads at finite speed.', ks("DEL TAB 12 * 's RET 3 ^ * a x a S C-u x RET"),
        'Where\'s the edge? Clear the fraction, and solve u equals zero. Past this point u is just zero. Unlike the heat equation, it spreads at a finite speed.', { hold: 700 }],
    [3, 'The flux at the edge is 0. Nothing leaks out of the corner, so u solves the weak form \u222c u\u03c6\u209c + u\u00b2\u03c6\u2093\u2093 = 0 everywhere.', ['TAB', 's', 'l', 'C-u', ...typed('x = sqrt(12 C s^2)'), 'RET'],
        'Now the flux at the edge. Zero. Nothing leaks out of the corner, so u solves the weak form of the equation everywhere, front included.', { hold: 700 }],
    [5, 'But the slope at the edge isn\'t 0: u has a corner. It has a weak derivative (u \u2208 H\u00b9), not a classical one. Same kink as a call payoff (S \u2212 K)\u207a.', ["'", 'u', 'RET', '=', 'a', 'd', 'C-u', 'x', 'RET', 's', 'l', 'C-u', ...typed('x = sqrt(12 C s^2)'), 'RET'],
        'But the slope at the edge isn\'t zero. U has a corner there, so there\'s no classical derivative. There is a weak one, though. U lives in the Sobolev space H one. It\'s the same kink as a call option\'s payoff.', { hold: 900 }],
    [6, 'In 3-D: C = 1, back to t, keep u \u2265 0 (f x is max), then g F.', ["'", 'u', 'RET', '=', 's', 'l', 'C-u', ...typed('C = 1, s = t^(1:3)'), 'RET', '0', 'f', 'x', 'g', 'F', 'C-u', ...typed('x, -6, 6, t, 0.1, 4'), 'RET'],
        'Let\'s see it. C is one, and back to t. Keep the positive part. F, X is max. Then G, F plots it in 3 D. A mound that flattens as it spreads, with a sharp edge you can see.', { hold: 4500, compact: true }],
    [7, 'Numbers last: at t = 2 the edge is at x = 4.36. It moves like t^\u2153: fast at first, then slower.', ['C-g', 'DEL', 'DEL', 'DEL', 's', 'l', 'C-u', ...typed('C = 1, s = 2^(1:3)'), 'RET'],
        'Numbers last. At time two, the edge is at four point three six. It moves like the cube root of t. Fast at first, then slower and slower.', { hold: 800 }],
    [0, 'Nonlinear, a finite-speed front, and a weak solution. All symbolic in RPN, numbers only at the end.', [],
        'So, a nonlinear equation, a front that moves at a finite speed, and a solution that only makes sense weakly. All symbolic, and numbers only at the end.'],
  ];
  // LaTeX in, RPN in the middle, LaTeX out: an annuity's value from a paper, its rate sensitivity back to the paper.
  //   PV = C/r · (1 − 1/(1+r)ⁿ)   C = 100, r = 5%, n = 10  →  772.17;   ∂PV/∂r → −3749.9
  const TEX_PV = '\\frac{C}{r}\\left(1 - \\frac{1}{(1+r)^{n}}\\right)';
  const TEX_M = '\\begin{bmatrix} 2 & 1 \\\\ 1 & 3 \\end{bmatrix}';
  const TEX_HEAD = 'LaTeX in, LaTeX out \u00b7 an annuity from a paper \u00b7 its rate sensitivity back to the paper';
  const TEX_EXPR = '<div>' + hx(1, 'PV' + op('=') + fr('C', 'r') + '\u00b7(1 \u2212 ' + fr('1', '(1 + r)\u207f') + ')') + op('') +
      hx(2, 'C = 100, r = 5%, n = 10') + '</div>' +
    '<div style="margin-top:6px">' + hx(3, fr('\u2202PV', '\u2202r')) + op('') + hx(4, 'copy as LaTeX') + op('') +
      hx(5, 'det' + op('') + '[2 1; 1 3]') + '</div>';
  const TEX = [
    [0, 'Formulas live in papers, as LaTeX. Paste one in, work on it with RPN, and copy the result back out as LaTeX.', [],
        'Formulas live in papers, written in LaTeX. So let\'s paste one straight in, work on it with R P N, and copy the result back out as LaTeX.'],
    [1, 'The clipboard holds the LaTeX for an annuity: C a year for n years at rate r. p pastes it as a live formula; d L, and with 2D off you see the LaTeX.', ['p', 'd', 'L', '2D-off', '2D-on'],
        'The clipboard holds the LaTeX for an annuity. C dollars a year, for n years, at a rate r. P pastes it, and it lands on the stack as a live formula.', { clip: TEX_PV, hold: 500 }],
    [2, 'ENTER keeps a copy. Then s l: C = 100, r = 5%, n = 10. Worth 772.17 today.', ['RET', 's', 'l', 'C-u', ...typed('C = 100, r = 0.05, n = 10'), 'RET'],
        'Enter keeps a copy. Then S, L. A hundred a year, five percent, ten years. It\'s worth seven seventy-two today.', { hold: 600 }],
    [3, 'Swap the formula back up and differentiate by r: a d r. Flip 2D off: the derivative is LaTeX too.', ['TAB', 'a', 'd', 'C-u', 'r', 'RET', '2D-off', '2D-on'],
        'Swap the formula back up, and differentiate with respect to r. That\'s how the value moves when rates move.', { hold: 700 }],
    [3, 'Numbers for it, the same way: \u22123750. So a 1% rise in rates costs about $37.50.', ['RET', 's', 'l', 'C-u', ...typed('C = 100, r = 0.05, n = 10'), 'RET'],
        'Numbers for that, the same way. Minus thirty-seven fifty. So a one percent rise in rates costs about thirty-seven dollars and fifty cents.', { hold: 600 }],
    [4, 'Swap the derivative up. 2D off: under the typesetting it really is LaTeX, and y y copies it, ready for the paper. Off and on again: same formula.',
        ['TAB', '2D-off', 'y', 'y', '2D-on', '2D-off', '2D-on', 'd', 'N'],
        'Swap the derivative up, and D, L for LaTeX. Now flip the 2 D switch off. Under the typesetting, it really is LaTeX source. Y, Y copies it, ready to paste into the paper. And 2 D back on.', { hold: 1400 }],
    [5, 'Matrices too: paste a bmatrix (2D off: it\'s a LaTeX bmatrix), then v D. The determinant is 5.', ['p', 'd', 'L', '2D-off', '2D-on', 'v', 'D', 'd', 'N'],
        'Matrices work too. Paste a b-matrix, then V, D for the determinant. Five.', { clip: TEX_M, hold: 900 }],
    [0, 'LaTeX in, RPN in the middle, LaTeX out. No retyping, and no typos.', [],
        'LaTeX in, R P N in the middle, and LaTeX out. No retyping, and no typos.'],
  ];
  // JSON in, math on the stack, JSON out: API latencies (mean vs median, the outlier), then a Markov chain's long run.
  const JS_LOG = '{"latency_ms": [118, 97, 143, 110, 2050, 101, 96, 133, 125, 104]}';
  const JS_P = '[[0.9, 0.1], [0.5, 0.5]]';
  const mono = (s) => `<code style="font:12px/1.3 ui-monospace,Menlo,monospace">${s}</code>`;
  const JSN_HEAD = 'JSON in, JSON out \u00b7 API latencies from a log \u00b7 a Markov chain \u00b7 no script, no loop';
  const JSN_EXPR = '<div>' + hx(1, mono('{"latency_ms": [118, 97, 143, \u2026, 2050, \u2026]}')) + '</div>' +
    '<div style="margin-top:6px">' + hx(2, 'mean') + op('') + hx(3, 'median') + op('') + hx(4, 'sort') + op('') + hx(5, '\u00f7 1000 \u2192 JSON') + '</div>' +
    '<div style="margin-top:6px">' + hx(6, it('P') + '<span style="font-size:.68em;vertical-align:.62em">100</span>' + op('') + mono(JS_P)) + '</div>';
  const JSN = [
    [0, 'Programmers live in JSON. Paste it in, do the math on the stack, and copy JSON back out. No script, no notebook, no loop.', [],
        'Programmers live in JSON. So paste it in, do the math right on the stack, and copy JSON back out. No script, no notebook, and no loop.'],
    [1, 'Ten request times from an API log, as JSON. p pastes the array straight off the object.', ['p'],
        'Here are ten request times from an API log, as JSON. P pastes it, and the array comes straight off the object.', { clip: JS_LOG, hold: 500 }],
    [2, 'ENTER keeps a copy; u M is the mean: 307.7 ms. That looks slow.', ['RET', 'u', 'M'],
        'Enter keeps a copy, and U, M is the mean. Three hundred and eight milliseconds. That looks slow.', { hold: 600 }],
    [3, 'Swap the data up, copy it, H u M: the median is 114 ms. One slow request is skewing the mean.', ['TAB', 'RET', 'H', 'u', 'M'],
        'Swap the data back up, copy it, and H, U, M for the median. A hundred and fourteen. So one slow request is dragging the mean up.', { hold: 600 }],
    [4, 'Swap it up again and v S sorts it. There\'s the culprit at the end: 2050 ms.', ['TAB', 'v', 'S'],
        'Swap it up again, and V, S sorts it. And there\'s the culprit, right at the end. Two thousand and fifty.', { hold: 900 }],
    [5, '1000 \u00f7 turns the whole array into seconds at once, and y y copies it back as JSON.', ['1', '0', '0', '0', '/', 'y', 'y'],
        'Divide by a thousand, and the whole array is in seconds, all at once. Y, Y copies it back out as JSON.', { hold: 1200 }],
    [6, 'Matrices too: a Markov chain. 90% of active users stay; half of the lapsed come back. p, then 100 ^: in the long run, 83% are active.', ['p', '1', '0', '0', '^', 'y', 'y'],
        'Matrices work too. Here\'s a Markov chain. Ninety percent of active users stay active, and half of the ones who lapse come back. Paste it, and raise it to the hundredth power. In the long run, eighty-three percent are active. Y, Y, and that\'s JSON again.', { clip: JS_P, hold: 1400 }],
    [0, 'JSON in, math on the stack, JSON out.', [],
        'JSON in, math on the stack, and JSON out.'],
  ];
  // Units: a 50 GB download over 300 Mbit/s (bytes vs bits), why the computer says 46.6, and what fits in a night.
  const DL_HEAD = 'How long will this download take? \u00b7 50 GB at 300 Mbit/s \u00b7 units do the bits-and-bytes for you';
  const DL_EXPR = '<div>' + hx(1, '50 GB') + op('\u00f7') + hx(2, '300 Mbit/s') + op('=') + hx(3, '? min') + '</div>' +
    '<div style="margin-top:6px">' + hx(4, '50 GB' + op('=') + '? GiB') + op('') + hx(5, '8 hr \u00d7 300 Mbit/s' + op('=') + '? GB') + '</div>';
  const DL = [
    [0, 'A 50 GB download on 300 Mbit/s internet. How long? Bits versus bytes is where everyone slips, so let the units handle it.', [],
        'Here\'s one everybody runs into. A fifty gigabyte download, on three hundred megabit internet. How long will it take? Bits versus bytes is where everyone slips, so let\'s let the units handle it.'],
    [1, 'The size: 50 ENTER \'GB \u00d7. A number with its unit. ENTER keeps a copy for later.', ks("50 RET 'GB RET * RET"),
        'The size. Fifty, enter, then G B, and times. That\'s a number with its unit. Enter keeps a copy for later.'],
    [2, 'The speed: 300 \'Mbps \u00d7, then divide. Gigabytes over megabits per second.', ks("300 RET 'Mbps RET * /"),
        'The speed. Three hundred, M B P S, times, and then divide. Gigabytes over megabits per second.', { hold: 500 }],
    [3, 'u c min converts it: 22.2 minutes. The factor of 8, bytes to bits, is done for you.', ['u', 'c', 'C-u', 'm', 'i', 'n', 'RET'],
        'U, C converts it to minutes. Twenty-two minutes. The factor of eight, from bytes to bits, is done for you.', { hold: 800 }],
    [4, 'Swap the copy up, u c GiB: 46.6. That\'s why your computer says 46.6 GB: it counts in binary gibibytes.', ['TAB', 'u', 'c', 'C-u', 'G', 'i', 'B', 'RET'],
        'Swap the copy up, and convert it to G I B. Forty-six point six. That\'s why your computer calls it forty-six point six. It counts in binary gibibytes.', { hold: 800 }],
    [5, 'And overnight? 8 \'hr \u00d7, 300 \'Mbps \u00d7, \u00d7, u c GB: 1080 GB in a night.', [...ks("8 RET 'hr RET * 300 RET 'Mbps RET * *"), 'u', 'c', 'C-u', 'G', 'B', 'RET'],
        'And what fits in one night? Eight hours, times three hundred megabits per second, and convert to gigabytes. Over a thousand gigabytes, while you sleep.', { hold: 900 }],
    [0, 'Units on the stack: no more dividing by eight in your head.', [],
        'Units live right on the stack. No more dividing by eight in your head.'],
  ];
  // The birthday paradox, then hash collisions: the exact product, the e^(−n²/2N) rule, a graph,
  // a symbolic solve for the 50% point (n = √(2N ln 2)), then N = 365, 2³², 2¹²².
  const sup = (s) => `<span style="font-size:.68em;position:relative;top:-.55em">${s}</span>`;   // (vertical-align doesn't work inside the flex highlight boxes)
  const BD_HEAD = 'The birthday paradox \u00b7 23 people, better than even odds \u00b7 and when random IDs collide';
  // Typeset with KaTeX (plain text until it has loaded).
  const K = (tex, plain) => (window.katex ? window.katex.renderToString(tex, { throwOnError: false }) : plain);
  const BD_EXPR = () => '<div>' + hx(1, K('1-\\dfrac{k}{365}', '1 \u2212 k/365')) + op('') +
      hx(2, K('1-\\prod_{k=0}^{22}\\Bigl(1-\\tfrac{k}{365}\\Bigr)=50.7\\%', '1 \u2212 \u220f(\u2026) = 50.7%')) + '</div>' +
    '<div style="margin-top:6px">' + hx(3, K('P(n)\\approx 1-e^{-n^2/2N}', 'P(n) \u2248 1 \u2212 e^(\u2212n\u00b2/2N)')) + op('') + hx(4, 'graph') + '</div>' +
    '<div style="margin-top:6px">' + hx(5, K('P=\\tfrac12\\;\\Rightarrow\\; n=\\sqrt{2N\\ln 2}', 'P = \u00bd \u21d2 n = \u221a(2N ln 2)')) + '</div>' +
    '<div style="margin-top:6px">' + hx(6, K('N=365', 'N = 365')) + op('') + hx(7, K('2^{32}', '2\u00b3\u00b2')) + op('') +
      hx(8, K('2^{122}\\ \\text{(UUID)}', '2\u00b9\u00b2\u00b2 UUID')) + '</div>';
  const BD = [
    [0, 'In a room of just 23 people, the odds are better than even that two share a birthday. The same math tells programmers when random IDs collide.', [],
        'Here\'s a famous one. In a room of just twenty-three people, it\'s better than even odds that two of them share a birthday. And the very same math tells programmers when random IDs will collide.'],
    [1, 'The chance the next person misses everyone so far: 1 \u2212 k/365.', ks("1 RET 'k RET 365 / -"),
        'The chance that the next person misses everyone so far. One, minus k over three sixty-five.'],
    [2, 'Multiply it over all 23 people: a *, k from 0 to 22. Then 1 swap \u2212: 50.7%. Better than a coin flip.', ['a', '*', 'C-u', ...typed('k, 0, 22'), 'RET', '1', 'TAB', '-'],
        'Multiply that over all twenty-three people. A, star, k from zero to twenty-two. Then one, swap, minus. Fifty point seven percent. Better than a coin flip.', { hold: 600 }],
    [3, 'The general rule for N possible values: n\u00b2 over 2N, negate, e\u02e3, and 1 minus. The chance of a collision.', ks("'n RET RET * 'N RET 2 * / n E 1 TAB -"),
        'Now the general rule, for N possible values. N squared, over two N. Negate it, E to the x, and one minus. That\'s the chance of a collision.', { hold: 500 }],
    [4, 'Graph it for birthdays (N = 365). It shoots up and crosses \u00bd at about 23.', ['RET', 's', 'l', 'C-u', ...typed('N = 365'), 'RET', 'g', 'f', 'C-u', ...typed('n, 0, 70'), 'RET'],
        'Graph it for birthdays. It shoots up fast, and crosses one half at about twenty-three.', { compact: true, hold: 2500 }],
    [5, 'Close the graph, subtract \u00bd, and solve: a S. n = \u221a(2N ln 2), still fully symbolic.', ['C-g', 'DEL', '0', '.', '5', '-', 'a', 'S', 'C-u', 'n', 'RET'],
        'Close the graph, and solve for the fifty percent point. Subtract a half, then A, S. N is the square root of two N log two. Still fully symbolic.', { hold: 900 }],
    [6, 'Birthdays: s l N = 365 gives 22.5, so 23 people.', ['RET', 's', 'l', 'C-u', ...typed('N = 365'), 'RET'],
        'For birthdays, twenty-two point five. So twenty-three people.', { hold: 600 }],
    [7, 'A 32-bit ID: 4 billion values, but even odds of a collision after only 77,000.', ['TAB', 'RET', 's', 'l', 'C-u', ...typed('N = 2^32'), 'RET'],
        'Now a thirty-two bit ID. Four billion possible values, but you\'ll likely see a collision after only seventy-seven thousand.', { hold: 700 }],
    [8, 'A random UUID, 122 random bits: 2.7 \u00d7 10\u00b9\u2078 before even odds. That\'s why nobody worries.', ['TAB', 'RET', 's', 'l', 'C-u', ...typed('N = 2^122'), 'RET'],
        'And a random U U I D, with a hundred and twenty-two random bits. Two point seven quintillion before even odds. That\'s why nobody worries.', { hold: 900 }],
    [0, 'One formula, from a party trick to a design decision. Symbols first, numbers last.', [],
        'One formula, from a party trick to a design decision. Symbols first, and numbers last.'],
  ];
  // Gamma and beta: the factorial between the integers, the volume of an n-dimensional ball, and a Bayesian A/B test.
  // It also uses the ? panel, because nobody remembers every key.
  const GB_HEAD = 'Gamma and beta \u00b7 factorials between the integers \u00b7 balls in n dimensions \u00b7 an A/B test';
  const GB_EXPR = () => '<div>' + hx(1, '?' + op('') + 'help') + op('') + hx(2, K('\\Gamma(5)=4!=24', '\u0393(5) = 4! = 24')) + op('') +
      hx(3, K('\\Gamma(\\tfrac12)^2=\\pi', '\u0393(\u00bd)\u00b2 = \u03c0')) + '</div>' +
    '<div style="margin-top:6px">' + hx(4, K('V_n=\\dfrac{\\pi^{n/2}}{\\Gamma(\\frac n2+1)}', 'V\u2099 = \u03c0^(n/2) / \u0393(n/2 + 1)')) + op('') +
      hx(5, 'graph') + op('') + hx(6, K('V_5\\approx 5.26', 'V\u2085 \u2248 5.26')) + '</div>' +
    '<div style="margin-top:6px">' + hx(7, '?' + op('') + 'beta') + op('') +
      hx(8, K('P(\\text{rate}>10\\%)=1-I_{0.1}(121,\\,881)', 'P(rate > 10%) = 1 \u2212 I\u2080.\u2081(121, 881)')) + '</div>';
  const GB = [
    [0, 'Factorials only work on whole numbers. The gamma function fills in the gaps, and it turns up in surprising places: high-dimensional space, and A/B tests.', [],
        'Factorials only work on whole numbers. The gamma function fills in the gaps, and it shows up in surprising places. The shape of high-dimensional space, and how sure you can be about an A/B test.'],
    [1, 'Nobody remembers every key sequence. Press ? and ask: gamma. It\'s f g.', ['?', ...typed('gamma')],
        'Honestly, I don\'t remember every key sequence either. So I press question mark, and ask. Gamma. It\'s F, G.', { compact: true, hold: 1500 }],
    [2, '5 f g: \u0393(5) = 24. And 4 ! is 24 too: gamma is the factorial, shifted by one.', ['ESC', '5', 'f', 'g', '4', '!'],
        'Gamma of five is twenty-four. Same as four factorial. Gamma is just the factorial, shifted by one.', { hold: 600 }],
    [3, 'Between the integers too: 0.5 f g is \u221a\u03c0, and ENTER \u00d7 gives exactly \u03c0.', ['0', '.', '5', 'f', 'g', 'RET', '*'],
        'But it works between the integers too. Gamma of one half, squared, is pi. Half a factorial has a pi in it.', { hold: 700 }],
    [4, 'The volume of a ball in n dimensions: \u03c0^(n/2) over \u0393(n/2 + 1). One copy of n/2 feeds both.', ks("'n RET 2 / RET 1 + f g TAB P TAB ^ TAB /"),
        'Here\'s where that matters. The volume of a ball in n dimensions. Pi to the n over two, divided by gamma of n over two, plus one. One copy of n over two feeds both.', { hold: 600 }],
    [5, 'Graph it (g f, n from 0 to 20). It climbs, peaks at 5 dimensions, then shrinks toward 0.', ['g', 'f', 'C-u', ...typed('n, 0, 20'), 'RET'],
        'Graph it. The volume climbs, peaks at five dimensions, and then shrinks toward zero. In high dimensions, almost all of a cube is in its corners.', { compact: true, hold: 2500 }],
    [6, 'In 5 dimensions, 5.26. In 20, about 0.026.', ['C-g', 'RET', 's', 'l', 'C-u', ...typed('n = 5'), 'RET', 'TAB', 'RET', 's', 'l', 'C-u', ...typed('n = 20'), 'RET'],
        'Five dimensions, five point two six. Twenty dimensions, almost nothing.', { hold: 700 }],
    [7, 'Now beta, for statistics. ? again: beta. f B is the beta distribution.', ['?', ...typed('beta')],
        'Now the beta function, for statistics. Question mark again. Beta. F, B is the beta distribution.', { compact: true, hold: 1500 }],
    [8, 'A/B test: 120 sign-ups out of 1000. Is the true rate above 10%? 0.1, 121, 881, f B, then 1 swap \u2212, N: 98%.', ['ESC', '0', '.', '1', 'RET', '1', '2', '1', 'RET', '8', '8', '1', 'f', 'B', '1', 'TAB', '-', 'N'],
        'An A/B test. A hundred and twenty sign-ups, out of a thousand. How sure are we that the real rate beats ten percent? Zero point one, a hundred and twenty-one, eight eighty-one, F, B. Then one minus that. Ninety-eight percent.', { hold: 900 }],
    [0, 'Do it a few times and f g, f B become muscle memory. Until then, there\'s ?.', [],
        'Do this a few times, and F, G and F, B become muscle memory. Until then, there\'s always the question mark.'],
  ];
  // Each demo: its header, typeset expression, steps, and where its clips live (voice/<name>/<dir>NN.m4a).
  const DEMOS = {
    delta: { head: DELTA_HEAD, expr: DELTA_EXPR, steps: DELTA, dir: '' },
    stress: { head: STRESS_HEAD, expr: STRESS_EXPR, steps: STRESS, dir: 'stress/' },
    irr: { head: IRR_HEAD, expr: IRR_EXPR, steps: IRR, dir: 'irr/' },
    can: { head: CAN_HEAD, expr: CAN_EXPR, steps: CAN, dir: 'can/', symbolic: true },
    lagrange: { head: LAG_HEAD, expr: LAG_EXPR, steps: LAG, dir: 'lagrange/', symbolic: true },
    pme: { head: PME_HEAD, expr: PME_EXPR, steps: PME, dir: 'pme/', symbolic: true },
    latex: { head: TEX_HEAD, expr: TEX_EXPR, steps: TEX, dir: 'latex/', symbolic: true, clipbar: true },
    json: { head: JSN_HEAD, expr: JSN_EXPR, steps: JSN, dir: 'json/', clipbar: true },
    download: { head: DL_HEAD, expr: DL_EXPR, steps: DL, dir: 'download/' },
    birthday: { head: BD_HEAD, expr: BD_EXPR, steps: BD, dir: 'birthday/', symbolic: true },
    gamma: { head: GB_HEAD, expr: GB_EXPR, steps: GB, dir: 'gamma/', symbolic: true },
  };
  // Narrators; each run picks one at random. Clips: voice/<name>/01.m4a …
  // Your own narration. The five AI voices (xiaobei, xiaoni, xiaoxiao, xiaoyi, xiaoyi-heart) are still in voice/: add them back here to mix them in.
  const VOICES = ['michael'];
  const DEMO_LABEL = { '/': '\u00f7', '*': '\u00d7', '-': '\u2212', '&': '1/x', RET: 'ENTER', '^': 'y\u02e3', Q: '\u221ax', TAB: 'swap', "'": "' alg", DEL: 'drop', '!': 'n!' };
  let demoPanel = null, demoStop = false;
  let demoClip = null;   // the pretend clipboard (a string) while a demo with clipbar runs
  function showDemoClip(how) {
    const box = demoPanel && demoPanel.querySelector('.demo-clip');
    if (!box) return;
    box.querySelector('code').textContent = demoClip || '';
    box.querySelector('.dc-tag').textContent = how ? `clipboard \u00b7 ${how}` : 'clipboard';
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  }
  function demoShow(on, demo) {
    if (on && !demoPanel) {
      demoPanel = document.createElement('div');
      demoPanel.id = 'demo-panel';
    }
    // On a phone the panel would cover the whole display, so it goes above the calculator instead,
    // and the keypad gets shorter to make room. On wider screens it floats over the stack.
    if (on && demoPanel) {
      const phone = matchMedia('(max-width: 600px)').matches;
      const home = phone ? document.getElementById('app') : document.getElementById('stack-wrap');
      if (demoPanel.parentNode !== home) { if (phone) home.insertBefore(demoPanel, home.firstChild); else home.appendChild(demoPanel); }
      document.documentElement.classList.toggle('demo-phone', phone);
    }
    if (!on) document.documentElement.classList.remove('demo-phone');
    const exprOf = (d) => (typeof d.expr === 'function' ? d.expr() : d.expr);
    if (on && demo && typeof demo.expr === 'function' && !window.katex) {   // typeset panels: load KaTeX, then redraw
      loadKatex();
      const t0 = Date.now();
      const wait = () => {
        if (!demoPanel || !demoPanel.classList.contains('show') && Date.now() - t0 > 4000) return;
        if (!window.katex) { if (Date.now() - t0 < 8000) setTimeout(wait, 80); return; }
        const ex = demoPanel.querySelector('.demo-expr');
        if (ex) { ex.innerHTML = exprOf(demo); demoHighlight(lastStep); }
      };
      setTimeout(wait, 80);
    }
    if (on && demo) demoPanel.innerHTML = `<div class="demo-head">${demo.head}</div><div class="demo-expr">${exprOf(demo)}</div>` +
      (demo.clipbar ? '<div class="demo-clip"><span class="dc-tag">clipboard</span><code></code></div>' : '') + '<div class="demo-sub"></div>';
    if (demoPanel) requestAnimationFrame(() => demoPanel.classList.toggle('show', on));
  }
  let lastStep = 0;
  function demoHighlight(step) {
    lastStep = step;
    if (!demoPanel) return;
    demoPanel.querySelectorAll('.hx').forEach((el) => {
      const s = Number(el.dataset.s);
      el.classList.toggle('on', s === step);
      el.classList.toggle('done', step > 0 && s < step && !el.querySelector(`[data-s="${step}"]`));
    });
  }
  // The narrator: recorded clips (voice/01.m4a …), made on a Mac with make-voice.sh.
  // One <audio> element is reused, so the first tap unlocks playback for the whole demo (iOS).
  const narrator = new Audio();
  narrator.preload = 'auto';
  function playClip(n, voice, dir) {
    // Resolves { duration, ended } once the clip starts, or { duration: 0 } if there is no clip.
    return new Promise((resolve) => {
      let settled = false;
      const give = (v) => { if (!settled) { settled = true; resolve(v); } };
      let endIt;
      const ended = new Promise((r) => { endIt = r; });
      narrator.onended = () => endIt();
      narrator.onerror = () => { give({ duration: 0, ended: Promise.resolve() }); endIt(); };
      narrator.onloadedmetadata = () => give({ duration: narrator.duration || 0, ended });
      narrator.src = `voice/${voice}/${dir || ''}${String(n).padStart(2, '0')}.m4a`;
      const p = narrator.play();
      if (p && p.catch) p.catch(() => give({ duration: 0, ended: Promise.resolve() }));
      setTimeout(() => give({ duration: 0, ended: Promise.resolve() }), 2500);
    });
  }
  // ---------- natural key timing for the demos ----------
  // Human inter-key intervals are right-skewed: well modelled by a log-normal (keystroke-dynamics
  // studies fit log-normal or ex-Gaussian curves), with longer pauses at "chunk" boundaries, where
  // the typist decides what comes next, and quick bursts inside a chunk (the digits of 355, the
  // letters of "sqrt"). So each gap = (median for its kind of transition) · e^(σ·z), z ~ N(0, 1).
  // Then the gaps are scaled to fill the same window of the clip the keys always had (30% → 90%),
  // so the keys still land while the narrator describes them, whatever the dice say.
  const gauss = () => {   // Box–Muller, clipped to ±2.5σ so no pause is absurd
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.max(-2.5, Math.min(2.5, Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)));
  };
  const lognorm = (median, sigma) => median * Math.exp(sigma * gauss());
  const PREFIX = new Set(['a', 's', 'v', 'g', 'f', 'm', 'd', 'u', 'b', 'k', 't']);
  const isChar = (k) => k.length === 1 && /[A-Za-z0-9.,:()^_=\-+*/ ]/.test(k);
  function keySchedule(keys, D) {
    const start = D * 0.3, end = D * 0.9;
    if (keys.length === 1) return { at: [D * (0.55 + 0.1 * Math.random())], hold: [lognorm(90, 0.25)] };
    // what each transition is, and its median gap (relative units) and spread
    let inPrompt = false;   // after C-u or a prompt-opening command: typing text into the minibuffer
    const gaps = [];
    for (let i = 1; i < keys.length; i++) {
      const p = keys[i - 1], k = keys[i];
      if (p === 'C-u') inPrompt = true;
      if (k === 'RET' && inPrompt) { gaps.push(lognorm(1.5, 0.35)); inPrompt = false; continue; }   // check, then commit
      if (inPrompt) { gaps.push(k === 'SPC' || p === 'SPC' ? lognorm(1.15, 0.4) : lognorm(0.85, 0.35)); continue; }
      let m, s;
      if (k === p) { m = 0.7; s = 0.25; }                                   // the same key again: a quick double tap
      else if (p === 'RET') { m = 1.8; s = 0.45; }                          // a new chunk starts
      else if (p === "'") { m = 0.9; s = 0.3; }                             // ' then the variable
      else if (PREFIX.has(p) && /^[a-zA-Z]$/.test(k) && gaps.length && keys[i - 2] !== p && !isChar(keys[i - 2] || '')) { m = 0.8; s = 0.3; }   // second key of a prefix (a d)
      else if (/^[0-9.]$/.test(p) && /^[0-9.]$/.test(k)) { m = 0.75; s = 0.3; }   // inside a number
      else if (/^[+\-*/^&=]$/.test(k)) { m = 1.35; s = 0.4; }               // an operator: a small decision
      else if (k === 'TAB' || k === 'DEL' || k === 'C-g') { m = 1.5; s = 0.4; }
      else if (k === 'C-u') { m = 1.2; s = 0.3; }
      else { m = 1.25; s = 0.4; }                                          // anything else: a new thought
      gaps.push(lognorm(m, s));
    }
    // fit the gaps to the window: leave 0–6% of it unused at random, so the last key isn't always on the mark
    const W = (end - start) * (1 - 0.06 * Math.random());
    const MIN = 55;                                                        // faster than ~18 keys/s isn't human
    let sum = gaps.reduce((x, y) => x + y, 0), g = gaps.map((x) => (x / sum) * W);
    for (let pass = 0; pass < 4; pass++) {                                 // keep every gap above the floor,
      const short = g.filter((x) => x < MIN).length;                       // taking the time from the long ones
      if (!short) break;
      const need = g.reduce((acc, x) => acc + Math.max(0, MIN - x), 0);
      const longSum = g.reduce((acc, x) => acc + (x > MIN ? x : 0), 0);
      g = g.map((x) => (x < MIN ? MIN : x - (need * x) / longSum));
    }
    const at = [start];
    g.forEach((x) => at.push(at[at.length - 1] + x));
    // key-down to key-up (dwell): also log-normal, ~85 ms, but never past the next press
    const hold = at.map((t, i) => {
      const next = i + 1 < at.length ? at[i + 1] - t : 400;
      return Math.max(25, Math.min(lognorm(85, 0.25), next * 0.6));
    });
    return { at, hold };
  }

  async function runDemo(which) {
    const demo = DEMOS[which] || DEMOS.delta;
    demoStop = false;
    demoActive = true;
    // A pausable clock: time stands still while paused, so the keys stay in step with the voice.
    let paused = false, pauseStart = 0, pauseTotal = 0;
    const now = () => (paused ? pauseStart : performance.now()) - pauseTotal;
    const tick = (ms) => new Promise((r) => setTimeout(r, ms));
    const sleep = async (ms) => {
      const until = now() + ms;
      while (!demoStop && now() < until) await tick(Math.max(10, Math.min(60, until - now())));
    };
    const whilePaused = async () => { while (paused && !demoStop) await tick(60); };
    // Paused: a big ⏸ (tap to carry on) and a small ✕ (tap to stop), over the display.
    const veil = document.createElement('div');
    veil.id = 'demo-paused';
    veil.innerHTML = '<button type="button" class="dp-play" aria-label="Resume the demo" title="Resume (space)">' +
      '<span class="bar"></span><span class="bar"></span></button>' +
      '<button type="button" class="dp-stop" aria-label="Stop the demo" title="Stop (Esc)">\u2715</button>' +
      '<div class="dp-hint">Paused \u00b7 tap to resume</div>';
    veil.hidden = true;
    document.getElementById('stack-wrap').appendChild(veil);
    // and a small pause key in the top bar, for stepping away
    const pk = document.createElement('button');
    pk.id = 'demo-pause-btn'; pk.type = 'button'; pk.title = 'Pause the demo'; pk.setAttribute('aria-label', 'Pause the demo');
    pk.innerHTML = '<span class="bar"></span><span class="bar"></span>';
    pk.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    pk.addEventListener('click', (ev) => { ev.stopPropagation(); pk.blur(); if (paused) resume(); else pause(); });
    document.getElementById('stack-wrap').appendChild(pk);
    function pause() {
      if (paused || demoStop) return;
      paused = true; pauseStart = performance.now();
      try { narrator.pause(); } catch (_) { /* ignore */ }
      if (KS && KS.profile !== 'off') { try { KS.release(); } catch (_) { /* ignore */ } }
      veil.hidden = false;
    }
    function resume() {
      if (!paused) return;
      pauseTotal += performance.now() - pauseStart; paused = false;
      veil.hidden = true;
      if (narrator.src && !narrator.ended && narrator.currentTime > 0) { const p = narrator.play(); if (p && p.catch) p.catch(() => {}); }
    }
    function quit() {
      demoStop = true; paused = false; veil.hidden = true;
      try { narrator.pause(); } catch (_) { /* ignore */ }
    }
    veil.querySelector('.dp-play').addEventListener('click', (ev) => { ev.stopPropagation(); resume(); });
    veil.querySelector('.dp-stop').addEventListener('click', (ev) => { ev.stopPropagation(); quit(); });
    veil.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    // A tap, a key, or leaving the app pauses; while paused, space/enter resume and Esc stops.
    const onKey = (ev) => {
      if (!ev.isTrusted) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (!paused) { pause(); return; }
      if (ev.key === ' ' || ev.key === 'Enter') resume();
      else if (ev.key === 'Escape') quit();
    };
    const onTap = (ev) => { if (!ev.isTrusted) return; ev.preventDefault(); ev.stopImmediatePropagation(); if (!paused) pause(); };
    const onHide = () => { if (document.visibilityState === 'hidden') pause(); };
    const eat = (ev) => { if (ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); } };   // the demo owns the stack and keys
    window.addEventListener('keydown', onKey, true);
    padEl.addEventListener('click', eat, true);
    stackEl.addEventListener('click', eat, true);
    stackEl.addEventListener('pointerup', eat, true);
    padEl.addEventListener('pointerdown', onTap, true);
    stackEl.addEventListener('pointerdown', onTap, true);
    document.addEventListener('visibilitychange', onHide);
    if (kbdOn) { ui.showKeyboard(false); render(); }
    const prevSym = calc.mode.symbolic;
    calc.mode.symbolic = !!demo.symbolic;
    const prevLang = calc.mode.lang, prev2D = psInput.checked;
    if (demo.steps.some(([, , ks]) => ks.includes('2D-off')) && !psInput.checked) psInput.click();   // start typeset, so the flip shows
    if (demo.clipbar) demoClip = '';   // symbolic demos keep π and roots exact; numeric ones always give numbers
    demoShow(true, demo);
    const sub = () => demoPanel.querySelector('.demo-sub');
    const press = async (k, hold) => {
      const label = DEMO_LABEL[k] || k;
      const b = [...keypadEl.querySelectorAll('button[data-i]')].find((x) => x.textContent.trim() === label);
      if (b) lightUp(b, true);
      if (KS && KS.profile !== 'off') KS.press();
      if (helpOpen && helpEl && k !== '?') {   // the demo types into the ? panel's search box
        const input = helpEl.querySelector('input');
        if (k === 'ESC') closeHelp();
        else {
          input.value = k === 'DEL' ? input.value.slice(0, -1) : input.value + (k === 'SPC' ? ' ' : k);
          input.dispatchEvent(new Event('input'));
        }
      } else if (k === '?') openHelp();
      else if (k === '2D-off' || k === '2D-on') {   // the demo flips the 2D switch (and you see it move)
        if (psInput.checked !== (k === '2D-on')) psInput.click();
        ps.classList.remove('flip'); void ps.offsetWidth; ps.classList.add('flip');
      }
      else disp.feed(k);
      await sleep(hold);
      if (KS && KS.profile !== 'off') KS.release();
      unlight();
    };
    let n = 0;
    const voice = VOICES[Math.floor(Math.random() * VOICES.length)];
    for (const [step, line, keys, , opt = {}] of demo.steps) {
      n++;
      if (demoStop) break;
      demoHighlight(step);
      demoPanel.classList.toggle('compact', !!opt.compact);
      sub().textContent = line;
      if (opt.clip != null) { demoClip = opt.clip; showDemoClip(''); }
      await whilePaused();
      if (demoStop) break;
      const clip = await playClip(n, voice, demo.dir);   // the first play happens inside the tap
      const t0 = now();
      const D = clip.duration > 0 ? clip.duration * 1000 : 700 + line.length * 32;
      // Keys fall between 30% and 90% of the clip, so they land while the narrator describes them,
      // with human rhythm inside that window (keySchedule).
      const plan = keys.length ? keySchedule(keys, D) : null;
      for (let i = 0; i < keys.length; i++) {
        if (demoStop) break;
        const dt = plan.at[i] - (now() - t0);
        if (dt > 0) await sleep(dt);
        await whilePaused();
        if (demoStop) break;
        await press(keys[i], plan.hold[i]);
      }
      if (clip.duration > 0) await Promise.race([clip.ended, (async () => { while (!demoStop) await tick(100); })()]);
      else { const left = D - (now() - t0); if (left > 0) await sleep(left); }
      await sleep(220 + (opt.hold || 0));
      await whilePaused();
    }
    try { narrator.pause(); } catch (_) { /* ignore */ }
    calc.mode.symbolic = prevSym; calc.mode.lang = prevLang; demoClip = null;
    if (psInput.checked !== prev2D) psInput.click();   // your 2D setting, as it was
    render();
    window.removeEventListener('keydown', onKey, true);
    padEl.removeEventListener('pointerdown', onTap, true);
    stackEl.removeEventListener('pointerdown', onTap, true);
    padEl.removeEventListener('click', eat, true);
    stackEl.removeEventListener('click', eat, true);
    stackEl.removeEventListener('pointerup', eat, true);
    document.removeEventListener('visibilitychange', onHide);
    if (helpOpen) closeHelp();
    veil.remove();
    pk.remove();
    demoActive = false;
    if (!demoStop) await tick(1500);
    demoShow(false);
    if (demoPanel) demoPanel.classList.remove('compact');
    if (!demoStop) {
      try { const done = new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); done.add(which); localStorage.setItem(DONE_KEY, JSON.stringify([...done])); } catch (_) { /* ignore */ }
      setTimeout(() => showWelcome(true), 400);
    }
  }
  const DONE_KEY = 'calc-demos-done';
  const demosDone = () => { try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); } catch (_) { return new Set(); } };

  // ---------- the ? panel ----------
  let helpEl = null;
  const NAMED = /^(RET|DEL|TAB|SPC|C-.+|M-.+)$/;
  const UIKEY = new Set(['CLR', 'TRAIL', '2D', '\u24d8']);
  const KEYNAME = { RET: 'RET \u23ce', DEL: 'DEL \u232b', TAB: 'TAB \u21c6', SPC: 'SPC' };
  function chip(tok) {
    if (tok.startsWith('\u00b7')) return `<span class="hp-say">${esc(tok.slice(1))}</span>`;
    if (tok.startsWith('"')) return `<kbd class="hp-type">${esc(tok.slice(1))}</kbd>`;
    if (UIKEY.has(tok)) return `<kbd class="hp-ui">${esc(tok)}</kbd>`;
    if (NAMED.test(tok)) return `<kbd class="hp-mod">${esc(KEYNAME[tok] || tok)}</kbd>`;
    return `<kbd class="hp-key">${esc(tok)}</kbd>`;
  }
  const stepHTML = (toks) => `<div class="hp-step">${toks.map(chip).join(' ')}</div>`;
  function helpResults(q) {
    const H = window.CalcHelp;
    if (!H) return '<div class="hp-empty">Help didn\u2019t load.</div>';
    const { howto, keys } = H.search(q, KEYMAP);
    let html = '';
    if (!q.trim()) html += '<div class="hp-hint">Type what you want to do: <i>clear</i>, <i>paste</i>, <i>derivative</i>, <i>solve</i>, <i>plot</i>\u2026</div>';
    html += howto.map((h) => `<div class="hp-card"><div class="hp-title">${esc(h.t)}</div>${h.steps.map(stepHTML).join('')}` +
      (h.note ? `<div class="hp-note">${esc(h.note)}</div>` : '') + '</div>').join('');
    if (keys.length) html += '<div class="hp-sub">Keys</div>' + keys.map((b) =>
      `<div class="hp-row">${b.keys.map(chip).join(' ')}<span class="hp-lab">${esc(b.t)}</span><span class="hp-name">${esc(b.sub)}</span></div>`).join('');
    if (!howto.length && !keys.length) html += `<div class="hp-empty">Nothing for \u201c${esc(q)}\u201d. Try another word, or M-x to browse every command.</div>`;
    return html;
  }
  function openHelp() {
    if (helpOpen) return;
    if (disp.mini) disp.feed('C-g');
    helpEl = document.createElement('div');
    helpEl.id = 'help-panel';
    helpEl.innerHTML = '<div class="hp-bar"><input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="How do I\u2026  (clear, paste, derivative)">' +
      '<button type="button" class="hp-x" aria-label="Close">\u2715</button></div><div class="hp-res"></div>';
    document.getElementById('stack-wrap').appendChild(helpEl);
    const input = helpEl.querySelector('input'), res = helpEl.querySelector('.hp-res');
    const update = () => { res.innerHTML = helpResults(input.value); res.scrollTop = 0; };
    input.addEventListener('input', update);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); closeHelp(); } });
    helpEl.querySelector('.hp-x').addEventListener('click', closeHelp);
    ['pointerdown', 'click'].forEach((t) => helpEl.addEventListener(t, (ev) => ev.stopPropagation()));
    helpOpen = true; helpBtn.classList.add('on'); document.documentElement.classList.add('help-open');
    if (KS) KS.cue('open');
    update();
    if (!demoActive) setTimeout(() => input.focus(), 30);   // (no phone keyboard popping up during a demo)
  }
  function closeHelp() {
    if (!helpOpen) return;
    helpOpen = false; helpBtn.classList.remove('on'); document.documentElement.classList.remove('help-open');
    if (KS) KS.cue('close');
    if (helpEl) helpEl.remove();
    helpEl = null;
  }
  window.addEventListener('keydown', (ev) => { if (helpOpen && ev.key === 'Escape') closeHelp(); });

  // The card's colours: seasonal "summer" palettes (cool, soft, never loud). It follows the palette dot;
  // with Graphite or the flat skin it rotates through Soft, True and Light Summer each time it opens.
  let welTurn = Math.floor(Math.random() * 3);
  function welTheme() {
    const pal = document.documentElement.classList.contains('skeuo') ? document.documentElement.dataset.palette : '';
    if (pal === 'true-summer') return 'true-summer';
    if (pal === 'light-summer') return 'light-summer';
    if (pal === 'true-winter') return 'true-winter';
    return ['soft-summer', 'true-summer', 'light-summer'][welTurn++ % 3];
  }
  const DEMO_LIST = [['delta', 'Call delta', 'Black\u2013Scholes', 'var(--d1)'], ['stress', 'Shaft stress', 'von Mises', 'var(--d2)'], ['irr', 'IRR & bonds', 'solver, 2-D & 3-D graphs', 'var(--d3)'], ['can', 'Soda can', 'symbolic: d/dr, solve, s l', 'var(--d4)'], ['lagrange', 'Lagrange', '∇ℒ = 0, a system, s l', 'var(--d5)'], ['pme', 'Spreading front', 'nonlinear PDE, weak solution, 3-D', 'var(--d6)'], ['latex', 'LaTeX in & out', 'paste, d/dr, copy back', 'var(--d1)'], ['json', 'JSON in & out', 'stats, sort, a Markov chain', 'var(--d2)'], ['download', 'Download time', 'units: bits vs bytes', 'var(--d3)'], ['birthday', 'Birthday paradox', 'and hash collisions', 'var(--d4)'], ['gamma', 'Gamma & beta', 'n-balls, an A/B test, the ? key', 'var(--d5)']];

  function showWelcome(again) {
    if (document.getElementById('welcome')) return;
    const w = document.createElement('div');
    w.id = 'welcome';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-label', again ? 'Another demo' : 'About this calculator');
    w.style.cssText = 'position:fixed;inset:0;z-index:9997;display:flex;align-items:center;justify-content:center;padding:16px;background:#0009';
    const done = demosDone();
    const LIST = DEMO_LIST;
    const next = (LIST.find(([id]) => !done.has(id)) || [])[0];
    const btn = ([id, name, sub, color]) => {
      const seen = done.has(id), hi = again && id === next;
      return `<button data-act="demo" data-demo="${id}" class="wel-demo${hi ? ' next' : ''}" style="--c:${color}">` +
        `<b>${seen ? '\u2713 ' : ''}${name}</b><small>${sub}</small></button>`;
    };
    const intro = again
      ? `<div class="wel-title"><b>${next ? 'Another one?' : 'You\u2019ve seen them all'}</b></div>` +
        `<p style="margin:0 0 6px">${next ? 'Pick a demo. The highlighted one is new to you.' : 'Watch any of them again, or start calculating.'}</p>`
      : '<div class="wel-title"><b>*Calc*</b> \u2014 an RPN calculator</div>' +
        '<p style="margin:0 0 8px">This is a stack-based (RPN) calculator. It doesn\u2019t work like a modern calculator: ' +
        'it\u2019s modeled on <b>Emacs Calc</b>, which in turn is based on the HP-48 calculators (like the <span style="white-space:nowrap">HP-48GX</span>).</p>' +
        '<p style="margin:0 0 8px">You put numbers on the stack first, then apply operations to them. ' +
        'For <span style="white-space:nowrap">3 + 4</span>, type <b class="wel-key">3 ENTER 4 +</b> and the stack shows 7.</p>' +
        '<p style="margin:0 0 10px">Its power is in manipulating data on the stack. It\u2019s meant for hackers. No parentheses needed, ever, even for the delta of a call option:</p>' +
        '<div class="wel-expr">' + DELTA_EXPR + '</div>';
    w.innerHTML =
      `<div class="wel-box" data-theme="${welTheme()}"><div class="wel-scroll">` +
      intro +
      '<div class="wel-demos">' + LIST.map(btn).join('') + '</div>' +
      `<button data-act="close" class="wel-close">${again ? 'Done' : 'Got it'}</button>` +
      '</div><div class="wel-rail" aria-hidden="true"><div class="wel-thumb"></div></div></div>';
    // A scroll rail of our own: phones hide native scrollbars, and this one can be dragged.
    const sc = w.querySelector('.wel-scroll'), rail = w.querySelector('.wel-rail'), thumb = w.querySelector('.wel-thumb');
    const syncRail = () => {
      const h = sc.clientHeight, H = sc.scrollHeight;
      rail.hidden = H <= h + 2;
      if (rail.hidden) return;
      const rh = rail.clientHeight, th = Math.max(28, (rh * h) / H);
      thumb.style.height = th + 'px';
      thumb.style.transform = `translateY(${((rh - th) * sc.scrollTop) / (H - h)}px)`;
    };
    sc.addEventListener('scroll', syncRail, { passive: true });
    window.addEventListener('resize', syncRail);
    let drag = null;
    rail.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); stopTour();
      rail.setPointerCapture(ev.pointerId);
      const r = rail.getBoundingClientRect(), th = thumb.offsetHeight;
      const ty = new DOMMatrix(getComputedStyle(thumb).transform).m42;
      const onThumb = ev.clientY - r.top >= ty && ev.clientY - r.top <= ty + th;
      drag = { y0: ev.clientY, t0: onThumb ? ty : ev.clientY - r.top - th / 2 };
      if (!onThumb) sc.scrollTop = (drag.t0 / (r.height - th)) * (sc.scrollHeight - sc.clientHeight);
    });
    rail.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const r = rail.getBoundingClientRect(), th = thumb.offsetHeight;
      const t = Math.min(r.height - th, Math.max(0, drag.t0 + ev.clientY - drag.y0));
      sc.scrollTop = (t / (r.height - th)) * (sc.scrollHeight - sc.clientHeight);
    });
    const endDrag = () => { drag = null; };
    rail.addEventListener('pointerup', endDrag);
    rail.addEventListener('pointercancel', endDrag);
    // Left alone, the card shows itself off: a slow scroll down to the demos, a pause, and back up.
    // Any touch, click, wheel or key stops it for good.
    let tourOn = true, tourRaf = 0, tourTimer = 0;
    function stopTour() { tourOn = false; cancelAnimationFrame(tourRaf); clearTimeout(tourTimer); }
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    const glide = (to, ms, then) => {
      const from = sc.scrollTop, t0 = performance.now();
      const step = (now) => {
        if (!tourOn) return;
        const t = Math.min(1, (now - t0) / ms);
        sc.scrollTop = from + (to - from) * ease(t);
        if (t < 1) tourRaf = requestAnimationFrame(step); else then();
      };
      tourRaf = requestAnimationFrame(step);
    };
    const tour = () => {
      const max = sc.scrollHeight - sc.clientHeight;
      if (!tourOn || max < 8) return;
      glide(max, 900 + max * 9, () => { tourTimer = setTimeout(() => glide(0, 700 + max * 6, () => { tourTimer = setTimeout(tour, 7000); }), 1800); });
    };
    tourTimer = setTimeout(tour, 2500);
    ['pointerdown', 'wheel', 'touchstart'].forEach((t) => w.addEventListener(t, stopTour, { passive: true }));
    const close = () => {
      stopTour();
      window.removeEventListener('resize', syncRail);
      w.remove();
      window.removeEventListener('keydown', onKey, true);
      try { localStorage.setItem(WELCOME_KEY, '1'); } catch (_) { /* ignore */ }
    };
    // While the card is open, Enter / Esc / Space just close it.
    const onKey = (ev) => {
      if (ev.key === 'Enter' || ev.key === 'Escape' || ev.key === ' ') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); }
    };
    w.querySelector('[data-act="close"]').addEventListener('click', close);
    w.querySelectorAll('[data-act="demo"]').forEach((b) => b.addEventListener('click', () => { close(); runDemo(b.dataset.demo); }));
    w.addEventListener('click', (ev) => { if (ev.target === w) close(); });
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(w);
    requestAnimationFrame(syncRail);
  }
  let seenWelcome = false;
  try { seenWelcome = !!localStorage.getItem(WELCOME_KEY); } catch (_) { /* ignore */ }
  // Also open it whenever a new version arrives (after an update, the first launch shows what's there).
  const VER_KEY = 'calc-seen-version';
  let seenVersion = null;
  try { seenVersion = localStorage.getItem(VER_KEY); localStorage.setItem(VER_KEY, window.CALC_VERSION || ''); } catch (_) { /* ignore */ }
  // A link straight to one demo: …/assets/calc/?demo=json (or #demo=json). Browsers only allow sound
  // after a tap, so it opens on a small card with one Play button instead of the full welcome card.
  const linkedDemo = (() => {
    try {
      const q = new URLSearchParams(location.search).get('demo') || (/demo=([\w-]+)/.exec(location.hash) || [])[1];
      return q && DEMOS[q] ? q : null;
    } catch (_) { return null; }
  })();
  function showDemoStart(id) {
    const [, name, sub, color] = DEMO_LIST.find(([d]) => d === id) || [id, id, '', 'var(--d1)'];
    const w = document.createElement('div');
    w.id = 'welcome';
    w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', `Demo: ${name}`);
    w.style.cssText = 'position:fixed;inset:0;z-index:9997;display:flex;align-items:center;justify-content:center;padding:16px;background:#0009';
    w.innerHTML = `<div class="wel-box" data-theme="${welTheme()}"><div class="wel-scroll">` +
      '<div class="wel-title"><b>*Calc*</b> \u2014 a teaching RPN calculator</div>' +
      `<p style="margin:0 0 10px">A narrated walkthrough: every key is pressed for you, in time with the voice. Sound on.</p>` +
      `<button data-act="play" class="wel-demo next" style="--c:${color};width:100%"><b>\u25b6 ${esc(name)}</b><small>${esc(sub)}</small></button>` +
      '<button data-act="all" class="wel-close">See all the demos</button>' +
      '<button data-act="close" class="wel-close">Just the calculator</button></div></div>';
    const close = () => { w.remove(); window.removeEventListener('keydown', onKey, true); try { localStorage.setItem(WELCOME_KEY, '1'); } catch (_) { /* ignore */ } };
    const onKey = (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); runDemo(id); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); }
    };
    w.querySelector('[data-act="play"]').addEventListener('click', () => { close(); runDemo(id); });
    w.querySelector('[data-act="all"]').addEventListener('click', () => { close(); showWelcome(); });
    w.querySelector('[data-act="close"]').addEventListener('click', close);
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(w);
  }
  if (linkedDemo) showDemoStart(linkedDemo);
  else if (!seenWelcome || (window.CALC_VERSION && seenVersion !== window.CALC_VERSION)) showWelcome();

  // ---------- key-grabbing extensions (Vimium etc.) ----------
  // Vimium uses digits and letters for its own commands, so the calculator never
  // sees them. Pages can't turn Vimium off, so detect it and tell the user how.
  const NOTE_KEY = 'calc-extension-note-dismissed';
  let noteShown = false;
  function vimiumOnPage() {
    try {
      if (document.querySelector('[class*="vimium" i], [id*="vimium" i], vimium-hud, vimium-hint')) return true;
      for (const el of document.documentElement.children) {
        const sr = el.shadowRoot;
        if (sr && /vimium/i.test(sr.innerHTML)) return true;
      }
    } catch (_) { /* ignore */ }
    return false;
  }
  function showExtensionNote(why) {
    if (noteShown) return;
    try { if (localStorage.getItem(NOTE_KEY)) return; } catch (_) { /* ignore */ }
    noteShown = true;
    const n = document.createElement('div');
    n.id = 'ext-note';
    n.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:9998;padding:10px 36px 10px 12px;border-radius:8px;background:#3a2f1e;color:#f5d38a;font:13px/1.4 ui-monospace,monospace;box-shadow:0 4px 16px #0008';
    n.innerHTML = '<b>NB:</b> ' + (why === 'vimium' ? 'Vimium is' : 'A browser extension (e.g. Vimium) is') +
      ' catching this page\u2019s keys, so typing won\u2019t reach the calculator. ' +
      'Turn it off for this page: click the Vimium icon, leave <i>Keys</i> empty, Save, reload. ' +
      '(Or press <b>i</b> for Vimium insert mode.) The on-screen keys work either way.' +
      '<button aria-label="Dismiss" style="position:absolute;top:6px;right:8px;background:none;border:0;color:inherit;font-size:18px;cursor:pointer">\u00d7</button>';
    n.querySelector('button').addEventListener('click', () => {
      n.remove();
      try { localStorage.setItem(NOTE_KEY, '1'); } catch (_) { /* ignore */ }
    });
    document.body.appendChild(n);
  }
  // 1) Vimium's own elements on the page.
  const checkVimium = () => { if (vimiumOnPage()) showExtensionNote('vimium'); };
  setTimeout(checkVimium, 800);
  setTimeout(checkVimium, 3000);
  // 2) A key came up that never went down for us: something swallowed the keydown.
  const downCodes = new Set();
  window.addEventListener('keydown', (ev) => downCodes.add(ev.code), true);
  window.addEventListener('keyup', (ev) => {
    const swallowed = /^(Digit|Key|Numpad)/.test(ev.code) && !ev.metaKey && !ev.ctrlKey && !downCodes.has(ev.code);
    downCodes.delete(ev.code);
    if (swallowed) showExtensionNote(vimiumOnPage() ? 'vimium' : 'other');
  }, true);

  // ---------- offline support ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // When a new version takes over, reload once so the page runs the new files.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !updating) { reloaded = true; location.reload(); }
    });
    const regP = navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => null);

    // Is this copy out of date? Browsers only look for a new version when the page is opened,
    // and a phone can keep an installed app open (or frozen in the background) for days.
    // So ask the server for its version.js on start, on coming back to the app, and every half hour.
    // If it differs from the version running here, fetch the new one and reload into it.
    // The stack is saved, so a reload loses nothing; it waits until no demo or prompt is open.
    const RUNNING = window.CALC_VERSION || '';
    let updating = false;
    const busy = () => !!document.getElementById('demo-panel') || !!disp.mini || !!document.getElementById('welcome');
    function reloadWhenIdle() {
      if (reloaded) return;
      if (busy()) { setTimeout(reloadWhenIdle, 1500); return; }
      reloaded = true; location.reload();
    }
    async function checkVersion() {
      if (updating || !RUNNING || !navigator.onLine) return;
      let latest = '';
      try {
        const r = await fetch(`version.js?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        latest = (/CALC_VERSION\s*=\s*'([^']+)'/.exec(await r.text()) || [])[1] || '';
      } catch (_) { return; }   // offline: keep running the cached copy
      if (!latest || latest === RUNNING) return;
      updating = true;
      ui.say(`Updating to the new version (${latest.replace('calc-', '')})…`);
      const reg = await regP;
      try { if (reg) await reg.update(); } catch (_) { /* ignore */ }
      // The new worker takes over (controllerchange → reload). If it doesn't within 8 s, reload anyway:
      // the worker is network-first, so a reload fetches the new files.
      setTimeout(reloadWhenIdle, 8000);
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) reloadWhenIdle(); });
    setTimeout(checkVersion, 2500);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
    window.addEventListener('online', checkVersion);
    setInterval(checkVersion, 30 * 60 * 1000);
  }

  window.__calc = { calc, disp, KEYMAP };   // handy for debugging in the console
  render();
})();
