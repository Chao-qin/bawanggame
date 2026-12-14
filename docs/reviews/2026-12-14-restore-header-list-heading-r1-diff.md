# Review Report

## Context

- PR: #152 `fix: 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69` (`origin/main`)
- Head SHA: `95cb0d0`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: cold-start, no inherited implementation context
- Context budget: ≤300k tokens
- Review round: `R1`
- Review pass: `diff`

Scope notes: the restored files are byte-identical to pre-#150 `f7fe7af` (`App.jsx`, `ThemeMenu.jsx`, `DownloadAppButton.jsx`, `theme.js`, `index.html`, `theme.test.js`, `verify-app-contract.mjs`, `verify-dropdowns.mjs`, `docs/app-interaction-contract.md`). The only remaining deltas vs `f7fe7af` are the intended Library heading change plus #150's `ListView`/CSS count-placement work. Header/theme/notice wiring, CSS and helper modules are all present, so the restoration is structurally complete.

## Findings

### [P2] 移除游戏库标题行「刷新」后，`verify:app-contract` 的 STATE-3 必然失败 — `apps/web/verify-app-contract.mjs:175`

Trigger: run the documented `pnpm verify:app-contract` against a running server.

Call path: `mobilePage()` loads `#/library/j2me`; STATE-1/STATE-2 switch between tab 0 and tab 1 and return; STATE-3 then looks for a visible `<button>` whose text is exactly `刷新`.

Incorrect result: this PR changes `Library.jsx:298` to `<ListHeading title={TAB_NAMES[kind]} />`, removing the heading's 刷新. On the j2me page the only remaining `刷新` is the empty-state action, which is not rendered when games are loaded. Stores are not mounted, so no visible 刷新 exists; `refreshed` becomes `'no refresh button'` and the check fails.

Affected scenario: the browser contract verify listed in `docs/app-interaction-contract.md:71` can no longer pass; CI does not run it, but the documented check is broken.

Fix: reconcile the verifier: run STATE-3 on a page that still has a 刷新 button (e.g. the Java store), or surface refresh in the Library toolbar.

### [P3] 细指针设备上游戏库失去唯一手动刷新入口 — `apps/web/src/components/RefreshablePane.jsx:3-4`, `Library.jsx:298`

Trigger: a desktop/fine-pointer browser opens a loaded library tab.

Call path: `RefreshablePane` disables `PullToRefresh` when `TOUCH` is false, with the comment "A mouse has the pages' 刷新 button". That button lived in the Library heading and is removed.

Incorrect result: on non-touch devices there is no manual refresh of an already-loaded Library list short of reloading; stores still have one.

Affected scenario: desktop web users; intended consequence of the user's request, recorded rather than blocking, but the comment/contract is now inaccurate.

Fix: move refresh to the Library toolbar, or update the comment and record the desktop limitation.

### [P3] 恢复的交互契约文档描述了一个已不存在的「桌面」安装入口 — `docs/app-interaction-contract.md:42,45`

Trigger: an implementer follows ENTRY-1/ENTRY-4.

Call path: the restored text says the browser header has a `桌面` action owned by `InstallShortcutButton.jsx`; in reality `DownloadAppButton` with aria-label `下载手机 App` is rendered and `InstallShortcutButton` has no importers.

Incorrect result: contract table, UI and verifier disagree. Pre-existing staleness, not a regression from base, but this PR could correct it.

Affected scenario: doc-driven review and future header work.

Fix: update ENTRY-1/ENTRY-4 to name `DownloadAppButton.jsx` / 下载手机 App.

### [P3] 备份规格仍要求标题栏「备份」 — `docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:45,73`

Trigger: follow the backup spec.

Call path: spec says "游戏库标题栏的「备份」下载该文件" and advises backing up before reinstall; this PR removes the only export entry.

Incorrect result: documented advice cannot be followed; only `.json` import via 添加 remains.

Affected scenario: data-portability guidance.

Fix: update the spec to record the removed export entry / pending new home.

### [P3] 备份导出辅助函数变为死代码 — `apps/web/src/local-backup.js:32,113,121`

Trigger: dead-code scan.

Call path: no non-test importer of `exportGames`/`saveText`/`backupFileName`.

Incorrect result: unused exports and tests remain.

Affected scenario: maintenance only.

Fix: remove or mark intentionally retained.

## Verification

- Commands:
  - `git diff --check origin/main...HEAD` → exit 0, clean.
  - `git diff --stat origin/main...HEAD` → 12 files, all task-relevant; no generated artifacts.
  - `node --test apps/web/src/theme.test.js apps/web/src/lobby-layout.test.js apps/web/src/local-backup.test.js apps/web/src/app-contract.test.js` → theme tests pass; group pass 13, fail 0.
  - Full web suite → 445/445 pass.
  - Static call-path checks: no `InstallShortcutButton` importers; backup helpers only in tests; 刷新 only in empty state; `ListHeading` callers; header/theme/notice wiring; `.json` restore path intact (`INSTALL_ACCEPT`, `handleUpload`, `importGames`).
- Device/runtime: macOS desktop, Node unit tests only. Browser verifiers were not executed in this read-only pass; the STATE-3 failure is proved from the verifier's navigation and rendered controls.
- Result: unit tests pass; one P2 (documented browser contract verifier breaks) and four P3s.

## Residual Risk

- 未验证的平台或场景: browser verifiers, production build, Android APK/WebView were not executed by this pass. Header/theme/notice behavior was verified by source comparison, not runtime.
- `verify:flash-local-save.mjs:161` also clicks a `刷新` with optional chaining; now a no-op. The direct play route likely still resolves from IndexedDB, but the verifier should be re-run.
- 仍需人工确认: desktop refresh gap; backup export removal; two download invitations (header + guide) restored; no unit test guards the header group's presence.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable at R1.

## Decision

- `fix_required`
