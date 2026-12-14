# Review Report

## Context

- PR: not opened at review time (branch `fix/keypad-hit-passthrough`)
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `f7972b9`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R1`
- Review pass: `validation`

## Findings

No P0/P1/P2 findings.

### [P3] KP-0 does not assert key-shape count equality or the computed host style — apps/web/verify-keypad-passthrough.mjs:150-163

The script counted shapes document-wide and asserted only `shapes > 0`, and checked `data-hit` (an attribute proxy) instead of `getComputedStyle(host).pointerEvents === 'none'`. A missing shape would not fail it. Fix: assert per-piece `shapes.length === Number(canvas.dataset.keyCount)` and computed host style.

### [P3] KP-1/KP-2 do not prove the blank touch reaches the game — apps/web/verify-keypad-passthrough.mjs:170-187

At the default portrait placement the pieces sit below the Flash screen, so the blank point targets the stage background, not the player. A dead overlay outside the keyboard would still pass. The reviewer closed this gap independently: after moving the action piece over the screen, a blank touch targeted `RUFFLE-PLAYER`, a listener on `ruffle-player` fired, and no key events occurred. Fix: add a moved-over-the-game case.

### [P3] The new script has no multi-touch coverage — apps/web/verify-keypad-passthrough.mjs

Only single-pointer gestures are dispatched. `verify-gamepad.mjs` GP-8/GP-9 and the reviewer's own I-2/I-3/M-1 probes cover three keys, two blank taps and a mixed key+blank gesture. Fix: fold the mixed case into the script.

### [P3] `pointer-events:none` applies to non-floating canvases too — apps/web/src/keyboard/keyboard-canvas.css:6-9

The `[data-hit="true"]` rule is global. No functional regression was observed (docked gamepad still works, page does not scroll, docked keypad does not overlap the screen), but it broadens behavior beyond the floating scope. Fix/confirm: document the scope decision or scope the rule to floating pieces.

## Verification

- Commands:
  - `pnpm test:web` → tests 427, pass 427
  - `node --test apps/web/src/keyboard/key-shapes.test.js apps/web/src/selection-guard.test.js` → 11/11
  - `pnpm build` → success, 1283 modules, 21.07s
  - `VERIFY_BASE_URL=http://127.0.0.1:5183/ node apps/web/verify-keypad-passthrough.mjs` → 7/7
  - `VERIFY_BASE_URL=http://127.0.0.1:5183/ node apps/web/verify-gamepad.mjs` → 26/26
- Independent probes (headless Chrome, same dev server):
  - I-1: nav 1 shape / 1 key, actions 6 / 6; piece/wrapper/host/Konva `pointer-events:none`, shape `all`
  - I-2: three simultaneous key touches → ArrowUp, Space, x all down then all up
  - I-3: two simultaneous blank taps → both targets outside `.keyboardCanvas`, 0 key events
  - I-4 discrimination: runtime-injecting the pre-fix `pointer-events:auto` styles makes the same blank point target `CANVAS` inside the keyboard
  - I-5: full-size layout `#/test/keyboard` → 104 shapes / 104 keys
  - I-6: T9 portrait → 17 shapes / 17 keys
  - R-1…R-3: action piece moved over the Flash screen → blank touch targets `RUFFLE-PLAYER`, a listener fires, 0 key events; a key touch still sends Space
  - M-1: one finger on A + one on a blank area concurrently → one Space press/release, blank target outside
  - H-1…H-3: handle stays `pointer-events:auto`; drag moves the piece (`0px` → `48px -48px`); tap opens the menu
- Device/runtime: macOS Darwin 25.5.0, headless Chrome, mobile emulation 390×844, touch emulation 5 points; app served by the worktree Vite dev server on 5183 with runtime/Flash assets proxied to the local Docker app on 8080.
- Result: PASS for the mechanism; no exceptions or console errors on the tested flows.

## Residual Risk

- Unverified: real Android WebView, Quark, UC, Xiaomi browsers, iOS Safari. Specifically `setPointerCapture` on a `pointer-events:none` host, SVG `pointer-events:all` hit testing, and `touch-action` on SVG shapes are only proven in Chromium.
- Quark/UC long-press-highlight CSS and the `dragstart` hardening are verified only in Chromium and unit tests.
- Floating T9/full-size runtime end-to-end is not exercised (shape counts verified on the standalone test page; geometry unit-tested for all layouts).
- Landscape blank-area passthrough over the game was not separately dispatched.
- Docked/non-floating blank pass-through was broadened beyond floating; no regression observed but not exhaustively audited.
- Corner arc is sampled in 24 chords; unit test tolerates ~0.03 layout units near the arc.
- Verification relies on the local Docker app on :8080 for proxied Flash/runtime assets.

## Decision

- `pass`
