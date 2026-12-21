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
  LLR flow-60 reaches 42/35/39 of 48 (Easy/Medium/Hard) after the change.
  (Medium value corrected 45 → 35 in Astra Phase 1, matching the table
  above: LLR flow-60 Medium 48→35.)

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

## 2026-12-20 — Round 3: temporal epochs swept, NOT shipped (negative result)

### Setup

- Preflight: both repos `git pull --ff-only` clean — library
  `1129f771214b945a1a03f5222a0b64a4d7a02c64`, demo
  `068dfd5024da4fcb35794e2f217938d26ffeb8ba`. Parameters identical in
  both (Easy 1600/1.0/1.0, Medium 2200/1.4/0.85, Hard 3000/1.8/0.65;
  lifetimes 4–12; drift ±24/±15.84px; patch 48px, jitter ±110°, patch
  table per challenge; rotate every 30 frames). Tests: library 5/5,
  calmer-internet 139/139.
- Simulation: Round-2 code extended faithfully (`attack_round3.py`, not
  shipped) — segmented attackers segment at the candidate's true epoch
  length, pooled LLR and segmented motion-energy added alongside the
  Round-2 pooled-vector energy definition. Patch size, jitter, dot
  counts, speeds, coherences, lifetimes, drift and palette unchanged in
  every variant; only direction-epoch length (30/20/15/10 frames) and
  patch-table refresh (fixed per challenge vs redrawn each epoch)
  varied. Simulation implements the JS refresh semantics exactly:
  spawn takes its cell's offset, at each rotation dots refresh from
  their current cell (and the table is redrawn first in epoch-refresh
  variants).

### Baseline reproduced (Round-2 shipped design, n=48/difficulty)

Exact reproduction of the Round-2 after-table on every row. Medium row:
static 1/48, stack-240 3, cone-25 15/14/21 (10/30/60 pairs), wide-75
15/21/24, LLR (segmented) 29/36/35, pooled LLR-60 27,
cos²-10 13, pooled motion-energy 60-pairs 39, **segmented
motion-energy-60 47**, cone-10 selected-inside 21.3%. Easy segmented
energy-60 43, Hard 41. Expanded strongest Medium attack (Round-3
definition): max(LLR10 29, cone60 21, segmented LLR60 35, energy60 39)
= **39/48**. The added segmented-energy attacker (per-epoch block
mean-velocity magnitude, summed over epochs) is stronger still at
47/48 Medium — rotation-invariant by construction.

### Pixel-level measurement (Medium, n=48, paired glyphs/seeds)

Frames rasterised from the same simulation (480×320, 2.4px dots in the
shipped palette on `#111`), dot centroids extracted from pixels only
(threshold >100, connected components, size 2–25px; mean 1248 centroids
vs 2200 true dots — merged/filtered dots are lost), no ground-truth
velocities in the pixel path. Simulation → pixel counts (of 48):
cone-10 15 → **20**, cone-60 21 → **35**, segmented LLR-10 29 → **32**,
segmented LLR-60 35 → **37**, segmented energy-60 47 → 46. Pixel
extraction does **not** weaken the attack; thinning to well-separated
centroids makes NN matching cleaner, so the simulation understates the
cone attacks. PIL rasterisation differs from browser canvas
anti-aliasing/subpixel `fillRect`, so treat the pixel numbers as a
faithful-rasterisation measurement, not a browser recording.

### Sweep (Medium, n=48 paired; LLR10 seg / cone60 / segLLR60 / energy60 /
segmented-energy60 / cone10)

| Variant | LLR10 | Cone60 | SegLLR60 | Energy60 | SegEnergy60 | Cone10 |
|---|---|---|---|---|---|---|
| 30f, table fixed (shipped) | 29 | 21 | 35 | 39 | 47 | 15 |
| 20f fixed | 29 | 23 | 39 | 36 | 47 | 15 |
| 20f redrawn/epoch | 29 | 39 | 46 | 39 | 45 | 15 |
| 15f fixed | 29 | 24 | 39 | 34 | 46 | 15 |
| 15f redrawn/epoch | 29 | 40 | 45 | 35 | 45 | 15 |
| 10f fixed | 26 | 20 | 38 | 29 | 45 | 12 |
| 10f redrawn/epoch | 29 | 43 | 46 | 25 | 44 | 16 |

Why LLR10 cannot move for epochs 15/20: the first 10 pairs lie inside
the first epoch, which is byte-identical to baseline (same spawn,
table, direction; first rotation is at frame 15/20) — LLR10 and cone10
are exactly 29/15. Epoch-10 fixed loses only the 10th pair to the new
direction (LLR10 26). Redrawing the patch table each epoch makes
cone-60 and segmented LLR-60 much **worse** (39–46/48). Segmented LLR-60
rises even for fixed tables (35 → 38–39). Pooled-vector energy-60 falls
with shorter epochs as expected from vector cancellation, but the
segmented-magnitude energy attacker stays at 44–47/48 for every
variant. Closest variant (10f fixed, full suite n=48/difficulty):
cone-10 guard Easy 11→12, Medium 15→12, Hard 10→13 (all <10pts);
LLR10 38→35 / 29→26 / 26→19; segmented LLR60 42→40 / 35→38 / 39→36;
energy60 36→25 / 39→29 / 35→23; segmented energy60 43→41 / 47→45 /
41→39. Alternate-seed Medium (base 777001): baseline expanded strongest
45/48 → 10f-fixed 41/48.

### Ship-criteria check — FAIL, nothing shipped

- (a) Medium max(LLR10, cone60) must drop ≥15pts vs 29/48 or reach
  ≤12/48: best variant 26/48 (6.25pts). **Fail.**
- (b) Medium max(LLR10, cone60, segLLR60, energy60) vs baseline 39/48
  must drop ≥15pts or reach ≤12/48, and neither segLLR60 nor energy60
  may rise >5pts: best variant 38/48 (2.1pts), and segLLR60 rises
  35→38 (+6.25pts). **Fail** (segmented energy 47→45 also fails any
  such drop, and is disclosed as the strongest local attacker).
- (c) Cone flow-10 guard ≤10pts regression: passes for 10f-fixed
  (above), but (a)/(b) already fail.
- (d) Readability: marginal jitter unchanged, so effective coherence
  unchanged (Easy 0.489 / Medium 0.416 / Hard 0.318), density and drift
  unchanged by construction — but shorter epochs may affect human
  temporal integration and that is **untested with humans**; no
  compensation was in scope. Not a basis to ship a failing change.
- (e) Both test suites pass (5/5, 139/139; unchanged code).
- (f) Production: nothing deployed; verified live page 200 serving the
  unchanged Round-2 asset `…BL5Ls5Rj.js` (7598 bytes, `C=48`,
  `new Float32Array(70)`, rotate constant `=30`).

No code was changed in either repo; this docs-only update is the sole
Round-3 commit. No unbreakable claim is made — local/segmented-energy
and segmented-LLR attackers remain strong (Medium segmented energy
47/48 simulated, 46/48 pixel-level).

### Readability notes (no human study was run)

Epoch length does not enter the mean-resultant maths
(sin(1.9199)/1.9199 ≈ 0.4895; coherence × that = 0.489/0.416/0.318),
density ratio (direction-only change, uniform spawn) or drift. The
human risk is temporal: at epoch 10 the global direction changes every
~167ms at 60fps, comparable to motion-integration windows, and dot
lifetimes (4–12 frames) straddle epochs more often. Untested with
humans or devices in this round.

### Next attack planned (Round 4 candidates)

Temporal-only changes are exhausted at this guardrail: any epoch ≥10
leaves the first-epoch LLR-10 attack intact and rotation-invariant
segmented-energy attackers unaffected. Round 4 should target the
local/segmented-energy attacker directly (per-cell pooling at several
block sizes) — e.g. making within-patch signal velocity less coherent
without handing the glyph back to LLR/cone — and keep the pixel-level
measurement (which showed simulation *understates* cone attacks).

## 2026-12-21 — Round 4: split-jitter rebalance (A_patch + per-dot A_iid) swept, not shipped

### Setup
- Preflight repeat: pull ff-only, HEADs lib 04025ec33c912a20bc29251b6bf70cf1660be666 cal 068dfd5024da4fcb35794e2f217938d26ffeb8ba, clean trees; tests lib 5/5 cal 139/139; params in sync.
- Split jitter: per-dot total offset = patch offset (uniform ±A_patch per 48px cell, patch table) + per-dot iid offset (uniform ±A_iid). Total mean resultant R = mean(cos(offset)) measured; target ≈0.4895.
- Protocol: paired seeds (base 20261220), n=48 glyphs/difficulty; sweep = Medium n=48, 61-frame protocol; paired comparison = baseline vs (50,100), 241 frames, all difficulties.

### Coherence rebalance sweep (Medium n=48, raw x/48)

| pair | R | cone10 | cone60 | cone30 | cone60_wide | llr10 | llr60 | llrpool10 | llrpool60 | energy60 | energyseg60 | static | stack | wide10 | wide30 | wide60 | energy24 | energy48 | energy96 | energyseg24 | energyseg48 | energyseg96
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | 0.4897 | 15 | 21 | 14 | 17 | 29 | 35 | 29 | 27 | 39 | 47 | 1 | 0 | 15 | 21 | 24 | 33 | 12 | 0 | 40 | 15 | 2 |
| (90, 70) | 0.4861 | 16 | 38 | 32 | 39 | 43 | 45 | 43 | 39 | 37 | 46 | 1 | 0 | 30 | 44 | 42 | 34 | 9 | 0 | 40 | 15 | 1 |
| (80, 80) | 0.4930 | 24 | 42 | 39 | 44 | 45 | 47 | 45 | 40 | 36 | 45 | 1 | 0 | 33 | 45 | 45 | 31 | 9 | 0 | 40 | 17 | 1 |
| (70, 90) | 0.4842 | 28 | 43 | 41 | 46 | 45 | 47 | 45 | 40 | 35 | 45 | 1 | 0 | 34 | 46 | 47 | 31 | 8 | 1 | 40 | 16 | 2 |
| (50, 100) | 0.4889 | 21 | 42 | 38 | 45 | 37 | 48 | 37 | 41 | 34 | 44 | 1 | 0 | 36 | 48 | 47 | 29 | 8 | 1 | 39 | 16 | 3 |
| (30, 105) | 0.4967 | 17 | 44 | 36 | 48 | 17 | 43 | 17 | 38 | 32 | 44 | 1 | 0 | 35 | 47 | 48 | 27 | 6 | 1 | 39 | 13 | 3 |

Resultants: baseline 0.4897, (90,70) 0.4861, (80,80) 0.4930, (70,90) 0.4842, (50,100) 0.4889, (30,105) 0.4967. Medium effective coherence = 0.85 x R (baseline 0.416, (50,100) 0.416, (30,105) 0.422).

### Paired baseline vs final (baseline vs (50,100), n=48/difficulty, 241 frames)

| attack | base E | base M | base H | final E | final M | final H |
|---|---|---|---|---|---|---|
| cone10 | 11 | 15 | 10 | 14 | 21 | 11 |
| cone60 | 16 | 21 | 24 | 42 | 42 | 36 |
| cone30 | 22 | 14 | 18 | 31 | 38 | 26 |
| cone60_wide | 21 | 17 | 27 | 44 | 45 | 42 |
| llr10 | 38 | 29 | 26 | 35 | 37 | 25 |
| llr60 | 42 | 35 | 39 | 48 | 48 | 47 |
| llrpool10 | 38 | 29 | 26 | 35 | 37 | 25 |
| llrpool60 | 29 | 27 | 26 | 35 | 41 | 34 |
| energy60 | 36 | 39 | 35 | 31 | 34 | 32 |
| energyseg60 | 43 | 47 | 41 | 44 | 44 | 41 |
| static | 0 | 1 | 2 | 0 | 1 | 3 |
| stack | 4 | 3 | 6 | 5 | 6 | 5 |
| wide10 | 18 | 15 | 15 | 25 | 36 | 26 |
| wide30 | 25 | 21 | 23 | 46 | 48 | 43 |
| wide60 | 26 | 24 | 26 | 47 | 47 | 48 |
| energy24 | 35 | 33 | 33 | 29 | 29 | 28 |
| energy48 | 12 | 12 | 5 | 8 | 8 | 7 |
| energy96 | 1 | 0 | 0 | 1 | 1 | 0 |
| energyseg24 | 39 | 40 | 41 | 35 | 39 | 37 |
| energyseg48 | 15 | 15 | 7 | 14 | 16 | 9 |
| energyseg96 | 1 | 2 | 0 | 2 | 3 | 1 |

### Ship criteria check — FAIL, nothing shipped

- (a) expanded strongest = max(LLR10, cone60, segLLR60, energy60, energyseg60, best per-cell): 47/48 -> 48/48; required >=15pt drop or <=12/48: FAIL
- (b) charter max(LLR10, cone60): 29/48 -> 42/48; required <=14/48 or <=12/48: FAIL
- (c) listed Medium attacks rising >5 points: cone10, cone60, cone30, cone60_wide, llr10, llr60, llrpool10, llrpool60, wide10, wide30, wide60; FAIL
- (d) pixel-level Medium seg energy60 46/48 -> 43/48 (-3 ok); cone60 35/48 -> 44/48 (+9 >5): FAIL
- (e) flow-10 cone easy: 11/48 -> 14/48 (delta +3, limit -10/+10): PASS
- (e) flow-10 cone medium: 15/48 -> 21/48 (delta +6, limit -10/+10): PASS
- (e) flow-10 cone hard: 10/48 -> 11/48 (delta +1, limit -10/+10): PASS

### Comparator diagnostics
- Dot lifetime: 4 + rand*8 frames (4-12), unchanged; does not meet the stated 2-6 frames (noted as a conflict).
- Speed variance: 0 (no per-dot speed variation); outside the stated 0.4-1.6.

### Decision
No code change in either repo (nothing to revert). sel_inside_frac (cone-10 selected dots inside glyph, Medium) 0.213 -> ~0.160 for every split-jitter candidate, i.e. readability dropped.

### Next
- Owner phone readability test; then a different focus (e.g. segmented/local motion-energy attack targets). Round 5 not started.

## 2026-12-21 — Astra Phase 1: readability restoration (local only, pending owner phone verdict)

Nothing above is deleted. This appended section records Phase 1 and the
docs honesty corrections. Historical results are retained unchanged,
including segmented motion-energy **47/48 simulated and 46/48
pixel-level** against the jitter design (Round 3), and all Round 1–4
tables.

### Owner decision (do not reopen)

Current jitter design is a dead end as a CAPTCHA (47/48 segmented-energy
simulated, 46/48 pixel-level; published version unreadable for humans on
the owner's phone). No Round 5, no more jitter/patch/epoch tuning.
Phase 1 only: readability first, before any server work. Phases 2–3 wait
for the owner phone verdict on Phase 1.

### Docs honesty corrections (this phase)

- Repositioned (README + code headers): motion-perception experiment +
  optional server verification in a later gated phase, not a security
  barrier.
- Uniform-density claim fixed: uniform spawn is not uniform frame
  density. Historical measured frame-density ratio inside/outside =
  1.053 (600-frame simulation); tests assert only a loose 0.9–1.1 band.
  Phase 1 test simulation with Candidate B lifetimes measured 1.067 in
  both repos' suites (same loose band).
- LLR60 text fixed: Round 2 prose "42/45/39" corrected to **42/35/39**
  (Easy/Medium/Hard), matching the Round 2 table (Medium LLR flow-60
  48→35). Correction noted inline at that line.
- Round 4 "every attack increased" wording fixed (README): cone-60 rose
  for every split pair (21/48 → 38–44/48), but LLR-10 fell for (30,105)
  (29/48 → 17/48; range 17–45/48) and some energy diagnostics fell.
  Ship-criteria failure is unchanged.
- Effective coherence clarified: it is a velocity-resultant maths
  descriptor, **not a human readability measure**. Earlier "readability
  guard / phone plausibility" passages based on effective coherence
  (≈0.42 Medium) are superseded by the owner's phone verdict that the
  published jitter version is unreadable.

### Phase 1 changes (local branch astra-phase1, both repos, no push/deploy)

- Fixed-timestep simulation: 60Hz accumulator, max 3 catch-up steps,
  accumulator reset on pause and on visibility change. Evidence: 10s of
  callbacks at 30/60/90/120Hz each produce 600 simulation steps (library
  `countSimulationSteps` and Calmer extraction of the shipped
  `createFixedTimestep`, both tested; asserted ~600 within ±2).
- Patch jitter and direction jitter removed entirely (0 degrees, no patch
  table/offsets in code); unused dirVx/dirVy removed.
- Candidate B defaults (readable default): canvas 480x320, dots 2200,
  dot size 2.8, speed 84px/s, coherence 1.0, jitter 0, lifetime 8-16
  updates, direction duration 900ms (54 updates), drift +/-8 x, +/-5.28 y,
  glyph 240px, stroke 6.
- Fixes: canvas resize does not assign dimensions when unchanged and
  redraws after resize (stopped challenge survives); API options
  validated (canvas, width/height, chars, palette, difficulty
  own-property of LEVELS); drift offset computed once per update, not
  per dot.
- Difficulty: only Readable (`easy`/`readable`, coherence 1.00) shipped.
  Medium 0.90 / hard 0.75 are documented as pending owner verification
  and are rejected by validation — not shipped values.
- Library (`motion-captcha`) and Calmer demo (`calmer-internet`) kept in
  sync, including the demo page and Calmer UI (Readable-only select).
- Standalone preview for the owner phone: `~/astra-phase1-preview.html`
  (self-contained, no build step, fresh-challenge button, answer check,
  current parameters shown).

### Tests / status

- Preflight: library df974eca81391ed30e46ae67af0ea782f280512b, 5/5;
  calmer 068dfd5024da4fcb35794e2f217938d26ffeb8ba, 139/139.
- After Phase 1 changes (measured before docs commit):
  library 12/12, calmer-internet 141/141.
- Candidate B attack numbers: **untested** in Phase 1 by design
  (readability gate; removing jitter is expected to ease attackers
  relative to the historical 47/48 simulated / 46/48 pixel-level
  segmented-energy results against the jitter design).
- Local-only: not pushed, not deployed, not merged to main. Publishing
  waits on the owner phone verdict on the preview. Local commit hashes
  are recorded in `~/motion-captcha-astra1-report.md`.
