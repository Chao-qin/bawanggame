# Review Report

## Context

- PR: #145
- Base SHA: `5e917f8` (origin/main)
- Head SHA: `691aa4a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P2] Drag release over the emulator can leave the ball there (stale imperative `--ball-top`) — apps/web/src/DownloadTray.jsx:448, 457; apps/web/src/mobile-ui.css:1326

Trigger → a runtime screen exists, the ball rests in the letterbox, the user drags it over the picture and releases.

Call path → pointermove writes `--ball-top` directly; pointerup calls `setPosition(next)` but React's style diff skips a value equal to the previous prop. The memo's screen-avoided top is therefore never written to the DOM, and the last drag value over the game survives until the 2 s re-dock changes the avoidance and a later render updates it.

Incorrect result → the ball stays over the game for up to ~2 s, then jumps. This contradicts the contract that the ball never sits on the picture.

Affected → runtime/J2ME/Flash players with a download ball; not covered by BALL-4 (resize only).

Fix → make the settled top explicit (extract the pure top calculation and write it on pointerup, or a `useLayoutEffect` keyed on the position that sets the property unconditionally); add a drag/release-over-screen check.

### [P2] The 2 s re-dock timer fires during an active drag, half-hiding the ball mid-drag — apps/web/src/DownloadTray.jsx:333-338, 416-449

Trigger → press the docked ball and drag within one side for more than 2 s.

Call path → pointerdown `setDocked(false)` starts the dock timer; per-move `setPosition` was removed, so vertical movement no longer resets it. The timer fires while `drag.current` is non-null and sets `docked` true.

Incorrect result → the ball shifts 28 px to the edge, becomes half hidden and swaps to waves under the finger; it remains so until release. The old per-move state update incidentally reset the timer.

Affected → slow/vertical repositioning, long holds.

Fix → never re-dock while a drag is active (guard the timeout with `drag.current`; the release's `bump()` reschedules).

### [P3] The new right-docked count rule is dead — apps/web/src/mobile-ui.css:1509 vs :1778

The later pre-existing rule sets the same properties with `left: 4px; top: 2px` and wins; the badge was already in the visible half. The changeset claimed this as a change. Fix: remove the duplicate, correct the changeset and stale "keeps the mark" comments.

### [P3] Waves placement and lag `max` assertions are weak — apps/web/verify-downloads.mjs:406, 431, 469, 483

`wavesInside` is a nonzero rect intersection of 200%-wide tracks, so it passes even for a clipped-away layer. BALL-1d's `max` is dominated by the 6 px drag deadband and its p95 flakes when a deadband sample lands at the p95 index. Fix: hit-test the visible half, record only after `data-dragging`, and keep p95 as the discriminating bound.

## Verification

- `git diff --check 5e917f8...691aa4a` clean; `pnpm test:web` 428/428 pass.
- Static evidence from react-dom 18.3.1 `diffProperties`: style keys are queued only when `lastProp[styleName] !== nextProp[styleName]`.
- Device/runtime: macOS, Node/static reading; browser checks owned by validation.

## Residual Risk

- No real Android WebView/iOS/Quark/UC verification; SVG waves, `translate` and `color-mix` are modern-Chromium features.
- Release-over-game and both-theme wave rendering were not covered by the R1 browser script.
- Docked waves animate for every tone; state colour remains on the ring/alert.

## Decision

- `fix_required`
