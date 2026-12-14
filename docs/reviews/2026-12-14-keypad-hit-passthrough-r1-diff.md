# Review Report

## Context

- PR: not opened at review time (branch `fix/keypad-hit-passthrough`)
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `f7972b9`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: full diff read, under 300k tokens
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P2] `.keyboardHit { touch-action: none }` disables the key editor's swipe-to-scroll — apps/web/src/keyboard/keyboard-canvas.css:21

Trigger → on the scheme editor (`#/keyboard/scheme/:id`: SchemePage.jsx:139 → ScreenKeysEditor.jsx:68-71 → KeyboardCanvas) or the in-game scheme editor, start a vertical swipe on any drawn key at non-wide width.

Call path → the SVG key shapes become the pointer target (`pointer-events: all`), and the effective `touch-action` is intersected along the target's ancestors. `.keyboardHit { touch-action: none }` overrides the editor's deliberate `pan-y` / `pan-x pan-y` on `.screenKeysBoard .keyboardCanvas` (key-picker.css:62,67). `handleDown` captures the pointer and treats the gesture as a key slide.

Incorrect result → a finger swiping over the keys no longer scrolls the scheme page or the wide console; the page stays put and keys are pressed/slid. This contradicts key-picker.css:61 ("A finger that swipes over the keys scrolls the page").

Affected scenario → standalone 键盘 → 方案 editor and in-game scheme sheet; the editor board covers most of the viewport. Introduced by this change.

Fix → remove `touch-action: none` from `.keyboardHit`. Every runtime context already declares `none` on `.keyboardCanvas` / `.keypadFloatKeys`; the editor keeps its `pan-y` / `pan-x pan-y`. Add a browser check that a swipe starting on a key in the editor scrolls `.subPageBody`.

No P0/P1 findings. The core mechanism (SVG key-shape layer, pointer-events chain, pointer capture, hit shapes matching hit-test.js) is sound: rects match `contains`, the wheel circle matches `wheelGeometry` exactly, and the corner path differs from the hit-test region by only a ~0.001-unit chord sliver. The changeset, root script and verification script are in scope; no generated artifacts committed.

## Verification

- Commands:
  - `node --test apps/web/src/keyboard/key-shapes.test.js apps/web/src/selection-guard.test.js` → 11/11 pass
  - `node --test apps/web/src/app-contract.test.js apps/web/src/motion.test.js` → 5/5 pass
  - `git diff 728c1f1...f7972b9` inspected; `git status --short` clean
  - Isolated headless-Chrome touch-action harness (outside the app): drag starting on the SVG shape left `scrollTop` at 0; drag starting on the surrounding `pan-y` div reached 85; adding `preventDefault()` on pointerdown did not stop scrolling, isolating `touch-action: none` as the cause
- Device/runtime: macOS, headless Chrome only
- Result: fix_required on the P2

## Residual Risk

- Unverified platforms/scenarios: no Android WebView or iOS Safari run; SVG `pointer-events: all` and `touch-action` on SVG children are unverified on real WebViews. Landscape floating-pad blank-area passthrough was not explicitly exercised.
- The scheme editor was not otherwise exercised; the P2 is exactly there.
- Rounded keys keep their full rectangular hit box (matching `hit-test.js` and the intentional larger targets), so the `key-shapes.js` header comment saying "exactly what KeyboardCanvas draws" overstates it for rounded keys.
- The P2 fix must be re-reviewed in a new round with a browser check that swiping over editor keys scrolls.

## Decision

- `fix_required`
