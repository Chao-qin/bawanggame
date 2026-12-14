# Review Report

## Context

- PR: #145
- Base SHA: `5e917f8` (origin/main)
- Head SHA: `691aa4a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R1`
- Review pass: `validation`

## Findings

### [P2] BALL-1d is nondeterministic and fails the correct implementation in 7/9 repeats — apps/web/verify-downloads.mjs:457

The drag uses 24 moves of exactly 5 px, below the component's deliberate 6 px deadband, while the sampler records from the first move. `p95` is `sorted[floor(0.95·n)]`; when `n ≤ 60` a deadband sample lands at that index and `p95 = 5 > 2` fails. Independent replicas: 2 pass / 7 fail, with zero real-lag samples. Not a product defect, but a flaky acceptance gate.

Fix → record only while the dock has `data-dragging` (set after the deadband), and/or use steps above 6 px; keep `samples > 10`, `max ≤ 6`, `p95 ≤ 2`.

### [P3] The added right-docked badge rule is dead code — mobile-ui.css:1509

The later pre-existing rule at :1778 wins with the same specificity. The badge was already in the visible half; the changeset claim is inaccurate.

## Verification

- `pnpm test:web` → 428/428; `pnpm build` → success; `verify-downloads` → all checks pass (27/27) on three runs.
- Docked DOM: 3 animated layers (`downloadBallWaveMove`, 3.2/4.4/2.6 s), no icon, waves translated −13/+13, badge inside on both sides.
- Drag: baseline real lag 0; controls restoring the transition give p95 11.7 / max 13.7 px, and the old top-transition gives p95 9.7 / max 13.1 px, so BALL-1d is discriminating once the deadband samples are excluded.
- 4× CPU throttling (verified active): frame intervals avg 16.67 / p95 16.70 / max 16.80 ms, 0 frames > 34 ms during the drag; handler cost is low. Headless rAF is synthetic, not a real-device FPS claim.
- Waves: light-theme pixel analysis shows a sinusoidal boundary moving 14 CSS px across the visible columns; tinted layer contrast 1.92:1 composite, the two white layers are ~1.01:1 on their own (residual visual risk). Dark theme is clearly distinct. Reduced motion freezes all layers (`getAnimations() = []`).
- Device/runtime: macOS, headless Chromium 159, 390×844 dsf2; no real Android/Quark/UC/iOS.

## Residual Risk

- No real device/WebView; forced rotation, safe areas, real-finger coalescing and theme switching via the app control were not exercised.
- The serial queue made the second job queued rather than a parallel download.
- Light theme: two white layers are nearly invisible standalone; the tinted layer carries the silhouette.
- BALL-1d flakiness is the P2 above; product tracking itself showed 0 real lag.
- `translate`/`color-mix` are modern-Chromium features used by the waves.

## Decision

- `fix_required`
