# Review Report

## Context

- PR: #145
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `a41f91f26f7f6f8b5f4096f51a44bbeb15efdc47`
- Reviewer model: `claude-code-agent (Claude)` (runtime model label `deepseek-v4.1-flash`; provider not surfaced)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R3`
- Review pass: `diff`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball-docked-drag`

## Findings

No P0/P1/P2 findings. The two R2 P2s are fixed in the code path, and the unmount cleanup is sufficient (see Verification). Three P3s remain.

### [P3] BALL-5a cannot detect the R2 first-move overwrite it claims to guard — `apps/web/verify-downloads.mjs:584-605` (with `apps/web/src/DownloadTray.jsx:423-430, 456-466`)

Trigger -> run the committed verifier to BALL-5. The saved `position.ratio` is already inside the emulator band (BALL-1d leaves it at y≈546; the rendered 186 at BALL-4 comes only from screen avoidance). Pointerdown un-docks (memo 180, half 28). The first `touchMove` to y≈206 calls `setPosition` (DownloadTray.jsx:456-460) and its render recomputes the memo to the same 180, so React's style diff writes nothing; moves 2–3 (`:591-594`) direct-write 300/400 with no further render, and the 250 ms pause (`:597`) triggers no memo-changing render.

Call path -> the only value that could overwrite the direct write is the memo prop; in this flow the prop never differs from the last rendered value after a direct write, so the new layout effect is not exercised.

Incorrect result -> the check passes with the layout effect removed. Evidence: an instrumented copy of the verifier (Fetch fulfillment of `/src/DownloadTray.jsx`, `if (state?.moved && state.top != null)` -> `if (false)`, marker verified) ran on a private CDP port against the same dev server: `PASS BALL-5a ... center 400 ... error 0`, and `all checks passed`. A regression or removal of the R2 P2 fix would therefore pass the committed suite.

Affected -> verification evidence only; no runtime defect (the fix is independently confirmed by the R3 validation harness and by code inspection).

Fix -> make the pre-pause event one that changes the memo: settle the ball in the future letterbox (position ratio outside the screen band, e.g. y≈100) before adding `#display`, then one `touchMove` into the picture and pause; or keep a narrowed (0–200 px) screen and let the last move before the pause cross the midline, which changes `position.side` and the memo. Keep BALL-5 as is.

### [P3] BALL-7 does not assert that a drag was actually armed — `apps/web/verify-downloads.mjs:629-643`

Trigger -> the unmount-drag probe's `touchStart` misses the ball (a new overlay, geometry change, or a different element under the grip), so `drag.current` is never set.

Call path -> moves at `:629-633`, cancel at `:634`, but the check at `:643` only reads whether the next ball docks. With no drag armed, the next ball docks anyway.

Incorrect result -> the check can pass without exercising the `visible.length` cleanup, the same vacuous-pass class R2 found in BALL-5. Today it is effective: with `drag.current = null` removed from the cleanup (`DownloadTray.jsx:364-371`) via the same Fetch probe, only BALL-7 fails (`{"docked":false}`), which also proves the drag was armed in this environment.

Affected -> regression coverage only.

Fix -> after the two `touchMove`s (`:633`) assert `document.querySelector('.downloadBallDock').hasAttribute('data-dragging')` (optionally also that the centre moved) before canceling.

### [P3] BALL-6 still compares raw fill contrast, not the composited wave layers (carried from R2) — `apps/web/verify-downloads.mjs:502-535`, `apps/web/src/mobile-ui.css:1479,1492,1499`

Trigger -> a future change lowers the wave layer opacity (currently 0.6/0.5/0.45).

Call path -> `waveContrast` reads `getComputedStyle(path).fill` and compares it with `--ui-surface`; the rendered bands are those fills blended over the core gradient at the layer opacity.

Incorrect result -> the reported 13.004 (light) / 13.738 (dark) are raw fill contrasts; the check cannot detect an opacity regression. The current overlapping bands are visually adequate, so this is verification quality only, not a functional defect.

Affected -> contrast acceptance evidence only.

Fix -> composite the fill over the actual core background using the layer opacity (or sample rendered pixels) before comparing.

## Verification

- Commands and results:
  - `git diff --check origin/main...HEAD` → clean. `git status --short` → only an untracked `docs/reviews/2026-12-14-download-ball-docked-drag-r3-validation.md` written by a concurrent reviewer; it is not part of the reviewed head.
  - `pnpm test:web` → `1..437`, pass 437, fail 0.
  - `pnpm build` → Vite success (`✓ built in 14.37s`), only the pre-existing >500 kB chunk warning; output is git-ignored (`apps/web/dist/`).
  - `VERIFY_BASE_URL=http://127.0.0.1:5184/ node apps/web/verify-downloads.mjs` → `all checks passed`. BALL-5a `{"dragging":true,"docked":false,"center":400,"finger":400,"inside":true,"error":0}`; BALL-5 settles `center 180, outside:true`; BALL-7 `{"docked":true}`; BALL-1d `max = p95 = 0.0000153 px`.
  - Freshness: `curl http://127.0.0.1:5184/src/DownloadTray.jsx` contains the new layout effect; the Vite process on 5184 belongs to this worktree.
  - Instrumented probe A (private CDP port 9395, module fulfilled with `if (state?.moved && state.top != null)` → `if (false)`, marker verified): `all checks passed`, including BALL-5a `error 0` → BALL-5a is non-discriminating (finding above).
  - Instrumented probe B (same mechanism, `drag.current = null` removed from the `visible.length` cleanup): only `FAIL BALL-7 {"docked":false}` → BALL-7 is discriminating and the drag arms.
  - Probe scripts and the browser profile live only in `/tmp/r3-balldiff`; no repo files were modified.

- Fix assessment:
  - Layout effect (`DownloadTray.jsx:423-430`): sound. It writes only a DOM custom property from a ref, never calls a state setter, so it cannot loop or add renders; it runs after every committed render and re-applies the finger top before paint. All hooks precede the `return null` at `:525`, so hook order is stable. It interacts correctly with the release settle: `onBallPointerUp` clears `drag.current` before `setPosition`, and both the explicit settle (`:480`) and the memo use `ballTopFor(next, viewport, screen, false)`.
  - Unmount cleanup (`DownloadTray.jsx:364-371`): sufficient. When `visible.length` reaches 0 the component returns `null` (`:525`), so the button whose capture was set is removed, the browser implicitly releases pointer capture, `data-dragging` lives on the removed dock, and `suppressClick` is only set on a real release (`:475`). `onLostPointerCapture` remains as a backstop. No extra `releasePointerCapture`/attribute/suppressClick cleanup is required; if the ball were ever kept mounted while hidden, that assumption would need revisiting.
  - BALL-5 grip (`verify-downloads.mjs:584-590`) now hits the visible half on both sides; the release-over-picture path is genuinely exercised (BALL-5 settles at 180).
  - BALL-7's flow reliably unmounts mid-drag (probe B) and docks the next ball; no flake observed in three runs (unmodified, layout-off, cleanup-off).

- Device/runtime: macOS Darwin 25.5.0, headless Google Chrome (verifier default), 390×844 CSS px at deviceScaleFactor 2, CDP touch emulation, Node v22.22.0. No real Android/WebView/iOS/desktop device.

## Residual Risk

- Unverified platforms/scenarios: real Android WebView, iOS, Quark/UC; real-finger event coalescing and OS-level pointer interruption (only CDP `touchCancel`); forced-rotation drag with a live runtime; a real runtime `#display` (avoidance tested with a synthetic rect); notices were blocked/suppressed, so ball layering over dialogs was not exercised.
- Layout effect plus viewport change: if the viewport/safe area changes while a finger is still holding a moved ball (rotation, keyboard, fullscreen), the effect re-applies `state.top` clamped for the old viewport until the next pointermove. Not reproduced and no automated coverage; next move corrects it.
- Pre-existing timing race (unchanged): the 2 s re-dock timer can fire in the window between `pointerup` and the effect that reschedules it, docking immediately instead of after 2 s.
- External dependencies: wave fills use CSS `color-mix`, the `translate` longhand, and `translate3d(0, calc(...), 0)`; older WebViews remain unverified with no fallback exercised. `will-change: transform` is permanent (pre-existing).
- Carried P3 BALL-6 (composited contrast) is recorded and non-blocking; the parallel R3 validation report is an untracked artifact, not part of the head.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable (no unresolved P2).

## Decision

- `pass`
