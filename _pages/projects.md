---
layout: single
title: "Projects"
permalink: /projects/
excerpt: "Projects by Michael Raba: large-scale data reduction, numerical solvers, software, controls and acoustics."
author_profile: true
redirect_from:
  - /talks/
  - /portfolio/
---

<script type="module" src="https://unpkg.com/@google/model-viewer@3.5.0/dist/model-viewer.min.js"></script>

Each project lists what the problem was, what I did, and the tools I used. Most include the full slide deck I presented;
the decks open in a new tab and use the arrow keys to move between slides.

<div class="proj-toc">
  <a href="#pod">30 TB flow data ROM</a>
  <a href="#anand">Viscoplastic solver</a>
  <a href="#margin-reader">Margin reader</a>
  <a href="#software">Software tools</a>
  <a href="#ball-on-beam">Ball-on-beam control</a>
  <a href="#muffler">Muffler acoustics</a>
  <a href="#calc">Teaching RPN calculator</a>
</div>

<p class="section-label">Computation and data</p>

<div class="proj-detail proj-detail--single" id="pod">
  <div>
    <h2>MSc Project: Reduced-Order Modeling of Turbulent Rotating Pipe Flow</h2>
    <p class="proj-meta">MSc, University of Kentucky, 2020&ndash;2025; final presentation December 2025</p>
  </div>
  <div class="proj-wide">
    <video src="{{ site.baseurl }}/images/projects/pod-anim.mp4" poster="{{ site.baseurl }}/images/projects/pod-anim-poster.jpg"
           autoplay muted loop playsinline preload="metadata"
           aria-label="Animated 3D turbulent pipe flow without and with rotation, next to POD reconstructions of the inlet cross-section"></video>
    <div class="media-note">Re = 5,300, 60 consecutive DNS time steps. Left: slow (blue) and fast (orange) streaks,
      isosurfaces of the axial velocity fluctuation u&prime;<sub>z</sub> = &plusmn;0.18 U<sub>b</sub>, in a non-rotating pipe (S = 0) and a rotating one (S = 2);
      surfaces lightly smoothed for display. Right: the inlet cross-section at the same instant, the true field next to its reconstruction
      from the 10 most energetic POD modes (36% of the fluctuation energy at S = 0, 58% at S = 2), with the leading mode&rsquo;s coefficient over time.</div>
  </div>

  <div>
    <p>When a pipe spins about its own axis, turbulence in the flow can be suppressed and the flow partly relaminarizes,
       which matters for rotating heat exchangers and turbomachinery. I used Proper Orthogonal Decomposition (POD) to
       find which flow structures carry the energy and how they change with rotation.</p>
    <ul>
      <li>Streamlined the legacy C++, Fortran and Python code that post-processes the raw Nek5000 output and interpolates it, ahead of the POD.</li>
      <li>Wrote an object-oriented MATLAB framework that reads the simulation output in chunks (out-of-core, across 70,000+ HDF5 snapshot files), applies FFTs in the periodic directions and computes both classic and snapshot POD.</li>
      <li>Worked with a 30 TB set of high-fidelity Nek5000 DNS cases covering several Reynolds numbers and rotation rates. The analysis presented here covers Re = 5,300 at swirl rates from 0 to 3, about 5 TB reduced to a small set of energy-ranked modes.</li>
      <li>Showed how large-scale motions near the wall weaken as rotation increases, linking the mode energy distribution to relaminarization.</li>
    </ul>
    <div class="tags"><span>MATLAB</span><span>Python</span><span>C++ / Fortran</span><span>Linux / HPC</span><span>Fluid mechanics</span></div>
    <div class="proj-links">
      <a class="btn-link" href="{{ site.baseurl }}/assets/msc/msc.html" target="_blank" rel="noopener">Final MSc presentation</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/qme.html" target="_blank" rel="noopener">How the MATLAB code is organized</a>
    </div>
  </div>
</div>

<div class="proj-detail" id="anand">
  <div>
    <img src="{{ site.baseurl }}/images/projects/anand-pcb.png" alt="Chip soldered to a printed circuit board: side view and solder-ball array">
    <div class="media-note">The application: solder joints between a chip and a PCB, which see creep under thermal cycling.</div>
  </div>
  <div>
    <h2>Viscoplastic Modeling of Solder Joints (Anand Model)</h2>
    <p class="proj-meta">Plasticity course project, University of Kentucky</p>
    <p>Solder joints in electronics packages creep and fail under thermal cycling. Anand's unified viscoplastic model
       captures how solder stress depends on strain rate and temperature, and it is built into ANSYS for modeling these alloys.</p>
    <ul>
      <li>Implemented the Anand flow rule and deformation-resistance evolution in Python with a forward Euler time integrator.</li>
      <li>Reproduced published test data for solder at strain rates of 10<sup>&minus;2</sup> and 10<sup>&minus;4</sup> s<sup>&minus;1</sup>, then used the code to check the ANSYS nonlinear material model.</li>
      <li>Built an interactive Plotly figure for exploring stress&ndash;strain response across temperature.</li>
    </ul>
    <div class="tags"><span>Python / NumPy</span><span>ANSYS nonlinear materials</span><span>Electronics reliability</span></div>
    <div class="proj-links">
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/603talk/603fp.html" target="_blank" rel="noopener">Presentation</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/603talk/wang_stress_strain.html" target="_blank" rel="noopener">Interactive stress&ndash;strain plot (7 MB)</a>
    </div>
  </div>
</div>

<p class="section-label">Software</p>

<div class="proj-detail" id="margin-reader">
  <div>
    <img src="{{ site.baseurl }}/images/projects/margin-reader.png" alt="Margin reader: a book page with highlighted terms on the left, and a summary, outline and term explanations on the right">
    <div class="media-note">The built-in sample. Highlight colors on the page match the explanations beside it.</div>
  </div>
  <div>
    <h2>Margin Reader</h2>
    <p class="proj-meta">Personal project, December 2026. Built with Claude.</p>
    <p>I started reading <em>C++ Concurrency in Action</em> as growth reading, and my friend mentioned he had just got a hard copy of <em>Inference Engineering</em> by Philip Kiely. I thought it would be interesting to design an e-reader that, for both books, keeps terms from falling through the cracks, since the cost of doing so is quite small if one is thoughtful. It&rsquo;s a web app, installed as a desktop app on my Mac, that explains each page beside the original text, so it helps you read the book rather than replacing it.</p>
    <ul>
      <li>Opens PDF, EPUB and DjVu files. Each page gets a short summary, an outline and plain-language explanations of its hard terms.</li>
      <li>Answers questions about a page, a chapter or the whole book, and explains an equation or figure you draw a box around.</li>
      <li>Quizzes you on the page, and maps how each page fits into its chapter.</li>
      <li>Turns the code on a page into a small program and opens it in Emacs. On the Mac it runs in a sandbox with no network access and a 20-second limit.</li>
      <li>Vim-style keys, and color palettes that stay in sync with Emacs.</li>
    </ul>
    <div class="tags"><span>JavaScript</span><span>LLM application</span><span>PDF / EPUB / DjVu</span><span>Emacs</span></div>
  </div>
</div>

<div class="proj-detail" id="software">
  <div>
    <h2>Software tools</h2>
    <p class="proj-meta">Workplace and personal tools, plus earlier coursework</p>
  </div>
  <div>
    <ul>
      <li><strong>Hospital wayfinding app:</strong> a web app (Flask, Python, SQL) that gives visitors directions through the medical center.</li>
      <li><strong>Directory lookup tool:</strong> a desktop tool (AutoHotkey v2 with an HTML interface) that takes text copied from the electronic health record, fuzzy-matches it against the department phone directory and shows the closest matches, ranked, so calls get routed faster.</li>
      <li><strong>Earlier work:</strong> a 3D finite-difference time-domain solver (Yee scheme) for tracking a particle in a magnetized fluid flow (2019).</li>
    </ul>
    <div class="tags"><span>Python</span><span>Flask</span><span>SQL</span><span>AutoHotkey</span><span>Numerical methods</span></div>
  </div>
</div>

<p class="section-label">Controls</p>

<div class="proj-detail" id="ball-on-beam">
  <div>
    <model-viewer src="{{ site.baseurl }}/assets/controlsProj/glb/full.glb"
                  alt="3D CAD model of the ball-on-beam rig"
                  camera-controls auto-rotate camera-orbit="35deg 65deg auto"
                  shadow-intensity="1" exposure="0.9">
      <img slot="poster" src="{{ site.baseurl }}/images/projects/ball-on-beam.png" alt="Rendering of the ball-on-beam rig" style="width:100%;height:100%;object-fit:contain;border:none;">
    </model-viewer>
    <div class="media-note">Drag to rotate, scroll to zoom.</div>
  </div>
  <div>
    <h2>Ball-on-Beam Closed-Loop Control</h2>
    <p class="proj-meta">Team project, University of Kentucky, 2026 (in progress)</p>
    <p>A servo tilts a beam so that a ball rolls to, and holds, a commanded position. The ball's position is read by a
       time-of-flight distance sensor and fed back to the controller.</p>
    <ul>
      <li>Derived the ball-on-beam plant dynamics and built the system model in Simulink for controller design.</li>
      <li>Team design. Mechanism: Hitec HS-5645MG servo driving the beam through a rod-end linkage at about 4:1, with a preload spring to take out backlash.</li>
      <li>Center pivot on an M5 shoulder bolt with two MR106ZZ bearings, set by a sleeve and shims and held with a nylon-lock nut.</li>
      <li>Beam: two 4 mm rails, 300 mm long and 16 mm apart, with end stops. Sensor: VL53L1X mounted so the ball never comes closer than its 40 mm minimum range.</li>
      <li>Controller runs on an Arduino.</li>
    </ul>
    <div class="tags"><span>Controls</span><span>Simulink</span><span>Arduino</span><span>Mechanism design</span><span>CAD</span></div>
    <div class="proj-links">
      <a class="btn-link" href="{{ site.baseurl }}/assets/controlsProj/partA-3.html" target="_blank" rel="noopener">3D assembly walkthrough (each subassembly)</a>
    </div>
  </div>
</div>

<p class="section-label">Acoustics</p>

<div class="proj-detail" id="muffler">
  <div>
    <img src="{{ site.baseurl }}/images/projects/muffler.png" alt="Multichamber muffler internal geometry">
  </div>
  <div>
    <h2>Multichamber Muffler Design</h2>
    <p class="proj-meta">Engineering Acoustics course design competition, University of Kentucky</p>
    <p>Design a muffler that gives the most insertion loss (noise reduction) across the frequency range, then compare the
       prediction with measurements from the built muffler.</p>
    <ul>
      <li>Designed the internals: multiple chambers, baffles, perforated tubes and a fiberglass absorber.</li>
      <li>Simulated transmission loss from 0 to 1000 Hz in ANSYS Workbench (Acoustics), modeling the air at 20&nbsp;&deg;C.</li>
      <li>Built an independent 1D transfer-matrix model in SIDLAB as a check on the 3D results.</li>
      <li>Compared simulated and measured insertion loss and published both model files so the results can be reproduced.</li>
    </ul>
    <div class="tags"><span>ANSYS Acoustics</span><span>SIDLAB</span><span>NVH</span><span>Test vs. simulation</span></div>
    <div class="proj-links">
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/510finalProj/510fp.html" target="_blank" rel="noopener">Presentation with 3D viewer</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/510finalProj/files/Mark-I-MDF-clearned-data.wbpz">ANSYS project file</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/510finalProj/files/Mark3Sid.zip">SIDLAB model</a>
    </div>
  </div>
</div>

<div class="proj-links">
  <a class="btn-link" href="{{ site.baseurl }}/assets/mikePres/smallPortfolio/smallPort.pdf" target="_blank" rel="noopener">Project Poster 2025 (PDF)</a>
</div>

<p class="section-label">Useful extras</p>

<div class="proj-detail" id="calc">
  <div>
    <img src="{{ site.baseurl }}/images/projects/calc.png" alt="Calc on a phone screen: a cubic and its symbolic derivative on the stack, and a plot of a decaying sine wave">
    <div class="media-note">Left: a cubic and its symbolic derivative on the stack. Right: plotting a formula from the stack.</div>
  </div>
  <div>
    <h2>Calc: a Teaching RPN Calculator</h2>
    <p class="proj-meta">Personal project, 2026</p>
    <p>A calculator for working a problem out where other people can follow it. It gets the answer, and it can also show how:
       every step of a routine sits on the stack, in order, where you can see it. Modeled on Emacs Calc, it runs in the browser,
       installs as an app and works offline.</p>
    <ul>
      <li><b>Walks through problems.</b> Narrated demos type each key in real time and highlight the part of the formula being built:
          an option&rsquo;s delta, a shaft&rsquo;s von Mises stress, bond yields, a Lagrange-multiplier problem, and a nonlinear PDE checked
          symbolically and drawn in 3-D. The trail records every operation, so any routine can be read back step by step.</li>
      <li><b>Symbols first, numbers last.</b> Derivatives, integrals, simplification and solving equations or whole systems, all on the stack;
          then one command plugs in every value at once. Results can be typeset as 2-D math and plotted in 2-D or 3-D.</li>
      <li><b>Moves between formats.</b> Copy any result as LaTeX for a paper or slides. Vectors and matrices go in and out as
          JSON-style arrays, which makes it a quick helper when programming, and a formula typed anywhere else can be pasted straight onto the stack.</li>
      <li>Emacs Calc&rsquo;s key sequences, with undo/redo, stored variables and an on-screen Emacs keyboard. Plain JavaScript, with the
          math engine kept separate from the interface so it can be tested on its own; the one library is KaTeX, for typesetting.</li>
      <li><b>Next:</b> a Chrome extension and a system-wide hotkey, so it opens over whatever you&rsquo;re working in.</li>
    </ul>
    <div class="tags"><span>JavaScript</span><span>Symbolic math</span><span>Teaching</span><span>LaTeX</span><span>Numerical methods</span></div>
    <div class="proj-links">
      <a class="btn-link" href="{{ site.baseurl }}/assets/calc/" target="_blank" rel="noopener">Open Calc</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/calc/?demo=delta" target="_blank" rel="noopener">Demo: Black&ndash;Scholes delta</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/calc/?demo=latex" target="_blank" rel="noopener">Demo: LaTeX in &amp; out</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/calc/?demo=json" target="_blank" rel="noopener">Demo: JSON in &amp; out</a>
      <a class="btn-link" href="{{ site.baseurl }}/assets/calc/?demo=birthday" target="_blank" rel="noopener">Demo: the birthday paradox</a>
    </div>
  </div>
</div>
