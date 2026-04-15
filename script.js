// ================================================================
// THE CRIME BUDGET MACHINE
// Based on Adolphe Quetelet's concept of the "budget of crime":
// that social phenomena exhibit stable statistical regularities
// even when individual behavior is random.
//
// Two simulation modes:
//
// FREE WILL MODE
//   Each person is an independent Bernoulli trial with probability p.
//   No coordination. The aggregate regularity emerges naturally from
//   the Law of Large Numbers — a philosophical puzzle in itself.
//
// SOCIAL DETERMINISM MODE
//   After generating random individual outcomes, the system computes
//   how far the total deviates from the target and overrides the
//   minimum number of individuals needed to correct it. This makes
//   Quetelet's metaphorical "budget" literal and visible.
// ================================================================

// ----------------------------------------------------------------
// 1. STATE
// ----------------------------------------------------------------
const S = {
  mode:        'freeWill',  // 'freeWill' | 'determinism'
  population:  300,
  crimeProb:   0.15,
  maxYears:    60,
  noiseLevel:  0.30,        // residual variance in determinism mode
  stability:   0.85,        // how tightly the target is enforced
  speedLevel:  3,           // 1–5

  // Runtime
  running:     false,
  year:        0,
  data:        [],          // [{year, crimes, target, overridden}]
  pop:         [],          // current year: [{crime, overridden}]
  intervalId:  null,
};

// Speed index → milliseconds per step
const SPEEDS      = { 1: 1600, 2: 900, 3: 480, 4: 190, 5: 55 };
const SPEED_NAMES = { 1: 'Slow', 2: 'Medium', 3: 'Normal', 4: 'Fast', 5: 'Rapid' };

// Live sentence templates for each mode.
// Functions receive (year, crimes, target, overridden).
const LINES_FREE = [
  (y,n,t)    => `Year ${y}. ${n} cases recorded. The average emerges from randomness.`,
  (y,n,t)    => `Year ${y}. Each individual chose. Together, they were predictable.`,
  (y,n,t)    => `Year ${y}. Individuals changed. The aggregate remained.`,
  (y,n,t)    => `Year ${y}. ${n} crimes. No one coordinated. The pattern did not care.`,
  (y,n,t)    => `Order emerges from randomness. Year ${y} confirms the pattern.`,
  (y,n,t)    => `Year ${y}. The deviation from ${t} was ${Math.abs(n-t)}. The mean endures.`,
];
const LINES_DET = [
  (y,n,t,ov) => `Year ${y}. ${n} cases allocated. The budget holds.`,
  (y,n,t,ov) => `Year ${y}. Society corrected ${ov} deviation${ov!==1?'s':''}.`,
  (y,n,t,ov) => `Year ${y}. The system required ${t} crimes. ${t} crimes occurred.`,
  (y,n,t,ov) => `Year ${y}. ${ov} individual${ov!==1?'s':''} were reassigned.`,
  (y,n,t,ov) => `The budget was prepared. The guilty were found. Year ${y}.`,
  (y,n,t,ov) => `Allocation complete. Year ${y}. Residual deviation: ${Math.abs(n-t)}.`,
];
let lineIdx = 0;

// ----------------------------------------------------------------
// 2. UTILITIES
// ----------------------------------------------------------------

/** Fisher-Yates in-place shuffle. Used for fair selection of overridden individuals. */
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Compute mean and std dev from an array of numbers. */
function stats(arr) {
  if (!arr.length) return { mean: 0, std: 0 };
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const std  = Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length);
  return { mean, std };
}

// ----------------------------------------------------------------
// 3. SIMULATION LOGIC
// ----------------------------------------------------------------

/**
 * Simulate one year of individual outcomes.
 *
 * FREE WILL MODE:
 *   Pure Bernoulli trials. Each person independently flips a biased coin.
 *   No system correction. Aggregate stability emerges (or doesn't) naturally.
 *
 * SOCIAL DETERMINISM MODE:
 *   1. Generate random outcomes for everyone (same as Free Will).
 *   2. Compute the signed deviation from the target count.
 *   3. Shuffle the population to avoid positional bias.
 *   4. Override the minimum set of individuals needed to reach the target.
 *   The stability parameter controls how tightly the target is enforced;
 *   the noise parameter allows residual variance even at high stability.
 *
 * @returns {Array} [{crime: boolean, overridden: boolean}, ...]
 */
function simulateYear() {
  const p      = S.crimeProb;
  const N      = S.population;
  const target = Math.round(N * p);

  // Generate independent random outcomes for every person
  const pop = Array.from({ length: N }, () => ({
    crime:      Math.random() < p,
    overridden: false,
  }));

  if (S.mode === 'freeWill') return pop;

  // ── SOCIAL DETERMINISM ──────────────────────────────────────────
  // Allow noise proportional to (1 − stability). This means even in
  // determinism mode, the exact target can vary slightly — controlled
  // by how tight the system is.
  const noiseMag    = Math.round(N * S.noiseLevel * (1 - S.stability) * 0.5);
  const noisyTarget = target + Math.round((Math.random() * 2 - 1) * noiseMag);
  const clampedT    = Math.max(0, Math.min(N, noisyTarget));

  const actual = pop.filter(x => x.crime).length;
  const delta  = actual - clampedT;       // >0 = too many crimes; <0 = too few

  if (delta === 0) return pop;

  // Shuffle to randomly select which individuals get overridden
  shuffle(pop);

  if (delta > 0) {
    // Over budget: system removes crimes (converts criminals → innocent)
    let done = 0;
    for (const person of pop) {
      if (done >= delta) break;
      if (person.crime) { person.crime = false; person.overridden = true; done++; }
    }
  } else {
    // Under budget: system adds crimes (converts innocent → criminal)
    let done = 0;
    for (const person of pop) {
      if (done >= -delta) break;
      if (!person.crime) { person.crime = true; person.overridden = true; done++; }
    }
  }

  return pop;
}

// ----------------------------------------------------------------
// 4. GRID RENDERING
// ----------------------------------------------------------------

const MAX_DOTS = 600; // max dots to render for performance

/**
 * Draw the population grid on canvas.
 * - Dark blue  = innocent
 * - Deep red   = committed a crime (free will)
 * - Amber      = outcome was overridden by the system
 */
function renderGrid() {
  const canvas = document.getElementById('grid-canvas');
  const ctx    = canvas.getContext('2d');
  const W      = canvas.parentElement.clientWidth - 28;
  const H      = 220;
  canvas.width  = W;
  canvas.height = H;

  ctx.fillStyle = '#09090f';
  ctx.fillRect(0, 0, W, H);

  // Determine the display population (sample if too large)
  const raw  = S.pop.length > 0 ? S.pop
    : Array.from({ length: Math.min(S.population, MAX_DOTS) }, () => ({ crime: false, overridden: false }));
  const disp = raw.length > MAX_DOTS
    ? Array.from({ length: MAX_DOTS }, (_, i) => raw[Math.floor(i * raw.length / MAX_DOTS)])
    : raw;
  const D = disp.length;

  // Compute grid layout
  const aspect = W / H;
  const cols   = Math.ceil(Math.sqrt(D * aspect));
  const rows   = Math.ceil(D / cols);
  const cellW  = W / cols;
  const cellH  = H / rows;
  const r      = Math.max(1.5, Math.min(cellW, cellH) * 0.34);

  for (let i = 0; i < D; i++) {
    const { crime, overridden } = disp[i];
    const x = cellW * (i % cols) + cellW / 2;
    const y = cellH * Math.floor(i / cols) + cellH / 2;

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);

    if (overridden) {
      ctx.fillStyle   = '#b07020';
      ctx.shadowColor = 'rgba(176,112,32,0.55)';
      ctx.shadowBlur  = 7;
    } else if (crime) {
      ctx.fillStyle   = '#8a2020';
      ctx.shadowColor = 'rgba(138,32,32,0.55)';
      ctx.shadowBlur  = 5;
    } else {
      ctx.fillStyle   = '#162038';
      ctx.shadowBlur  = 0;
    }

    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Sampling note
  if (raw.length > MAX_DOTS) {
    ctx.fillStyle  = 'rgba(90,96,128,0.65)';
    ctx.font       = `9px 'IBM Plex Mono', monospace`;
    ctx.textAlign  = 'right';
    ctx.fillText(`showing ${MAX_DOTS} of ${raw.length}`, W - 4, H - 4);
  }
}

// ----------------------------------------------------------------
// 5. CHART RENDERING
// ----------------------------------------------------------------

/**
 * Draw the time-series line chart on canvas.
 * Shows: actual crimes/year (red), target line (dashed blue),
 *        ±1σ binomial confidence band (shaded).
 */
function renderChart() {
  const canvas = document.getElementById('chart-canvas');
  const ctx    = canvas.getContext('2d');
  const W      = canvas.parentElement.clientWidth - 28;
  const H      = 180;
  canvas.width  = W;
  canvas.height = H;

  const pad = { top: 14, right: 14, bottom: 30, left: 44 };
  const pW  = W - pad.left - pad.right;
  const pH  = H - pad.top  - pad.bottom;

  ctx.fillStyle = '#09090f';
  ctx.fillRect(0, 0, W, H);

  const data   = S.data;
  const target = Math.round(S.population * S.crimeProb);
  const σ      = Math.sqrt(S.population * S.crimeProb * (1 - S.crimeProb));

  // Determine Y-axis ceiling
  const dataMax = data.length ? Math.max(...data.map(d => d.crimes)) : target;
  const yMax    = Math.max(Math.ceil((Math.max(dataMax, target + σ * 2.5)) / 5) * 5, 5);

  // Coordinate helpers
  const toX = yr  => pad.left + (yr / S.maxYears) * pW;
  const toY = val => pad.top  + pH * (1 - Math.max(0, Math.min(val, yMax)) / yMax);

  // ── grid lines ─────────────────────────────────────────────────
  ctx.strokeStyle = '#13142a';
  ctx.lineWidth   = 1;
  for (let i = 1; i <= 4; i++) {
    const y = pad.top + pH * i / 4;
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(pad.left + pW, y); ctx.stroke();
  }

  // ── confidence band ────────────────────────────────────────────
  ctx.fillStyle = 'rgba(46,74,122,0.14)';
  ctx.beginPath();
  ctx.moveTo(pad.left, toY(target + σ));
  ctx.lineTo(pad.left + pW, toY(target + σ));
  ctx.lineTo(pad.left + pW, toY(Math.max(0, target - σ)));
  ctx.lineTo(pad.left,      toY(Math.max(0, target - σ)));
  ctx.closePath();
  ctx.fill();

  // ── target dashed line ─────────────────────────────────────────
  ctx.strokeStyle = '#2e4a7a';
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(pad.left, toY(target));
  ctx.lineTo(pad.left + pW, toY(target));
  ctx.stroke();
  ctx.setLineDash([]);

  // ── actual crimes line ─────────────────────────────────────────
  if (data.length > 0) {
    ctx.strokeStyle = '#993030';
    ctx.lineWidth   = 2;
    ctx.beginPath();
    data.forEach((d, i) => {
      const x = toX(d.year);
      const y = toY(d.crimes);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Dots — amber if any overrides occurred that year
    data.forEach(d => {
      const x = toX(d.year);
      const y = toY(d.crimes);
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = d.overridden > 0 ? '#b07020' : '#993030';
      ctx.fill();
    });
  }

  // ── axes ───────────────────────────────────────────────────────
  ctx.strokeStyle = '#1a1c38';
  ctx.lineWidth   = 1;
  // Y axis
  ctx.beginPath(); ctx.moveTo(pad.left, pad.top); ctx.lineTo(pad.left, pad.top + pH); ctx.stroke();
  // X axis
  ctx.beginPath(); ctx.moveTo(pad.left, pad.top + pH); ctx.lineTo(pad.left + pW, pad.top + pH); ctx.stroke();

  // Y-axis labels
  ctx.fillStyle  = '#4a5070';
  ctx.font       = `9px 'IBM Plex Mono', monospace`;
  ctx.textAlign  = 'right';
  for (let i = 0; i <= 4; i++) {
    const val = Math.round(yMax * i / 4);
    const y   = pad.top + pH - pH * i / 4;
    ctx.fillText(val, pad.left - 5, y + 3);
  }

  // X-axis labels
  ctx.textAlign = 'center';
  const numXLabels = Math.min(6, S.maxYears);
  for (let i = 0; i <= numXLabels; i++) {
    const yr = Math.round(S.maxYears * i / numXLabels);
    const x  = pad.left + pW * i / numXLabels;
    ctx.fillText(yr, x, pad.top + pH + 16);
  }

  // X-axis title
  ctx.fillStyle = '#2e3050';
  ctx.fillText('Year', pad.left + pW / 2, pad.top + pH + 27);
}

// ----------------------------------------------------------------
// 6. UI UPDATES
// ----------------------------------------------------------------

/** Update the statistics panel after each year. */
function updateStats() {
  const latest = S.data[S.data.length - 1];
  const target = Math.round(S.population * S.crimeProb);
  const { mean, std } = stats(S.data.map(d => d.crimes));

  document.getElementById('st-year').textContent   = S.year || '—';
  document.getElementById('lbl-year').textContent  = S.year || '0';

  if (latest) {
    document.getElementById('st-crimes').textContent = latest.crimes;
    document.getElementById('st-target').textContent = `target: ${target}`;
    document.getElementById('st-avg').textContent    = mean.toFixed(1);
    document.getElementById('st-std').textContent    = std.toFixed(1);

    // Overridden stat (determinism mode only)
    const ovRow = document.getElementById('st-ov-row');
    if (S.mode === 'determinism') {
      ovRow.style.display = 'block';
      document.getElementById('st-ov').textContent = latest.overridden;
    } else {
      ovRow.style.display = 'none';
    }

    // Override notice above/below grid
    const notice = document.getElementById('ov-notice');
    const ovText = document.getElementById('ov-text');
    if (S.mode === 'determinism' && latest.overridden > 0) {
      notice.classList.add('show');
      ovText.textContent = `System override active — ${latest.overridden} outcome${latest.overridden !== 1 ? 's' : ''} adjusted this year`;
    } else {
      notice.classList.remove('show');
    }
  }
}

/** Update the live italic sentence at the top of the viz panel. */
function updateSentence() {
  const latest = S.data[S.data.length - 1];
  if (!latest) return;

  const lines = S.mode === 'freeWill' ? LINES_FREE : LINES_DET;
  const text  = lines[lineIdx % lines.length](
    S.year, latest.crimes,
    Math.round(S.population * S.crimeProb),
    latest.overridden
  );
  lineIdx++;

  const el = document.getElementById('sentence');
  el.classList.add('fade');
  setTimeout(() => { el.textContent = text; el.classList.remove('fade'); }, 260);
}

/** Update all mode-dependent UI (buttons, labels, border color). */
function updateModeUI() {
  const free = S.mode === 'freeWill';

  document.getElementById('btn-free').className = `mode-btn ${free ? 'on-free' : ''}`;
  document.getElementById('btn-det').className  = `mode-btn ${!free ? 'on-det'  : ''}`;
  document.getElementById('stab-group').classList.toggle('show', !free);
  document.getElementById('st-ov-row').style.display = free ? 'none' : '';

  document.getElementById('mode-desc-text').textContent = free
    ? 'Each person independently decides based on probability. The aggregate pattern emerges from collective randomness.'
    : 'The system enforces a target crime count each year, overriding individual outcomes as needed to maintain statistical order.';

  // Live sentence border color signals mode
  document.getElementById('live-line').style.borderLeftColor = free
    ? 'var(--crime)' : 'var(--override)';
}

// ----------------------------------------------------------------
// 7. SIMULATION CONTROL
// ----------------------------------------------------------------

/** Advance the simulation by exactly one year. */
function advance() {
  if (S.year >= S.maxYears) {
    pause();
    const el = document.getElementById('sentence');
    el.classList.add('fade');
    setTimeout(() => {
      el.textContent = `Simulation complete. ${S.data.length} years on record. The pattern persists.`;
      el.classList.remove('fade');
    }, 260);
    return;
  }

  S.year++;
  S.pop = simulateYear();

  const crimes     = S.pop.filter(x => x.crime).length;
  const overridden = S.pop.filter(x => x.overridden).length;
  const target     = Math.round(S.population * S.crimeProb);

  S.data.push({ year: S.year, crimes, target, overridden });

  renderGrid();
  renderChart();
  updateStats();
  updateSentence();
}

function play() {
  if (S.year >= S.maxYears) reset();
  S.running = true;
  document.getElementById('btn-play').textContent = '⏸ Pause';
  document.getElementById('btn-play').classList.add('running');
  S.intervalId = setInterval(advance, SPEEDS[S.speedLevel]);
}

function pause() {
  S.running = false;
  clearInterval(S.intervalId);
  S.intervalId = null;
  document.getElementById('btn-play').textContent = '▶ Play';
  document.getElementById('btn-play').classList.remove('running');
}

function togglePlay() { S.running ? pause() : play(); }

function step() {
  if (S.running) pause();
  advance();
}

/** Full reset: clear all data and re-render empty canvases. */
function reset() {
  pause();
  S.year = 0;
  S.data = [];
  S.pop  = [];
  lineIdx = 0;

  // Reset stat display
  ['st-year','st-crimes','st-avg','st-std','st-ov'].forEach(id => {
    document.getElementById(id).textContent = '—';
  });
  document.getElementById('st-target').textContent = `target: ${Math.round(S.population * S.crimeProb)}`;
  document.getElementById('lbl-year').textContent = '0';
  document.getElementById('ov-notice').classList.remove('show');

  // Reset sentence
  const el = document.getElementById('sentence');
  el.classList.add('fade');
  setTimeout(() => {
    el.textContent = 'The simulation awaits. Each individual holds a probability. The aggregate is yet unknown.';
    el.classList.remove('fade');
  }, 260);

  renderGrid();
  renderChart();
}

/** Randomize parameters for exploration. */
function randomize() {
  pause();
  const pops    = [100, 200, 300, 500, 800, 1200];
  const probs   = [5, 8, 10, 12, 15, 20, 25, 30];
  const yrs     = [40, 60, 80, 100, 150];

  S.population = pops[Math.floor(Math.random() * pops.length)];
  S.crimeProb  = probs[Math.floor(Math.random() * probs.length)] / 100;
  S.maxYears   = yrs[Math.floor(Math.random() * yrs.length)];
  S.noiseLevel = Math.round(Math.random() * 80) / 100;
  S.stability  = 0.5 + Math.round(Math.random() * 50) / 100;

  // Sync sliders and labels
  syncControl('s-pop',   'v-pop',   S.population,                      v => v);
  syncControl('s-prob',  'v-prob',  Math.round(S.crimeProb * 100),     v => v + '%');
  syncControl('s-years', 'v-years', S.maxYears,                        v => v);
  syncControl('s-noise', 'v-noise', Math.round(S.noiseLevel * 100),    v => v + '%');
  syncControl('s-stab',  'v-stab',  Math.round(S.stability  * 100),    v => v + '%');

  reset();
}

/** Helper: update a slider and its display label. */
function syncControl(sliderId, labelId, value, fmt) {
  document.getElementById(sliderId).value  = value;
  document.getElementById(labelId).textContent = fmt(value);
}

// ----------------------------------------------------------------
// 8. CONTROLS SETUP
// ----------------------------------------------------------------

function setupControls() {
  // Mode buttons
  document.getElementById('btn-free').addEventListener('click', () => {
    S.mode = 'freeWill'; updateModeUI(); reset();
  });
  document.getElementById('btn-det').addEventListener('click', () => {
    S.mode = 'determinism'; updateModeUI(); reset();
  });

  // Sliders — bind value changes and reset on parameters that affect simulation shape
  document.getElementById('s-pop').addEventListener('input', e => {
    S.population = +e.target.value;
    document.getElementById('v-pop').textContent = S.population;
    reset();
  });
  document.getElementById('s-prob').addEventListener('input', e => {
    S.crimeProb = e.target.value / 100;
    document.getElementById('v-prob').textContent = e.target.value + '%';
    reset();
  });
  document.getElementById('s-years').addEventListener('input', e => {
    S.maxYears = +e.target.value;
    document.getElementById('v-years').textContent = S.maxYears;
    reset();
  });
  document.getElementById('s-noise').addEventListener('input', e => {
    S.noiseLevel = e.target.value / 100;
    document.getElementById('v-noise').textContent = e.target.value + '%';
  });
  document.getElementById('s-stab').addEventListener('input', e => {
    S.stability = e.target.value / 100;
    document.getElementById('v-stab').textContent = e.target.value + '%';
  });
  document.getElementById('s-speed').addEventListener('input', e => {
    S.speedLevel = +e.target.value;
    document.getElementById('v-speed').textContent = SPEED_NAMES[S.speedLevel];
    if (S.running) {
      clearInterval(S.intervalId);
      S.intervalId = setInterval(advance, SPEEDS[S.speedLevel]);
    }
  });

  // Buttons
  document.getElementById('btn-play').addEventListener('click',  togglePlay);
  document.getElementById('btn-step').addEventListener('click',  step);
  document.getElementById('btn-reset').addEventListener('click', reset);
  document.getElementById('btn-rand').addEventListener('click',  randomize);
}

// Re-render on window resize
let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { renderGrid(); renderChart(); }, 140);
});

// ----------------------------------------------------------------
// 9. INIT
// ----------------------------------------------------------------
function init() {
  setupControls();
  updateModeUI();
  renderGrid();
  renderChart();
}

document.addEventListener('DOMContentLoaded', init);

// ----------------------------------------------------------------
// INTRO STEPPER
// ----------------------------------------------------------------
(function () {
  const TOTAL = 4;
  let current = 1;

  const overlay   = document.getElementById('intro');
  const app       = document.getElementById('app');
  const nextBtn   = document.getElementById('intro-next');
  const backBtn   = document.getElementById('intro-back');

  function goTo(n) {
    // Hide current step
    document.getElementById(`step-${current}`).classList.remove('active');
    document.getElementById(`idot-${current}`).classList.remove('on');

    current = n;

    // Show new step
    const stepEl = document.getElementById(`step-${current}`);
    stepEl.classList.add('active');
    // Re-trigger animation by cloning
    stepEl.style.animation = 'none';
    void stepEl.offsetWidth;
    stepEl.style.animation = '';

    document.getElementById(`idot-${current}`).classList.add('on');

    // Update back button
    if (current <= 1) {
      backBtn.classList.add('hidden');
    } else {
      backBtn.classList.remove('hidden');
    }

    // Update next button on final step
    if (current === TOTAL) {
      nextBtn.textContent = 'Enter the Simulation →';
      nextBtn.classList.add('enter');
    } else {
      nextBtn.textContent = 'Next →';
      nextBtn.classList.remove('enter');
    }
  }

  nextBtn.addEventListener('click', () => {
    if (current < TOTAL) {
      goTo(current + 1);
    } else {
      // Dismiss intro and reveal app
      overlay.classList.add('exit');
      overlay.addEventListener('transitionend', () => {
        overlay.style.display = 'none';
      }, { once: true });
      app.style.display = 'block';
      // Re-render canvases now that they are visible and have layout
      renderGrid();
      renderChart();
    }
  });

  backBtn.addEventListener('click', () => {
    if (current > 1) goTo(current - 1);
  });

  // Allow keyboard navigation
  document.addEventListener('keydown', e => {
    if (overlay.style.display === 'none') return;
    if (e.key === 'ArrowRight' || e.key === 'Enter') nextBtn.click();
    if (e.key === 'ArrowLeft')                        backBtn.click();
  });
}());
