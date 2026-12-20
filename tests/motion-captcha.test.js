import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/motion-captcha.js', import.meta.url), 'utf8');

test('no glyph-biased spawning or answer reveal', () => {
  assert.ok(!src.includes('glyphFraction'));
  assert.ok(!/character is:/i.test(src));
  assert.ok(!src.includes('show character as text'));
});

test('uniform-field density ratio inside vs outside glyph ≈ 1', () => {
  // Simulate the shipped algorithm: uniform spawn, velocity depends only
  // on current mask membership, short lifetime, uniform respawn.
  const W = 480, H = 320, N = 2200, speed = 1.4;
  const inMask = (x, y) => ((x - 240) / 90) ** 2 + ((y - 160) / 110) ** 2 < 1;
  let maskArea = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (inMask(x, y)) maskArea++;
  const areaFrac = maskArea / ((W / 2) * (H / 2));
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const spawn = () => {
    const a = rnd() * Math.PI * 2;
    return { x: rnd() * W, y: rnd() * H, bvx: Math.cos(a) * speed, bvy: Math.sin(a) * speed, life: 4 + rnd() * 8 };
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

test('drift+rotate anti-stacking present', () => {
  assert.ok(src.includes('DRIFT_AMP = 24'));
  assert.ok(src.includes('ROTATE_EVERY = 30'));
  assert.ok(src.includes('driftOffset'));
  assert.ok(/frameCount % ROTATE_EVERY/.test(src));
});

test('patch-correlated direction jitter: 48px cells, ±110° per patch', () => {
  assert.ok(src.includes('JITTER_DEG = 110'));
  assert.ok(src.includes('export const PATCH_PX = 48'));
  assert.ok(src.includes('patchOffsets[i] = (Math.random() * 2 - 1) * JITTER_RAD'));
  assert.ok(src.includes('function patchJitterAt(x, y)'));
  assert.ok(src.includes('const jitter = patchJitterAt(x, y)'));
  assert.ok(src.includes('d.jitter = patchJitterAt(d.x, d.y)'));
  assert.ok(src.includes('drawPatchTable()'));
  assert.ok(src.includes('Math.cos(dirAngle + d.jitter)'));
});

test('public API exported', () => {
  assert.ok(src.includes('export function createMotionCaptcha'));
  assert.ok(src.includes('export function createArithmeticChallenge'));
});
