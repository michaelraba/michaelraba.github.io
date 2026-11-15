# Calc — an Emacs Calc–style RPN calculator for iPhone (PWA)

No build step, no dependencies. Plain HTML/CSS/JS.

## Files
| File | What it is |
|---|---|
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
- **Numbers:** digits, `.`, `EEX` for exponents, `±` negates the entry (or the exponent while typing one).
- **ENTER** pushes the entry; with no entry it duplicates level 1, like `RET` in Calc.
- **⌫** deletes a character, or drops level 1 if you're not typing.
- **I / H** flags work like Calc's: `I √x` → x², `I yˣ` → nth root, `I sin` → asin, `H ln` → log₁₀, `I H ln` → 10ˣ.
- **Prefix layers** (one-shot, like Calc's prefix keys): `f…` functions, `t…` trig, `s…` stack & variables, `m…` modes.
- **' alg** opens algebraic entry with the iOS keyboard: `2pi*sqrt(3)`, `log(8,2)`, `5!`, `x^2+1`.
  `$` is level 1, `$$` is level 2, and so on. Levels you reference are consumed, as in Calc.
- **Formulas (Calc's symbolic mode):** `'x^2 - 2` puts the formula itself on the stack, and keypad math on
  formulas builds bigger ones (`x`, `3`, `×` gives `3 x`). The `a…` layer has:
  - `= eval`: plugs in stored variables (store with `s…` → `sto`). If every variable has a value, you get a number.
  - `simp`: simplifies the formula. Light rules only: like terms, powers, 0s and 1s.
  - `d/dx`: derivative. If the formula has more than one variable, it asks which one.
  - `root`: Newton's method from a guess (`x, 1`). Works on `f(x)` or an equation like `x^2 = 2`.
  - `x y z t`: push a variable.
  In Deg mode, derivatives of trig functions include a π/180 factor, as in Calc. Switch to Rad for the textbook forms.
- **Stack gestures:** tap a level to copy it to the top; swipe a level left to delete it.
- **Modes:** type a digit count first, then Norm/Fix/Sci (e.g. `4` then `Fix`). That's Calc's numeric prefix.
- **Hardware keyboard:** `RET` `DEL` `TAB` `+ - * / ^ %` `&`(1/x) `!` `Q S C T L E A P n _ I H U D ' =` `e`.

## Ideas for next steps
- Exact fractions (Calc's `:` notation) and complex numbers.
- Heavier algebra (expand, factor, symbolic solve, integrate) through Pyodide + SymPy, loaded lazily.
- Vectors/matrices (`v…` layer) and units (`u…` layer). math.js covers both.
- A trail view (Calc's `*Calc Trail*`) showing each operation.
