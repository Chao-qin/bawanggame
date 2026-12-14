# Review Report

## Context

- PR: #141
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `cf1d62a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: full diff + call chains, under 300k tokens
- Review round: `R2`
- Review pass: `feature-audit`

## Findings

No P0/P1/P2 findings.

### [P3] The R1 P2 fix has no automated regression check — apps/web/verify-keypad-passthrough.mjs, apps/web/src/keyboard/keyboard-canvas.css:13-23

The editor's swipe-to-scroll depends on the ancestor `touch-action` intersection; the committed browser script only covers the floating Flash gamepad. A regression would go undetected by `verify:keypad-passthrough`. Fix: add an editor case (open `#/keyboard/scheme/builtin%3Aflash`, swipe from a key shape, assert `.subPageBody.scrollTop` increases; inject `touch-action:none` and assert 0), or a static cascade assertion.

### [P3] "Key shapes" comment overstates what the hit layer covers for round/inset keys — key-shapes.js:1, KeyboardCanvas.jsx:440

Tapping the visually blank corner of a round action button or the face inset of a rectangular key still presses it. This is intentional target padding matching `hit-test.js`, not a defect, but the header comment is inaccurate. Fix: reword to "the region `hit-test.js` presses" and record the target-padding decision; do not shrink the shapes (would regress TOUCH-4-sized targets).

### R1 finding closure

1. [P2] editor swipe-to-scroll — closed in code. Effective chain restored: runtime floating/docked none, standalone editor pan-y / pan-x pan-y, `[data-capturing]` none.
2. [P3] desktop dragstart — closed. `blockDragStart` gates on touch origin; mouse link drag allowed; inputs/contenteditable selectable; unit test added.
3. [P3] test-page blank drag scrolls — accepted behavior change.
4. [P3] verification script strengthened — closed (KP-0 counts/computed styles, KP-7 moved over screen, KP-8 mixed multi-touch).

Other reconstructed flows unchanged: key press/slide/release, wheel geometry and drift, corner path, pointercancel/lostpointercapture/visibilitychange/blur cleanup, handle sibling, menu sheet, `[data-capturing]`, selection overrides.

## Verification

- `git diff 728c1f1...cf1d62a`, `git diff f7972b9...cf1d62a`, `git diff --check`, `git status --short` → clean; head `cf1d62a`; no generated or unrelated files.
- `node --test` on keyboard/pointer/layout/keypad-place/selection suites → 50/50 pass; app-contract/motion/dropdowns → 6/6 pass.
- Device/runtime: macOS, Node tests and static reading; build/browser checks owned by validation.

## Residual Risk

- Unverified: Android WebView/APK, iOS Safari/PWA, Quark/UC/Xiaomi. SVG `pointer-events:all` on `fill="none"` shapes, ancestor `touch-action` through SVG, capture on a `pointer-events:none` host, touch-origin dragstart gate.
- Editor swipe fix lacks committed browser evidence (P3); R2 validation supplies ad-hoc evidence.
- J2ME/MRP floating T9 passthrough unverified in this pass; legacy runtime assets absent from the worktree.
- Docked keypads remain swallowed by their wrapper (outside floating scope).
- Corner arc sampled in 24 chords; hit regions remain the full key box.
- Test-page blank drag scrolling is accepted.

## Decision

- `pass`
