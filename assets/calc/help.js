/* help.js — the ? panel: "how do I …" answers, with the keys to press.
 * A step is a list of tokens: plain keys ('a', 'd', '+'), named keys ('RET', 'C-u', 'DEL'),
 * text to type ('"x = 2"') and prose ('·or·'). The panel also searches every key binding.
 */
(function (root) {
  'use strict';
  const T = (s) => `"${s}`;   // text to type into a prompt or formula
  const HOWTO = [
    { t: 'Clear the whole stack', tags: 'clear reset empty wipe all everything delete stack start over',
      steps: [['C-u', '0', 'DEL'], ['·or tap', 'CLR', '·twice']], note: 'Undo (U) brings it back.' },
    { t: 'Delete the top item', tags: 'drop remove pop delete backspace erase last',
      steps: [['DEL']], note: 'C-u 3 DEL drops the top three. On a touch screen, swipe a row left to delete it.' },
    { t: 'Undo or redo', tags: 'undo redo back mistake oops revert',
      steps: [['U', '·undo'], ['D', '·redo']] },
    { t: 'Swap the top two items', tags: 'swap exchange order flip switch reverse',
      steps: [['TAB']] },
    { t: 'Duplicate the top item', tags: 'duplicate copy dup again twice same',
      steps: [['RET', '·with nothing typed']], note: 'Handy for squaring: RET ×.' },
    { t: 'Copy a result to the clipboard', tags: 'copy clipboard yank export latex json share image picture png typeset render',
      steps: [['y', 'y'], ['·or', 'M-w'], ['y', 'i', '·as a picture of the typeset formula (phones: double-tap TeX)']], note: 'For LaTeX, switch with d L first. Vectors and matrices copy as JSON-style arrays.' },
    { t: 'Paste onto the stack', tags: 'paste insert clipboard import json put',
      steps: [['p'], ['·or', 'C-y']], note: 'A number, a formula, LaTeX (\\frac, \\sqrt, x^{2} …) or an array like [1, 2, 3]. While you are typing a number, p is ± instead.' },
    { t: 'Add, subtract, multiply, divide', tags: 'add plus sum minus subtract times multiply divide arithmetic basic rpn how',
      steps: [['3', 'RET', '4', '+', '·→ 7'], ['·the same for', '-', '*', '/']], note: 'Numbers first, then the operation. No parentheses, ever.' },
    { t: 'Powers, roots and 1/x', tags: 'power exponent square cube root sqrt inverse reciprocal',
      steps: [['2', 'RET', '1', '0', '^', '·→ 1024'], ['Q', '·square root'], ['&', '·1/x']], note: 'A cube root: 8 RET 3 & ^.' },
    { t: 'π and e', tags: 'pi e constant euler number',
      steps: [['P', '·π'], ['1', 'E', '·e']], note: 'In symbolic mode π stays exact; N gives the number.' },
    { t: 'Sine, cosine, tangent', tags: 'sin cos tan trig trigonometry arcsin arccos arctan inverse angle',
      steps: [['S', 'C', 'T'], ['I', 'S', '·arcsin (I = inverse)']], note: 'Angles are in degrees or radians: see the next card.' },
    { t: 'Degrees or radians', tags: 'degrees radians angle mode deg rad',
      steps: [['m', 'd', '·degrees'], ['m', 'r', '·radians']] },
    { t: 'Logarithms and exponentials', tags: 'log ln logarithm exponential exp natural base',
      steps: [['L', '·ln'], ['E', '·eˣ'], ['B', '·log to a base: x RET b B']] },
    { t: 'Type a formula', tags: 'formula algebraic expression variable symbolic equation enter type',
      steps: [["'", T('x^2 + 3 x'), 'RET']], note: 'The apostrophe opens algebraic entry. Formulas sit on the stack next to numbers.' },
    { t: 'Differentiate', tags: 'derivative differentiate d/dx calculus slope',
      steps: [['a', 'd', '·then the variable, RET']] },
    { t: 'Integrate', tags: 'integrate integral antiderivative area calculus definite',
      steps: [['a', 'i', '·symbolic'], ['a', 'I', '·numeric, with limits: x, 0, 1']] },
    { t: 'Solve an equation', tags: 'solve equation root zero unknown',
      steps: [["'", T('2 x + 1 = 7'), 'RET'], ['a', 'S', '·then the variable, RET']], note: 'A formula without = is solved for = 0.' },
    { t: 'Solve a system of equations', tags: 'system simultaneous equations linear several unknowns lagrange',
      steps: [['·put the equations on the stack, then', 'v', 'p', '·and how many'], ['a', 'S', '·then the variables: x, y']] },
    { t: 'Find a root numerically', tags: 'root newton numeric solve zero approximate',
      steps: [['a', 'R', '·variable, guess']] },
    { t: 'Simplify, expand or factor', tags: 'simplify expand factor tidy algebra',
      steps: [['a', 's', '·simplify'], ['a', 'x', '·expand'], ['a', 'f', '·factor']] },
    { t: 'Plug in values for variables', tags: 'plug substitute evaluate let values variables numbers replace',
      steps: [['s', 'l', T('x = 2, y = 3'), 'RET']], note: 'Sets several variables at once, just for the formula on top.' },
    { t: 'Get a decimal number', tags: 'number numeric approximate decimal evaluate float value',
      steps: [['N']], note: 'Turns √2, π or a fraction into a number.' },
    { t: 'Keep roots and π exact (symbolic mode)', tags: 'symbolic exact sqrt pi mode fraction',
      steps: [['m', 's', '·toggles it']] },
    { t: 'Store and recall a variable', tags: 'store save variable memory recall name',
      steps: [['s', 's', '·name: store, keep on the stack'], ['s', 't', '·name: store and pop'], ['s', 'r', '·name: recall']] },
    { t: 'Plot a graph', tags: 'plot graph chart curve surface 3d 2d draw',
      steps: [['g', 'f', '·2-D'], ['g', 'F', '·3-D: x, from, to, y, from, to']], note: '◐ on the graph switches grayscale and colour.' },
    { t: 'Precision and number format', tags: 'precision digits decimals format scientific fixed engineering grouping',
      steps: [['M-p', '·precision'], ['d', 'f', '·fixed'], ['d', 's', '·scientific'], ['d', 'n', '·normal'], ['d', 'g', '·1,000 grouping']] },
    { t: 'Fractions', tags: 'fraction rational ratio exact',
      steps: [['1', ':', '3', '·the fraction 1/3'], ['c', 'F', '·decimal → fraction'], ['m', 'f', '·fraction mode']] },
    { t: 'Vectors and matrices', tags: 'vector matrix array json determinant transpose inverse list sort object api data',
      steps: [['[', '·or paste [[1, 2], [3, 4]]'], ['v', 'p', '·pack items into a vector'], ['v', 't', '·transpose'], ['v', 'D', '·determinant'], ['&', '·inverse'], ['v', 'S', '·sort (I v S: largest first)']], note: 'Paste JSON straight in: an array, or an object like {"ms": [ … ]}. Copies come back out as JSON.' },
    { t: 'Mean, standard deviation, sum', tags: 'mean average std standard deviation statistics sum stats',
      steps: [['u', 'M', '·mean'], ['u', 'S', '·std dev'], ['u', '+', '·sum']], note: 'Works on a vector on top of the stack.' },
    { t: 'Convert units', tags: 'units convert feet meters temperature imperial metric bits bytes gb mb download speed bandwidth data',
      steps: [['5', '0', 'RET', "'", '"GB', 'RET', '*', '·a number times its unit'], ['u', 'c', '·then the unit to convert to'], ['u', 't', '·temperatures']], note: 'Data too: bit, B (byte), kB, MB, GB, TB, KiB, MiB, GiB, Mbps, Gbps. u v lists every unit.' },
    { t: 'See every operation so far', tags: 'history trail log operations steps record',
      steps: [['t', 'd'], ['·or tap', 'TRAIL']] },
    { t: 'Typeset (2-D) display and LaTeX', tags: 'pretty display latex 2d typeset tex big',
      steps: [['·the', '2D', '·switch'], ['d', 'L', '·LaTeX'], ['d', 'B', '·big']] },
    { t: 'Percent', tags: 'percent percentage change',
      steps: [['M-%', '·percent'], ['b', '%', '·percent change']] },
    { t: 'Complex numbers', tags: 'complex imaginary polar',
      steps: [['(', '·re , im )'], ['m', 'p', '·polar']] },
    { t: 'Hex, binary, octal', tags: 'hex binary octal radix base bits',
      steps: [['d', '6', '·hex'], ['d', '2', '·binary'], ['d', '8', '·octal'], ['d', '0', '·decimal']] },
    { t: 'Gamma function (factorial for any number)', tags: 'gamma factorial non integer half pi special function n ball volume',
      steps: [['f', 'g', '·Γ(x)'], ['!', '·x! = Γ(x + 1)']], note: 'Γ(5) = 4! = 24, and Γ(½)² = π.' },
    { t: 'Beta function and the beta distribution', tags: 'beta distribution bayesian ab test a/b conversion rate probability incomplete statistics',
      steps: [['f', 'b', '·B(a, b) = Γ(a)Γ(b)/Γ(a+b)'], ['·x, a, b then', 'f', 'B', '·Iₓ(a, b), the beta CDF']], note: 'With k successes in n tries, P(rate < x) = Iₓ(k+1, n−k+1).' },
    { t: 'Probability and combinations', tags: 'probability distribution normal choose combinations binomial poisson ncr',
      steps: [['k', 'c', '·n choose r'], ['k', 'N', '·normal distribution'], ['k', 'B', '·binomial']] },
    { t: 'Record and replay keys (macros)', tags: 'macro record repeat replay automate',
      steps: [['C-x', '(', '·start'], ['C-x', ')', '·stop'], ['X', '·run it']] },
    { t: 'Watch a demo', tags: 'demo tutorial help learn example walkthrough',
      steps: [['·tap', 'ⓘ', '·and pick one']] },
  ];

  const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9π√%]+/g, ' ').trim().split(/\s+/).filter(Boolean);

  // Every key binding, as a fallback answer: "calc-vector-mean" → "vector mean".
  function bindings(keymap) {
    const out = [];
    const walk = (map) => {
      for (const b of Object.values(map)) {
        if (b.prefix) { walk(b.map); continue; }
        if (!b.name || !b.keys) continue;
        out.push({ t: `${b.label}`, sub: b.name.replace(/^calc-/, '').replace(/-/g, ' '), keys: b.keys.split(' ') });
      }
    };
    walk(keymap);
    const seen = new Set();
    return out.filter((b) => { const k = b.keys.join(' '); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  function score(qw, text) {
    const tw = words(text);
    let s = 0;
    for (const q of qw) {
      let best = 0;
      for (const w of tw) {
        if (w === q) best = Math.max(best, 3);
        else if (w.startsWith(q) || (q.length > 3 && q.startsWith(w) && w.length > 3)) best = Math.max(best, 2);
        else if (q.length > 3 && w.includes(q)) best = Math.max(best, 1);
      }
      s += best;
    }
    return s;
  }

  function search(q, keymap) {
    const qw = words(q).filter((w) => !['how', 'do', 'i', 'to', 'the', 'a', 'an', 'what', 'is', 'can', 'my', 'of', 'in', 'on'].includes(w));
    if (!qw.length) return { howto: HOWTO.slice(0, 8), keys: [] };
    const howto = HOWTO.map((h) => ({ h, s: score(qw, h.t) * 2 + score(qw, h.tags) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.h);
    const keys = bindings(keymap).map((b) => ({ b, s: score(qw, b.t + ' ' + b.sub) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 6).map((x) => x.b);
    return { howto, keys };
  }

  root.CalcHelp = { HOWTO, search };
})(typeof window !== 'undefined' ? window : globalThis);
