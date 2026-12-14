# Review Report

## Context

- PR: #152 `fix(web): 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69`
- Head SHA: `5395e50`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: cold-start, read-only
- Context budget: ≤300k tokens
- Review round: `R2`
- Review pass: `feature-audit`

## Findings

### [P2] `verify:flash-local-save` times out after the library 刷新 removal — `apps/web/verify-flash-local-save.mjs:161,188`; `Library.jsx:298`

Trigger: run `verify:flash-local-save`.
Call path: the script seeds a `Save Test` fixture into IndexedDB, then clicks a visible 刷新 to make the mounted library re-read; the button no longer exists, so the click is a no-op and `exitToLibrary()` waits for a card the stale state never shows, timing out at `:188`. LOCAL-SAVE-1/4/2/3 pass; LOCAL-SAVE-5 never runs.
Fix: after seeding, dispatch `xiaochao:local-change` (the same signal an import uses) and wait for the visible card, or reload the page; remove the no-op 刷新 click.

**Resolved in `333d9ad`:** the script now dispatches `xiaochao:local-change`, waits for `.pane:not([hidden]) .card` containing `Save Test`, and `verify:flash-local-save` passes 5/5 (including uninstall/save cleanup).

### [P3] Desktop/fine-pointer library manual refresh gap — `RefreshablePane.jsx:4`, `Library.jsx:298`

`PullToRefresh` is touch-only and the heading 刷新 is removed; desktop users can only re-enter the tab or reload. Intentional consequence of the requested change; comment is stale.

### [P3] Contract ENTRY-1/ENTRY-4 still name the removed desktop shortcut — `docs/app-interaction-contract.md:42,45`

Restored stale text vs `DownloadAppButton`; pre-existing, doc-only.

### [P3] Backup spec still requires the heading 备份 — `docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md:45,73`

The export entry is removed; the spec's advice cannot be followed. Import via 添加 remains.

### [P3] Backup export helpers are now dead code — `apps/web/src/local-backup.js:32,113,121`

Only tests import them. Remove or mark intentionally retained.

## Verification

- `pnpm test:web` 445/445.
- `verify:app-contract` 17/17 PASS; `verify:dropdowns` 10/10 PASS.
- CDP 390×844/320×568: four header widgets 44×44, keyboard/download/theme/notice work; theme persists; library headings title-only; store headings retain count/刷新/直链添加; guide and gold cards render; store round-trip restores library scroll; console clean.
- `verify:flash-local-save` 5/5 PASS after `333d9ad`.

## Residual Risk

- Android/iOS WebView and real devices not run; store catalogue outage would fail STATE-3; library touch pull-to-refresh is no longer directly exercised; backup export removal and desktop refresh gap are intentional product decisions.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — the only P2 was fixed and re-verified.

## Decision

- `fix_required` (at review time; P2 fixed in `333d9ad`, re-audit required)
