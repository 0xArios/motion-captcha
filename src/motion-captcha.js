// Motion CAPTCHA — random-dot kinematogram prototype.
//
// Dots inside the glyph mask move coherently; background dots move randomly.
// The character exists only in motion: any single frame is uniform noise
// (uniform spatial density everywhere — only velocity differs).
//
// Anti-stacking: the glyph centre drifts slowly (±24px) and the coherent
// direction rotates every 30 frames, so stacking/averaging many frames or
// averaging a velocity field smears the glyph instead of revealing it.
// Short dot lifetimes (4–12 frames) make naive trajectory / optical-flow
// isolation noisier.
// Patch-correlated direction jitter (Round 2): the canvas is divided into
// 48px cells; each cell owns a uniform ±110° offset drawn once per
// challenge, and a coherent dot takes the offset of the cell it spawns in
// (refreshed from its current cell whenever the global direction rotates
// every 30 frames). Neighbouring signal dots therefore share one exact
// velocity, so cone selection and global log-likelihood weighting see
// correlated evidence instead of independent per-dot draws. The marginal
// per-dot distribution is unchanged (uniform ±110°, mean resultant 0.49,
// effective coherence = coherence × 0.49), which is what human motion
// grouping integrates. Honest limits (Rounds 1–2, 2026-12-20): a
// distribution-aware weighted attacker and longer captures still recover
// much of the glyph in simulation, and a local motion-energy attacker is
// measurably stronger against patches than against per-dot jitter.
//
// Client-side only. This is a research prototype, NOT production security:
// the answer necessarily lives in client memory. See README for measured
// agent-test results and honest limits. Prior art: CHAMSIN (2019).

export const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const LEVELS = {
  easy:   { dots: 1600, speed: 1.0, coherence: 1.0 },
  medium: { dots: 2200, speed: 1.4, coherence: 0.85 },
  hard:   { dots: 3000, speed: 1.8, coherence: 0.65 },
};

// Matched palette: glyph and noise dots share colours; no near-black dots
// that could read as static text in a single frame.
export const PALETTE = ['#f5f5f5', '#d9d9d9', '#bfbfbf', '#e8e8e8', '#cccccc'];

export const DRIFT_AMP = 24;
export const ROTATE_EVERY = 30;
// Direction-jitter half-width (degrees), drawn per patch (not per dot).
// Mean resultant length for ±110° is sin(110°rad)/(110°rad) ≈ 0.49, so
// effective coherence stays ≈0.49 easy / 0.42 medium / 0.32 hard
// (readability floor, unchanged from Round 1).
export const JITTER_DEG = 110;
const JITTER_RAD = (JITTER_DEG * Math.PI) / 180;
// Patch-correlated jitter cell size (px). Lookup is two divisions per
// spawn/rotation assignment over a 10×7 table for a 480×320 canvas —
// negligible per-frame cost on a phone.
export const PATCH_PX = 48;

/**
 * Create a motion CAPTCHA on a canvas.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [opts]
 * @param {'easy'|'medium'|'hard'} [opts.difficulty='medium']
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
  const W = opts.width ?? 480;
  const H = opts.height ?? 320;
  const chars = opts.chars ?? CHARS;
  const palette = opts.palette ?? PALETTE;
  const background = opts.background ?? '#111';
  const ctx = canvas.getContext('2d');

  let difficulty = LEVELS[opts.difficulty] ? opts.difficulty : 'medium';
  let answer = '';
  let dots = [];
  let mask = null;
  let raf = null;
  let paused = false;
  let destroyed = false;
  let frameCount = 0;
  let driftPhaseX = 0, driftPhaseY = 0;
  let dirVx = 0, dirVy = 0;
  let dirAngle = 0;
  const PATCH_COLS = Math.ceil(W / PATCH_PX);
  const PATCH_ROWS = Math.ceil(H / PATCH_PX);
  let patchOffsets = null;

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  function fitCanvas() {
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const cssW = Math.min(canvas.clientWidth || W, W);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssW * (H / W) * dpr);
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
    octx.font = `bold ${Math.round(H * 0.75)}px Arial, sans-serif`;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    // soft outline pass widens the glyph slightly for coherent grouping
    octx.strokeStyle = 'rgba(255,255,255,0.55)';
    octx.lineWidth = 6;
    octx.strokeText(char, W / 2, H / 2 + 8);
    octx.fillText(char, W / 2, H / 2 + 8);
    return octx.getImageData(0, 0, W, H).data;
  }

  function driftOffset() {
    return {
      dx: Math.sin(driftPhaseX) * DRIFT_AMP,
      dy: Math.sin(driftPhaseY) * (DRIFT_AMP * 0.66),
    };
  }
  function inMask(x, y) {
    const { dx, dy } = driftOffset();
    const xi = Math.max(0, Math.min(W - 1, (x - dx) | 0));
    const yi = Math.max(0, Math.min(H - 1, (y - dy) | 0));
    return mask[(yi * W + xi) * 4] > 128;
  }

  // One offset table per challenge: cell (cx,cy) of a ceil(W/48)×ceil(H/48)
  // grid, each entry uniform ±JITTER_RAD.
  function drawPatchTable() {
    patchOffsets = new Float32Array(PATCH_COLS * PATCH_ROWS);
    for (let i = 0; i < patchOffsets.length; i++) {
      patchOffsets[i] = (Math.random() * 2 - 1) * JITTER_RAD;
    }
  }
  function patchJitterAt(x, y) {
    const cx = Math.min(PATCH_COLS - 1, Math.max(0, (x / PATCH_PX) | 0));
    const cy = Math.min(PATCH_ROWS - 1, Math.max(0, (y / PATCH_PX) | 0));
    return patchOffsets[cy * PATCH_COLS + cx];
  }

  function spawn(level) {
    const a = Math.random() * Math.PI * 2;
    const coherent = Math.random() < level.coherence;
    const x = Math.random() * W;
    const y = Math.random() * H;
    // Patch-correlated jitter: take the offset of the spawn cell, keep it
    // for the dot's lifetime, refresh it from the dot's current cell when
    // the global direction rotates.
    const jitter = patchJitterAt(x, y);
    // Uniform spawn over the whole canvas — never biased toward the glyph.
    // Density inside the glyph equals density outside by construction.
    return {
      x,
      y,
      coherent,
      jitter,
      cvx: coherent ? Math.cos(dirAngle + jitter) * level.speed : Math.cos(a) * level.speed,
      cvy: coherent ? Math.sin(dirAngle + jitter) * level.speed : Math.sin(a) * level.speed,
      bvx: Math.cos(a) * level.speed,
      bvy: Math.sin(a) * level.speed,
      // Short lifetime: re-randomised every few frames.
      life: 4 + Math.random() * 8,
      color: palette[Math.floor(Math.random() * palette.length)],
    };
  }

  function drawOnce() {
    const sx = canvas.width / W, sy = canvas.height / H;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const d of dots) {
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x * sx, d.y * sy, 2.4 * sx, 2.4 * sy);
    }
  }

  function frame() {
    raf = null;
    if (paused || destroyed || (typeof document !== 'undefined' && document.hidden)) return;
    const level = LEVELS[difficulty];
    frameCount++;
    driftPhaseX += 0.011;
    driftPhaseY += 0.0073;
    if (frameCount % ROTATE_EVERY === 0) {
      const dir = Math.random() * Math.PI * 2;
      dirAngle = dir;
      dirVx = Math.cos(dir) * level.speed;
      dirVy = Math.sin(dir) * level.speed;
      for (const d of dots) if (d.coherent) {
        d.jitter = patchJitterAt(d.x, d.y);
        d.cvx = Math.cos(dirAngle + d.jitter) * level.speed;
        d.cvy = Math.sin(dirAngle + d.jitter) * level.speed;
      }
    }
    const sx = canvas.width / W, sy = canvas.height / H;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const d of dots) {
      const inside = inMask(d.x, d.y);
      d.x += inside ? d.cvx : d.bvx;
      d.y += inside ? d.cvy : d.bvy;
      if (--d.life <= 0 || d.x < 0 || d.x >= W || d.y < 0 || d.y >= H) {
        Object.assign(d, spawn(level));
      }
      // Every dot draws every frame, same size and palette: static density
      // is uniform inside and outside the glyph.
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x * sx, d.y * sy, 2.4 * sx, 2.4 * sy);
    }
    raf = requestAnimationFrame(frame);
  }

  function startLoop() {
    if (!raf && !paused && !destroyed) raf = requestAnimationFrame(frame);
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  function onVisibility() {
    if (document.hidden) stopLoop();
    else startLoop();
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }

  function newChallenge(nextDifficulty) {
    if (nextDifficulty && LEVELS[nextDifficulty]) difficulty = nextDifficulty;
    const level = LEVELS[difficulty];
    answer = chars[Math.floor(Math.random() * chars.length)];
    mask = buildMask(answer);
    const dir = Math.random() * Math.PI * 2;
    dirAngle = dir;
    dirVx = Math.cos(dir) * level.speed;
    dirVy = Math.sin(dir) * level.speed;
    frameCount = 0;
    driftPhaseX = Math.random() * Math.PI * 2;
    driftPhaseY = Math.random() * Math.PI * 2;
    drawPatchTable();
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
    destroy() {
      destroyed = true;
      stopLoop();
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
