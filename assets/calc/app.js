/* app.js — UI for the Calc PWA: stack display, keypad layers, gestures, keyboard, persistence. */
(function () {
  'use strict';
  const { Calc, CalcError } = window.CalcEngine;
  const STORAGE_KEY = 'pocket-calc-state-v1';

  const calc = new Calc(loadState());
  let layer = 'main';
  let messageTimer = null;

  // ---------- keypad layouts ----------
  // l: label (string, or {n, I, H, IH} to follow the Inverse/Hyperbolic flags)
  // a: action, c: css class, span: grid columns
  const LAYERS = {
    main: [
      [{ l: 'I', a: 'flag:I', c: 'flag' }, { l: 'H', a: 'flag:H', c: 'flag' }, { l: "' alg", a: 'alg', c: 'fn' },
       { l: 'a…', a: 'layer:a', c: 'prefix' }, { l: 'undo', a: 'undo', c: 'fn' }],
      [{ l: 'f…', a: 'layer:f', c: 'prefix' }, { l: 't…', a: 'layer:t', c: 'prefix' },
       { l: 's…', a: 'layer:s', c: 'prefix' }, { l: 'm…', a: 'layer:m', c: 'prefix' }, { l: '⌫', a: 'bksp', c: 'fn' }],
      [{ l: '7', a: 'd:7' }, { l: '8', a: 'd:8' }, { l: '9', a: 'd:9' }, { l: '÷', a: 'op:div', c: 'op' },
       { l: { n: 'yˣ', I: 'ⁿ√y' }, a: 'op:pow', c: 'op' }],
      [{ l: '4', a: 'd:4' }, { l: '5', a: 'd:5' }, { l: '6', a: 'd:6' }, { l: '×', a: 'op:mul', c: 'op' },
       { l: { n: '√x', I: 'x²' }, a: 'op:sqrt', c: 'op' }],
      [{ l: '1', a: 'd:1' }, { l: '2', a: 'd:2' }, { l: '3', a: 'd:3' }, { l: '−', a: 'op:sub', c: 'op' },
       { l: '1/x', a: 'op:inv', c: 'op' }],
      [{ l: '0', a: 'd:0' }, { l: '.', a: '.' }, { l: 'EEX', a: 'eex', c: 'fn' }, { l: '+', a: 'op:add', c: 'op' },
       { l: '±', a: 'neg', c: 'op' }],
      [{ l: 'swap', a: 'swap', c: 'fn' }, { l: 'drop', a: 'drop', c: 'fn' },
       { l: 'ENTER', a: 'enter', c: 'enter', span: 3 }],
    ],
    t: [
      [{ l: 'I', a: 'flag:I', c: 'flag' }, { l: 'H', a: 'flag:H', c: 'flag' }, { l: 'π', a: 'const:pi', c: 'fn' },
       { l: 'Deg/Rad', a: 'angle', c: 'fn' }, { l: '◂ back', a: 'back', c: 'prefix' }],
      [{ l: { n: 'sin', I: 'asin', H: 'sinh', IH: 'asinh' }, a: 'op:sin', c: 'op' },
       { l: { n: 'cos', I: 'acos', H: 'cosh', IH: 'acosh' }, a: 'op:cos', c: 'op' },
       { l: { n: 'tan', I: 'atan', H: 'tanh', IH: 'atanh' }, a: 'op:tan', c: 'op' },
       { l: 'atan2', a: 'op:atan2', c: 'op' }, { l: 'hypot', a: 'op:hypot', c: 'op' }],
      [{ l: 'r→deg', a: 'op:deg', c: 'op' }, { l: 'd→rad', a: 'op:rad', c: 'op' }],
    ],
    f: [
      [{ l: 'I', a: 'flag:I', c: 'flag' }, { l: 'H', a: 'flag:H', c: 'flag' },
       { l: { n: 'ln', I: 'eˣ', H: 'log₁₀', IH: '10ˣ' }, a: 'op:ln', c: 'op' },
       { l: { n: 'eˣ', I: 'ln', H: '10ˣ', IH: 'log₁₀' }, a: 'op:exp', c: 'op' }, { l: '◂ back', a: 'back', c: 'prefix' }],
      [{ l: 'log_b', a: 'op:log', c: 'op' }, { l: 'n!', a: 'op:fact', c: 'op' }, { l: 'Γ', a: 'op:gamma', c: 'op' },
       { l: 'nCr', a: 'op:choose', c: 'op' }, { l: 'mod', a: 'op:mod', c: 'op' }],
      [{ l: '|x|', a: 'op:abs', c: 'op' }, { l: 'floor', a: 'op:floor', c: 'op' }, { l: 'ceil', a: 'op:ceil', c: 'op' },
       { l: 'round', a: 'op:round', c: 'op' }, { l: 'e', a: 'const:e', c: 'fn' }],
    ],
    s: [
      [{ l: 'dup', a: 'dup', c: 'fn' }, { l: 'over', a: 'over', c: 'fn' }, { l: 'swap', a: 'swap', c: 'fn' },
       { l: 'drop', a: 'drop', c: 'fn' }, { l: '◂ back', a: 'back', c: 'prefix' }],
      [{ l: 'roll↓', a: 'rolld', c: 'fn' }, { l: 'roll↑', a: 'rollu', c: 'fn' }, { l: 'clear', a: 'clear', c: 'danger' },
       { l: 'copy', a: 'copy', c: 'fn' }, { l: 'paste', a: 'paste', c: 'fn' }],
      [{ l: 'sto', a: 'sto', c: 'op' }, { l: 'sto+pop', a: 'stopop', c: 'op' }, { l: 'rcl', a: 'rcl', c: 'op' },
       { l: 'vars', a: 'vars', c: 'fn' }, { l: 'redo', a: 'redo', c: 'fn' }],
    ],
    a: [
      [{ l: '= eval', a: 'evalv', c: 'op' }, { l: 'simp', a: 'simp', c: 'op' }, { l: 'd/dx', a: 'deriv', c: 'op' },
       { l: 'root', a: 'root', c: 'op' }, { l: '◂ back', a: 'back', c: 'prefix' }],
      [{ l: 'x', a: 'var:x', c: 'var' }, { l: 'y', a: 'var:y', c: 'var' }, { l: 'z', a: 'var:z', c: 'var' },
       { l: 't', a: 'var:t', c: 'var' }, { l: "' alg", a: 'alg', c: 'fn' }],
      [{ l: "Formulas: ' then type x^2 - 2. = plugs in stored variables (s… sto). root finds a zero near a guess.", a: null, c: 'hint', span: 5 }],
    ],
    m: [
      [{ l: 'Deg/Rad', a: 'angle', c: 'fn' }, { l: 'Norm', a: 'fmt:norm', c: 'fn' }, { l: 'Fix', a: 'fmt:fix', c: 'fn' },
       { l: 'Sci', a: 'fmt:sci', c: 'fn' }, { l: '◂ back', a: 'back', c: 'prefix' }],
      [{ l: 'Type digits, then Norm/Fix/Sci to set precision (e.g. 4 Fix).', a: null, c: 'hint', span: 5 }],
      [{ l: 'reset everything', a: 'reset', c: 'danger', span: 2 }],
    ],
  };
  const LAYER_NAMES = { main: '', a: 'a- algebra', t: 't- trig', f: 'f- functions', s: 's- stack & vars', m: 'm- modes' };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const stackEl = $('stack'), keypadEl = $('keypad'), miniEl = $('minibuffer');
  const modeEl = $('mode'), flagsEl = $('flags'), layerEl = $('layer-name');

  function labelFor(key) {
    if (typeof key.l === 'string') return key.l;
    const { I, H } = calc.flags;
    return (I && H && key.l.IH) || (I && !H && key.l.I) || (H && !I && key.l.H) || key.l.n;
  }

  function renderKeypad() {
    const rows = LAYERS[layer];
    keypadEl.innerHTML = '';
    keypadEl.style.gridTemplateRows = `repeat(${rows.length}, 1fr)`;
    keypadEl.dataset.layer = layer;
    for (const row of rows) {
      for (const key of row) {
        const b = document.createElement(key.a ? 'button' : 'div');
        b.className = 'key ' + (key.c || 'num');
        b.textContent = labelFor(key);
        if (key.span) b.style.gridColumn = `span ${key.span}`;
        if (key.a) {
          b.type = 'button';
          b.dataset.action = key.a;
          if (key.a === 'flag:I' && calc.flags.I) b.classList.add('on');
          if (key.a === 'flag:H' && calc.flags.H) b.classList.add('on');
        }
        keypadEl.appendChild(b);
      }
    }
  }

  function renderStack() {
    stackEl.innerHTML = '';
    const s = calc.stack;
    if (!s.length) {
      const empty = document.createElement('div');
      empty.className = 'row empty';
      empty.textContent = '    .';
      stackEl.appendChild(empty);
    }
    s.forEach((v, i) => {
      const level = s.length - i;
      const row = document.createElement('div');
      row.className = 'row';
      row.dataset.level = level;
      const lvl = document.createElement('span');
      lvl.className = 'lvl';
      lvl.textContent = `${level}:`;
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = calc.format(v);
      row.append(lvl, val);
      stackEl.appendChild(row);
    });
    stackEl.scrollTop = stackEl.scrollHeight;
  }

  function renderStatus() {
    modeEl.textContent = calc.modeString();
    flagsEl.textContent = [calc.flags.I && 'Inv', calc.flags.H && 'Hyp'].filter(Boolean).join(' ');
    layerEl.textContent = LAYER_NAMES[layer];
    if (calc.entry) {
      miniEl.innerHTML = '';
      const p = document.createElement('span'); p.className = 'prompt'; p.textContent = 'Calc: ';
      const t = document.createElement('span'); t.textContent = calc.entry;
      const cur = document.createElement('span'); cur.className = 'cursor';
      miniEl.append(p, t, cur);
      miniEl.classList.remove('error');
    } else if (calc.message) {
      miniEl.textContent = calc.message;
    } else {
      miniEl.textContent = '';
      miniEl.classList.remove('error');
    }
  }

  function render() { renderStack(); renderKeypad(); renderStatus(); }

  function say(msg, isError) {
    calc.message = msg;
    miniEl.classList.toggle('error', !!isError);
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { calc.message = ''; renderStatus(); }, 3000);
  }

  // ---------- persistence ----------
  function loadState() {
    try { return localStorage.getItem(STORAGE_KEY); } catch (_) { return null; }
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, calc.serialize()); } catch (_) { /* private mode etc. */ }
  }

  // ---------- haptics ----------
  // Safari has no navigator.vibrate. On iOS 18+, clicking a <input switch> gives a light haptic tick.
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

  // ---------- prompt overlay (algebraic entry, variable names) ----------
  const overlay = $('prompt-overlay'), form = $('prompt-form');
  const promptLabel = $('prompt-label'), promptInput = $('prompt-input');
  let promptHandler = null;

  function ask(label, placeholder, handler, initial = '') {
    promptLabel.textContent = label;
    promptInput.value = initial;
    promptInput.placeholder = placeholder || '';
    promptHandler = handler;
    overlay.hidden = false;
    promptInput.focus();   // must run inside the tap handler for iOS to raise the keyboard
    if (initial) promptInput.setSelectionRange(0, initial.length);
  }
  function closePrompt() { overlay.hidden = true; promptHandler = null; promptInput.blur(); }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const text = promptInput.value.trim();
    const handler = promptHandler;
    closePrompt();
    if (text && handler) run(() => handler(text));
  });
  $('prompt-cancel').addEventListener('click', closePrompt);
  promptInput.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closePrompt(); });

  const varList = () => Object.keys(calc.vars).join(' ') || 'no variables yet';

  // ---------- dispatch ----------
  function run(fn) {
    try {
      fn();
    } catch (err) {
      if (err instanceof CalcError) say(err.message, true);
      else { say('Error: ' + err.message, true); console.error(err); }
    }
    saveState();
    render();
  }

  function dispatch(action) {
    const oneShot = layer !== 'main';   // prefix layers drop back to main after one command, like Calc
    let stayInLayer = false;
    const [kind, arg] = action.split(':');

    run(() => {
      switch (kind) {
        case 'd': calc.typeChar(arg); break;
        case '.': calc.typeChar('.'); break;
        case 'eex': calc.typeChar('e'); break;
        case 'neg': calc.negate(); break;
        case 'enter': calc.enter(); break;
        case 'bksp': calc.backspace(); break;
        case 'op': calc.apply(arg); break;
        case 'const': calc.push(window.CalcEngine.CONSTANTS[arg]); break;
        case 'flag': calc.flags[arg] = !calc.flags[arg]; stayInLayer = true; break;
        case 'layer': layer = layer === arg ? 'main' : arg; stayInLayer = true; break;
        case 'back': layer = 'main'; break;
        case 'undo': calc.undo(); break;
        case 'redo': calc.redo(); break;
        case 'swap': calc.swap(); break;
        case 'drop': calc.entry ? (calc.entry = '') : calc.drop(); break;
        case 'dup': calc.enter(); break;
        case 'over': calc.over(); break;
        case 'rolld': calc.rollDown(); break;
        case 'rollu': calc.rollUp(); break;
        case 'clear': calc.clear(); break;
        case 'angle': calc.toggleAngle(); say(calc.mode.angle === 'deg' ? 'Degrees mode' : 'Radians mode'); break;
        case 'fmt': calc.setFormat(arg); say(calc.modeString()); break;
        case 'var': calc.push({ k: 'var', v: arg }); break;
        case 'evalv': calc.evalVars(); break;
        case 'simp': calc.simplifyTop(); break;
        case 'deriv': {
          const vars = calc.topFormulaVars();
          if (vars.length === 1) calc.differentiate(vars[0]);
          else ask('Differentiate with respect to:', vars.join(' ') || 'x', (v) => calc.differentiate(v), vars[0] || 'x');
          break;
        }
        case 'root': {
          const vars = calc.topFormulaVars();
          if (!vars.length) throw new CalcError('Put a formula like x^2 - 2 on the stack first');
          ask('Root — variable, initial guess:', 'x, 1', (text) => {
            const [name, guessSrc] = text.split(',').map((t) => t.trim());
            const guess = guessSrc ? calc.numberFrom(guessSrc) : 1;
            const r = calc.findRoot(name, guess);
            say(`${name} = ${calc.format(r)}`);
          }, `${vars[0]}, 1`);
          break;
        }
        case 'alg': ask("Algebraic:", "e.g. x^2 - 2, or 2pi*sqrt($)", (t) => calc.algebraic(t)); break;
        case 'sto': ask('Store in:', varList(), (n) => { calc.store(n, false); say(`Stored ${n}`); }); break;
        case 'stopop': ask('Store & pop into:', varList(), (n) => { calc.store(n, true); say(`Stored ${n}`); }); break;
        case 'rcl': ask('Recall:', varList(), (n) => calc.recall(n)); break;
        case 'vars': {
          const entries = Object.entries(calc.vars);
          say(entries.length ? entries.map(([k, v]) => `${k}=${calc.format(v)}`).join('  ') : 'No variables');
          break;
        }
        case 'copy': {
          const v = calc.exact(calc.top());
          navigator.clipboard.writeText(v).then(() => { say('Copied ' + v); renderStatus(); },
            () => { say('Clipboard unavailable', true); renderStatus(); });
          break;
        }
        case 'paste':
          navigator.clipboard.readText().then(
            (t) => run(() => calc.algebraic(t.trim())),
            () => { say('Clipboard unavailable', true); renderStatus(); });
          break;
        case 'reset':
          if (confirm('Clear the stack, variables and modes?')) {
            const fresh = new Calc();
            Object.assign(calc, { stack: [], vars: {}, mode: fresh.mode, entry: '' });
          }
          break;
        default: throw new CalcError('Unknown key ' + action);
      }
    });

    if (oneShot && !stayInLayer && layer !== 'main') { layer = 'main'; render(); }
  }

  keypadEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    haptic();
    dispatch(btn.dataset.action);
  });

  // ---------- stack gestures: tap a level to copy it to the top, swipe left to delete it ----------
  let drag = null;
  stackEl.addEventListener('pointerdown', (ev) => {
    const row = ev.target.closest('.row[data-level]');
    if (!row) return;
    drag = { row, x: ev.clientX, y: ev.clientY, dx: 0 };
  });
  stackEl.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    drag.dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (Math.abs(dy) > 12 && Math.abs(drag.dx) < 12) { cancelDrag(); return; }   // vertical scroll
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
    if (dx < -70) { haptic(); run(() => calc.dropLevel(level)); }
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) { haptic(); run(() => calc.pick(level)); }
  });
  stackEl.addEventListener('pointercancel', cancelDrag);

  // ---------- hardware keyboard (iPad keyboard, desktop testing) — Calc keybindings ----------
  const KEYMAP = {
    Enter: 'enter', Backspace: 'bksp', Delete: 'drop', Tab: 'swap',
    '+': 'op:add', '-': 'op:sub', '*': 'op:mul', '/': 'op:div', '^': 'op:pow', '%': 'op:mod',
    '&': 'op:inv', '!': 'op:fact', Q: 'op:sqrt', S: 'op:sin', C: 'op:cos', T: 'op:tan',
    L: 'op:ln', E: 'op:exp', A: 'op:abs', P: 'const:pi', n: 'neg', _: 'neg',
    I: 'flag:I', H: 'flag:H', U: 'undo', D: 'redo', "'": 'alg',
    '.': '.', e: 'eex', '=': 'evalv',
  };
  document.addEventListener('keydown', (ev) => {
    if (!overlay.hidden || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    let action = /^\d$/.test(ev.key) ? 'd:' + ev.key : KEYMAP[ev.key];
    if (ev.key === 'Escape') action = 'back';
    if (!action) return;
    ev.preventDefault();
    dispatch(action);
  });

  // ---------- offline support ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  render();
})();
