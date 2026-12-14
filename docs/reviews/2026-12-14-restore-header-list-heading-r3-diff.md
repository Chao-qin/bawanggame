# Review Report

## Context

- PR: #152 `fix: 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69` (`origin/main`)
- Head SHA: `83ba57e` (code `6c837c6` + R1/R2 reports)
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: cold-start, read-only
- Context budget: ≤300k tokens
- Review round: `R3` (final allowed round)
- Review pass: `diff`

Scope notes: `App.jsx`, `ThemeMenu.jsx`, `DownloadAppButton.jsx`, `theme.js`, `index.html`, `verify-dropdowns.mjs` are byte-identical to pre-#150 `f7fe7af`; the only delta vs `f7fe7af` is `verify-app-contract.mjs`, as intended. R1 P2 (STATE-3) is fixed by exercising the Java store heading (`5395e50`); R2 P2 (flash local save) by dispatching `xiaochao:local-change` (`333d9ad`); the hidden-pane wait by `.pane:not([hidden]) .card` (`6c837c6`). The store-tabs scope decision is coherent (changeset names 「游戏库」; stores need desktop 刷新 because pull-to-refresh is touch-only; STATE-3 reuses a surface that still has the button). `git diff --check` clean; no generated files.

## Findings

No new P0/P1/P2. One new P3 plus previously recorded P3s (non-blocking at R3).

### [P3] Packaged-host app-download guide guard is no longer verified — `apps/web/verify-app-contract.mjs:219-241`

Trigger: run `pnpm verify:app-contract` or follow ENTRY-1. Call path: base asserted `!document.querySelector('.appGuide')` in `?host=rn`; the head only inspects `.headerActions` aria-labels. `AppDownloadGuide.jsx:41` still hides on `isEmbeddedHost()`, and no other automated check covers that guard.

Incorrect result: a regression that renders the guide inside the packaged host would pass all verifiers; the packaged ENTRY-1 check is also negative-only, so a fully missing header also passes.

Fix: restore a packaged-host `.appGuide` absence check (after the 2.4s lobby timer) and assert non-download header actions remain; or unit-test the embedded guard.

### Carried P3s

- `verify:runtime-saves` BACKUP section clicks the removed 备份 button — `apps/web/verify-runtime-saves.mjs:169`. Fix: make the section import-only or drop the export assertions.
- Desktop/fine-pointer library has no manual refresh — `RefreshablePane.jsx:4` comment and `Library.jsx:298`; only the empty-state 刷新 remains. Intentional; update the comment/record the limitation.
- Contract ENTRY-1/ENTRY-4 still name `InstallShortcutButton.jsx` / 「桌面」 — `docs/app-interaction-contract.md:42,45`; the header renders `DownloadAppButton` with aria-label 下载手机 App.
- Backup spec still requires the heading 备份 — `docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:45,73`.
- Backup export helpers are dead code — `apps/web/src/local-backup.js:32,113,121`; only tests import them.

## Verification

- `git diff --check origin/main...HEAD` → exit 0; `git diff --stat` → 17 task files; `git status --short` clean.
- `pnpm test:web` → 445/445 pass; `theme.test.js` 7/7, `lobby-layout.test.js` 1/1, `app-contract.test.js` 2/2.
- Static call paths: STATE-3 store surface (`GameEntry.jsx:106`, `names.js:4`, `Stores.jsx:50-52`); `xiaochao:local-change` handled in `App.jsx:884-886` and passed to `useLocalFlash` (`Library.jsx:67,70`); header press-state CSS `mobile-ui.css:1152`.
- Browser verifiers were not re-run in this read-only pass; R2/R3 evidence used: `verify:app-contract` 17/17, `verify:dropdowns` 10/10, `verify:flash-local-save` 5/5, build OK.

## Residual Risk

- Android/iOS WebView, APK install/launch, real-device touch pull-to-refresh not exercised.
- STATE-3 now depends on the Java store catalogue being reachable; its fixed 1.5s post-click wait is tuned for a local server.
- Desktop library manual refresh gap; backup export unreachable from the UI; `verify:runtime-saves` BACKUP coverage broken (carried P3).
- Two download invitations (header button + lobby guide card) exist by design.
- Packaged-host guide guard no longer automated (new P3 above); browser verifiers are not part of CI.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no unresolved P2.

## Decision

- `pass`
