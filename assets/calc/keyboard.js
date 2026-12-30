/* keyboard.js — on-screen Emacs keyboard: QWERTY + symbols, sticky Shift / C- / M-,
 * and a caption on every key showing the Calc command it runs right now.
 */
(function (root) {
  'use strict';

  // w = width in key units (10 units per row)
  const ALPHA = [
    ['+', '-', '*', '/', '^', '%', '&', '!', '=', "'"],
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '.'],
    [{ k: 'SHIFT', l: '⇧', w: 1.5 }, 'z', 'x', 'c', 'v', 'b', 'n', 'm', { k: 'DEL', l: '⌫', w: 1.5 }],
    [{ k: 'CTRL', l: 'C-' }, { k: 'META', l: 'M-' }, { k: 'SYM', l: '#+=' }, { k: 'SPC', l: 'space', w: 3 },
     { k: 'TAB', l: 'TAB' }, { k: 'RET', l: 'RET', w: 2 }, { k: 'CALC', l: '▦' }],
  ];
  const SYM = [
    ALPHA[0],
    ALPHA[1],
    ['(', ')', '[', ']', '{', '}', '<', '>', '"', '`'],
    ['_', '$', '#', '@', '~', '|', '\\', ':', ';', ','],
    [{ k: 'ESC', l: 'C-g', w: 1.5 }, { k: 'C-k', l: 'C-k' }, { k: 'C-y', l: 'C-y' }, { k: 'M-w', l: 'M-w' },
     { k: 'M-RET', l: 'M-RET' }, { k: 'M-p', l: 'M-p ↑' }, { k: 'M-n', l: 'M-n ↓' }, { k: 'C-u', l: 'C-u' }, { k: 'DEL', l: '⌫', w: 1.5 }],
    ALPHA[5],
  ];

  class Keyboard {
    // onKey(key) receives Emacs key strings; caption(key) → binding or null; onCalc() returns to the keypad.
    constructor(el, { onKey, caption, onCalc, haptic }) {
      this.el = el;
      this.onKey = onKey;
      this.caption = caption;
      this.onCalc = onCalc;
      this.haptic = haptic || (() => {});
      this.shift = false; this.caps = false; this.ctrl = false; this.meta = false; this.sym = false;
      this.lastShiftTap = 0;
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-i]');
        if (!b) return;
        this.haptic();
        this.press(this.defs[Number(b.dataset.i)]);
      });
    }

    // The Emacs key a plain key def would send right now (used for captions too).
    keyFor(def) {
      let k = def.k;
      if (k.length === 1 && /[a-z]/.test(k) && (this.shift || this.caps)) k = k.toUpperCase();
      if (this.ctrl) k = 'C-' + k;
      if (this.meta) k = 'M-' + k;
      return k;
    }

    press(def) {
      switch (def.k) {
        case 'SHIFT': {
          const now = Date.now();
          if (now - this.lastShiftTap < 350) { this.caps = !this.caps; this.shift = false; }
          else if (this.caps) this.caps = false;
          else this.shift = !this.shift;
          this.lastShiftTap = now;
          return this.render();
        }
        case 'CTRL': this.ctrl = !this.ctrl; return this.render();
        case 'META': this.meta = !this.meta; return this.render();
        case 'SYM': this.sym = !this.sym; return this.render();
        case 'CALC': return this.onCalc();
        default: break;
      }
      const key = def.raw ? def.k : this.keyFor(def);
      this.lastShiftTap = 0;   // a double-tap only counts if nothing was typed in between
      this.shift = false; this.ctrl = false; this.meta = false;
      this.onKey(key);
    }

    render() {
      const rows = this.sym ? SYM : ALPHA;
      this.defs = [];
      const html = [];
      for (const row of rows) {
        for (const item of row) {
          const def = typeof item === 'string' ? { k: item, l: item } : { ...item };
          // Fixed chords like C-k on the symbol page are sent as-is.
          if (/^(C|M)-/.test(def.k) || def.k === 'ESC') def.raw = true;
          const i = this.defs.push(def) - 1;
          const cls = ['kb'];
          let label = def.l;
          if (def.k.length === 1 && /[a-z]/.test(def.k) && (this.shift || this.caps)) label = label.toUpperCase();
          if (def.k === 'SHIFT' && (this.shift || this.caps)) cls.push('on'); if (def.k === 'SHIFT' && this.caps) cls.push('lock');
          if (def.k === 'CTRL' && this.ctrl) cls.push('on');
          if (def.k === 'META' && this.meta) cls.push('on');
          if (def.k === 'SYM' && this.sym) cls.push('on');
          if (['SHIFT', 'CTRL', 'META', 'SYM', 'CALC', 'DEL', 'TAB', 'ESC'].includes(def.k)) cls.push('mod');
          if (def.k === 'RET') cls.push('ret');
          if (def.k === 'CALC') cls.push('special');
          // Caption: the command this key would run in the current prefix / modifier state
          let cap = '';
          const special = ['SHIFT', 'CTRL', 'META', 'SYM', 'CALC'].includes(def.k);
          if (!special) {
            const b = this.caption(def.raw ? def.k : this.keyFor(def));
            if (b) { cap = b.prefix ? `${b.label}…` : b.label; cls.push(b.prefix ? 'is-prefix' : 'is-cmd'); }
          }
          const span = Math.round((def.w || 1) * 2);
          html.push(`<button type="button" class="${cls.join(' ')}" data-i="${i}" style="grid-column: span ${span}">` +
            `<span class="kl">${escapeHTML(label)}</span>${cap ? `<span class="kc">${escapeHTML(cap)}</span>` : ''}</button>`);
        }
      }
      this.el.innerHTML = html.join('');
    }
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  root.CalcKeyboard = Keyboard;
})(window);
