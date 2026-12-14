# Review Report

## Context

- PR: #152 `fix(web): 恢复头部快捷入口并移除游戏库标题行`
- Base SHA: `2ac0c69`
- Head SHA: `95cb0d0`
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: default
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `feature-audit`

## Findings

### [P2] Browser contract STATE-3 now fails: the script still looks for the removed 刷新 button — `apps/web/verify-app-contract.mjs:174`

Trigger: run `verify:app-contract` against this PR.
Call path: the script stays on `#/library/j2me` and searches for a visible button whose text is `刷新`; this PR removed it (`Library.jsx:298` renders title only), so the expression returns `"no refresh button"`, `RESULT FAIL (16/17)`.
Wrong result: the documented browser contract no longer passes; STATE-3 refresh/scroll coverage is lost.
Affected: release/CI browser verification; desktop users have no explicit library refresh (see P3).
Fix: run STATE-3 on a page that still has 刷新 (store tabs) or restore refresh in the library toolbar; update the stale `RefreshablePane.jsx` comment.

### [P2] Store tabs still render the 共 N 款 / 刷新 heading row, contrary to the audit's “all 5 tabs, title only” criterion — `apps/web/src/components/Stores.jsx:50`

Trigger: open Java/Flash 商城.
Call path: `StorePage` still passes `count` and `children` to `ListHeading`; measured headings include `共 11,113 款 … 刷新` / `共 244,678 款 … 直链添加 刷新`.
Wrong result: two of the five lobby tabs keep the count/refresh row; the three library tabs are title-only.
Affected: heading consistency. Store pages need 刷新 on desktop because pull-to-refresh is touch-only, so a blind removal would remove the only desktop refresh path.
Fix: confirm scope. **Decision: stores intentionally keep their heading actions** (the user's screenshot was the library; stores need 刷新/直链添加 on desktop). Record the exclusion in the PR/changeset.

### [P3] Contract doc still claims the browser host keeps the install shortcut — `docs/app-interaction-contract.md:45`

ENTRY-4 says the install shortcut still works and is owned by `InstallShortcutButton.jsx`, but the header renders `DownloadAppButton` and `InstallShortcutButton` has no importers. Doc/UI/verifier disagree. Fix the row and owner; pre-existing staleness.

## Verification

- `pnpm test:web` → 445/445.
- `verify:dropdowns` → 10/10 PASS (theme sheet, focus, keyboard).
- `verify:app-contract` → 16/17 FAIL only STATE-3 (fixed in the next commit).
- CDP 390×844/320×568: 4 header actions 44×44; keyboard/download/theme/notice work; theme persists across reload; library headings title-only; store headings keep count/刷新; `.json` restore via 添加 works (`已恢复 1 款`); batch uninstall; guide/gold cards render; console clean.
- Device: headless Chrome; no real device.

## Residual Risk

- Android/iOS WebView, APK install/launch, real touch pull-to-refresh, notice feed variation, large backup restore not exercised.
- Desktop library manual refresh is now absent (pull-to-refresh is touch-only, empty state has 刷新).
- Store tabs retain the heading row by explicit scope decision.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable at R1; STATE-3 was fixed, store scope recorded.

## Decision

- `fix_required`
