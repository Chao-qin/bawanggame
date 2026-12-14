# Review Report

## Context

- PR: #152 `fix(web): 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69` (`origin/main`)
- Head SHA: `83ba57e` (code `6c837c6` + review reports)
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: cold-start, read-only
- Context budget: ≤300k tokens
- Review round: `R3` (final allowed round; no `R4`)
- Review pass: `feature-audit`

Scope audited: `App.jsx`, `DownloadAppButton.jsx`, `ThemeMenu.jsx`, `theme.js`, `index.html`, `Library.jsx`, `Stores.jsx`, `NoticeCenter`, `local-backup.js`, the three browser verifiers, `docs/app-interaction-contract.md`, changeset and PR body.

## Findings

No P0/P1/P2. Five P3s, all carried from R1/R2 (none introduced by the R2 fixes).

### [P3] 契约仍把头部下载入口描述为「桌面」安装快捷方式 — `docs/app-interaction-contract.md:42,45`

Doc names owner `InstallShortcutButton.jsx` and checks `桌面`; the header renders `DownloadAppButton` with aria-label 下载手机 App, and `InstallShortcutButton.jsx` has no importers. Doc/UI/verifier disagree. Fix: rename owner/check in both rows.

### [P3] 备份规格仍要求游戏库标题栏「备份」导出 — `docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:45,73`

The spec's advice cannot be followed; only `.json` import via 添加 remains (verified working). Fix: record the removed export entry and point to 添加.

### [P3] 备份导出辅助函数成为死代码 — `apps/web/src/local-backup.js:32,113,121`

`exportGames`/`backupFileName`/`saveText` have no non-test importers. Remove or mark intentionally retained.

### [P3] `verify:runtime-saves` BACKUP 段仍点击已移除的「备份」 — `apps/web/verify-runtime-saves.mjs:169-177`

No 备份 button exists, so BACKUP-1 can falsely pass on an unrelated Chrome download and BACKUP-2 then crashes. Test infrastructure only. Fix: import-only section or drop BACKUP-1/2.

### [P3] 桌面/细指针游戏库没有显式刷新按钮 — `apps/web/src/components/RefreshablePane.jsx:4`, `Library.jsx:298`

`PullToRefresh` is touch-only under a comment referring to the removed pages' 刷新. Intentional per the PR body; the comment is stale. Fix: move refresh to the toolbar or update the comment and keep the documented limitation.

## Verification

- `VERIFY_BASE_URL=http://127.0.0.1:5189/ pnpm verify:app-contract` → PASS 17/17; header labels `["操作：按键方案、屏幕键盘与实体手柄","下载手机 App","主题","公告，1 条未读"]`; STATE-3 800→800.
- `pnpm verify:dropdowns` → PASS 10/10 (theme sheet 4 options, keyboard roles/focus, 420px wide-screen centring, Tab focus return).
- `pnpm verify:flash-local-save` → ALL PASS 5.
- `pnpm test:web` → pass 445 / fail 0; `git diff --check` clean.
- Independent CDP probe at 390×844 and 320×568 → PASS 49/49: four 44×44 header widgets with unread badge; keyboard route; theme sheet apply/persist/reload; notice center open/close; library headings title-only (Java/冒泡/Flash); store headings retained (Java 共 11,113 款 + 刷新, Flash 共 244,678 款 + 直链添加 + 刷新); search 三国 20→4; store paging 第 2/371 页; guide card and 黄金矿工 card render; `.json` restore via 添加 reports 已恢复 1 款 and uninstalls; store round trip restores scroll (700); console clean.
- Device: headless Chromium only; no real device or APK/WebView run.

## Residual Risk

- Not verified: real Android WebView/iOS, APK install/launch, real touch pull-to-refresh, notice-feed variation/offline notice failure, large multi-game `.json` restore, J2ME `.json` restore (browser restore exercised Flash; J2ME import shares `importGames` but needs a manifest-bearing JAR via `LocalJars.add`).
- External dependency: `verify:app-contract` STATE-3 now runs on the Java 商城 page and fails if `/__52java/catalog` is unreachable.
- Intentional product decisions: desktop library manual-refresh gap, backup-export removal; the browser host shows two download invitations (header + guide).
- Docs backlog: contract `桌面`/`InstallShortcutButton` wording and the backup spec still need updates (P3).

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 remains.

## Decision

- `pass`
