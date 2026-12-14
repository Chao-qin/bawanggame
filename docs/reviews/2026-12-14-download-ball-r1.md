# Review Report

## Context

- PR: #137 `feat: keep finished downloads until installed and add the download ball`
- Base SHA: `69cc2b9` (`origin/main`)
- Head SHA: `cb50ee9` as assigned; the branch advanced while this review ran and the worktree is now at `73958eb` (3 follow-up commits: `42cd235`, `70e016b`, `73958eb`). Diff review covered `origin/main..cb50ee9` and the follow-up `cb50ee9..73958eb` delta; findings below are checked against `73958eb` unless stated otherwise.
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: not exposed by this harness
- Context budget: not exposed by this harness; review limited to the diff, `AGENTS.md`, spec/plan, and the call-chain files (`downloads.js`, `download-install.js`, `game-install.js`, `localFlash.js`, `Stores.jsx`, `DownloadTray.jsx`, `mobile-ui.css`, `App.jsx`, `J2MEPlayer.jsx`, `MrpPlayer.jsx`, `runtime/j2me/config/localjars.js`, `orientation.js`, `responsive.js`, `rotated-scroll.js`, `verify-downloads.mjs`)
- Review round: `R1`
- Review pass: `diff`, `feature-audit` (validation executed for the web paths that could be run; see Verification)

## Findings

### [P2] A finished ("待入库") download is silently purged by the 7-day TTL — `apps/web/src/downloads.js:295`

Trigger: a store download reaches `ready` and the library write never happens (page closed during `LocalJars.add`, or the player leaves 待入库 in the center uninstalled); the app is then not opened for more than `INTERRUPTED_TTL` (7 days); the player opens the app again.

Call path: `useDownloads()` -> `queue.restore()` -> `downloads.js:295` `if (job.updatedAt && now() - job.updatedAt > ttl) { await storage.remove(job.id); continue }` -> the `ready` branch at `downloads.js:317` (and its "keep the bytes until ack" comment) is never reached, and `putJob` at `:326` does not refresh `updatedAt`.

Incorrect result: `storage.remove` deletes the job record and all of its chunks. The job never enters `jobs`, so the download center renders nothing, and no notice is shown. The image of the bug this PR exists to fix is reproduced with a 7-day fuse instead of an 8-second window.

Impact: the acceptance criterion "下载完成不等于删除 … 直到调用方成功写入本机库或模拟器真正使用后调用 `ack`" (spec 目标行为 1) is false past 7 days. A completed download is lost without any user-visible trace, and the player must find the game in the store and download it again. The spec only applies the TTL concept to interrupted jobs; nothing in the spec or UI mentions an expiry for finished ones.

Fix: do not apply `ttl` to `ready`/`done` records (keep the expired-bytes cleanup for `interrupted`/`paused`/`failed`/dead `downloading`), or introduce a separate ready retention with an explicit, visible expiry message in the center; if retention is kept, refresh `updatedAt` whenever a ready job is restored so that a player who sees it is not still inside the fuse. Add a unit test: `restore()` with a `ready` job whose `updatedAt` is older than `ttl` must keep the job and its chunks.

### [P2] Verification false positive: the two JAR recovery checks asserted nothing at the assigned head — `apps/web/verify-downloads.mjs:114` (cb50ee9)

Trigger: run `node apps/web/verify-downloads.mjs` at `cb50ee9`.

Call path: `waitFor()` evaluated `!!(${expression})`. For `expression` = `window.LocalJars.list().then((list) => list.some(...))` the value is a Promise, `!!promise` is always `true`, so the wait returned on the first poll; `RECOVER-1` (`:321`) and `RECOVER-2` (`:344` at that head) then asserted a literal `true`.

Incorrect result: "19/19 PASS" at `cb50ee9` did not prove that 入库 after a refresh installs a real JAR, nor that 继续+入库 does. `RECOVER-1b` (DB empty) and `RECOVER-2`'s later `cleanupJars` could still pass with no JAR installed.

Impact: the claimed end-to-end evidence for the PR's two headline recovery paths was a false positive; a regression that broke both installs would have shipped with a green run. The PR's own evidence list should not be trusted for these two checks until the fixed script is executed.

Fix: already fixed at `73958eb` (`waitFor` now awaits the expression, and `BALL-2/3` click 收起 instead of the hidden ball). Required before delivery: re-run `pnpm verify:downloads` on `73958eb` and attach the output; also assert the installed record's `sourceId`/`file` and that `dbCounts().jobs === 0` for both recovery checks. (I did not re-run it here per instruction; my 19/19 run predates this fix and is therefore not evidence for RECOVER-1/2.)

### [P3] A recovered 直链添加 install loses the description and the chosen artwork — `apps/web/src/components/Stores.jsx:105`

Trigger: 直链添加 with 游戏说明 and a selected 封面; the SWF bytes finish (`ready`); the page is refreshed before `addFromUrl` writes to `flash-local`; the player presses 入库 in the download center.

Call path: `Stores.jsx:105` persists only `{ type: 'flash', name, sourceUrl }` -> `download-install.js:28` `installSwf({ name, sourceUrl, coverUrl: undefined, blob })` -> `game-install.js:21-23` `addFromUrl(sourceUrl, { name, description: '', artwork: await artworkOf(undefined) }, …)`.

Incorrect result: the recovered record has an empty `description` and no `artwork`, unlike the record the same store flow would have written; `game-install.js`'s comment promises "exactly the record the store would have produced".

Impact: user-supplied metadata is silently dropped in the exact interruption window this PR is meant to make safe. The game itself installs, so this is not blocking.

Fix: persist `description` (and the selected artwork `Blob`) in the installer descriptor and pass them through `installDownloaded` -> `installSwf`; add the description to the direct-link installer at minimum.

### [P3] `RECOVER-1` still does not verify its own claim ("without downloading again") — `apps/web/verify-downloads.mjs:329-336`

Trigger: any code path that re-downloads the JAR before installing from a `ready` job.

Call path: the file server already records every request in `requests`, but the check only waits for `LocalJars.list()` and asserts `true`.

Incorrect result: the check name claims a no-refetch property that is not measured; only the unit test ("a finished download and its installer survive a reload", with a throwing `fetchImpl`) covers it.

Impact: weak evidence for the central "不必重新下载" promise in the browser environment; low risk because the unit test does cover it.

Fix: snapshot `requests.length` before clicking 入库 and assert that no `/game-a.jar` request was recorded afterwards.

### [P3] Missing blocking-level unit coverage for two ready-state branches — `apps/web/src/downloads.test.js`

Trigger: regressions to (a) `start()` on a `ready` job whose chunks were evicted/incomplete (`downloads.js:637-651`: `discardChunks` -> `queued` -> visible re-download), and (b) the ready/TTL interaction from the first finding.

Call path: no test exercises `restore()` with an expired `ready` record, nor `start()`/`resume()` on a ready job whose `storage.blob()` is short.

Result: (b) is exactly the hole that lets the P2 above exist; (a) is the only guard that keeps an install from failing on evicted bytes.

Impact: the "visible re-download instead of an install that fails" contract is untested; the "keep until ack" contract is only tested inside the TTL window.

Fix: add the two unit tests; the expired-ready test is required together with the first finding's fix.

## Verification

- Commands run (worktree `/Users/huangqinchao/work/project/xiaochao-bawang-wt-download-ball`):
  - `git status --short`, `git log --oneline -5`, `git worktree list`, `git diff --stat origin/main...HEAD`, `git diff --check origin/main...HEAD` -> branch clean at review start, no unrelated/generated files in the diff, `diff --check` OK.
  - `node --test apps/web/src/downloads.test.js` -> 18/18 pass.
  - `pnpm test:web` -> 416/416 pass.
  - `VERIFY_BASE_URL=http://127.0.0.1:5176/ VERIFY_CDP_PORT=9377 node apps/web/verify-downloads.mjs` -> 19/19 PASS (run against the then-current worktree; see the P2 above — the two RECOVER waits were no-ops at `cb50ee9`, so this run is **not** evidence for the JAR recovery paths).
  - `VERIFY_BASE_URL=http://127.0.0.1:5176/ VERIFY_CDP_PORT=9388 node apps/web/verify-local-flash.mjs` -> "Game dedup and batch uninstall smoke: pass", "Local Flash store smoke: pass" (existing store/direct-link UI flows, including duplicate handling, are not broken by the `ready`/`ack` change).
  - Reviewer probe for a flash (SWF) recovery install and the open-center hit targets: aborted by a CDP harness error (`Inspected target navigated or closed` after `Page.reload`); no results, so that path is code-read only.
- Device/runtime: macOS, headless Chrome (`--headless=new`, 390x844 emulation) against the dev server at `:5176`; IndexedDB-backed queue; no Android device/emulator.
- Results: unit and web suites green; both browser suites green on the web paths; the two recovery checks are unproven at the assigned head (P2, fixed at `73958eb`), and the ready-TTL loss is reproducible by construction from `downloads.js:295` (untested by any suite).

## Residual Risk

- 未验证的平台或场景:
  - Android APK / WebView (`host=rn`, native downloads, origin-level storage eviction). `JavaStore`'s host path now routes through `installJar`, which is code-equivalent to the previous inline `LocalJars.add`, but it was not executed on a device.
  - Real-device touch: 2-second dock, drag-vs-tap, and turned-page geometry. The turned-page math depends on the `orientation.js` coordinate shim (pointer remap + `getBoundingClientRect` remap); checked by reading only, not on a device.
  - A framed J2ME/MRP game with a live download: single-ball behavior (`App.jsx:804-809` hides the lobby tray; `RuntimeFramePage` renders the frame's own tray) and `#display` avoidance (`DownloadTray.jsx:135-179`) were verified by code reading only; the runtime smoke claimed in the PR description was not reproduced.
  - Store download completing while a framed game runs (parent tray unmounted, store pane still mounted -> install continues in the background) was code-read only.
- 外部依赖: server `pnpm vitest run` (91/91), `pnpm typecheck`, and `pnpm --filter @xiaochao/web build` were reported by the implementer and not re-run here; the dev server used for the browser runs proxies `/style`, `/config`, `/java` to the server on `:8080`.
- 仍需人工确认: re-run of `pnpm verify:downloads` on `73958eb` (required evidence for RECOVER-1/2); the ready-TTL product decision (keep indefinitely vs. visible expiry).

### P2 Risk Acceptance (required only when P2 remains after R3)

- Authorized owner:
- Traceable artifact/issue ID:
- Follow-up owner:
- Expiry or target date:
- Risk acceptance record/link:

## Decision

- `fix_required`

One P2 is open at `73958eb`: a `ready` (finished, uninstalled) download is silently deleted by the 7-day `ttl` in `restore()`, contradicting the spec's "keep until `ack`". The second P2 (verify false positive) is already fixed by `73958eb` but needs a re-run as evidence. No P0/P1 found. Next round: fix the ready-TTL behaviour, add the two unit tests, address the P3s or record them, then `R2` diff review + feature audit on the new diff, with `pnpm verify:downloads` on the fixed script.