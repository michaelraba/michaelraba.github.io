---
permalink: /
title: "Michael Raba, Computational Engineer"
excerpt: "Applied mathematician and computational engineer: large-scale data pipelines, reduced-order modeling and numerical solvers."
author_profile: true
redirect_from:
  - /about/
  - /about.html
---

<p class="lead-intro">
I'm an applied mathematician and computational engineer in Lexington, Kentucky, with a BA in Mathematics and an MSc in Mechanical Engineering
from the University of Kentucky. I build <strong>large-scale data pipelines</strong>, <strong>reduced-order models (SVD / PCA / POD)</strong>
and <strong>numerical solvers</strong> in Python, MATLAB and C++ on Linux HPC systems.
I'm looking for a <strong>computational, data or quantitative</strong> role.
</p>

<div class="cta-row">
  <a class="btn-primary" href="{{ site.baseurl }}/projects/">See projects</a>
  <a class="btn-primary" href="{{ site.baseurl }}/assets/resume/Michael_Raba_Resume.pdf">Resume (PDF)</a>
  <a class="btn-primary" href="https://www.linkedin.com/in/raba-m">LinkedIn</a>
</div>

## Featured projects

<div class="proj-grid">

  <a class="proj-card" href="{{ site.baseurl }}/projects/#pod">
    <video src="{{ site.baseurl }}/images/projects/pod-card.mp4" poster="{{ site.baseurl }}/images/projects/pod-card-poster.jpg"
           autoplay muted loop playsinline preload="metadata"
           aria-label="Animated 3D turbulent streaks in a non-rotating and a rotating pipe"></video>
    <div class="proj-body">
      <h3>Reduced-Order Modeling of 30 TB of Turbulence Data</h3>
      <p>Post-processing and interpolation of Nek5000 output in C++ and Fortran, then FFTs and snapshot POD (SVD/PCA) in MATLAB, on data too large for one machine's memory.</p>
      <div class="tags"><span>C++ / Fortran</span><span>MATLAB</span><span>Python</span><span>HPC</span><span>SVD / PCA</span></div>
    </div>
  </a>

  <a class="proj-card" href="{{ site.baseurl }}/projects/#anand">
    <img src="{{ site.baseurl }}/images/projects/anand-solder.png" alt="Stress versus inelastic strain curves for a solder alloy">
    <div class="proj-body">
      <h3>Nonlinear Viscoplastic Solver</h3>
      <p>Python time integrator for Anand's coupled nonlinear rate equations, compared with published test data.</p>
      <div class="tags"><span>Python</span><span>NumPy</span><span>ODEs</span></div>
    </div>
  </a>

  <a class="proj-card" href="{{ site.baseurl }}/projects/#ball-on-beam">
    <img src="{{ site.baseurl }}/images/projects/ball-on-beam.png" alt="CAD model of the ball-on-beam rig">
    <div class="proj-body">
      <h3>Ball-on-Beam Feedback Control</h3>
      <p>Plant dynamics derived and modeled in Simulink, with a feedback controller running on an Arduino from live sensor data.</p>
      <div class="tags"><span>Controls</span><span>Simulink</span><span>Arduino</span></div>
    </div>
  </a>

</div>

## What I work with

<dl class="skills-grid">
  <dt>Programming</dt>
  <dd>Python (NumPy, SciPy, Pandas, h5py, Plotly, Flask), MATLAB, C++, C, Fortran, SQL, R, Bash</dd>
  <dt>Data / HPC</dt>
  <dd>Out-of-core and chunked I/O, HDF5, GPFS, SLURM, Linux, Git</dd>
  <dt>Methods</dt>
  <dd>SVD / PCA / POD, FFT and spectral analysis, numerical ODE/PDE integration, state-space modeling, design of experiments</dd>
  <dt>Engineering tools</dt>
  <dd>Simulink, Arduino, ANSYS Workbench, SIDLAB</dd>
</dl>

## Get in touch

Open to computational, data and quantitative roles, in Lexington, remote, or with relocation to New York.
The best way to reach me is through [LinkedIn](https://www.linkedin.com/in/raba-m).
