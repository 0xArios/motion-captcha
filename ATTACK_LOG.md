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
