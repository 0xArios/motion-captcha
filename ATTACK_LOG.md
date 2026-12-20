# Attack log

## 2026-12-20 — Round 1: NN optical-flow baseline, per-dot direction jitter shipped

### Setup

- Repos in sync at preflight: library `motion-captcha` main @ 1cb29d4,
  demo `calmer-internet` main @ 7b07f40 (clean trees). Shipped parameters
  identical in both: Easy 1600 dots/speed 1.0/coherence 1.0, Medium
  2200/1.4/0.85, Hard 3000/1.8/0.65; lifetimes 4–12 frames; drift ±24px
  horizontal / ±15.8px vertical; coherent direction re-randomised every
  30 frames; 240px bold glyph.
- Preflight tests: library 4/4 pass, calmer-internet 138/138 pass.
- Simulation: faithful Python re-implementation of the shipped algorithm
  (numpy venv). Glyph masks rendered with Pillow (DejaVu Sans Bold 240px,
  dilated ~3px to mimic the stroke pass; JS uses Arial — attacker templates
  use the same masks as generation, i.e. the attacker knows the font,
  which is conservative for the defender). Attacker is blind to dot
  identity/coherent flag: mutual-nearest-neighbour matching between
  consecutive frames, dominant direction estimated per pair (angle
  histogram) or pooled (wide/cos/LLR variants), selected start positions
  accumulated on a 4px grid, template-matched over all 32 characters with
  drift-offset search (±28px/±16px) and z-score normalised by template area.
- n=24 glyphs per difficulty, paired seeds before/after every change.

### Strongest baseline attack (before change)

NN optical flow + template solver. Known claim confirmed: 10 frame-pairs
solved Medium 24/24 (claim was 12/12); selected dots (25° cone) were
42.2% inside the glyph on Medium (range 32.4–51.7%, random ≈ glyph area
fraction 11.6%; claim 41–48% vs 12.8% — reproduced within mask/font
approximation). Static frame failed (0/24 Medium, 0/24 Easy, 1/24 Hard);
240-frame stacking was partial (Easy 4/24, Medium 10/24, Hard 6/24 —
drift-phase dependent).

### Change shipped (one change, both repos)

Per-dot direction jitter: each coherent dot draws a uniform ±110° angle
offset at spawn, keeps it for its lifetime, and reapplies it when the
global direction rotates every 30 frames. `JITTER_DEG = 110` in library
`src/motion-captcha.js` and demo `src/scripts/motion-captcha.js`.
Chosen because it was the only listed candidate with a large effect on
the strongest attack: coherence 0.35, lifetimes 1–3 or 2–5 frames,
rotate-every-10, and speed variance ±50% all left flow-10 at ≥19/20
Medium in exploration. Naive decoys/partitioned layers were not repeated.

### Accuracy after change (same protocol, paired)

| Attack (n=24/difficulty) | Easy before → after | Medium before → after | Hard before → after |
|---|---|---|---|
| Flow 10 pairs, 25° cone | 24/24 → 6/24 | 24/24 → 9/24 | 24/24 → 1/24 |
| Flow 10 pairs, 15° / 40° cone | 24→5 / 24→6 | 24→6 / 24→11 | 24→2 / 24→6 |
| Flow 10 pairs, wide-75° adaptive | 22/24 → 14/24 | 24/24 → 17/24 | 22/24 → 12/24 |
| Flow 10 pairs, cos²-weighted | 24/24 → 13/24 | 24/24 → 11/24 | 24/24 → 9/24 |
| Flow 30 pairs, 25° cone | 24/24 → 16/24 | 24/24 → 23/24 | 24/24 → 12/24 |
| Flow 60 pairs, 25° cone | 24/24 → 22/24 | 24/24 → 22/24 | 24/24 → 20/24 |
| Static / stack-240 | 0/4 → 0/3 | 0/10 → 0/2 | 1/6 → 1/2 |
| Selected dots inside glyph, 25° cone | 46.0% → 16.0% | 42.2% → 15.6% | 35.0% → 13.8% |

Random baseline for selected-inside ≈ glyph area fraction (11–12%).

### Honest negative / limit found in Round 1

An oracle log-likelihood-weighted attacker (weights each NN velocity by
log p_in(θ)/p_out(θ) for the true ±110° uniform distribution, pooled
dominant direction) still solves flow-10 at Easy 23/24, Medium 24/24,
Hard 18/24. Jitter therefore measurably degrades the specified
cone/wide/cos template solvers at 10–30 frame-pairs; it does **not**
defeat a distribution-aware attacker or a longer capture (60-pair cone
barely drops). No unbreakable claim is made.

### Readability notes (no human study was run)

- Guardrails kept: uniform spawn/density unchanged (density-ratio test
  still asserts 0.9–1.1), drift ±24/±15.8px unchanged, speeds, dot
  counts and lifetimes unchanged, demo UI/phone layout untouched
  (canvas max-width 480px, 44px controls).
- Effective coherence = coherence × mean resultant of ±110° uniform
  (sin(1.92)/1.92 ≈ 0.49): Easy 0.49, Medium 0.42, Hard 0.32.
  Stated floor: Medium ≥0.40, Hard ≥0.30 — ±110° is the widest spread
  meeting it. Instantaneous coherent signal dots inside the glyph
  ≈ area-fraction × dots × coherence ≈ 189 Easy / 221 Medium / 230 Hard
  (glyph-dependent, roughly 140–340).
- Pooled motion-energy proxy (ground-truth velocities pooled in 16px
  blocks over one 30-frame epoch, Medium): baseline 24/24, ±110° 19/24,
  ±125° 11/24. ±125° was rejected on readability risk; ±110° retains
  most pooled-direction information. This proxy uses perfect
  correspondence and a crude block template reader — it is a plausibility
  bound, not a human-subject result. Phone readability at ±110° is
  plausible (Medium effective coherence 0.42 is far above laboratory
  RDK direction thresholds, and users can watch indefinitely), but it
  was not measured on humans or devices in this round and will be
  harder for users with reduced motion sensitivity (alternative
  challenge remains).

### Commits

- Library change: `1b0d718` (Motion CAPTCHA Round 1: per-dot direction
  jitter ±110° vs optical-flow solver), pushed to main.
- Demo change: `e2af486` (same change in calmer-internet), integrated
  with remote `bb0f5d4` via merge `7510c3a`, pushed to main
  (auto-deploys production).
- Tests after change: library 5/5 pass, calmer-internet 139/139 pass.
  This ATTACK_LOG/README update is a follow-up docs commit on the library.

### Next attack planned (Round 2 candidates)

1. Distribution-aware LLR-weighted NN flow (already shown to recover
   23–24/24 at 10 pairs) and local-coherence attackers (neighbour
   velocity similarity) — test whether any single readable change
   (e.g. locally-correlated jitter patches) degrades those, not just
   cone selection.
2. Pixel-level video attack (screen-recorded frames, centroid
   extraction) instead of perfect simulated centroids, to measure how
   much of the simulated attacker strength survives rendering.

## 2026-12-20 — Round 2: locally-correlated jitter patches shipped

### Setup

- Preflight: both repos `git pull --ff-only` clean, no divergence —
  library @ 646f1e3, demo @ 7510c3a. Shipped parameters identical in
  both (Easy 1600/1.0/1.0, Medium 2200/1.4/0.85, Hard 3000/1.8/0.65;
  lifetimes 4–12; drift ±24/±15.84px; rotate every 30 frames; per-dot
  jitter ±110°). Tests at preflight: library 5/5, calmer 139/139.
- Simulation: Round-1 Python simulation extended (cached NN pairs,
  one pass per glyph). Validation: with the shipped Round-1 config it
  reproduces the Round-1 n=24 final table *exactly* on every attack
  except Hard LLR flow-10 (19/24 vs 18/24), because the LLR attacker
  here uses the true per-difficulty coherence (Hard 0.65, clamped
  ≤0.90) instead of Round 1's 0.85 default. All attacks below, paired
  seeds, **n=48 glyphs per difficulty**. LLR attacker knows the public
  jitter magnitude and coherence; for windows over 30 pairs the
  dominant direction is estimated per 30-frame epoch segment (public
  ROTATE_EVERY), identical to Round 1 for ≤30 pairs. Template-matching
  solver (all 32 chars, drift-offset search) is the backend of every
  flow/static/stack attack; a 16px-block motion-energy reader (60
  pairs) is reported as a local-coherence diagnostic.

### Baseline (Round-1 shipped design, n=48/difficulty)

| Attack | Easy | Medium | Hard |
|---|---|---|---|
| Static frame | 0/48 | 1/48 | 1/48 |
| Frame stacking (240) | 5/48 | 4/48 | 6/48 |
| Cone-25 flow 10 / 30 / 60 pairs | 11 / 31 / 43 | 17 / 38 / 46 | 7 / 23 / 37 |
| Wide-75 flow 10 / 30 / 60 pairs | 29 / 43 / 47 | 32 / 45 / 47 | 22 / 38 / 48 |
| LLR flow 10 / 30 / 60 pairs | 47 / 48 / 48 | **48 / 48 / 48** | 42 / 48 / 48 |
| Cos² flow-10 | 23/48 | 23/48 | 18/48 |
| Motion-energy reader, 60 pairs (diagnostic) | 27/48 | 31/48 | 28/48 |
| Cone-10 selected dots inside glyph | 16.0% | 15.6% | 13.5% |

Strongest Medium attack = LLR flow-10, 48/48 (100%); cone flow-60 46/48.
Ship bar: strongest Medium must drop ≥15 points (→ ≤40/48) or reach
≤25% (≤12/48), with no cone flow-10 regression >10 points anywhere.

### Change shipped (one change, both repos) and sweep

Locally-correlated jitter patches replacing i.i.d. per-dot jitter:
48px cells, each cell's offset uniform ±110° drawn once per challenge
(10×7 table); a coherent dot takes its spawn cell's offset and refreshes
it from its current cell at each 30-frame rotation. `PATCH_PX = 48`,
`JITTER_DEG = 110` in library `src/motion-captcha.js` and demo
`src/scripts/motion-captcha.js`. Lookup is two divisions at spawn and
at rotations only — negligible on a phone.

Sweep (Medium, n=48, table redrawn each epoch; LLR10 / cone60 /
cone10 / energy60): baseline 48 / 46 / 17 / 31.

| Patch | Jitter | LLR10 | Cone60 | Cone10 | Energy60 |
|---|---|---|---|---|---|
| 24px | 90° | 46 | 46 | 23 | 42 |
| 24px | 110° | 43 | 41 | 16 | 44 |
| 24px | 130° | 29 | 26 | 8 | 43 |
| 48px | 90° | 42 | 36 | 17 | 43 |
| 48px | 110° | 29 | 31 | 15 | 40 |
| 48px | 130° | 21 | 28 | 11 | 44 |
| 96px | 90° | 40 | 31 | 20 | 36 |
| 96px | 110° | 36 | 30 | 17 | 39 |
| 96px | 130° | 32 | 27 | 16 | 39 |

Eligibility: 130° fails the readability guard (mean resultant
sin(130°rad)/130°rad ≈ 0.338 → Medium effective coherence ≈0.29, below
the ≈0.42 floor and Round-1 floors). 96px/110° passes Medium but
regresses cone flow-10 badly on Easy (11→22/48) and Hard (7→21/48) —
over the 10-point guard. Finalist refinement: with the table fixed per
challenge (shipped), cone flow-60 falls further (Medium 31→21/48;
Easy 43→16, Hard 37→24 vs baseline) at identical LLR flow-10 — selected
patches persist across epochs instead of being redrawn. Chosen:
**48px, ±110°, table per challenge**.

### Accuracy after change (candidate, n=48/difficulty, paired)

| Attack | Easy before → after | Medium before → after | Hard before → after |
|---|---|---|---|
| Static / stack-240 | 0/5 → 0/4 | 1/4 → 1/3 | 1/6 → 2/6 |
| Cone-25 flow 10 / 30 / 60 | 11→11 / 31→22 / 43→16 | 17→15 / 38→14 / 46→21 | 7→10 / 23→18 / 37→24 |
| Wide-75 flow 10 / 30 / 60 | 29→18 / 43→25 / 47→26 | 32→15 / 45→21 / 47→24 | 22→15 / 38→23 / 48→26 |
| LLR flow 10 / 30 / 60 | 47→38 / 48→45 / 48→42 | 48→29 / 48→36 / 48→35 | 42→26 / 48→36 / 48→39 |
| Cos² flow-10 | 23→10 | 23→13 | 18→13 |
| Motion-energy reader 60 (diagnostic) | 27→36 | 31→39 | 28→35 |
| Cone-10 selected inside glyph | 16.0% → 24.4% | 15.6% → 21.3% | 13.5% → 16.6% |

Ship-criteria check (all on paired n=48): Medium strongest attack
max(LLR10 29, cone60 21) = **29/48 = 60.4%**, down 39.6 points from
48/48 — passes (≥15-point drop). Cone flow-10 guard: Easy 11→11 (0),
Medium 17→15, Hard 7→10 (+6.25 points, <10) — passes. Robustness:
alternate-seed Medium check (different base seed, n=48) baseline
strongest 48/48 → candidate 35/48 (LLR10; cone60 45→25) — same
direction, 27-point drop. Both test suites pass after the change
(library 5/5, calmer 139/139; jitter tests updated in both repos).

### Honest limits found in Round 2

- The local motion-energy diagnostic attacker gets **stronger**, not
  weaker (Medium 31→39/48; selected-inside fraction also rises):
  within a patch signal dots now share one exact velocity, which is
  exactly what local pooling exploits. Patches degrade the specified
  *global* cone/wide/LLR template solvers; they help a local attacker.
  No unbreakable claim is made.
- Longer captures still recover much of the glyph: epoch-segmented
  LLR flow-60 reaches 42/45/39 of 48 (Easy/Medium/Hard) after the change.

### Readability notes (no human study was run)

- The marginal per-dot jitter distribution is unchanged (patch offsets
  are uniform ±110°), so the global mean resultant is unchanged:
  sin(1.9199)/1.9199 ≈ 0.4895 → effective coherence Easy 0.489 /
  Medium 0.416 (≈0.42, as Round 1) / Hard 0.318. Guard holds with no
  compensation needed. (Within a patch the coherent subset's local
  resultant is 1.0; that local pooling is also why the energy attacker
  improves — stated openly above, not claimed as a readability result.)
- Uniform spawn, dot counts, speeds, lifetimes, drift ±24/±15.84px and
  rotation unchanged; density ratio is unchanged by construction
  (velocities change direction only, same magnitude; spawn/respawn
  uniform) and the density test still passes. Instantaneous coherent
  signal dots inside the glyph unchanged (≈189/221/230 by difficulty).
- Phone cost: one 70-entry Float32Array per challenge, two divisions
  per spawn/rotation assignment; demo UI/layout untouched.

### Commits

- Library code: `97cf2c2` (patch-correlated jitter 48px ±110°),
  pushed to main.
- Demo code: `068dfd5` (same change in calmer-internet), pushed to
  main (auto-deploys production). Production verified: page 200,
  JS asset changed `…9O2o5JNw.js` (7362 bytes) → `…BL5Ls5Rj.js`
  (7598 bytes) containing the new patch code (`C=48`,
  `new Float32Array(70)`, cell-index lookup).
- Tests after change: library 5/5 pass, calmer-internet 139/139 pass.
  This ATTACK_LOG/README update is a follow-up docs commit on the library.

### Next attack planned (Round 3 candidates)

1. Local-coherence / motion-energy attackers tuned to patch structure
   (per-cell dominant-direction pooling, block sizes 24–96px) — Round 2
   shows this diagnostic already rises to 39/48 Medium against patches;
   test whether any single readable change degrades it without giving
   the glyph back to global LLR/cone solvers.
2. Pixel-level video attack (screen-recorded frames, centroid
   extraction) instead of perfect simulated centroids.
