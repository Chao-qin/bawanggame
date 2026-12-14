# Review Report

## Context

- PR: #150
- Base SHA: `81e067a6efae58e938edbe0b4f72b57834b29703`
- Head SHA: `1a086d82a6631e1e1e50e8b5c07d8c23f07a3dbe`
- Reviewer model: `claude-code-agent (Claude)` (harness-reported model id: `deepseek-v4.1-flash`)
- Reasoning: diff-review only
- Context budget: ≤300k tokens
- Review round: `R1`
- Review pass: `diff`

Scope checked: `git diff origin/main...HEAD` (6 files, 39 insertions / 21 deletions, no generated artifacts, `git diff --check` clean), full `App.jsx`, `ListView.jsx`, `list-view.css`, `mobile-ui.css`, call sites in `Stores.jsx` / `Library.jsx`, notice/theme/keyboard components, tests and browser-verification scripts.

## Findings

### [P2] Browser verification scripts still target the removed header action group — `apps/web/verify-app-contract.mjs:15,148,201-205,220-230`; `apps/web/verify-dropdowns.mjs:192-253`

Trigger -> Run the documented commands `pnpm verify:app-contract` or `pnpm verify:dropdowns` after this PR.

Call path -> `App.jsx:903-909` no longer renders `.headerActions`; the rendered app DOM contains `0` `.headerActions` and `0` `.headerAction` at 1365×768, 390×844, 320×844 and 844×390 (headless-Chrome probe of the built app). The scripts still do `readStyle('.headerActions .headerAction')` (`verify-app-contract.mjs:201`, whose `readStyle` calls `getComputedStyle(document.querySelector(selector))`) and `document.querySelector('.headerActions [aria-label="主题"]')` (`verify-dropdowns.mjs:192,236`).

Wrong result -> `getComputedStyle(null)` throws, so `verify:app-contract` exits `VERIFY FAILED` before the ENTRY-1/ENTRY-4/TOUCH-2/MOTION-2 checks. For `verify:dropdowns`, the theme trigger is `null`, Enter opens nothing, and `waitFor` for `.themeActionSheet` times out, aborting DROP-4 onwards (DROP-4K/5/5W/5T and the remaining runtime-dropdown checks). Even if reached, `HEADER_ACTION_NAMES` (`:15,148,208,225`) is now always `[]`, so the packaged-host ENTRY-1 assertions pass vacuously.

Affected scenario -> Repository verification tooling / the documented "Browser contract" (`docs/app-interaction-contract.md:71`), not end-user runtime. This diff is the direct cause: the selectors were valid at base.

Fix -> Remove or repoint the theme-trigger section and the header-action press check in both scripts; replace the vacuous `HEADER_ACTION_NAMES` assertions with the affordances that still exist (e.g. the `AppDownloadGuide` download button) or delete the checks; update `docs/app-interaction-contract.md` if ENTRY-1/ENTRY-4 expectations intentionally changed; rerun both commands against a server.

### [P3] Dead header-action / notice-center / theme CSS and components left behind — `apps/web/src/mobile-ui.css:276-290,1106-1153,1164-1188`; `apps/web/src/components/DownloadAppButton.jsx`; `apps/web/src/components/ThemeMenu.jsx`; `apps/web/src/components/UpdateNotices.jsx:106-172`

Trigger -> Future CSS/selector work or review of this area.

Call path -> `DownloadAppButton`, `ThemeMenu` and `NoticeCenter` have no importers/renderers (grep over `apps/web/src`; `InstallShortcutButton.jsx` was already unrendered before this PR). Their only selectors (`.headerActions`, `.headerAction`, `.headerNoticeBadge`, `.themeActionSheet*`, `.noticeCenter*`) remain in `mobile-ui.css`.

Wrong result -> No runtime effect, but the removed contract stays "alive" and is precisely why the P2 scripts still compile and then fail at runtime; it also adds dead CSS weight and misleads future reviews.

Affected scenario -> Maintenance / bundle cleanliness, not users.

Fix -> Delete the dead components and selectors, or explicitly mark them as reserved for a planned surface and keep verification scripts in sync. `useActionSheetKeys` must stay (still used by `runtime/KeypadPiece.jsx`); `theme.js`'s `writeTheme` is now only used by tests.

### [P3] A previously stored non-system theme can no longer be changed — `apps/web/src/theme.js:17-29`; `apps/web/src/App.jsx:903-909`

Trigger -> A returning web user who previously chose 夜潮 / 晴滩 / 复古掌机 (localStorage `xiaochao.theme.v1`) opens the app after this PR.

Call path -> `main.jsx:22 installTheme()` → `theme.js:17-21 readTheme` prefers the stored choice over `system`; the only writer (`ThemeMenu`) was removed from the header.

Wrong result -> The saved palette is applied forever with no in-app way to return to following the system (or switch palettes). No crash; `theme.test.js` confirms "a saved choice wins over the system".

Affected scenario -> Returning browser users who used the old header theme menu. APK page storage may be per-launch, but web is affected.

Fix -> Confirm intent; if system-only is intended, one-time migrate/clear stored non-system choices (or retain a hidden reset path) and add a test. Record in the delivery report otherwise.

### [P3] New layout tests are formatting-coupled and partially evadable — `apps/web/src/lobby-layout.test.js:10-19`

Trigger -> Harmless JSX reformatting (line wrap) or a new render path.

Call path -> `assert.match(source, /className="listHeadingTitle"><h2>\{title\}<\/h2>\{count &&/)` requires the exact one-line markup; `includes('<ThemeMenu ')` / `includes('<NoticeCenter ')` require a literal trailing space.

Wrong result -> False failures on formatting changes, and false passes for `<ThemeMenu\n…>`, aliased imports, or a different component that reintroduces the same shortcut. The test does not assert rendered structure.

Affected scenario -> CI (`pnpm test:web`) reliability and the guard's completeness.

Fix -> Assert the rendered component output (e.g. `renderToStaticMarkup(ListHeading)` / DOM probe) or use whitespace-tolerant regexes; assert the absence of header shortcut controls by role/label on the rendered header rather than source text.

### [P3] Desktop header composition shifted: tab bar is now flush right with a large gap — `apps/web/src/App.jsx:903-908`; `apps/web/src/mobile-ui.css:239-255,~1140`

Trigger -> Viewport ≥1024 with the new empty right side.

Call path -> With `.headerActions` removed, `.header`/`.headerBar` keep `justify-content: space-between` and `.tabs { flex: 1 1 auto; max-width: 620px }`; only `.brand` and `.tabs` remain.

Wrong result -> Measured at 1365×768: brand x=133–275, tabs x=613–1233 inside the 133–1233 content column — a 338px empty gap after the brand, with tabs flush to the right edge. Functional, but an unrequested visual change from the previous brand→tabs→actions arrangement.

Affected scenario -> Desktop / wide-screen web only; phone layouts are unaffected (tabs are full-width bottom bar).

Fix -> Confirm design intent; if unintended, adjust `.tabs` (e.g. `margin-right: auto`, remove growth, or `justify-content: flex-start`) and add a viewport check. This is P3 because it does not block operation.

No P0/P1 findings. No dangling imports or route breakage: `KeyboardIcon` is still used by the runtime toolbar (`App.jsx:410`), the `keyboard` route and `closeSubPage` fallback are intact, and the build compiles.

## Verification

- Commands:
  - `git diff --stat/--numstat origin/main...HEAD`; `git diff --check` → only the 6 task files; whitespace clean; no untracked artifacts.
  - `pnpm test:web` → **441/441 pass** (includes new `lobby-layout.test.js` and `app-guide-style.test.js`).
  - `pnpm --filter @xiaochao/web exec vite build` → success, 1289 modules; only the pre-existing chunk-size warning.
  - Headless Chrome (darwin, Node v22.22.0) against the built `apps/web/dist` served on `127.0.0.1:18999`, at 1365×768, 390×844, 320×844, 844×390: `0` `.headerActions`, `0` `.headerAction`; heading count inside `.listHeadingTitle`; buttons inside `.listHeadingSide`; `document`/`.main`/`.sectionHeading`/`.listHeadingTitle` overflow all `false`; console only had 3 pre-existing remix-router POP-navigation warnings from probe hash navigation, no errors related to removed components/theme.
  - Synthetic CSS probe with the real bundled stylesheet and realistic long counts (`共 1,234 款`): at 390 the row fits (main 201 + side 124 + 12 gap = 337 ≤ 358); at 320 the actions wrap to a right-aligned second row (337 > 288) with no overlap and no horizontal overflow. This matches the requested "count with title, actions separate on narrow screens".
  - `pnpm verify:app-contract` against the static build → `VERIFY FAILED: timeout waiting for the Java library game list` (the static build has no Java library API), so the stale-selector failure was established from source plus rendered-DOM evidence, not a completed command.
- Device/runtime: macOS desktop; headless Chrome; no Android emulator/device, no real phone.
- Result: Diff builds and unit tests pass; removal is effective in the rendered DOM; heading layout has no overflow at 390/320; P2 tooling regression remains.

## Residual Risk

- 未验证的平台或场景：Android APK / WebView install-and-launch (site-wide change reaches the WebView); real-device touch and rotation/landscape at 844×390; real server-backed lists with live counts (only loading/error counts measured in-app; long counts only in the synthetic CSS probe).
- 外部依赖：`verify:app-contract` / `verify:dropdowns` need a running server with the game catalogue; they could not be completed in this sandbox, and are known-stale (P2).
- 仍需人工确认：
  - Removing `NoticeCenter` means notice popups/banners still work (`App.jsx:912` → `UpdateNotices.jsx:174-211`; `updates.test.js` passes), but the notice history / unread list is no longer reachable and a dismissed notice cannot be reopened. Confirm this is intended.
  - `/keyboard` (`KeyboardSystemPage`) now has no in-app entry; only direct URL reaches it, so the 实体手柄 tab and global per-family keyboard settings are no longer reachable from the lobby (the in-game 设置 → 操作方案 remains). Confirm this is intended.
  - Theme storage migration / reset behavior (see P3).
  - Desktop tab alignment (see P3).
  - Download-app guide readability was not re-screenshotted in this PR; it is untouched and `app-guide-style.test.js` passes, and the card rendered (widths 366/296/430 at 390/320/844), but color/contrast was not re-measured.

## Decision

- `fix_required`
