# Review Report

## Context

- PR: #137 `feat: keep finished downloads until installed and add the download ball`
- Base SHA: `69cc2b9` (`origin/main`)
- Head SHA: `8f4659c` (worktree `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball`, clean). `018d31a..8f4659c` contains only `chore: drop unused download ball refs` (removes `panelRef`/`ballRef`, no behaviour) and test-file changes (JAR fallback + extra assertions), so the runtime/probe results taken at `018d31a` apply unchanged.
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: not exposed by this harness
- Context budget: not exposed by this harness; review limited to `AGENTS.md`, `docs/review-matrix.md`, the spec, `origin/main...HEAD` diff, and the call-chain files (`DownloadTray.jsx`, `downloads.js`, `download-install.js`, `game-install.js`, `Stores.jsx`, `mobile-ui.css`, `orientation.js`, `rotated-scroll.js`, `responsive.js`, `J2MEPlayer.jsx`, `App.jsx`, `verify-downloads.mjs`, `runtime/j2me/screen.js`, `runtime/j2me/touchpad.js`)
- Review round: `R2`
- Review pass: `validation` (diff/feature-audit were completed by the separate reviewers; this pass executes the behaviour)

## Findings

No P0 / P1 / P2 findings.

### [P3] With no letterbox the ball still sits on the emulator picture — `apps/web/src/DownloadTray.jsx:344-355`, `apps/web/src/mobile-ui.css:1305`

Trigger: a virtual screen that covers the whole layout viewport (a full-bleed landscape stage, or any `#display` that spans the full width/height), with a download running.

Call path: `useGameScreenRect()` returns the screen box -> the `top` memo only tries `above = screen.top - half - 12` and `below = screen.bottom + half + 12`; when neither fits `min`/`max` it falls through to the unmodified `y`.

Incorrect result: the ball stays at `position.ratio * height` and overlaps the picture. Measured with a synthetic `#display` at `0,0,390x844`: ball `top 326.5/bottom 382.5`, screen `0..844`, `overlap: true`. The real fixtures did not hit this (the J2ME screen is 269-330px wide, and the turned layout leaves the ball at layout x 816-872 while the screen ends at 587), so it is not observable in the shipped fixtures.

Impact: the spec's wording is "优先落在上下留白" (prefer the letterbox), so this is a documented fallback rather than a contradiction; on a future full-bleed runtime the ball would cover the game.

Fix (optional, before or after merge): when neither band fits, keep the ball at a corner of the screen with reduced opacity/auto-hide, or clamp it to the side margin. Record the accepted fallback in the spec so it is not re-litigated.

### [P3] `verify-downloads` still under-constrains the ball geometry and the turned page — `apps/web/verify-downloads.mjs:294-331, 449-465`

Trigger: any regression that docks the ball immediately (instead of after 2 s), docks it fully outside the viewport, or breaks the turned-layout placement.

Call path: `BALL-1` only samples the state after `sleep(2400)` and accepts `rect.left > width - 40`; `BALL-4` uses a synthetic `#display`; `BOOT-3` builds a synthetic 390x390 host and never turns the real page (`--viewport-width/height` are set by hand).

Incorrect result: the committed suite cannot distinguish "docks after 2 s" from "docks instantly", cannot detect a ball that is fully outside the viewport, and does not exercise `orientation.js`'s own `cw` rotation.

Impact: the regression test is weaker than the acceptance criteria; R2 closed the gap with external probes (below), but the gap returns after this round.

Fix: assert `!docked` at ~1.2 s and a dock timestamp in `1.9..2.7 s`; assert the visible width is 26-30px; drive the real turn with `ScreenSetup.setOrientation('landscape')` (or `__XIAOCHAO_ORIENTATION__.request`) instead of the synthetic host, and assert the panel's layout box against `--viewport-height`.

### [P3] The framed-runtime avoidance in the fixtures is horizontal clearance, not the letterbox branch — `apps/web/src/DownloadTray.jsx:344-355`

Trigger: a real J2ME launch, portrait 390x844.

Call path: `#display` is 269-330px wide and centred, so the docked ball (x 362-418) clears it on the x axis; the `above`/`below` branch never runs for these three fixtures.

Incorrect result: a bug in the y-avoidance branch would not show up with the current JAR set; only the synthetic full-width probes exercise it.

Impact: low (the branch is exercised by `P1-9..P1-11` in this round, not by the committed suite). Same root as the P3 above.

Fix: add one fixture-independent check (a full-width `#display` via CSS on the real frame) to `verify-downloads`.

## Verification

### Environment

- macOS, headless Chrome `--headless=new` (`/Applications/Google Chrome.app`), `Emulation.setDeviceMetricsOverride` 390x844 @2x, `setTouchEmulationEnabled`, `--disable-background-timer-throttling`.
- Dev server the task supplied: Vite `http://127.0.0.1:5176/` proxying `/style /config /java /jar /__52java /__flash` to the server on `http://127.0.0.1:8096/` (real `games/jar` + real `java/classes.jar`, 2.3MB).
- Store probe used the real upstream catalogue/mirror (`https://java.52emu.cn` via `/__52java/*`).

### Commands and results

1. `git fetch` / `git log` / `git status --short` -> head `8f4659c`, base `origin/main` `69cc2b9`, worktree clean, `018d31a..8f4659c` = unused refs + tests only.
2. `node --test apps/web/src/downloads.test.js` -> **23/23 pass** (`# pass 23`, `# fail 0`).
3. `VERIFY_BASE_URL=http://127.0.0.1:5176/ VERIFY_CDP_PORT=9398 node apps/web/verify-downloads.mjs` (at `018d31a`; the script has the same 23 checks at `8f4659c`, only its JAR fallback differs) -> **23/23 PASS, "all checks passed"**:
   - DOWN-1 `loaded 114688, paused`; DOWN-1b paused row; DOWN-2 refresh keeps 176KB + 继续; DOWN-2b no `.downloadBar`/旧文案.
   - DOWN-3 `Range` asked from `beforeReload 180224` -> `resumedStart 180224`; DOWN-4 finished job keeps `1 job / 128 chunks`, blob 2MB, head `0,1,2,3`; DOWN-5 tail `43,44,45,46`; DOWN-5b ack -> `0 jobs / 0 chunks`.
   - BALL-1 docked right, `rect 362..418` of a 390 viewport; BALL-2 tap opens, undocked; BALL-3 re-docks; **BACKDROP-1 `underClicks 0, open false`**; BALL-4 ball centre 186 above a 220..640 screen.
   - RECOVER-1 ready JAR installs after refresh; **RECOVER-1c `/game-a.jar` requests 1 -> 1 (no refetch)**; RECOVER-1b `0 jobs`; RECOVER-3 SWF keeps description/artwork; RECOVER-2 continue installs `验证游戏B.jar`; **RECOVER-2b start 8192**; DOWN-6 2 rows.
   - BOOT-1/2 overlay + bar inside the canvas; BOOT-3 panel `64..390` inside a 390-high viewport.
   - Challenge: BALL-1 cannot fail on early docking, and BOOT-3 is synthetic — see P3 above; both were re-tested externally below. BACKDROP-1 is meaningful: the probe button is z-index 708 under the 709 backdrop, so an intercepted tap is the only way to keep `underClicks 0`.
4. Ball probe (own CDP script, current head `8f4659c`) -> **14/14 PASS**:
   - P1-1 new job renders undocked with the peek; **P1-2 not docked at 1.5 s, first dock at 2055 ms**; P1-3 transform `translateX(28px)`, `rect 362..418`, **visible 28 of 56px**, peek hidden; P1-4 `elementFromPoint` on the visible half is the ball; P1-5 a real `Input.dispatchTouchEvent` tap on that half opens the centre; P1-6 open: `rect 334..390` (fully inside), `visibility:hidden` for both dock and ball, no paint over the panel; P1-7 panel `6..384 x 617..832`; P1-8 **no `.downloadBar`/`.downloadNotice` in the DOM and 0 matching CSS rules**.
   - P1-9 screen `220..640` -> ball `158..214`; P1-10 screen `0..500` -> ball `506..562`; P1-11 screen `420..844` -> ball `326..382`; all `overlap:false`. P1-12 full-screen `0..844` -> `overlap:true` (the accepted fallback, P3 above). P1-13 dragged to the left half -> `left docked`, rect `-28..28`.
   - P1-14 no console errors/unhandled rejections; only the pre-existing React Router warnings that `origin/main` also emits.
   - One earlier run at `e365ff4` hit a transient `null` on `.downloadBall` mid-probe together with a duplicated router-warning pair (a full page reload); it did not reproduce in the later runs or in the current head.
5. Framed J2ME probe (`三国赵云传之初出茅庐-2.jar`, run at `018d31a`; identical product code at `8f4659c`) -> **21/21 behavioural checks PASS** (R7-1's verdict explained below):
   - R1-1 lobby `.downloadBall/.downloadBallDock/.downloadCenter` = **0** during the framed game; R1-2 frame has exactly one ball while `runtime:j2me:java/classes.jar` is downloading; R1-3 ball `334..390 x 326..382` vs `#display`/canvas `60.5..329.5 x 66..425` -> no overlap; R1-4 the paused lobby job kept its bytes behind the frame.
   - R2-1 real boot (`__XIAOCHAO_J2ME_CTX`, display 303x359); R2-2 both `runtime:j2me:java/classes.jar` and `runtime:j2me:jar/三国….jar` appeared in the frame queue; R2-3 after boot **no runtime job and no `runtime:` chunk remains in IndexedDB** (acked); R2-4 lobby still 0 balls, frame ball gone.
   - R3-1 with six paused frame jobs the ball is still outside the screen; ball vs keypad also no overlap (recorded, not required).
   - R4-1 centre `6..384 x 272..832` inside 390x844; R4-2 the game point is covered by `.downloadCenterBackdrop`, 6 rows; **R4-3 a real tap on the game area closes the centre with zero stage-targeted pointer/touch/click events**; R4-4 a control tap after closing delivers `pointerdown/touchstart/pointerup` to the game `CANVAS` (proves R4-3 was interception, not broken input).
   - R5-1 `ScreenSetup.setOrientation('landscape')` -> real `data-forced-rotation=cw`, `--viewport-width/height = 844/390`; R5-2 panel layout `left 6, top 52, 832x326` inside the 844x390 layout; R5-3 physical box `x 12..338, y 6..838` inside the 390x844 screen (nothing clipped by the turned `#root`); **R5-4 a physical finger drag along the turned axis scrolls the list `0 -> 130`** (scrollHeight 637, client 251); R5-5 after 收起 the docked ball (`816..872 x 135..191`) is outside the turned screen (`257..587 x 0..390`).
   - R6-1 the frame's own `xiaochao:runtime-exit` returns to `#/library/j2me` with exactly one lobby ball and no frame; R6-2 the paused lobby job is still `paused` with the same `122880` bytes (no restore clobber).
   - R7-1: no errors/exceptions. The only extra warnings were two React Router "blocker on a POP navigation … window.location.hash" messages, emitted because this probe changed `location.hash` to enter the game instead of using the app's `startGame()` navigation; the remaining warnings are the same pre-existing router/Java ones `origin/main` emits.
6. Real store walk (own CDP probe, current head `8f4659c`, real `/__52java` mirror, 110KB/s CDP throttle only while pausing) -> **6/6 PASS**:
   - S1-1 clicked the real `加入库` for 仙剑奇侠传 (id 10388), paused from the centre at `32087/301807`;
   - S2-1 after `Page.reload` the job is still `paused` with the same 32087 bytes and offers `继续`;
   - S3-1 `继续` installed the game (`LocalJars.list()` contains 仙剑奇侠传) without returning to the store; S3-2 the store card label became `已加入`; S3-3 `jobs 0 / chunks 0`;
   - S3-4 the resume request carried **`Range: bytes=32087-`** to `/__52java/download`.

### Per-scenario result

| # | Scenario | Result |
| - | -------- | ------ |
| 1 | 23-check download verify, ball geometry/2s/half-visible, screen avoidance, no old `.downloadBar` | PASS (23/23; external probe strengthens the timing/hit-test) |
| 2 | Real J2ME in iframe: one ball in the frame, none in the lobby, outside `#display`/canvas, runtime jobs acked | PASS |
| 3 | Real store: pause mid-way, refresh, 继续, installs, `已加入`, chunks/jobs clear, Range resume | PASS |
| 4 | Centre over a game: backdrop closes without a game tap, panel inside a 390x390 turned layout, list scrolls with a finger | PASS |
| 5 | Console errors/unhandled rejections in the download flow | PASS (no product errors; pre-existing router/Java warnings only; probe-induced router warning noted) |

## Residual Risk

- 未验证的平台或场景:
  - No real Android or iOS device, no Android WebView. The `host=rn` native host path (orientation.lock capability, APK/WebView storage, native store download that bypasses the queue) was not executed.
  - The forced rotation was produced in headless Chrome by the game asking for landscape through `ScreenSetup.setOrientation` (coarse pointer emulated), not by a real device or an app host. The fullscreen-touch retargeting path in `rotated-scroll.js` (WebView recreating `Touch` wrappers) is unverified.
  - The framed game was entered by changing `location.hash`; the in-app entry (`startGame()`) and the in-game exit-confirmation buttons were not exercised, and that hash change produced the React Router blocker warning described above.
  - Only J2ME was launched. MRP frames, Flash/Ruffle frames, and MP landscape games (which would need the full-bleed case of P3-1) were not launched.
  - `verify-runtime-sheets.mjs` (known pre-existing SHEET-6 failure) and `verify-runtime-saves.mjs` were not re-run in R2, so the known failure's pre-existing status was not re-confirmed in this round.
  - Performance is not measured (no FPS/P95/long-task run); the tray adds a 1.5s measurement interval, a `ResizeObserver` and a 0.8s speed ticker, unprofiled.
  - `navigator.storage.persist()` granting was not inspected; only the queue's `persistent: true` (IndexedDB available) was observed.
  - Ready-retention beyond the 7-day TTL is covered by the unit test with an injected clock; wall-clock behaviour overdays was obviously not run.
- 外部依赖: the store walk used the live `java.52emu.cn` mirror; upstream changes or rate limiting can make that probe fail independently of the code. Server tests, `pnpm test:web`, `pnpm typecheck` and the production build were not re-run in R2 (R1 reported them green).
- 仍需人工确认: whether the no-letterbox fallback (P3-1) should be accepted as documented or fixed; whether the test-strength items (P3-2/P3-3) should be folded into `verify-downloads` before merge.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not required (no P2 open).

## Decision

- `pass`

No P0/P1/P2 findings. The three P3s are recorded: one accepted spec fallback (no-letterbox placement) and two test-strength gaps that this round closed with external probes. The report file is the only change in the worktree; it is not committed.