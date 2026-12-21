// Motion CAPTCHA — random-dot kinematogram prototype (Astra Phase 1).
//
// Dots inside the glyph mask move coherently; background dots move randomly.
// The character exists only in motion. Spawning is uniform over the canvas,
// but uniform spawn is NOT a guarantee of uniform frame density: short
// lifetimes and velocity-dependent mask membership produce a small, measured
// frame-density excess (historical simulation ratio 1.053 inside/outside).
//
// Astra Phase 1 (readability first, 2026-12-21): patch jitter and direction
// jitter are removed entirely (0 degrees). The shipped default is the
// readable Candidate B configuration below, at coherence 1.00. Fixed-
// timestep simulation at 60Hz decouples motion from display refresh rate.
//
// Client-side only. This is a motion-perception experiment, NOT a security
// barrier: the answer necessarily lives in client memory. Any server
// verification is a later, separately gated phase. See README for measured
// historical results and honest limits. Prior art: CHAMSIN (2019).

export const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Fixed-timestep simulation: 60 updates per second of wall-clock time,
// regardless of requestAnimationFrame callback rate (30/60/90/120Hz...).
export const SIM_HZ = 60;
export const SIM_DT_MS = 1000 / SIM_HZ;
export const MAX_CATCHUP_STEPS = 3;

// Candidate B defaults (the readable default).
export const CANDIDATE_B = Object.freeze({
  width: 480,
  height: 320,
  dots: 2200,
  dotSize: 2.8,
  speed: 84, // px per second
  speedPxPerSecond: 84,
  coherence: 1.0,
  jitterDeg: 0,
  lifetimeMinUpdates: 8,
  lifetimeMaxUpdates: 16,
  directionDurationMs: 900,
  driftX: 8,
  driftY: 5.28,
  glyphPx: 240,
  strokePx: 6,
});

// Only the readable level is shipped in Phase 1. Medium (candidate
// coherence 0.90) and hard (candidate coherence 0.75) are documented as
// pending owner verification and are intentionally NOT present in LEVELS.
export const LEVELS = Object.freeze({
  easy: Object.freeze({ label: 'Readable', dots: 2200, speed: 84, coherence: 1.0 }),
  readable: Object.freeze({ label: 'Readable', dots: 2200, speed: 84, coherence: 1.0 }),
});

// Matched palette: glyph and noise dots share colours; no near-black dots
// that could read as static text in a single frame.
export const PALETTE = ['#f5f5f5', '#d9d9d9', '#bfbfbf', '#e8e8e8', '#cccccc'];

export const DRIFT_AMP = 8; // +/-8px horizontal per update-set drift
export const DRIFT_AMP_X = 8;
export const DRIFT_AMP_Y = 5.28; // +/-5.28px vertical
export const DIRECTION_DURATION_MS = 900;
export const ROTATE_EVERY = Math.round((DIRECTION_DURATION_MS / 1000) * SIM_HZ); // 54 updates
export const DOT_SIZE = 2.8;
export const LIFETIME_MIN_UPDATES = 8;
export const LIFETIME_MAX_UPDATES = 16;
export const GLYPH_PX = 240;
export const STROKE_PX = 6;
export const JITTER_DEG = 0;

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Fixed-timestep accumulator.
 * advance(nowMs) -> number of 60Hz simulation steps to run for this callback
 * (0..MAX_CATCHUP_STEPS). Excess time beyond the catch-up cap is discarded
 * so a long stall cannot cause a spiral of death. reset() clears the
 * accumulator and the timestamp baseline; call it on pause and on
 * visibility changes so paused/hidden time never turns into motion steps.
 */
export function createFixedTimestep() {
  let accumulatorMs = 0;
  let lastMs = null;
  let totalSteps = 0;
  return {
    advance(nowMs) {
      if (lastMs === null) { lastMs = nowMs; return 0; }
      let elapsedMs = nowMs - lastMs;
      lastMs = nowMs;
      if (!(elapsedMs > 0)) elapsedMs = 0;
      accumulatorMs += elapsedMs;
      let steps = 0;
      while (accumulatorMs >= SIM_DT_MS - 1e-9 && steps < MAX_CATCHUP_STEPS) {
        accumulatorMs -= SIM_DT_MS;
        if (accumulatorMs < 0 && accumulatorMs > -1e-6) accumulatorMs = 0;
        steps++;
        totalSteps++;
      }
      if (accumulatorMs >= SIM_DT_MS) accumulatorMs = 0; // discard beyond cap
      return steps;
    },
    reset(nowMs) {
      accumulatorMs = 0;
      lastMs = typeof nowMs === 'number' ? nowMs : null;
    },
    get totalSteps() { return totalSteps; },
    get accumulatorMs() { return accumulatorMs; },
  };
}

/** Pure helper (used by tests): steps produced by durationSeconds of
 * callbacks at callbackHz, starting at startMs. */
export function countSimulationSteps(callbackHz, durationSeconds = 10, startMs = 0) {
  const ts = createFixedTimestep();
  const intervalMs = 1000 / callbackHz;
  const callbacks = Math.round(callbackHz * durationSeconds);
  for (let i = 0; i <= callbacks; i++) ts.advance(startMs + i * intervalMs);
  return ts.totalSteps;
}

/**
 * Create a motion CAPTCHA on a canvas.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [opts]
 * @param {'easy'|'readable'} [opts.difficulty='easy'] shipped levels only;
 *        'medium'/'hard' are pending owner verification and are rejected.
 * @param {number} [opts.width=480]   logical width
 * @param {number} [opts.height=320]  logical height
 * @param {string} [opts.chars]       character set to draw from
 * @param {string[]} [opts.palette]
 * @param {string} [opts.background='#111']
 * @param {boolean} [opts.respectReducedMotion=true] start paused if the
 *        user prefers reduced motion
 * @param {(ok:boolean)=>void} [opts.onVerify]
 * @returns {{verify:(guess:string)=>boolean, newChallenge:(difficulty?:string)=>void,
 *            setDifficulty:(difficulty:string)=>void, pause:()=>void,
 *            resume:()=>void, isPaused:()=>boolean, destroy:()=>void}}
 */
export function createMotionCaptcha(canvas, opts = {}) {
  if (!canvas || typeof canvas !== 'object' || typeof canvas.getContext !== 'function') {
    throw new TypeError('createMotionCaptcha: canvas with getContext() is required');
  }
  if (!opts || typeof opts !== 'object') {
    throw new TypeError('createMotionCaptcha: opts must be an object');
  }
  const widthOpt = opts.width ?? CANDIDATE_B.width;
  const heightOpt = opts.height ?? CANDIDATE_B.height;
  if (typeof widthOpt !== 'number' || !Number.isFinite(widthOpt) || widthOpt <= 0) {
    throw new TypeError('createMotionCaptcha: width must be a positive finite number');
  }
  if (typeof heightOpt !== 'number' || !Number.isFinite(heightOpt) || heightOpt <= 0) {
    throw new TypeError('createMotionCaptcha: height must be a positive finite number');
  }
  const W = Math.round(widthOpt);
  const H = Math.round(heightOpt);
  const chars = opts.chars ?? CHARS;
  if (typeof chars !== 'string' || chars.length === 0) {
    throw new TypeError('createMotionCaptcha: chars must be a non-empty string');
  }
  const palette = opts.palette ?? PALETTE;
  if (!Array.isArray(palette) || palette.length === 0 || palette.some((c) => typeof c !== 'string' || !c)) {
    throw new TypeError('createMotionCaptcha: palette must be a non-empty array of colour strings');
  }
  const difficultyOpt = opts.difficulty ?? 'easy';
  if (typeof difficultyOpt !== 'string' || !hasOwn(LEVELS, difficultyOpt)) {
    throw new RangeError(`createMotionCaptcha: unknown difficulty ${String(difficultyOpt)}; shipped levels are own properties of LEVELS (easy/readable); medium/hard pending owner verification`);
  }
  const background = opts.background ?? '#111';
  if (typeof background !== 'string' || !background) {
    throw new TypeError('createMotionCaptcha: background must be a non-empty string');
  }
  if (opts.onVerify !== undefined && typeof opts.onVerify !== 'function') {
    throw new TypeError('createMotionCaptcha: onVerify must be a function');
  }
  const ctx = canvas.getContext('2d');

  let difficulty = difficultyOpt;
  let answer = '';
  let dots = [];
  let mask = null;
  let raf = null;
  let paused = false;
  let destroyed = false;
  let updateCount = 0;
  let driftPhaseX = 0, driftPhaseY = 0;
  let dirAngle = 0;
  const timestep = createFixedTimestep();

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  function fitCanvas() {
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const cssW = Math.min(canvas.clientWidth || W, W);
    const nextW = Math.round(cssW * dpr);
    const nextH = Math.round(cssW * (H / W) * dpr);
    // Do not assign dimensions when unchanged: assigning canvas.width clears
    // the bitmap, which would erase a stopped/paused challenge.
    if (canvas.width === nextW && canvas.height === nextH) return;
    canvas.width = nextW;
    canvas.height = nextH;
    // Redraw after resize so a stopped challenge survives the resize.
    if (dots.length) drawOnce();
  }
  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(fitCanvas);
    resizeObserver.observe(canvas);
  }
  fitCanvas();

  function buildMask(char) {
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const octx = off.getContext('2d');
    octx.fillStyle = '#000';
    octx.fillRect(0, 0, W, H);
    octx.fillStyle = '#fff';
    octx.font = `bold ${GLYPH_PX}px Arial, sans-serif`;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    // soft outline pass widens the glyph slightly for coherent grouping
    octx.strokeStyle = 'rgba(255,255,255,0.55)';
    octx.lineWidth = STROKE_PX;
    octx.strokeText(char, W / 2, H / 2 + 8);
    octx.fillText(char, W / 2, H / 2 + 8);
    return octx.getImageData(0, 0, W, H).data;
  }

  function driftOffset() {
    return {
      dx: Math.sin(driftPhaseX) * DRIFT_AMP_X,
      dy: Math.sin(driftPhaseY) * DRIFT_AMP_Y,
    };
  }
  function inMask(x, y, dx, dy) {
    const xi = Math.max(0, Math.min(W - 1, (x - dx) | 0));
    const yi = Math.max(0, Math.min(H - 1, (y - dy) | 0));
    return mask[(yi * W + xi) * 4] > 128;
  }

  function spawn(level) {
    const a = Math.random() * Math.PI * 2;
    const coherent = Math.random() < level.coherence;
    const x = Math.random() * W;
    const y = Math.random() * H;
    const stepSpeed = level.speed / SIM_HZ; // px per update
    // Uniform spawn over the whole canvas — never biased toward the glyph.
    // (Uniform spawn does not imply uniform frame density; see header.)
    return {
      x,
      y,
      coherent,
      cvx: coherent ? Math.cos(dirAngle) * stepSpeed : Math.cos(a) * stepSpeed,
      cvy: coherent ? Math.sin(dirAngle) * stepSpeed : Math.sin(a) * stepSpeed,
      bvx: Math.cos(a) * stepSpeed,
      bvy: Math.sin(a) * stepSpeed,
      // Lifetime in updates: 8--16 (Candidate B).
      life: LIFETIME_MIN_UPDATES + Math.random() * (LIFETIME_MAX_UPDATES - LIFETIME_MIN_UPDATES),
      color: palette[Math.floor(Math.random() * palette.length)],
    };
  }

  function drawOnce() {
    const sx = canvas.width / W, sy = canvas.height / H;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const d of dots) {
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x * sx, d.y * sy, DOT_SIZE * sx, DOT_SIZE * sy);
    }
  }

  // One fixed 60Hz simulation update. Drift is computed once per update,
  // not per dot.
  function stepSimulation() {
    const level = LEVELS[difficulty];
    const stepSpeed = level.speed / SIM_HZ;
    updateCount++;
    driftPhaseX += 0.011;
    driftPhaseY += 0.0073;
    if (updateCount % ROTATE_EVERY === 0) {
      dirAngle = Math.random() * Math.PI * 2;
      const cvx = Math.cos(dirAngle) * stepSpeed;
      const cvy = Math.sin(dirAngle) * stepSpeed;
      for (const d of dots) if (d.coherent) { d.cvx = cvx; d.cvy = cvy; }
    }
    const { dx, dy } = driftOffset(); // once per update
    for (const d of dots) {
      const inside = inMask(d.x, d.y, dx, dy);
      d.x += inside ? d.cvx : d.bvx;
      d.y += inside ? d.cvy : d.bvy;
      if (--d.life <= 0 || d.x < 0 || d.x >= W || d.y < 0 || d.y >= H) {
        Object.assign(d, spawn(level));
      }
    }
  }

  function frame(nowMs) {
    raf = null;
    if (paused || destroyed || (typeof document !== 'undefined' && document.hidden)) {
      timestep.reset();
      return;
    }
    const steps = timestep.advance(nowMs);
    for (let i = 0; i < steps; i++) stepSimulation();
    if (steps > 0) drawOnce();
    raf = requestAnimationFrame(frame);
  }

  function startLoop() {
    if (!raf && !paused && !destroyed) {
      timestep.reset();
      raf = requestAnimationFrame(frame);
    }
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    timestep.reset();
  }

  function onVisibility() {
    timestep.reset();
    if (document.hidden) stopLoop();
    else startLoop();
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }

  function newChallenge(nextDifficulty) {
    if (nextDifficulty !== undefined) {
      if (typeof nextDifficulty !== 'string' || !hasOwn(LEVELS, nextDifficulty)) {
        throw new RangeError(`newChallenge: unknown difficulty ${String(nextDifficulty)}; shipped levels are own properties of LEVELS (easy/readable)`);
      }
      difficulty = nextDifficulty;
    }
    const level = LEVELS[difficulty];
    answer = chars[Math.floor(Math.random() * chars.length)];
    mask = buildMask(answer);
    dirAngle = Math.random() * Math.PI * 2;
    updateCount = 0;
    driftPhaseX = Math.random() * Math.PI * 2;
    driftPhaseY = Math.random() * Math.PI * 2;
    dots = Array.from({ length: level.dots }, () => spawn(level));
    if ((opts.respectReducedMotion ?? true) && reducedMotion.matches && !paused) {
      paused = true;
    }
    if (paused) drawOnce(); else startLoop();
  }

  newChallenge();

  return {
    /** Check a guess. Returns true iff it matches the hidden character. */
    verify(guess) {
      const ok = typeof guess === 'string' && guess.trim().toUpperCase() === answer;
      if (opts.onVerify) opts.onVerify(ok);
      return ok;
    },
    newChallenge,
    setDifficulty(next) { newChallenge(next); },
    pause() { paused = true; stopLoop(); drawOnce(); },
    resume() { paused = false; startLoop(); },
    isPaused() { return paused; },
    getDifficulty() { return difficulty; },
    getParams() { return { ...CANDIDATE_B, difficulty, level: { ...LEVELS[difficulty] } }; },
    getSimulationSteps() { return timestep.totalSteps; },
    destroy() {
      destroyed = true;
      stopLoop();
      timestep.reset();
      if (resizeObserver) resizeObserver.disconnect();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    },
  };
}

/**
 * A separate non-motion fallback challenge (arithmetic). It never reveals
 * the motion character. This is a demo placeholder: a production system
 * needs a real, server-verified accessible alternative.
 */
export function createArithmeticChallenge() {
  const a = 3 + Math.floor(Math.random() * 12);
  const b = 3 + Math.floor(Math.random() * 12);
  return {
    question: `What is ${a} + ${b}?`,
    verify(guess) { return parseInt(String(guess).trim(), 10) === a + b; },
  };
}

export default createMotionCaptcha;
