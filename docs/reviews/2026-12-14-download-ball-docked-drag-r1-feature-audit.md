# Review Report

## Context

- PR: #145
- Base SHA: `5e917f8` (origin/main)
- Head SHA: `691aa4a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R1`
- Review pass: `feature-audit`

## Findings

### [P2] Docked waves are effectively invisible in the light theme — apps/web/src/mobile-ui.css:1487, 1494, 1500

Trigger → light theme (system light / 晴滩), any docked ball.

Call path → band fills are hard-coded white at 0.34/0.2 alpha plus a tone/white mix; the core bottom in the light palette is `#fffcf5`. Computed contrast is ~1.01–1.37:1.

Incorrect result → the three waves collapse into a near-invisible band; only the ring/tone remains. The dark theme works.

Affected → every light-theme user, both docked sides. The DOM/geometry/animation-name checks pass with invisible bands.

Fix → derive the bands from `var(--ball-tone)` mixed with `var(--ui-text)` (dark on light themes, light on dark) and add a contrast check in both themes.

### [P2] Drag release over a runtime game can leave the ball on the picture for up to 2 s — apps/web/src/DownloadTray.jsx:448, 457, 514

Same root cause as the diff pass: direct `--ball-top` writes are not reconciled when React's memo value equals the previous prop value. A side switch over the picture makes it reproducible. The ball settles only when the 2 s re-dock changes the avoided value.

Fix → write the settled avoidance-adjusted top in the release handler; add a drag-release-over-screen check.

### [P3] A > 2 s continuous drag/hold re-docks mid-gesture — DownloadTray.jsx:420, 334-338, 424-449

Vertical movement no longer resets the 2 s timer; it fires while the pointer is down. Fix: guard the timeout with `drag.current`.

### [P3] The added right-docked badge rule is dead code — mobile-ui.css:1509 vs :1778

The later pre-existing rule wins; the badge was already visible. Fix: remove the duplicate, correct the changeset wording and stale comments.

### [P3] BALL-1d's p95 assertion can false-fail — verify-downloads.mjs:438-469

The sampler includes the 5 px sub-threshold moves; with ~24 samples a deadband sample can land at the p95 index. Fix: sample only while `data-dragging`, and use steps above the 6 px deadband; keep p95 ≤ 2 as the discriminating bound.

### [P3] `wavesInside` only asserts a nonzero rect intersection

200%-wide tracks always intersect; assert hit-testing coverage of the visible half instead.

## Verification

- Read React 18 diffProperties (style keys updated only when the value changes).
- `node --test motion/app-contract` 5/5; computed theme contrast for white bands (~1.01–1.37:1).
- Device/runtime: macOS, static/source audit; no build/browser run in this pass.

## Residual Risk

- No real Android WebView/APK/iOS; no forced rotation or real device.
- The drag probes run in the lobby without a `#display`, so release-over-picture and side-switch-over-picture were not in the harness.
- Docked waves animate for paused/failed/ready; only tone/alert distinguishes a stopped job.
- `will-change: transform` is permanent on the dock.

## Decision

- `fix_required`
