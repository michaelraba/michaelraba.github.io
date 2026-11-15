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
  let message = '', messageIsError = false, messageTimer = null;

  const ui = {
    say(msg, isError) {
      message = msg; messageIsError = !!isError;
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => { message = ''; render(); }, isError ? 5000 : 4000);
    },
    copy(text) { return navigator.clipboard ? navigator.clipboard.writeText(text).catch(() => {}) : Promise.resolve(); },
    paste() { return navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject(new Error('no clipboard')); },
    showKeyboard(on) {
      if (on && !kbdOn) kbdAuto = !!disp.mini;
      if (!on) kbdAuto = false;
      kbdOn = on;
    },
    toggleTrail() { trailOn = !trailOn; },
    plot(spec) { plotter.show(spec); },
    plotOpen() { return plotter.open; },
    closePlot() { plotter.hide(); },
    sharePlot() { plotter.share(); },
    changed() { render(); saveState(); },
  };
  const disp = new Dispatcher(calc, ui);
  const plotter = new window.CalcPlotter($('stack-wrap'), { onClose: () => { plotter.hide(); render(); }, say: (m) => { ui.say(m); render(); } });

  // ---------- calculator keypad ----------
  // keys: Emacs keys to feed; text: what to insert while a prompt is open; layer: switch keypad layer;
  // cmd: run a named command; flag: highlight when that flag is on.
  const k = (l, keys, extra = {}) => ({ l, keys: keys.split(' '), ...extra });
  const BACK = { l: '◂ back', layer: 'main', c: 'prefix' };
  const IKEY = k('I', 'I', { c: 'flag', flag: 'I', text: null });
  const HKEY = k('H', 'H', { c: 'flag', flag: 'H', text: null });
  const LAYERS = {
    main: [
      [IKEY, HKEY, k("' alg", "'", { c: 'fn' }), { l: 'a…', layer: 'a', c: 'prefix' }, k('undo', 'U', { c: 'fn', text: null })],
      [{ l: 'f…', layer: 'f', c: 'prefix' }, { l: 't…', layer: 't', c: 'prefix' }, { l: 's…', layer: 's', c: 'prefix' },
       { l: 'm…', layer: 'm', c: 'prefix' }, k('⌫', 'DEL', { c: 'fn' })],
      [k('7', '7', { c: 'num' }), k('8', '8', { c: 'num' }), k('9', '9', { c: 'num' }), k('÷', '/', { c: 'op' }),
       k({ n: 'yˣ', I: 'ⁿ√y' }, '^', { c: 'op' })],
      [k('4', '4', { c: 'num' }), k('5', '5', { c: 'num' }), k('6', '6', { c: 'num' }), k('×', '*', { c: 'op' }),
       k({ n: '√x', I: 'x²' }, 'Q', { c: 'op', text: 'sqrt(' })],
      [k('1', '1', { c: 'num' }), k('2', '2', { c: 'num' }), k('3', '3', { c: 'num' }), k('−', '-', { c: 'op' }),
       k('1/x', '&', { c: 'op', text: '1/' })],
      [k('0', '0', { c: 'num' }), k('.', '.', { c: 'num' }), k('EEX', 'e', { c: 'fn' }), k('+', '+', { c: 'op' }),
       k('±', 'n', { c: 'op', text: '-' })],
      [k('swap', 'TAB', { c: 'fn' }), k('drop', 'DEL', { c: 'fn' }), k('ENTER', 'RET', { c: 'enter', span: 2 }), { l: '⌨', kbd: true, c: 'prefix' }],
    ],
    a: [
      [k('= eval', '=', { c: 'op', text: '=' }), k('simp', 'a s', { c: 'op' }), k('d/dx', 'a d', { c: 'op' }),
       k('∫ dx', 'a i', { c: 'op' }), BACK],
      [k('solve', 'a S', { c: 'op' }), k('expand', 'a x', { c: 'op' }), k('collect', 'a c', { c: 'op' }),
       k('root', 'a R', { c: 'op' }), k('∫ num', 'a I', { c: 'op' })],
      [k('x', "' x RET", { c: 'var', text: 'x' }), k('y', "' y RET", { c: 'var', text: 'y' }), k('z', "' z RET", { c: 'var', text: 'z' }),
       k('subst', 'a b', { c: 'op' }), k('poly roots', 'a P', { c: 'op' })],
      [k('plot', 'g f', { c: 'op' }), k('+curve', 'g a', { c: 'op' }), k('plot all', 'g p', { c: 'op' }),
       k('x range', 'g r', { c: 'fn' }), k('clear plot', 'g c', { c: 'danger' })],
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
      [k('erf', 'f e', { c: 'op', text: 'erf(' }), k('gcd', 'k g', { c: 'op', text: 'gcd(' }), k('lcm', 'k l', { c: 'op', text: 'lcm(' }),
       k('prime?', 'k p', { c: 'fn' }), k('factors', 'k f', { c: 'fn' })],
    ],
    s: [
      [k('dup', 'RET', { c: 'fn' }), k('over', 'C-j', { c: 'fn' }), k('swap', 'TAB', { c: 'fn' }), k('drop', 'DEL', { c: 'fn' }), BACK],
      [k('roll↓', 'C-u 3 TAB', { c: 'fn' }), k('roll↑', 'M-TAB', { c: 'fn' }), k('clear', 'C-u 0 DEL', { c: 'danger' }),
       k('copy', 'M-w', { c: 'fn' }), k('paste', 'C-y', { c: 'fn' })],
      [k('sto', 's s', { c: 'op' }), k('sto+pop', 's t', { c: 'op' }), k('rcl', 's r', { c: 'op' }),
       k('vars', 's v', { c: 'fn' }), k('redo', 'D', { c: 'fn' })],
      [k('last args', 'M-RET', { c: 'fn' }), k('keep K', 'K', { c: 'flag', flag: 'K' }), k('edit `', '`', { c: 'fn' }),
       k('trail', 't d', { c: 'fn' }), k('M-x', 'x', { c: 'fn' })],
    ],
    m: [
      [k('Deg', 'm d', { c: 'fn' }), k('Rad', 'm r', { c: 'fn' }), k('Symb', 'm s', { c: 'fn' }), k('N num', 'N', { c: 'op' }), BACK],
      [k('Norm', 'd n', { c: 'fn' }), k('Fix', 'd f', { c: 'fn' }), k('Sci', 'd s', { c: 'fn' }), k('Eng', 'd e', { c: 'fn' }),
       k('1,000', 'd g', { c: 'fn' })],
      [k('Normal', 'd N', { c: 'fn' }), k('Big', 'd B', { c: 'fn' }), k('LaTeX', 'd L', { c: 'fn' }),
       k('precision', 'p', { c: 'fn' }), { l: 'reset', cmd: 'calc-reset', c: 'danger' }],
    ],
  };
  const LAYER_NAMES = { main: '', a: 'a- algebra', t: 'trig', f: 'f- functions', s: 's- stack & store', m: 'm- modes & display' };

  function keypadLabel(def) {
    if (typeof def.l === 'string') return def.l;
    const { I, H } = calc.flags;
    return (I && H && def.l.IH) || (I && !H && def.l.I) || (H && !I && def.l.H) || def.l.n;
  }

  function pressKeypad(def) {
    if (def.kbd) { ui.showKeyboard(true); render(); return; }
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
      const cls = `key ${def.c || 'num'}${on ? ' on' : ''}`;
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
  const keyboard = new window.CalcKeyboard(kbdEl, {
    onKey: (key) => disp.feed(key),
    caption: (key) => disp.lookup(key),
    onCalc: () => { ui.showKeyboard(false); render(); },
    haptic,
  });

  // ---------- rendering ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function renderStack() {
    const s = calc.stack;
    const big = calc.mode.lang === 'big';
    const html = [];
    if (!s.length) html.push('<div class="row empty">    .</div>');
    s.forEach((v, i) => {
      const level = s.length - i;
      const val = big ? calc.html(v) : esc(calc.format(v));
      html.push(`<div class="row${big ? ' big' : ''}" data-level="${level}"><span class="lvl">${level}:</span><span class="val">${val}</span></div>`);
    });
    stackEl.innerHTML = html.join('');
    stackEl.scrollTop = stackEl.scrollHeight;
  }

  function renderTrail() {
    trailEl.hidden = !trailOn;
    if (!trailOn) return;
    const rows = disp.trail.slice(-200).map((e) =>
      `<div class="trow"><span class="ttag">${esc(e.tag)}</span><span class="tval">${esc(calc.format(e.value))}</span></div>`);
    trailEl.innerHTML = `<div class="thead">*Calc Trail* <span>(t d or tap to close)</span></div>${rows.join('') || '<div class="trow empty">empty</div>'}`;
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
    flagsEl.textContent = [calc.flags.I && 'Inv', calc.flags.H && 'Hyp', disp.keep && 'Keep'].filter(Boolean).join(' ');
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
  trailEl.addEventListener('click', () => { trailOn = false; render(); });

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
  document.addEventListener('keydown', (ev) => {
    const key = emacsKey(ev);
    if (!key) return;
    ev.preventDefault();
    disp.feed(key);
  });

  // ---------- offline support ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.__calc = { calc, disp, KEYMAP };   // handy for debugging in the console
  render();
})();
