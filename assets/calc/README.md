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
| `a d` `a i` `a I` | derivative, integral (substitution, by parts, partial fractions, trig identities), numeric integral |
| `a S` `H a S` `a R` `a P` `a b` | solve (also systems: `[x + y = 3, x - y = 1]`), all solutions, numeric root, polynomial roots, substitute |
| `d n` `d f` `d s` `d e` `d g` | normal, fix, sci, eng, digit grouping |
| `d N` `d B` `d L` | normal / Big (typeset) / LaTeX language |
| `m d` `m r` `m s` `p` | degrees, radians, symbolic mode, precision |
| `s s` `s t` `s r` `s u` `s x` `s 0–9` `r 0–9` | store, store & pop, recall, unstore, exchange, quick registers |
| `f h f n f x f g f T f e` | hypot min max gamma atan2 erf (`I f e` erfc) |
| `f b` `f B` `f G` | beta B(a,b), incomplete beta Iₓ(a,b) (`H` unregularized), incomplete gamma P(a,x) (`I` Q, `H` γ, `I H` Γ) |
| `k c k g k l k p k f k r` | choose gcd lcm prime? factors random |
| `c d` `c r` | radians→degrees, degrees→radians |
| `1:3` (`:` while typing) `:` `m f` | fraction entry, fraction-divide, fraction mode (1/3 → 1:3) |
| `c F` `c f` `c c` | to fraction, to float, clean float noise |
| `(3, 4)` `(5; 53.13)` `i` | complex numbers (rect, polar); `sqrt(-4)` → `(0, 2)` |
| `J` `G` `f r` `f i` `m p` | conjugate, argument, real part, imaginary part, polar display |
| `[1, 2, 3]` `[1, 2; 3, 4]` | vectors and matrices (`(` and `[` start one in the minibuffer; missing brackets are closed for you) |
| `+ - * / ^ &` on vectors | elementwise, dot product, matrix product, `b A /` solves A x = b, `M^n`, `&` inverse |
| `v p` `v u` `\|` `v x` `v i` `v b` | pack n entries, unpack, concat, index vector, identity matrix, build |
| `v t` `v D` `v T` `v C` `v d` `v l` `v r` `v c` | transpose, determinant, trace, cross, diag, length, row n, column n (`V` = `v`) |
| `v R` `v M` | reduce with an operator (`+` → sum), map a function (`Q`, `S`, … or a name) |
| `u M` `H u M` `u S` `I u S` `H u S` | mean, median, sample sd, population sd, variance |
| `u +` `u *` `u #` `u X` `u N` `u G` | sum, product, count, max, min, geometric mean |
| `'2 ft*lbf` | a unit is just a name in a formula; `2 m + 3 m` → `5 m`, `(2 m) (3 m)` → `6 m^2` |
| `u c` | convert units (`N*m`, `MPa`, `si`); sums convert term by term |
| `u s` `u b` `u t` | simplify units (`5 km + 300 m` → `5.3 km`), to SI base units, absolute temperature (`212 degF` → `100 degC`) |
| `u r` `u x` `u v` | remove units, keep only the units, show the units table |
| `u d` `u u` | define a unit from the top of stack (`12 in` → `u d foot2`), undefine |
| `p` while typing, `+/-`, `sdev(x, s)` | error forms `9.81 +/- 0.02`; uncertainty propagates through every operation |
| `a t` | Taylor series: `x, 5` (about 0) or `x=1, 4` (about 1); prefix arg = order |
| `a f` | factor a polynomial over the rationals: `x^3 - 3x + 2` → `(x - 1)^2 (x + 2)` |
| `a F` | least-squares fit of data `[[x…], [y…]]` to a model linear in its parameters (`a + b x + c sin(x)`, or `1`–`4` for polynomials); shows R² |
| `a +` `a *` | sum / product over an integer range (`k, 1, 10`) |
| `a N` `a X` | minimize / maximize from a guess (`x, 0`) or on an interval (`x, 0, 3`); result is `[x, f(x)]` |
| `d 2` `d 8` `d 6` `d 0` `d r` | display in binary, octal, hex, decimal, any radix 2–36 (`16#FF`) |
| `16#FF` (`#` while typing) | radix entry; on the keypad: m… → bits… → `16#` and `A`–`F` |
| `b a` `b o` `b x` `b n` `b d` | and, or, xor, not, and-not on integers in a word of `b w` bits (default 32, max 53) |
| `b l` `b r` `b R` `b t` `b c` | shift left, shift right, arithmetic shift right, rotate (prefix arg = count), clip to word |
| `C-x (` … `C-x )` `X` / `C-x e` | record a keyboard macro, replay it (`C-u 5 X` = 5 times); saved between sessions |
| `M-%` `c %` `b %` | mark as percent (`25%`), convert to percent (0.075 → 7.5%), percent change (old, new) |
| `x + 10%` / `x - 10%` | adds / subtracts 10 % of x, as in Calc (`200 + 10%` → 220); `25%` works in formulas, `7 % 3` is still mod |
| `m a` | algebraic mode: digits, `(` and `[` start a formula (`2+3*4 RET`); operators stay RPN keys |
| `M-p` / `M-n` in a prompt | earlier / later entries (saved between sessions; on the keyboard's `#+=` page) |
| `U` / `D` | undo / redo also cover mode changes (`d 6`, `m f`, …) |
| `k N` `k T` `k C` `k F` `k B` `k P` | normal, Student t, χ², F, binomial, Poisson upper-tail probabilities (Calc's `utpn` …); `I` = lower tail (`ltpn` …) |
| `H k N` `H k T` `H k C` `H k F` | critical values (extension): x with utp(x) = p, e.g. `10 RET 0.05 H k T` → 2.228 |
| `k n` `I k n` `k t` `k m` `k d` `k s` `H k s` `k b` `k e` | next / previous prime, totient, Möbius, n!!, Stirling 1st / 2nd kind, Bernoulli (exact), Euler numbers |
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
- Arbitrary precision (`p 50`): needs a decimal big-number layer under the whole engine.
- Rewrite rules (`a r`) and selections (`j`); 3-D plots; date/HMS forms; financial functions (`b P`, `b F` …).
- Heavier algebra (expand, factor, symbolic solve, integrate) through Pyodide + SymPy, loaded lazily.
- Vectors/matrices (`v…` layer) and units (`u…` layer). math.js covers both.
- A trail view (Calc's `*Calc Trail*`) showing each operation.

### Units notes
- The table has ~100 units (length, area, volume, time, speed, mass, force, energy, power, pressure, electrical,
  temperature, angle). SI prefixes work on the SI ones: `km`, `MPa`, `GPa`, `kN`, `mL`, `µs`/`us`, `kcal`.
  Engineering extras: `kip`, `ksi`, `slug`, `lbf`, `psi`, `hp`, `Btu`, `rpm`, `inHg`, `inH2O`.
- Factors are exact definitions (NIST SP 811) where one exists. `cal` is the International Table calorie (4.1868 J);
  `calth` is the thermochemical one (4.184 J).
- As in Calc, unit names are ordinary variables, so in a formula you convert, `c` is the speed of light, `F` the farad, etc.
- `u c` treats temperatures as differences (10 degC → 18 degF); `u t` converts absolute temperatures.
- Error forms assume independent errors and use first-order propagation, the same model as Calc.

### Probability notes
- Stack order is Calc's: push the parameters, then the random variable. `0 RET 1 RET 1.96 k N` → 0.025.
  In formulas the variable comes first: `utpn(1.96, 0, 1)`.
- Discrete upper tails include x: `utpb(x, n, p)` = P(X ≥ x), `utpp(n, mean)` = P(N ≥ n).
- `utpt(t, v)` is Calc's two-sided value P(|T| > t), so the usual 95 % two-sided critical value is `invt(0.05, v)` / `H k T`.
- Values are checked against SciPy to ~1e-9.
