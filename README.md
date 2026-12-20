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
- **Patch-correlated direction jitter (Round 2, 2026-12-20; Round 1 was
  per-dot):** the canvas is divided into 48px cells, each owning a uniform
  ±110° offset drawn once per challenge. A coherent dot takes its spawn
  cell's offset (refreshed from its current cell at each 30-frame
  direction rotation), so neighbouring signal dots share one exact
  velocity and optical-flow evidence is correlated instead of independent.
  The marginal per-dot distribution is unchanged (mean resultant ≈0.49;
  effective coherence ≈0.49 easy / 0.42 medium / 0.32 hard). See
  ATTACK_LOG.md for measured before/after and honest limits: a
  distribution-aware weighted (LLR) attacker and longer captures still
  recover much of the glyph, and a local motion-energy attacker is
  stronger against patches than against per-dot jitter.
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

### Round 1 (2026-12-20): optical-flow baseline and per-dot jitter

A faithful Python simulation of the shipped algorithm (uniform spawn,
velocity by current mask membership, 4–12-frame lifetimes, drift +
30-frame rotation; glyph masks rendered at the shipped 240px bold size)
was attacked with mutual-nearest-neighbour optical flow + template
matching over all 32 characters (drift-offset search), n=24 glyphs per
difficulty, paired seeds before/after. The earlier known claim was
confirmed: at 10 frame-pairs the solver got Medium 24/24 with selected
dots 42.2% inside the glyph (random ≈11.6%).

| Attack (n=24/difficulty) | Easy before → after | Medium before → after | Hard before → after |
|---|---|---|---|
| Flow 10 pairs, 25° cone | 24/24 → 6/24 | 24/24 → 9/24 | 24/24 → 1/24 |
| Flow 10 pairs, wide-75° adaptive | 22/24 → 14/24 | 24/24 → 17/24 | 22/24 → 12/24 |
| Flow 30 pairs, 25° cone | 24/24 → 16/24 | 24/24 → 23/24 | 24/24 → 12/24 |
| Flow 60 pairs, 25° cone | 24/24 → 22/24 | 24/24 → 22/24 | 24/24 → 20/24 |
| Static frame / 240-frame stack | 0 / 4 → 0 / 3 | 0 / 10 → 0 / 2 | 1 / 6 → 1 / 2 |

Change shipped: per-dot uniform direction jitter ±110° (see above).
Honest limits: an oracle log-likelihood-weighted attacker that knows
the jitter distribution still recovers 23/24 easy, 24/24 medium,
18/24 hard at 10 pairs, and 30/60-pair cone attacks barely drop —
jitter degrades the specified cone/wide solvers, it does not defeat a
distribution-aware or longer-capture attacker. Full record:
[ATTACK_LOG.md](ATTACK_LOG.md).

### Round 2 (2026-12-20): locally-correlated jitter patches

Same simulation protocol (validated by exactly reproducing the Round-1
n=24 table), paired seeds, n=48 glyphs per difficulty. Baseline (Round-1
per-dot ±110°) strongest Medium attack was LLR flow-10 at 48/48 (cone
flow-60: 46/48). Shipped change: 48px patch-correlated jitter ±110°
(table drawn once per challenge), chosen from a patch-size × magnitude
sweep (24/48/96px × 90/110/130°; 130° fails the readability guard —
effective coherence would fall to ≈0.29 Medium — and 96px regresses
cone flow-10 on Easy/Hard).

| Attack (n=48/difficulty) | Easy before → after | Medium before → after | Hard before → after |
|---|---|---|---|
| LLR flow-10 (strongest Medium attack) | 47/48 → 38/48 | 48/48 → 29/48 | 42/48 → 26/48 |
| Cone flow-60, 25° | 43/48 → 16/48 | 46/48 → 21/48 | 37/48 → 24/48 |
| Cone flow-10, 25° (guard) | 11/48 → 11/48 | 17/48 → 15/48 | 7/48 → 10/48 |
| Static / 240-frame stack | 0 / 5 → 0 / 4 | 1 / 4 → 1 / 3 | 1 / 6 → 2 / 6 |

Medium strongest-attack accuracy: **48/48 → 29/48 (100% → 60%)**, a
39.6-point drop on the paired n=48 protocol (27 points on an
alternate-seed Medium check). Honest limits: the local motion-energy
attacker *rises* (Medium 31/48 → 39/48) because signal dots inside a
patch now move together locally, and epoch-segmented LLR at 60 pairs
still reaches 35/48 Medium — patches degrade the specified global
solvers, they do not defeat local or longer-capture attackers. No
human-subject readability study was run; the global effective-coherence
guard (≈0.42 Medium) is unchanged because the marginal jitter
distribution is unchanged. Full sweep and maths: [ATTACK_LOG.md](ATTACK_LOG.md).

### Round 3 (2026-12-20): temporal epochs swept — not shipped

Only the temporal family was varied (direction epoch 20/15/10 frames
vs shipped 30, patch table fixed per challenge vs redrawn each epoch;
everything else unchanged), scored paired n=48 Medium against LLR-10,
cone-60, epoch-segmented LLR-60, motion-energy-60 and the cone-10
guard, with the segmented attackers segmenting at the candidate's true
epoch length. **No variant met the ship bar, so nothing was shipped**
(code unchanged in both repos). Epochs 15/20 leave LLR-10 at exactly
29/48 Medium (its 10 pairs lie in the unchanged first epoch); the
closest variant (10-frame epochs, table fixed) gives LLR-10 26/48,
cone-60 20/48, segmented LLR-60 38/48 (**up** from 35) and pooled
energy-60 29/48 — expanded strongest attack 39/48 → 38/48, a 2-point
drop where 15 was required. Redrawing the table each epoch is worse
(cone-60 39–43/48). A new segmented motion-energy attacker (per-epoch
block velocity magnitude summed over epochs, rotation-invariant) reads
**47/48 Medium simulated and 46/48 from rasterised pixels** against the
shipped design and is essentially unaffected by epoch length
(44–47/48 for every variant); those numbers are disclosed here because
it is currently the strongest known local attacker, stronger than the
39/48 pooled-energy diagnostic from Round 2. A pixel-level attack
(rasterised frames, centroids extracted from pixels only, Medium
n=48) scored *higher* than simulation for cone attacks (cone-60
21/48 simulated → 35/48 pixel-level; LLR-10 29 → 32), so simulation
understates that route. Shorter epochs also carry an untested human
temporal-integration risk. Full tables, pixel method and criteria
check: [ATTACK_LOG.md](ATTACK_LOG.md).

### Round 4 (2026-12-21): split-jitter rebalance swept — not shipped

Coherence rebalance by split jitter (patch offset A_patch + per-dot A_iid)
was swept over (90,70), (80,80), (70,90), (50,100), (30,105) on Medium
n=48. Total mean resultant stayed near 0.4895 (eff. coherence ≈0.416 for
most pairs) but every pair raised the attack counts (cone-60 21/48 →
38-44/48, LLR-10 29/48 → 17-45/48) and dropped selected-dots-inside-glyph
(21.3% → ~16%), so all ship criteria failed: expanded strongest 47/48 →
48/48, charter max(LLR10, cone60) 29/48 → 42/48, several attacks rose
>5 points, pixel-level cone-60 35/48 → 44/48 (+9). Nothing shipped;
code unchanged in both repos. Full tables: [ATTACK_LOG.md](ATTACK_LOG.md).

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
