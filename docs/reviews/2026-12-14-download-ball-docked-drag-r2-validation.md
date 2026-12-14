# Review Report

## Context

- PR: #145 (`fix/download-ball-docked-drag`)
- Base SHA: `2e3ffa121c8bef755ab406d2df3f6a737d3cc3a5` (`origin/main`)
- Head SHA: `123531a23c85009bcd4afcab77b366fb63c011a8`
- Reviewer model: `claude-code-agent (Claude)` (runtime reports model label `deepseek-v4.1-flash`)
- Reasoning: default (not surfaced by runtime)
- Context budget: under 300k tokens
- Review round: `R2`
- Review pass: `validation`

## Findings

### [P3] Emulator-screen avoidance can override an in-flight drag when the dock side changes — `apps/web/src/DownloadTray.jsx:444-447`

Trigger -> A drag commits its first `position` while the ball does not overlap the emulator screen band (e.g. it is docked above or below the picture), the finger then moves over the picture (direct writes only), and the finger crosses the viewport midpoint while `data-dragging` is still set, so `side` changes and `setPosition` runs.

Call path -> `onBallPointerMove` (DownloadTray.jsx:428) writes the drag position directly via `--ball-top` (line 452) and only calls `setPosition` on the first move and on side changes (line 447). `top` is recomputed as `ballTopFor(position, viewport, screen, docked)` (line 418), and `ballTopFor` applies the emulator-screen avoidance (lines 135-155). On a side change React re-renders and writes the avoided `top` into the dock's inline style; `mobile-ui.css:1331` has already disabled the transition for `data-dragging`, so the ball jumps immediately.

Incorrect result -> The ball leaves the finger. Reproduced independently with a synthetic `#display` at top 220 / bottom 640: after the side change at finger y=400, the ball centre was 180, error 220 px, held across 28 rAF samples with `data-dragging=true` and inline `--ball-top: 180px`; one further pointermove (x=182, y=400) restored centre 400 (error 0). This contradicts the PR's stated behavior that the ball may pass over the picture while dragging and that avoidance is applied only when the drag settles (DownloadTray.jsx:123-133, 455-466).

Affected scenario -> Repositioning the ball over the game picture while switching it from one dock edge to the other. It self-corrects on the next pointer event, but if the finger pauses exactly after crossing, the ball stays visibly separated from the touch point.

Fix -> Do not apply the screen-avoidance branch while a drag is active: keep the last direct drag top in a ref and re-apply it in a `useLayoutEffect` after `position` commits, or track `dragging` in state and use `clampBallTop(lastFingerY, viewport)` (without the `screen` branch) for the rendered `top` during the drag. Add a verifier case that commits a position outside the screen band, moves over the picture, crosses the midpoint, holds, and asserts `|ball centre − finger| ≤ 6 px`.

**R1 findings disposition (verified):**
- R1 P2 (`BALL-1d` flaky) — fixed. The verifier now samples only while `data-dragging` is present and uses 8 px steps (verify-downloads.mjs:457-473). Three consecutive runs: `samples` 48/50/48, `max` and `p95` `0.0000152587890625` px, no real-lag samples.
- R1 P3 (dead right-docked badge rule at `mobile-ui.css:1509`) — fixed. The dead `.downloadBallCore > *` / `.docked .downloadBallIcon` rules are gone; the wave rules that actually apply are at `mobile-ui.css:1464-1505`.

No P0/P1/P2 findings.

## Verification

- Commands and results:
  - `pnpm test:web` → `1..437`, tests 437, pass 437, fail 0 (`duration_ms` ≈ 2915).
  - `pnpm build` → Vite success, 1291 modules, `✓ built in 12.48s` (only the pre-existing >500 kB chunk warning). Output: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball-docked-drag/apps/web/dist/` and `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball-docked-drag/public/` (both git-ignored; `git status --short` clean).
  - `VERIFY_BASE_URL=http://127.0.0.1:5184/ node apps/web/verify-downloads.mjs` → 3 runs, each `29/29 PASS`, `all checks passed`, no FAIL.
    - `BALL-1a` PASS; `BALL-1` PASS (`visibleWidth` 28 px, right half).
    - `BALL-1b` PASS: `layers` 3, `waveHits` 55, `icon` false, `glyph` false, `wavesInside`/`wavesAnimated` true, `badgeText` "2", `badgeInside` true, visible `[362,390]`.
    - `BALL-1d` PASS: `samples` 50/48/48, `max` = `p95` = `0.0000152587890625` px.
    - `BALL-1c` PASS: left visible `[0,28]`, `waveHits` 56, `layers` 3, badge "2".
    - `BALL-6` PASS: light best contrast 13.004, dark best 13.738.
    - `BALL-2` PASS (opens center, undocks); `BALL-3` PASS (re-docks after 2 s).
    - `BALL-4` PASS: ball centre 186 vs screen 220-640, `inside:false`.
    - `BALL-5` PASS: release over screen settles at centre 186, `outside:true`.
  - Independent CDP harness `/tmp/r2-drag-verify.mjs` (own headless Chrome on private port, own slow file server, own profile, 390×844 dsf2, touch emulation) → `12/12 passed`, console errors `[]`.
    - Right drag: 50 samples over 24 × 8 px steps; finger 362.48→546.48, top 334.48→518.48 (the constant 28 px is half the 56 px ball because `clampBallTop` centres the ball on `clientY`); projected top error and centre error `max = p95 = 0.0000153` px, mean `0.000002`.
    - Left drag: 50 samples; top/centre error `max = p95 = mean = 0`.
    - Transitions while `data-dragging`: all 50 samples `transition-duration: 0s`, `transition-property: none`; explicit mid-drag read same.
    - Re-dock after release: not docked at ~0.95 s, docked at ~2.55 s.
    - Release over screen: before 738.48 (below screen), during drag centre 400 over screen with `data-dragging` true, after release centre 180, screen 220-640, `outside:true`, `data-dragging:false`.
    - Waves: three layers `downloadBallWaveMove` 3.2/4.4/2.6 s; normal-motion `currentTime` advanced 283.24→500.00 ms; layer boxes intersect the visible half on both sides; no `.downloadBallIcon svg`, no `↓` glyph.
    - Themes: light surface `[255,252,245]`, per-layer contrast 10.59/13.00/8.64; dark surface `[19,28,46]`, per-layer 12.54/13.74/11.46. Screenshots: `/tmp/xiaochao-r2-out-84226/waves-light.png`, `/tmp/xiaochao-r2-out-84226/waves-dark.png` (visual: half-ball, three wave bands, "2" badge, no icon).
    - `prefers-reduced-motion: reduce`: `matchMedia` true; each layer `animation-duration` `1e-05s`, `iteration-count` 1, `getAnimations()` empty both immediately and 300 ms later.
  - P3 probe `/tmp/r2-crossing.mjs` → reproduced the 220 px off-finger jump described above; no console errors.
- Device/runtime: macOS Darwin 25.5.0, headless Google Chrome 159.0.8154.59, 390×844 CSS px at deviceScaleFactor 2, touch emulation (CDP `Input.dispatchTouchEvent`); dev server confirmed to be Vite running from this worktree and serving the `data-dragging` code.
- Console errors: none (`Runtime.exceptionThrown`, console `error`/`assert`, and `Log.entryAdded` error all empty). Notice endpoints were blocked in both the verifier and the independent harness, as in the existing verifier design.

## Residual Risk

- Unverified platforms/scenarios: no real Android/WebView, Quark, UC, or iOS device; no real-finger coalescing, forced rotation, safe-area/notch insets, app-driven theme switching, or real-device FPS/jank measurement. Remaining P3 edge case above.
- External dependencies: wave rendering uses `color-mix(in srgb, ...)` and the CSS `translate` longhand (`mobile-ui.css:1489-1505`); older WebView versions are unverified and no fallback was exercised.
- Still needs human confirmation: emulator avoidance was tested with a synthetic `#display` rect, not the real runtime game screen; notice/announcement dialogs were suppressed, so their layering with the ball was not exercised. The serial download queue means the second job was queued, not a parallel download.
- Build output is git-ignored and was not committed; the repo has no tracked or untracked changes.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable (no unresolved P2 after R3).

## Decision

- `pass`
