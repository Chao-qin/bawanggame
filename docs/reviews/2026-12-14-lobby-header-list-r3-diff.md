# Review Report

## Context

- PR: #150
- Base SHA: `81e067a6efae58e938edbe0b4f72b57834b29703`
- Head SHA: `10c54e2bcf534a5530eade8cd5edc25705cd9f11`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: diff-review only (cold start, read-only)
- Context budget: ≤300k tokens
- Review round: `R3` (final allowed round)
- Review pass: `diff`

Scope checked: full `git diff 81e067a..10c54e2` (17 files: 14 task files + 3 prior review reports), `git show 10c54e2`, full reads of `theme.js`, `theme.test.js`, `index.html`, `main.jsx`, `verify-app-contract.mjs`, `verify-dropdowns.mjs`, `App.jsx` relevant regions, `AppDownloadGuide.jsx`, `online.js`, `lobby-layout.test.js`, `mobile-ui.css`/`list-view.css` header-list regions, and `docs/app-interaction-contract.md`. Read-only.

## Findings

No P0/P1/P2 findings. The two previously blocking P2s are fixed:

- R1 feature-audit P2 (stored non-system theme pins the palette): `readTheme()` now always returns `'system'` (`apps/web/src/theme.js:15-17`), `installTheme()` clears `xiaochao.theme.v1` and re-applies the system palette (`apps/web/src/theme.js:28-34`), and the pre-paint script no longer reads the stored value or the parent hook (`apps/web/index.html:18-21`). Pre-paint and `applyTheme` are consistent, and `theme.test.js:53-59` asserts the stored `retro` value is cleared and light follows the system.
- R2 diff P2 (packaged-host guide absence ran before the 2.4s timer): both `?host=rn` checks now `await sleep(2600)` before reading `.appGuide` (`apps/web/verify-app-contract.mjs:209,227`). `load()` returns ~0.95s after mount, so the assertion runs ~3.55s after mount, beyond the lobby guide's 2400ms timer. If the `embedded` guard were removed, the guide would exist by the check and both assertions would fail.

### [P3] New pre-paint branch and theme helpers are now dead code — `apps/web/index.html:18-21`; `apps/web/src/theme.js:15,20,27`

Trigger -> Read/maintain the theme bootstrap or `applyTheme`.

Call path -> `var theme` is declared but never assigned, so `Object.prototype.hasOwnProperty.call(colors, theme)` is always false; the branch is effectively `theme = matchMedia(...)` unconditionally. `applyTheme` calls `readTheme(win)` although `readTheme()` takes no parameter (`theme.js:20`), and `installTheme`'s comment still says it "follows other documents (the runtime frame, other tabs)" although the theme choice is no longer shared between documents (`theme.js:27`).

Wrong result -> No runtime effect; the always-true guard and ignored argument obscure the actual rule and could mislead a future change that reintroduces a theme source.

Affected scenario -> Maintenance only.

Fix -> Collapse the boot script to the direct matchMedia assignment, drop the unused `win` argument (or make `readTheme` read from the passed window again intentionally), and reword the `installTheme` comment.

### [P3] Dead header/notice/theme artifacts and source-string layout test remain — `apps/web/src/mobile-ui.css:276-290,1106-1188`; `apps/web/src/components/UpdateNotices.jsx:106`; `apps/web/src/components/InstallShortcutButton.jsx:11`; `apps/web/src/lobby-layout.test.js:7-19`; `apps/web/src/dropdowns.test.js:5`

Trigger -> Future component/CSS work, or a maintainer reading the dropdown/layout guards.

Call path -> `ThemeMenu` and `DownloadAppButton` were deleted, but `NoticeCenter` (`UpdateNotices.jsx:106`) and `InstallShortcutButton` still have no importers/renderers, and `.headerActions` / `.headerAction` / `.headerNoticeBadge` / `.themeActionSheet*` / `.noticeCenter*` rules remain in `mobile-ui.css`. `lobby-layout.test.js` still asserts literal source strings (`className="listHeadingTitle"`, `<ThemeMenu `), and `dropdowns.test.js:5` still names the deleted `ThemeMenu.jsx`.

Wrong result -> No runtime effect, but dead contract surface remains and the formatting-coupled test can both false-fail on reformatting and false-pass for aliased/indented variants.

Affected scenario -> Maintenance and CI reliability; carried from R1/R2 as P3.

Fix -> Delete or explicitly mark the reserved components/CSS, switch the layout guard to rendered-output assertions, and update the stale test comment.

### [P3] Desktop header keeps a right-aligned tab bar with a large gap — `apps/web/src/App.jsx:904-908`; `apps/web/src/mobile-ui.css:239-255,380-391`

Trigger -> Open the app at ≥1024px after the header action group removal.

Call path -> `.header` remains `justify-content: space-between`, `.tabs` remains `flex: 1 1 auto; max-width: 620px`, and only `.brand` + `.tabs` remain; with only two children the leftover width becomes a gap between them.

Wrong result -> R1 measured a ~338px empty gap with tabs flush to the right edge at 1365×768. Functional, unrequested visual change.

Affected scenario -> Desktop/wide web only; phone layout unaffected. Carried from R1 as P3; not addressed by this PR.

Fix -> Confirm design intent, or adjust `.tabs` / `.header` alignment and add a viewport check.

## Verification

- Commands:
  - `git diff --check 81e067a..10c54e2` -> exit 0, clean.
  - `git diff --name-status 81e067a..10c54e2` -> only the 14 task files plus the 3 prior review reports; no generated artifacts.
  - `node --test apps/web/src/theme.test.js apps/web/src/lobby-layout.test.js` -> **8/8 pass**.
  - `pnpm test:web` -> **441/441 pass**.
  - `pnpm build` -> success in 14.14s; only the pre-existing chunk-size warning. Outputs gitignored.
  - Greps: no importers/renderers of `ThemeMenu`/`DownloadAppButton`; no remaining `__XIAOCHAO_THEME__` consumers anywhere in the repo; no stale `.headerActions .headerAction` selectors in either verifier; `pressKey`/`viewport`/`shot`/`sleep` remain used in `verify-dropdowns.mjs`.
  - Timing audit: `load()` wait ≈0.95s + `sleep(2600)` ≈3.55s > lobby guide `full ? 2400 : 7000` timer, so both packaged ENTRY-1 assertions are non-vacuous.
- Device/runtime: macOS desktop; Node test runner; Vite build. The implementer-reported `16/16 PASS` / `4/4 PASS` and the CDP theme probe (stored `retro` + system light -> `light`, storage null) are treated as implementation evidence.
- Result: removed components leave no broken imports, theme migration is consistent between pre-paint and runtime, both prior P2s are resolved, and no new P0/P1/P2 was introduced. Remaining items are P3 only.

## Residual Risk

- Unverified platforms/scenarios: Android APK/WebView install-and-launch; real-device touch/rotation; live server-backed lists; independent rerun of the browser verification commands.
- External dependencies: `verify:app-contract` / `verify:dropdowns` require Chrome and a Node server with the game catalogue.
- Still needs human confirmation (P3, carried): the desktop header gap; whether fully removing the notice center / `/keyboard` entry is intended; removal of all non-system palettes from the UI (including `retro`) is now the effective product behavior and is documented in the changeset.
- P2 Risk Acceptance: not applicable (no P2 remains after R3).

## Decision

- `pass`
