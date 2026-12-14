# Review Report

## Context

- PR: #152 `fix: 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69`
- Head SHA: `5395e50`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: cold-start, read-only
- Context budget: ≤300k tokens
- Review round: `R2`
- Review pass: `diff`

Scope: `5395e50` changes only `verify-app-contract.mjs` (+12/-1). R1 P2 (STATE-3) fixed and independently run at 17/17 PASS. Restored header/theme/notice files are byte-identical to pre-#150 `f7fe7af`; the only deltas are the Library heading change and the verifier fix. The store-tabs scope decision is coherent and stated in the changeset/PR.

## Findings

No P0/P1/P2. Four P3s:

### [P3] `verify:runtime-saves` backup section cannot validate the removed export — `apps/web/verify-runtime-saves.mjs:169`

The script optional-clicks a 备份 button; it no longer exists, so no JSON is produced and BACKUP-1 can falsely pass on an unrelated Chrome component download (`downloads.html.crdownload`), then BACKUP-2 crashes parsing it. Fix: rework the backup section for import-only behavior (generate a fixture with `exportGames`/a fixture, verify 添加 import), drop the export assertions, update the backup spec.

### [P3] Desktop/fine-pointer library has no manual refresh — `RefreshablePane.jsx:4`, `Library.jsx:298`

`PullToRefresh` is disabled for non-touch; the removed heading 刷新 was the desktop path. Intentional consequence of the requested row removal; record or move refresh to the toolbar.

### [P3] Contract ENTRY-1/ENTRY-4 still describe the removed “桌面” shortcut — `docs/app-interaction-contract.md:42,45`

Restored stale text names `InstallShortcutButton.jsx`; actual header is `DownloadAppButton`. Pre-existing staleness.

### [P3] Store-to-library return wait was satisfied by hidden panes — `apps/web/verify-app-contract.mjs:192`

`querySelectorAll('.card')` includes hidden mounted panes; fixed in a follow-up commit by waiting for `.pane:not([hidden]) .card`.

## Verification

- `pnpm test:web` 445/445; `verify:app-contract` 17/17 PASS; `verify:dropdowns` 10/10 PASS.
- `verify:runtime-saves` SAVE-1/2/2B pass, BACKUP-1/2 fail on the stray download as above.
- CDP/probes confirmed header widgets, theme apply/persist, notice center, library title-only, store headings retained, guide/gold cards, no console errors.

## Residual Risk

- Android/WebView/real devices not run; STATE-3 now depends on the store catalogue being reachable; backup import UI no longer browser-verified; desktop refresh gap; two download invitations (header + guide) restored by design.

### P2 Risk Acceptance

Not applicable.

## Decision

- `pass`
