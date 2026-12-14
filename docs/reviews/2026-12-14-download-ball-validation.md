# Review Report

## Context

- PR: #137 `feat: keep finished downloads until installed and add the download ball`
- Base SHA: `69cc2b9` (`origin/main`)
- Head SHA: `5aebc0d` — the branch advanced four times while this round ran: `018d31a` -> `8f4659c` (unused refs + test-only JAR fallback) -> `f934bd5` (focus return, Tab trap, `aria-modal`, fresh TTL for a short finished record, two unit tests) -> `d2bd393` (`BALL-1a` + visible-width bound in `verify-downloads`, spec note for the no-letterbox fallback) -> `5aebc0d` (docs: an intermediate copy of this report). Product code has not changed since `f934bd5`; the later commits are tests, spec and docs only. The worktree at report time contains the final version of this report; the copy committed at `5aebc0d` is an intermediate draft.
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: not exposed by this harness
- Context budget: not exposed by this harness; limited to `AGENTS.md`, `docs/review-matrix.md`, the spec, the `origin/main...HEAD` diff, and the call-chain files (`DownloadTray.jsx`, `downloads.js`, `download-install.js`, `game-install.js`, `Stores.jsx`, `mobile-ui.css`, `orientation.js`, `rotated-scroll.js`, `responsive.js`, `J2MEPlayer.jsx`, `App.jsx`, `verify-downloads.mjs`, `runtime/j2me/screen.js`, `runtime/j2me/touchpad.js`)
- Review round: `R2`
- Review pass: `validation` (diff review and feature audit were completed by the separate passes; this one executes the behaviour)

## Findings

No P0 / P1 / P2 findings.

### [P3] With no letterbox the ball still sits on the emulator picture — `apps/web/src/DownloadTray.jsx:344-355`

Trigger: a virtual screen covering the whole layout viewport (a future full-bleed MP/landscape stage, or any `#display` spanning the full width and height), with a download running.

Call path: `useGameScreenRect()` returns the box -> the `top` memo tries only `above = screen.top - half - 12` and `below = screen.bottom + half + 12`; when neither fits it keeps the unmodified `position.ratio * height`.

Incorrect result: the ball overlaps the picture. Measured with a synthetic `#display` at `0,0,390x844`: ball `326.5..382.5`, screen `0..844`, `overlap: true`.

Impact: the spec says "优先落在上下留白" (prefer the letterbox), so this is a fallback, not a contradiction; the shipped J2ME fixture never reaches it (screen 269-330px wide, and on the turned page the ball sits at layout x 816-872 while the screen ends at 587). The spec (committed at `d2bd393`) now records the fallback, which matches the intended behaviour.

Fix (optional): in the no-letterbox case keep the ball at a screen corner with reduced opacity/auto-hide, or clamp it to the side margin; otherwise keep the spec note that is now committed.

### [P3] The suite's turned-page placement is still synthetic — `apps/web/verify-downloads.mjs:449-465`

Trigger: a regression in `orientation.js`'s turned placement or in the panel's layout height that the synthetic host does not reproduce.

Call path: `BALL-4` uses an injected `#display`; `BOOT-3` builds a synthetic 390x390 host and sets `--viewport-height` by hand instead of turning the real page; the dock timing and visible width are now asserted (`BALL-1a`, 28px in this run), so only the turned-page path remains synthetic.

Incorrect result: the committed suite cannot see a regression that only appears after `data-forced-rotation=cw` (the coordinate shim, `--viewport-width/height` swap, or the panel clipping inside the turned `#root`).

Impact: the timing and half-visibility acceptance criteria are now covered committed-side; the turned-page criterion is covered only by this round's external probe.

Fix: drive the real turn with `ScreenSetup.setOrientation('landscape')` (or `__XIAOCHAO_ORIENTATION__.request`) and assert the panel's layout box against `--viewport-height`, plus the full-width `#display` case from the next finding.

### [P3] The fixtures' screen avoidance is horizontal clearance, not the letterbox branch — `apps/web/src/DownloadTray.jsx:344-355`

Trigger: a real J2ME launch, portrait 390x844.

Call path: `#display` is 269-330px wide and centred, so the docked ball (`x 362-418`) clears it on x and the `above`/`below` branch never runs.

Incorrect result: a defect in the y-avoidance branch would not appear with the current JAR set.

Impact: low; this round exercises the branch synthetically (`P1-9..P1-11`) but the committed suite still does not.

Fix: add one full-width `#display` check in `verify-downloads` against the real frame.

## Verification

### Environment

- macOS, headless Chrome `--headless=new`, CDP `Emulation.setDeviceMetricsOverride` 390x844 @2x, touch emulation, `--disable-background-timer-throttling`.
- Vite dev server `http://127.0.0.1:5176/` proxying `/style /config /java /jar /__52java /__flash` to the server on `http://127.0.0.1:8096/` (real `games/jar` and the real 2.3MB `java/classes.jar`).
- The store probe used the real upstream mirror (`https://java.52emu.cn` through `/__52java/*`).

### Commands and results

1. `git log` / `git status --short` -> product code at `f934bd5`, tests at `d2bd393`, head `5aebc0d` (docs only); `018d31a..8f4659c` = unused refs + test fallback; `8f4659c..d2bd393` = focus/Tab/`aria-modal` + ready-TTL timestamp + two unit tests, then `BALL-1a`/width bound/spec note.
2. `node --test apps/web/src/downloads.test.js` -> **23/23 pass**, including the two new cases (`a short ready record becomes a visible interrupted task with a fresh TTL`, `start() on an in-memory ready job whose chunks were evicted downloads it again`).
3. `VERIFY_BASE_URL=http://127.0.0.1:5176/ VERIFY_CDP_PORT=9398 node apps/web/verify-downloads.mjs` (committed script at `d2bd393`, 24 checks) -> **24/24 PASS, "all checks passed"**:
   - DOWN-1 `loaded 114688, paused`; DOWN-1b paused row; DOWN-2 refresh keeps 176KB + 继续; DOWN-2b no `.downloadBar`/old text.
   - DOWN-3 `beforeReload 180224 -> resumedStart 180224` (Range); DOWN-4 `1 job / 129 chunks`, 2MB blob, head `0,1,2,3`; DOWN-5 tail `43,44,45,46`; DOWN-5b ack -> `0/0`.
   - **BALL-1a still undocked at 1.2 s**; BALL-1 docked right, `362..418` of a 390 viewport, **`visibleWidth 28`**; BALL-2 tap opens and undocks; BALL-3 re-docks; **BACKDROP-1 `underClicks 0, open false`**; BALL-4 ball centre 186 above a 220..640 screen.
   - RECOVER-1 ready JAR installs after refresh; **RECOVER-1c `/game-a.jar` 1 -> 1 (no refetch)**; RECOVER-1b `0 jobs`; RECOVER-3 SWF keeps description/artwork; RECOVER-2 continue installs `验证游戏B.jar`; **RECOVER-2b start 8192**; DOWN-6 2 rows.
   - BOOT-1/2 overlay and bar inside the canvas; BOOT-3 panel `64..390` inside a 390-high viewport.
   - Challenge: BACKDROP-1 is meaningful (its probe button sits at z-index 708 under the 709 backdrop, so only an intercepted tap keeps `underClicks 0`); BALL-1a + `visibleWidth 28` now pin the two-second timing and the half-visible geometry; BALL-4/BOOT-3 remain synthetic, so the turned page is covered only by the external probe below (P3).
4. Ball probe (own CDP script; geometry code unchanged after `8f4659c`, confirmed there and by the BALL-1/1a..4 run above) -> **14/14 PASS**:
   - **not docked at 1.5 s, first dock 2055 ms**; `translateX(28px)`, rect `362..418`, **28 of 56px visible**; `elementFromPoint` on the visible half is the ball; a real touch on it opens the centre; open state rect `334..390`, both dock and ball `visibility:hidden`, no paint over the panel; panel `6..384 x 617..832`; **no `.downloadBar`/`.downloadNotice` in the DOM and 0 matching CSS rules**.
   - Screens `220..640`, `0..500`, `420..844` -> ball `158..214`, `506..562`, `326..382`, all `overlap:false`; full-screen `0..844` -> `overlap:true` (the accepted fallback); dragged to the left half -> `left docked`, rect `-28..28`.
   - No console errors/unhandled rejections; only the pre-existing React Router warnings that `origin/main` also emits.
5. Framed J2ME probe (`三国赵云传之初出茅庐-2.jar`, run at `018d31a`; `018d31a..d2bd393` does not touch the runtime path — only focus/ARIA in the tray, a restore timestamp, tests and docs) -> **21/21 behavioural checks PASS**:
   - Lobby `.downloadBall/.downloadBallDock/.downloadCenter` = **0** during the framed game; the frame has exactly one ball while `runtime:j2me:java/classes.jar` downloads; ball `334..390 x 326..382` vs `#display`/canvas `60.5..329.5 x 66..425` -> no overlap; the paused lobby job kept its bytes behind the frame.
   - Real boot (`__XIAOCHAO_J2ME_CTX`); both `runtime:j2me:java/classes.jar` and `runtime:j2me:jar/三国….jar` went through the queue; after boot **no runtime job and no `runtime:` chunk remains in IndexedDB** (acked); lobby still 0 balls, frame ball gone.
   - With six paused frame jobs: ball still outside the screen; centre `6..384 x 272..832` inside 390x844; the game point is covered by `.downloadCenterBackdrop`; **a real tap there closes the centre with zero stage-targeted pointer/touch/click events**; a control tap after closing delivers `pointerdown/touchstart/pointerup` to the game `CANVAS`.
   - Real forced rotation via `ScreenSetup.setOrientation('landscape')` -> `data-forced-rotation=cw`, `844x390`; panel layout `left 6, top 52, 832x326` inside it; physical box `x 12..338, y 6..838` inside 390x844 (nothing clipped); **a physical drag scrolls the list `0 -> 130`** (scrollHeight 637, client 251); after 收起 the docked ball `816..872 x 135..191` is outside the turned screen `257..587 x 0..390`.
   - The frame's own `xiaochao:runtime-exit` returns to `#/library/j2me` with exactly one ball and the paused lobby job unchanged (`122880` bytes).
   - No errors/exceptions. Two React Router "blocker on a POP navigation … window.location.hash" warnings were emitted only because this probe changed `location.hash` to enter the game instead of using `startGame()`; the other warnings are the pre-existing router/Java ones.
6. Real store walk (own CDP probe, real `/__52java` mirror, throttle only while pausing) -> **6/6 PASS**:
   - clicked the real `加入库` for 仙剑奇侠传 (id 10388), paused from the centre at `32087/301807`;
   - after `Page.reload` the job is still `paused` with the same bytes and offers `继续`;
   - `继续` installed the game (`LocalJars.list()`), without returning to the store; the store card became `已加入`; `jobs 0 / chunks 0`;
   - the resume carried **`Range: bytes=32087-`** to `/__52java/download`.
7. Focus / dialog probe at `f934bd5` (unchanged at `d2bd393`) -> **6/6 PASS**:
   - opening the centre focuses its `收起` button and exposes `aria-modal="true"`;
   - Tab from the last control wraps to the first (`全部暂停`), Shift+Tab from the first wraps to the last (`取消`);
   - Escape closes the centre and returns focus to `.downloadBall` (`aria-label 下载中心，1 个任务 · 61%`);
   - no console errors.

### Per-scenario result

| # | Scenario | Result |
| - | -------- | ------ |
| 1 | 24-check download verify, ball geometry/2s/half-visible, screen avoidance, no old `.downloadBar` | PASS (24/24 at `d2bd393`; timing, half-visibility and hit-test also independently probed) |
| 2 | Real J2ME in iframe: one ball in the frame, none in the lobby, outside `#display`/canvas, runtime jobs acked | PASS |
| 3 | Real store: pause mid-way, refresh, 继续, installs, `已加入`, chunks/jobs clear, Range resume | PASS |
| 4 | Centre over a game: backdrop closes without a game tap, panel inside a 390x390 turned layout, list scrolls with a finger | PASS |
| 5 | Console errors/unhandled rejections in the download flow | PASS (no product errors; pre-existing router/Java warnings; probe-induced router warning noted) |
| 6 | Focus return, Tab trap, dialog semantics added in `f934bd5`/`d2bd393` | PASS |

## Residual Risk

- 未验证的平台或场景:
  - No real Android or iOS device and no Android WebView. The `host=rn` native host path (orientation.lock capability, APK/WebView storage, native store download that bypasses the queue) was not executed.
  - Forced rotation was produced in headless Chrome by the game requesting landscape through `ScreenSetup.setOrientation` (coarse pointer emulated), not by a real device or app host. The fullscreen-touch retargeting path in `rotated-scroll.js` (WebView recreating `Touch` wrappers) is unverified.
  - The framed game was entered by changing `location.hash`; the in-app entry (`startGame()`) and the in-game exit-confirmation buttons were not exercised, and that hash change produced the router blocker warning described above.
  - Only J2ME was launched. MRP, Flash/Ruffle and MP landscape frames (the full-bleed case of the first P3) were not launched.
  - `verify-runtime-sheets.mjs` (known pre-existing SHEET-6 failure) and `verify-runtime-saves.mjs` were not re-run in R2, so that failure's pre-existing status was not re-confirmed.
  - Performance is not measured (no FPS/P95/long-task run); the tray adds a 1.5 s measurement interval, a `ResizeObserver` and a 0.8 s speed ticker, unprofiled.
  - `navigator.storage.persist()` granting was not inspected; only `persistent: true` (IndexedDB available) was observed.
  - Ready retention past the 7-day TTL is covered by unit tests with an injected clock, not by wall-clock time.
- 外部依赖: the store walk used the live `java.52emu.cn` mirror; upstream changes or rate limiting can make that probe fail independently of the code. Server tests, `pnpm test:web`, `pnpm typecheck` and the production build were not re-run in R2 (R1 reported them green; the implementer's evidence is unchanged).
- 仍需人工确认: whether the no-letterbox fallback (first P3) is accepted — the spec now records it; and whether the turned-page coverage should be added to `verify-downloads` (last P3) before merge. The committed copy of this report at `5aebc0d` is an intermediate draft; the final text is the working-tree file and should replace it.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not required (no P2 open).

## Decision

- `pass`

No P0/P1/P2 findings. Three P3s are recorded: one accepted spec fallback (no-letterbox placement, now documented) and two test-strength gaps (turned-page coverage still synthetic; the real fixtures only clear the screen horizontally). The dock-timing and visible-width gaps were closed in `d2bd393`. The only change this reviewer added is the corrected version of this report; it is not committed.