# Review Report

## Context

- PR: #141
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `cf1d62a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: full diff + changed files/call chains, under 300k tokens
- Review round: `R2`
- Review pass: `diff`

## Findings

No P0/P1/P2 findings. R1's P2 (touch-action) and the two P3 fixes (dragstart, verification-script gaps) are correctly closed.

### [P3] The R1 P2 fix has no committed discriminating browser check — apps/web/verify-keypad-passthrough.mjs

Trigger → a future change reintroduces `touch-action` on `.keyboardHit`/`.keyboardCanvas` or changes the ancestor cascade.

Call path → the standalone editor's scroll relies on `.screenKeysBoard .keyboardCanvas { touch-action: pan-y }` winning the ancestor intersection. The committed script exercises only the floating runtime keypad.

Incorrect result → the R1 P2 could return with a green suite. The 165px → 0px injection probe exists only as ad-hoc evidence.

Fix (non-blocking) → add a scheme-editor case to the script: swipe starting on a key shape scrolls the visible `.subPageBody`; injecting `touch-action:none` makes it scroll 0.

### [P3] `key-shapes.js` header comment overstates fidelity to the painted face — apps/web/src/keyboard/key-shapes.js:1-2

`KeyFace` paints inset/rounded faces, while hit shapes (like `hit-test.js`) use the full key box. No runtime defect; reword the comment to "the region `hit-test.js` presses" and note the intentional larger target.

### Checked and passed

- Effective `touch-action` chain for every KeyboardCanvas context: floating runtime none; docked T9/Flash none; standalone editor pan-y / pan-x pan-y / none while capturing; runtime sheet pan-y `!important`. Removing the SVG declaration restores the editor and keeps runtime keypads scroll-free.
- `blockDragStart` gates on pointer type; unit test covers mouse and touch branches.
- KP-0 shape-count/computed-style assertions, KP-7 moved-piece target, KP-8 mixed multi-touch.
- Geometry: rects match `hit-test.js#contains`, wheel circle matches `wheelGeometry`, corner path is the drawn outline with a chorded arc.
- Pointer chain: host/wrapper/SVG none, shapes all; handlers on host; capture works; handle is an auto sibling.
- Selection: inputs/textareas/contenteditable still selectable.
- Scope clean; no generated artifacts; `git diff --check` clean.

## Verification

- `pnpm test:web` → 428/428 pass
- `node --test apps/web/src/selection-guard.test.js apps/web/src/keyboard/key-shapes.test.js` → 12/12
- `git diff --check 728c1f1...cf1d62a` clean; `git status --short` clean; HEAD `cf1d62a`
- Device/runtime: macOS, Node tests and static cascade analysis; browser checks owned by validation

## Residual Risk

- No real Android WebView/APK, iOS Safari, Quark/UC/Xiaomi verification. Ancestor `touch-action` through an SVG target and `setPointerCapture` on a `pointer-events:none` host are proven in Chromium only.
- Editor swipe evidence is not automated (P3).
- Ruffle shadow-DOM text input under explicit `user-select:none` is unverified.
- Pre-existing: hit regions are larger than painted faces; docked blank areas remain swallowed by their wrapper (outside the floating scope).
- Landscape blank-area passthrough over the game is not in the committed script.

## Decision

- `pass`
