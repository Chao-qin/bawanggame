# Review Report

## Context

- PR: #141
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `cf1d62a`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: full diff + verifier + relevant source, under 300k tokens
- Review round: `R2`
- Review pass: `validation`

## Findings

No P0/P1/P2 findings.

### [P3] The committed verifier still has no editor swipe-to-scroll regression check — apps/web/verify-keypad-passthrough.mjs

`verify:keypad-passthrough` covers only the floating Flash gamepad. A future `touch-action` regression in the scheme editor would leave the suite green. The R1 P2 is closed this round only by reviewer-side probes. Fix (non-blocking): add the editor case plus the `touch-action:none` injection discrimination.

## Verification

- `pnpm test:web` → tests 428 / pass 428 / fail 0
- `pnpm build` → success in 12.43s (only the pre-existing >500 kB chunk warning)
- `VERIFY_BASE_URL=http://127.0.0.1:5183/ node apps/web/verify-keypad-passthrough.mjs` → 9/9:
  - KP-0 both pieces `piece/host/canvas = none`, shapes 1/1 and 6/6, shape `all`
  - KP-7 moved piece over the player: blank point inside player rect, target `RUFFLE-PLAYER`, `game:true`, 0 key events
  - KP-8 key + blank: `rect(inside)` + `RUFFLE-PLAYER(game)`, Space held/released
- `VERIFY_BASE_URL=http://127.0.0.1:5183/ node apps/web/verify-gamepad.mjs` → 26/26
- Editor vertical scroll (independent CDP): `.subPageBody` 731/1128; fixed CSS swipe on a key → scrollTop 80→245 (Δ+165); injected `touch-action:none` → 0→0 (Δ0); blank board → Δ+165
- Wide editor horizontal scroll (`full-size`, 390px): console 993/356, host `pan-x pan-y`; horizontal swipe on a key → scrollLeft 0→135; injected old `none` → Δ0
- Swipe does not open the picker: after swipe `.keyPickerPopup` absent, `data-pressed=''`, scrollTop 245; a plain tap opens it (360×492.5)
- dragstart guard in the real browser: touch-origin span drag → prevented; textarea/input/user-select:text → allowed; mouse-origin span/link → allowed; touch then mouse → allowed
- KP-7/KP-8 discrimination with pre-fix pointer-events injected: KP-7 target becomes `CANVAS` inside `.keyboardCanvas` (`game:false`), so the `game===true` assertion fails; KP-8 loses the game hit, so `some(game)` fails
- Runtime keypad swipe: target `rect`, Escape down/up, 0 pointercancel, no page scroll; computed chain shape/g/svg `auto`, host/wrappers `none`
- Console: no errors on home, editor, keyboard-test or Flash routes; only known warnings
- `git diff --check` clean; `git status --short` clean; HEAD `cf1d62a`; 14 expected files differ from base
- Device/runtime: macOS Darwin 25.5.0, headless Chrome, 390×844 mobile emulation, 5 touch points; Vite dev server on 5183, runtime/Flash proxied to Docker on 8080

R1 P2 is closed with a discriminating real-browser check. Runtime keypads remain non-scrolling.

## Residual Risk

- No real Android WebView, Quark/UC/Xiaomi or iOS Safari. Unproven there: SVG `pointer-events:all` on `fill="none"` shapes, `touch-action` intersection through SVG children, `setPointerCapture` on a `pointer-events:none` host, touch-origin `dragstart`.
- J2ME/MRP blank-area passthrough over the non-Flash stage was not dispatched; KP-7/KP-8 are `ruffle-player`-specific.
- Docked runtime swipe not dispatched (CSS audit only).
- Landscape blank-area passthrough and the in-game runtime-sheet editor scroll not dispatched.
- Ruffle shadow-DOM text input selection under explicit `user-select:none` unverified.
- Wide horizontal branch only with `full-size` at 390px in Chromium.
- Verification depends on the local Docker app on 8080 for proxied assets.
- Pre-existing: rounded keys keep rectangular hit boxes; the hit rule also applies to docked/test canvases (no regression observed).
- P3: editor-swipe regression not encoded in the committed verifier.

## Decision

- `pass`
