# Motion CAPTCHA

A random-dot kinematogram CAPTCHA prototype: one letter or digit hidden in
moving dots, visible only through motion. A single frame is uniform noise.

**Live demo:** https://calmer-internet.vercel.app/tools/motion-captcha/
(the demo also lives in [`index.html`](index.html) in this repo)

> **Honest status:** research prototype, **not production security**. It is
> client-side only, so the answer necessarily lives in client memory and any
> script inspecting the page can bypass perception entirely. Measured agent
> tests below show exactly where earlier versions broke and what was fixed.
> Treat this as an experiment to measure, not a barrier to deploy as-is.

## How it works

- Dots inside the hidden character's mask move **coherently** (common fate);
  background dots move in random directions. Human visual grouping by common
  motion makes the character appear; no single frame contains the shape.
- **Uniform spatial density everywhere.** Glyph dots are a subset of a
  uniform field — same count per area, same size, same palette inside and
  outside the glyph. Only velocity differs. (Measured density ratio
  inside/outside ≈ **1.053**, test-asserted within 0.9–1.1.)
- **Short dot lifetimes** (4–12 frames, uniform respawn) so trajectories
  cannot be tracked long enough for naive optical-flow isolation.
- **Anti-stacking:** the glyph centre drifts slowly (±24px horizontal,
  ±16px vertical) and the coherent direction is re-randomised every
  30 frames, so stacking/averaging frames or averaging a velocity field
  smears the glyph away instead of revealing it.
- Difficulty levels change dot count, speed and coherence
  (Easy 1600 dots / Medium 2200 / Hard 3000).
- No server, no tracking, no cookies, no dependencies.

## Prior art

This is not a new idea. **CHAMSIN** (CaptcHA by caMouflaged StrINg, IEICE
Communications Express, 2019 —
https://www.jstage.jst.go.jp/article/comex/8/3/8_2018XBL0142/_article/-char/en)
proposed random-dot moving text over a random-dot background, readable in
motion and not when stopped. It was tested against the image-recognition
methods of its time, not modern AI vision models, and was never shipped as a
product. This repo is a modern open implementation plus honest measurements
against today's agents.

## Measured agent tests (2026-12-19)

Two AI agents were given the live page and a fixed protocol (10 challenges
per difficulty, record answer/correct/method, test attack routes explicitly).

### Manus — 1/30 blind

30 fresh challenges, one blind guess each: Easy 0/10, Medium 1/10,
Hard 0/10 — chance level. It could not recognise a character from the
moving dots. Single screenshot: fails. Frame stacking: no useful
reconstruction. Coarse optical flow (block matching): noisy direction
field, fails. Vision model route: not tested. It did find that the
accessibility fallback revealed the answer in plain text (see fixes).

### Gemini — broke v1 with a single screenshot

Gemini read the character from **one static frame** at all three
difficulties (Medium and Hard confirmed against ground truth). Cause: v1
spawned 55–62% of dots inside the glyph for readability, so dot density was
visibly higher inside the character — a spatial density leak that defeats
the whole premise. The plain-text fallback also revealed the answer
verbatim.

### Fixes shipped after those tests

1. **Density leak closed:** glyph-biased spawning removed; uniform field,
   every dot drawn every frame, same size/palette. Measured density ratio
   inside/outside = **1.053** (600-frame simulation; a test asserts
   0.9–1.1 so it cannot regress silently).
2. **Fallback no longer reveals:** the "show character as text" button is
   gone. The alternative is a separate arithmetic demo challenge, verified
   independently, that never discloses the motion answer.
3. **Short lifetimes:** 4–12 frames (was 20–60).

### Stacking attack (found by simulation, then mitigated)

Frame stacking — untested by both agents — was simulated against the
shipped algorithm: a single frame is clean, but stacking ~240 frames
(~4 seconds) made the glyph readable, because the small systematic density
excess (ratio ≈1.052) accumulates; a velocity field from 30 frame pairs
also separated glyph from background (87% vs 12% voting for the dominant
direction). Rotating the coherent direction alone was not enough.
**Drift + rotate** (glyph centre drifts ±24px, direction re-randomised
every 30 frames) erased the stacking trace even at 840 frames in
simulation, and is what ships now.

## Honest limits

- **Client-side only = not a security boundary.** Generation and checking
  happen in the browser; the answer is in JS memory. Production use needs
  server-side generation/verification, single-use challenge tokens, rate
  limiting and replay protection.
- **Not proven against modern AI.** A specialised motion-energy model, a
  video model, or stronger motion analysis may pass. The tests above are
  two agents on one day, not a benchmark with confidence intervals.
- **Human solvers and replay** defeat any CAPTCHA of this kind cheaply.
- **Accessibility is a real limit.** Motion perception varies; some people
  cannot use this challenge at all. Any production use must offer a genuine
  alternative path. The arithmetic fallback here is a demo placeholder, not
  that path. Reduced-motion preferences start the challenge paused.

## Usage

Framework-free ES module, no dependencies:

```html
<canvas id="captcha" width="480" height="320"></canvas>
<input id="answer" maxlength="1">
<button id="verify">Verify</button>

<script type="module">
  import { createMotionCaptcha } from './src/motion-captcha.js';

  const captcha = createMotionCaptcha(document.querySelector('#captcha'), {
    difficulty: 'medium', // 'easy' | 'medium' | 'hard'
  });

  document.querySelector('#verify').onclick = () => {
    const ok = captcha.verify(document.querySelector('#answer').value);
    if (ok) captcha.newChallenge();
  };
</script>
```

API: `createMotionCaptcha(canvas, opts)` returns
`{ verify(guess), newChallenge(difficulty?), setDifficulty(d),
pause(), resume(), isPaused(), destroy() }`.
Options: `difficulty`, `width`, `height`, `chars`, `palette`, `background`,
`respectReducedMotion`, `onVerify`.
`createArithmeticChallenge()` provides the separate non-motion demo fallback.

## Tests

```sh
npm test   # node --test tests/
```

Covers: no glyph-biased spawning / no answer reveal, uniform-field density
ratio ≈ 1, drift+rotate anti-stacking present, public API exported.

## License

MIT — see [LICENSE](LICENSE).
