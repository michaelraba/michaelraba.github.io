# Calc — an Emacs Calc–style RPN calculator for iPhone (PWA)

No build step, no dependencies. Plain HTML/CSS/JS.

## Files
| File | What it is |
|---|---|
| `commands.js` | Calc keymap (prefix maps), key dispatcher, minibuffer, M-x. No DOM, so it's testable in Node. |
| `keyboard.js` | On-screen Emacs keyboard with live command captions. |
| `engine.js` | Pure logic: stack, number entry, undo/redo, I/H flags, algebraic parser, variables, display modes. No DOM — testable in Node. |
| `app.js` | UI: rendering, keypad layers, stack gestures, hardware-keyboard bindings, localStorage, haptics. |
| `index.html`, `style.css` | Layout and doom-one theme. |
| `sw.js` | Service worker → works offline. **Bump `VERSION` on every deploy.** |
| `manifest.json`, `icons/` | Home-screen app metadata. |

## Deploy to GitHub Pages
1. Copy this folder into your `michaelraba.github.io` repo as `calc/`.
2. Commit and push. It will be at `https://michaelraba.github.io/calc/`.
3. On the iPhone, open it in Safari → Share → **Add to Home Screen**.

Local testing: `python3 -m http.server` in this folder, then open `http://localhost:8000`.
(The service worker only registers on https or localhost.)

## How to use it

There are two input surfaces, and both send the same Emacs key sequences:

- **Calculator keypad** (default): digits, operators, and one-shot layers `a…` `f…` `t…` `s…` `m…`.
- **Emacs keyboard**: tap `⌨` on the keypad, **swipe sideways across the keys**, or tap the mode line. Swipe again or tap `▦` to go back.
  (Swipes start away from the screen edges, so the browser's back gesture still works.)
  QWERTY plus a `#+=` symbol page, sticky `⇧` (double-tap = caps lock), `C-` and `M-`.
  The small caption on each key is the Calc command it runs *right now*. It changes inside a prefix
  (after `a`, `d` shows `d/dx`) and with `⇧`, `C-` or `M-` held.
  After a prefix key, the echo area lists every continuation (which-key style). `C-g` cancels.

Prompts (algebraic entry, variable names, digits …) are typed into the **minibuffer** with that keyboard,
never the iPhone keyboard. `RET` accepts, `C-g` cancels, `TAB` completes (variables, `M-x` commands).

### Keys (same as Emacs Calc)
| Keys | Command |
|---|---|
| digits `.` `e` `_` | number entry (`_` = minus, `e` = exponent) |
| `RET`/`SPC` `DEL` `TAB` `M-TAB` `C-j` | enter/dup, drop, swap/roll down, roll up, over |
| `C-u n` / `M-n` | numeric prefix: `C-u 3 RET` dup 3, `C-u 3 TAB` roll 3, `C-u 0 DEL` clear |
| `+ - * / ^ % \ & n` | arithmetic, `\` integer divide, `&` 1/x, `n` negate |
| `Q A ! F R` | sqrt, abs, factorial, floor, round |
| `S C T L E B P` | sin cos tan ln exp log_b π |
| `I` `H` `K` | Inverse, Hyperbolic, Keep-args flags (`I S` asin, `H L` log10, `K Q` keeps x) |
| `U` `D` `M-RET` | undo, redo, last arguments |
| `'` `` ` `` `=` `N` | algebraic entry, edit top, evaluate with stored vars, numeric evaluate |
| `C-k` `C-y` `M-w` | kill (cut) top, yank (paste), copy |
| `a s` `a x` `a c` | simplify, expand, collect |
| `a d` `a i` `a I` | derivative, integral, numeric integral |
| `a S` `H a S` `a R` `a P` `a b` | solve, all solutions, numeric root, polynomial roots, substitute |
| `d n` `d f` `d s` `d e` `d g` | normal, fix, sci, eng, digit grouping |
| `d N` `d B` `d L` | normal / Big (typeset) / LaTeX language |
| `m d` `m r` `m s` `p` | degrees, radians, symbolic mode, precision |
| `s s` `s t` `s r` `s u` `s x` `s 0–9` `r 0–9` | store, store & pop, recall, unstore, exchange, quick registers |
| `f h f n f x f g f T f e` | hypot min max gamma atan2 erf |
| `k c k g k l k p k f k r` | choose gcd lcm prime? factors random |
| `c d` `c r` | radians→degrees, degrees→radians |
| `t d` | show the trail (history of results) |
| `g f` | plot the formula on the stack (asks for variable and range; `y = f(x)` plots f, `f = g` plots both sides) |
| `g a` `g p` `g d` `g c` | add the stack formula as a curve, plot all curves, delete last curve, clear |
| `g r` `g R` `g g` `g k` `g P` | x range, y range (empty = auto), grid, legend, save/share PNG |
| `x` / `M-x` | run any command by name (TAB completes) |
| `?` | help |

Formulas: `'x^2 - 2` keeps the formula on the stack. Keypad math on formulas builds bigger ones.
In Deg mode, derivatives and integrals of trig functions include a π/180 factor, as in Calc. Use `m r` for the textbook forms.

Plots: drag to pan, pinch (or mouse wheel) to zoom, press and hold to trace values, ⟲ resets the view, `C-g` or ✕ closes.
Breaks are drawn at asymptotes and where the function is undefined; the auto y-range ignores the extreme 2% of values.

Stack gestures: tap a level to copy it to the top; swipe a level left to delete it.
A hardware keyboard (iPad or desktop) sends the same keys: Ctrl = `C-`, Option/Alt = `M-`.

## Ideas for next steps
- Exact fractions (Calc's `:` notation), complex numbers, vectors (`v`), units (`u`).
- Heavier algebra (expand, factor, symbolic solve, integrate) through Pyodide + SymPy, loaded lazily.
- Vectors/matrices (`v…` layer) and units (`u…` layer). math.js covers both.
- A trail view (Calc's `*Calc Trail*`) showing each operation.
