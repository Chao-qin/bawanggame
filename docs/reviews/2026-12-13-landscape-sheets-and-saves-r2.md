# Review Report

## Context

- PR: #124 (branch `fix/landscape-sheets-and-saves`)
- Base SHA: `7193030` (`origin/main`)
- Head SHA: `b1e7fb4`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R2`
- Review pass: `diff` + `feature-audit`

## Findings

### [P3] Flash save-area scope matches by substring and ignores the page host — apps/web/src/runtime/flash-saves.js:62-74

A scoped `inArea` did not require the host prefix and used `key.includes(scope)`, so `game.swf` could match `my-game.swf`, and keys from another host in the same origin could be erased. No current catalog pair collides.

Fix: require `${host}/` and compare whole path segments. Tests updated (host and nested names).

### [P3] Cancelling the document picker is reported as a failure — apps/web/src/components/Library.jsx:219-227 + local-backup.js:123-127

A deliberate cancel surfaced as a red `备份失败：已取消保存`.

Fix: `backupLocalGames` shows a neutral 「已取消保存」 for that error.

### [P3] App fallback can report 已导出 without a stored file — apps/mobile/App.tsx:127-146

The legacy Downloads fallback falls back to `Share.share({message})`; RN resolves when the sheet closes, so the page could claim success without a stored file.

Fix: the page distinguishes `shared` and says 「已交给系统分享，请确认保存完成」. Device verification remains.

### [P3] Backup/restore of MRP and Flash emulator slots has no export path — EmulatorSavesPanel.jsx

The 存档 panel offers save/load/delete only; those slots are cleared by uninstall/site-data clear. J2ME has its own export.

Fix (documented limitation): the panel states slots are local and the library backup covers the game body; slot export is a follow-up.

### [P3] `useRuntimeSaves` stops polling after 10 s — EmulatorSavesPanel.jsx:15-36

A slow runtime that lands after 10 s leaves the save controls disabled for the session.

Fix: poll for 30 s (150 × 200 ms).

### [P3] Native module file has no trailing newline — XiaochaoFileSaverModule.kt:84

Fixed. The J2ME duplicate code `already_installed` is also now recognized alongside the message regex.

## R1 P2 status

| R1 | Status | Evidence |
| --- | --- | --- |
| P2-1 scroll inverted | fixed | unit test 40 → 10 / 38; SHEET-4 landscape 100 → 320 on +220 screen-x, portrait 100 → 305 |
| P2-2 Flash panel busy | fixed | SAVE-2B PASS |
| P2-3 MRP prompt-exit flush | fixed | SAVE-9 PASS |
| P2-4 MRP `savingAuto` latch | fixed | SAVE-5A PASS |
| P2-5 J2ME exit flush | fixed | SAVE-8 PASS |
| P2-6 local Flash slots | accepted limitation | panel note; catalog SAVE-1/2/2B PASS |
| P2-7 app backup | fixed in code, unverified on device | SAF module registered; Android debug build successful |

## Verification

- `pnpm test:web` → 393 pass / 0 fail.
- `pnpm --filter @xiaochao/web build`, `pnpm mobile:typecheck` → success.
- `pnpm --filter @xiaochao/mobile test` → 8 suites / 64 tests.
- `verify-runtime-sheets` → 5/5 landscape, 5/5 portrait.
- `verify-runtime-saves` (J2ME/MRP fixtures) → 16/16 PASS.
- Android debug APK: `BUILD SUCCESSFUL in 1m 47s`, `XiaochaoFileSaver` present in `classes9.dex`; APK at `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Not installed/launched.
- No P0/P1/P2 findings remain.

## Residual Risk

- Android SAF picker on a real device (choose/cancel/read-only/process death); iOS Share; real uninstall/reinstall; real-device touch feel; MRP long-run auto backup; Ruffle `blob:` key format (accepted limitation).
- The debug APK was not installed or launched; its web assets were not individually inspected in R2.

## Decision

- `pass` (P3 only; recorded for follow-up)