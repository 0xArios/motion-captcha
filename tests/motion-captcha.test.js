import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CANDIDATE_B, LEVELS, createFixedTimestep, countSimulationSteps,
  SIM_HZ, MAX_CATCHUP_STEPS, ROTATE_EVERY, DIRECTION_DURATION_MS,
  DRIFT_AMP_X, DRIFT_AMP_Y, JITTER_DEG, createMotionCaptcha,
} from '../src/motion-captcha.js';

const src = readFileSync(new URL('../src/motion-captcha.js', import.meta.url), 'utf8');

test('no glyph-biased spawning or answer reveal', () => {
  assert.ok(!src.includes('glyphFraction'));
  assert.ok(!/character is:/i.test(src));
  assert.ok(!src.includes('show character as text'));
});

test('uniform spawn is not uniform frame density (ratio approx 1, measured sim)', () => {
  // Simulate shipped algorithm shape: uniform spawn, velocity depends only
  // on current mask membership, Candidate B lifetime 8-16 updates.
  // Uniform spawn does NOT guarantee uniform frame density; historical
  // measured ratio was 1.053. This sim asserts only the loose 0.9-1.1 band.
  const W = 480, H = 320, N = 2200, speed = 84 / 60;
  const inMask = (x, y) => ((x - 240) / 90) ** 2 + ((y - 160) / 110) ** 2 < 1;
  let maskArea = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (inMask(x, y)) maskArea++;
  const areaFrac = maskArea / ((W / 2) * (H / 2));
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const spawn = () => {
    const a = rnd() * Math.PI * 2;
    return { x: rnd() * W, y: rnd() * H, bvx: Math.cos(a) * speed, bvy: Math.sin(a) * speed, life: 8 + rnd() * 8 };
  };
  let dots = Array.from({ length: N }, spawn);
  let inside = 0, total = 0;
  for (let f = 0; f < 600; f++) {
    for (const d of dots) {
      const ins = inMask(d.x, d.y);
      if (f >= 100) { total++; if (ins) inside++; }
      d.x += ins ? speed : d.bvx;
      d.y += ins ? 0 : d.bvy;
      if (--d.life <= 0 || d.x < 0 || d.x >= W || d.y < 0 || d.y >= H) Object.assign(d, spawn());
    }
  }
  const densityRatio = (inside / total) / areaFrac / ((1 - inside / total) / (1 - areaFrac));
  console.log('density ratio inside/outside:', densityRatio.toFixed(3));
  assert.ok(densityRatio > 0.9 && densityRatio < 1.1, `ratio ${densityRatio}`);
});

test('drift+rotate anti-stacking present (Candidate B amplitudes/duration)', () => {
  assert.equal(DRIFT_AMP_X, 8);
  assert.equal(DRIFT_AMP_Y, 5.28);
  assert.equal(DIRECTION_DURATION_MS, 900);
  assert.equal(ROTATE_EVERY, 54); // 900ms at 60Hz updates
  assert.ok(src.includes('driftOffset'));
  assert.ok(/updateCount % ROTATE_EVERY/.test(src));
});

test('jitter removed entirely (0 degrees, no patch/direction jitter)', () => {
  assert.equal(JITTER_DEG, 0);
  assert.equal(CANDIDATE_B.jitterDeg, 0);
  assert.ok(!src.includes('PATCH_PX'));
  assert.ok(!src.includes('patchJitterAt'));
  assert.ok(!src.includes('patchOffsets'));
  assert.ok(!src.includes('drawPatchTable'));
  assert.ok(!src.includes('d.jitter'));
  assert.ok(!src.includes('dirAngle +'));
  assert.ok(!src.includes('dirVx'));
  assert.ok(!src.includes('dirVy'));
});

test('Candidate B defaults', () => {
  assert.deepEqual(
    {
      width: CANDIDATE_B.width, height: CANDIDATE_B.height, dots: CANDIDATE_B.dots,
      dotSize: CANDIDATE_B.dotSize, speed: CANDIDATE_B.speed, coherence: CANDIDATE_B.coherence,
      lifetimeMinUpdates: CANDIDATE_B.lifetimeMinUpdates, lifetimeMaxUpdates: CANDIDATE_B.lifetimeMaxUpdates,
      directionDurationMs: CANDIDATE_B.directionDurationMs, driftX: CANDIDATE_B.driftX,
      driftY: CANDIDATE_B.driftY, glyphPx: CANDIDATE_B.glyphPx, strokePx: CANDIDATE_B.strokePx,
    },
    {
      width: 480, height: 320, dots: 2200, dotSize: 2.8, speed: 84, coherence: 1.0,
      lifetimeMinUpdates: 8, lifetimeMaxUpdates: 16, directionDurationMs: 900,
      driftX: 8, driftY: 5.28, glyphPx: 240, strokePx: 6,
    },
  );
  assert.ok(src.includes('export const DOT_SIZE = 2.8'));
  assert.ok(src.includes('DOT_SIZE * sx'));
});

test('difficulty: only Readable (easy) shipped; medium/hard pending verification', () => {
  assert.ok(Object.prototype.hasOwnProperty.call(LEVELS, 'easy'));
  assert.ok(Object.prototype.hasOwnProperty.call(LEVELS, 'readable'));
  assert.ok(!Object.prototype.hasOwnProperty.call(LEVELS, 'medium'));
  assert.ok(!Object.prototype.hasOwnProperty.call(LEVELS, 'hard'));
  assert.equal(LEVELS.easy.label, 'Readable');
  assert.equal(LEVELS.easy.coherence, 1.0);
  assert.equal(LEVELS.easy.dots, 2200);
  assert.equal(LEVELS.easy.speed, 84);
});

test('fixed timestep: 10s callbacks at 30/60/90/120Hz each produce ~600 steps', () => {
  assert.equal(SIM_HZ, 60);
  assert.equal(MAX_CATCHUP_STEPS, 3);
  for (const hz of [30, 60, 90, 120]) {
    const steps = countSimulationSteps(hz, 10);
    console.log(`fixed timestep ${hz}Hz callbacks -> ${steps} steps in 10s`);
    assert.ok(Math.abs(steps - 600) <= 2, `${hz}Hz gave ${steps}, expected ~600`);
  }
});

test('fixed timestep: max 3 catch-up steps and reset clears accumulator/baseline', () => {
  const ts = createFixedTimestep();
  assert.equal(ts.advance(0), 0);
  assert.equal(ts.advance(1000), 3); // capped, excess discarded
  assert.equal(ts.totalSteps, 3);
  ts.reset();
  assert.equal(ts.advance(5000), 0); // baseline re-established, no burst
  assert.equal(ts.accumulatorMs, 0);
  assert.ok(src.includes('timestep.reset()'));
  assert.ok(/function onVisibility\(\)[\s\S]{0,200}timestep\.reset\(\)/.test(src));
});

test('drift computed once per update, not per dot', () => {
  assert.ok(src.includes('function inMask(x, y, dx, dy)'));
  assert.ok(src.includes('const { dx, dy } = driftOffset(); // once per update'));
  // one definition + one call site only
  assert.equal((src.match(/driftOffset\(\)/g) || []).length, 2);
});

test('canvas resize guard: unchanged dims not assigned, redraw after resize', () => {
  assert.ok(src.includes('if (canvas.width === nextW && canvas.height === nextH) return;'));
  assert.ok(src.includes('if (dots.length) drawOnce();'));
});

test('API validation: canvas, dims, chars, palette, difficulty own-property', () => {
  const fakeCanvas = { getContext: () => ({}) };
  assert.throws(() => createMotionCaptcha(null), TypeError);
  assert.throws(() => createMotionCaptcha({}), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { width: 0 }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { width: -5 }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { height: NaN }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { chars: '' }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { chars: 42 }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { palette: [] }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { palette: ['#fff', 3] }), TypeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { difficulty: 'medium' }), RangeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { difficulty: 'hard' }), RangeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { difficulty: 'toString' }), RangeError);
  assert.throws(() => createMotionCaptcha(fakeCanvas, { difficulty: 'constructor' }), RangeError);
});

test('public API exported', () => {
  assert.ok(src.includes('export function createMotionCaptcha'));
  assert.ok(src.includes('export function createArithmeticChallenge'));
  assert.ok(src.includes('export function createFixedTimestep'));
});
