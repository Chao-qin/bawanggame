# Review Report

## Context

- PR: #150
- Base SHA: `81e067a6efae58e938edbe0b4f72b57834b29703`
- Head SHA: `d792425d0eb241e378eb013f0b3521f7c2f6f5e1`
- Reviewer model: `claude-code-agent (Claude)` (harness-reported model id: `deepseek-v4.1-flash`)
- Reasoning: diff-review only (low reasoning)
- Context budget: ≤300k tokens
- Review round: `R2`
- Review pass: `diff`

Scope: full `git diff origin/main...HEAD` (9 files, 53 insertions / 104 deletions), `git show d792425`, both verification scripts in full, `AppDownloadGuide.jsx`, `app-guide.js`, `online.js`, `App.jsx` call sites, `ListView.jsx`/`Stores.jsx`/`Library.jsx`, `lobby-layout.test.js`, and `docs/app-interaction-contract.md`. Read-only; no edits made.

## Findings

### [P2] Packaged-host guide-absence assertions are still vacuous — the check runs before the 2.4s guide timer — `apps/web/verify-app-contract.mjs:205-211,223-228`

Trigger -> Run the documented `pnpm verify:app-contract` (or `VERIFY_BASE_URL=... pnpm verify:app-contract`).

Call path -> `load()` (`verify-app-contract.mjs:76-85`) waits for the root to mount, then `sleep(600)` + optional dismiss + `sleep(350)`, i.e. it returns roughly 0.95s after the React app mounts. `AppDownloadGuide` mounts with the app and only flips `visible` after a `setTimeout(..., full ? 2400 : 7000)` (`apps/web/src/components/AppDownloadGuide.jsx:28-30`); on `#/library/j2me`, `lobbyTab` is truthy (`App.jsx:643`, `App.jsx:933`), so the lobby path uses **2400ms**. The ENTRY-1 packaged checks then immediately read `!!document.querySelector('.appGuide')` (`verify-app-contract.mjs:206-211` and `223-228`).

Wrong result -> At ~0.95s the guide is not rendered in **any** host, because its 2.4s timer has not fired. So `!packaged.guide` and `!packagedDesktopMode.guide` pass even if the `isEmbeddedHost()` guard (`online.js:8-10`, `AppDownloadGuide.jsx:28,41`) were removed and the packaged host would render the guide 1.45s later. The guide clause of both checks cannot fail for the behavior it names; only the desktop-notice clause is discriminating. This is the same "packaged assertion passes vacuously" defect called out in R1's P2, now in a new form. The browser side of the pair is genuine: ENTRY-4 (`:147-153`) waits up to 5s for `.appGuideDownload`, which is longer than the 2.4s timer, so browser presence is a real observation.

Affected scenario -> Regression guard for ENTRY-1/ENTRY-4 host separation (packaged host must not offer the browser's app-download affordance). Repository verification tooling; no end-user runtime impact today.

Fix: after loading `?host=rn`, wait beyond the lobby timer before asserting absence (e.g. `await sleep(2600)` then assert `.appGuide` is still absent), or delete the guide clause and rely on the already-discriminating desktop-notice assertion. Optionally assert the pair explicitly: browser guide present within N s, packaged guide still absent after >2.4s.

### [P3] ENTRY-1 documentation still describes the removed header-action check, not the new guide check — `docs/app-interaction-contract.md:42`

Trigger -> Read the contract row after this PR.

Call path -> `ENTRY-1`'s rule names "install shortcut / desktop-site notice / browser-menu instruction", its Check column says "`?host=rn` header has no 桌面 action", and its owner is `InstallShortcutButton.jsx, DesktopSiteNotice.jsx`. The script now checks `!!document.querySelector('.appGuide')` plus the desktop notice (`verify-app-contract.mjs:206-211,223-228`) and no longer inspects header actions.

Wrong result -> The documented check no longer matches the implemented check; the app-download guide (owned by `AppDownloadGuide.jsx`) is asserted but not named, and "header has no 桌面 action" is no longer tested. Affected scenario -> future reviewers/implementers trust a stale coverage statement. Fix: update the ENTRY-1 row to name the app-download-guide absence and the browser-vs-packaged desktop notice, and include `AppDownloadGuide.jsx` in the owner column.

### [P3] STATE-1 still lists "header shortcut" as a scroll-capture trigger that this PR removed — `docs/app-interaction-contract.md:22`

Trigger -> A reader follows the State Retention contract.

Call path -> `1a086d8` removed the header action group and its `rememberLobbyScroll(); navigate(routePath({ type: 'keyboard' }))` handler. `rememberLobbyScroll` now only runs on tab switch / game start (`App.jsx:842,855`); no "header shortcut" navigation exists.

Wrong result -> STATE-1 documents a navigation trigger that no longer exists. Affected scenario -> docs/contract accuracy. Fix: drop "header shortcut" or replace it with the remaining triggers.

### [P3] TOUCH-2 doc overstates fine-pointer coverage — `docs/app-interaction-contract.md:34` vs `apps/web/verify-app-contract.mjs:231-240`

Trigger -> Read TOUCH-2 against the script.

Call path -> The doc says forced `:active` "changes a tab and card on touch, and not on fine pointer". The touch section checks the tab and card (`:189-203`), but the fine-pointer section re-checks only `.card` (`:231-240`); `.tabs .tab` is never asserted inert on a fine pointer.

Wrong result -> The documented "not on fine pointer" claim is only verified for cards, not tabs. Affected scenario -> contract wording vs actual evidence. Fix: narrow the wording to cards or add a tab fine-pointer assertion.

### [P3] Dead header-action/theme/notice components and CSS remain; script helpers are not dead — carried from R1 — `apps/web/src/mobile-ui.css:1106-1188`; `apps/web/src/components/DownloadAppButton.jsx`; `apps/web/src/components/ThemeMenu.jsx`; `apps/web/src/components/UpdateNotices.jsx:106-172`; `apps/web/src/lobby-layout.test.js:10-19`

Trigger -> Future selector/component work.

Call path -> `DownloadAppButton`, `ThemeMenu` and `NoticeCenter` have no importers/renderers (grep over `apps/web/src`); `.headerActions` / `.headerAction` / `.themeActionSheet*` / `.noticeCenter*` CSS is unreachable from the rendered app. The new `lobby-layout.test.js` still asserts source strings (`className="listHeadingTitle"…`, literal `<ThemeMenu `), so it is formatting-coupled and evadable.

Wrong result -> No runtime effect; dead contract surface and misleading coverage. Affected scenario -> maintenance/bundle cleanliness and future review accuracy. Fix: delete the dead components/CSS or mark them reserved, and prefer rendered-output assertions in the layout test.

Note on now-unused script helpers: none. `verify-dropdowns.mjs`'s `pressKey`, `viewport`, `shot` and `sleep` are all still referenced in the optional `VERIFY_J2ME_FILE` branch, and `verify-app-contract.mjs`'s `readStyle`/`forcePseudo` remain used. Removing the theme block and `HEADER_ACTION_NAMES` left no dangling identifiers.

## Verification

- Commands:
  - `git status --short`, `git log --oneline origin/main..HEAD`, `git diff --stat/--name-status origin/main...HEAD`, `git show --stat d792425` -> only the 9 task files; head `d792425` on `fix/lobby-header-list-guide`.
  - `git diff --check origin/main...HEAD` -> clean (exit 0).
  - `git diff origin/main...HEAD`, full reads of both `.mjs` scripts and `AppDownloadGuide.jsx`.
  - greps for `headerActions|headerAction|themeActionSheet|NoticeCenter|appGuide|rememberLobbyScroll|header shortcut|DROP-4|DROP-5` across `apps/web/src`, `apps/web/*.mjs`, `docs` -> no stale selectors in the two scripts; no documented DROP-4/5 references remain; dead app components/CSS confirmed.
- Device/runtime: macOS desktop; static/source review only. I did not independently rerun `pnpm verify:app-contract` / `pnpm verify:dropdowns` (they need a server with the game catalogue + Chrome); the implementer-reported `16/16 PASS` and `4/4 PASS` against `http://127.0.0.1:5188` are treated as implementation evidence, not reproduced here. The P2 above is proved from source timing, so it does not depend on that run.
- Result: scripts are runnable and free of stale selectors, and the `verify-dropdowns` theme removal is clean; the browser guide-presence assertion is discriminating, but the packaged guide-absence assertions are not.

## Residual Risk

- 未验证的平台或场景：Android APK / WebView install-and-launch (site-wide shell change reaches the WebView); real-device touch/rotation; live server-backed lists; independent rerun of the browser verification commands.
- 外部依赖：`verify:app-contract` / `verify:dropdowns` require Chrome and a running Node server with the game catalogue.
- 仍需人工确认 (carried from R1, unchanged and P3-level): removal of `NoticeCenter` makes notice history/unread list unreachable; removal of the keyboard header action leaves `/keyboard` reachable only by URL; previously stored non-system themes can no longer be changed in-app; desktop tab bar now right-aligned with a 338px gap.

### P2 Risk Acceptance (required only when P2 remains after R3)

- Not applicable at R2.

## Decision

- `fix_required`
