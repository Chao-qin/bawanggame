# Review Report

## Context

- PR: #124 (branch `fix/landscape-sheets-and-saves`)
- Base SHA: `7193030` (`origin/main`)
- Head SHA: `ee6c35c`
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: default (not exposed by the harness)
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit`

## Findings

### [P2] Turned-page sheet scrolling is inverted — apps/web/src/rotated-scroll.js:42

Trigger: any finger drag on a runtime sheet scroller while `html[data-forced-rotation='cw']`. The physical drag is already in the turned layout's Y axis; `scrollTop = top + delta` moved the content against the finger.

Fix: `scrollTop = top - delta`; update the unit test and the direction assertion in `verify-runtime-sheets.mjs`.

### [P2] Flash save panel stays busy after one load — apps/web/src/runtime/EmulatorSavesPanel.jsx:100-112

Trigger: save a Flash slot, click 读取. `load()` set `busy` and cleared it only in `catch`; the Flash remount leaves the panel mounted, so every control stayed disabled.

Fix: clear `busy` on the success path; add SAVE-2B.

### [P2] MRP automatic backup loses the last progress on a prompt exit — runtime/mrp/mrp-runtime.js:496-527, 577-580 + apps/web/src/App.jsx:416

Trigger: an MRP write followed by an immediate game/toolbar exit; the frame was removed before the debounce/IDB put committed.

Fix: `MrpSaves.flush()` (cancel debounce, force dirty, bounded passes); `MrpPlayer` game exit and `Player.exit` await it with a 1.5 s cap; add SAVE-9.

### [P2] MRP `savingAuto` latch turns automatic backup off — runtime/mrp/mrp-runtime.js:496-501

Trigger: an FS operation that produces no snapshot files (mkdir, unlink, rename, truncate, empty write) or a snapshot over 32 MiB. The early return skipped the `.finally` that reset `savingAuto`.

Fix: reset `savingAuto` on every early return; add SAVE-5A.

### [P2] Game-initiated J2ME exit no longer flushes the file system — apps/web/src/App.jsx:416

Trigger: a J2ME card/RMS write followed by the game's own 退出游戏. The old path ran `myflushAll`; the new direct `onBack` did not, and iframe removal does not fire `beforeunload`.

Fix: `J2MEPlayer` game exit flushes with a 1.5 s cap before `onExit`; add SAVE-8.

### [P2] Save slots could not work for locally installed Flash games — apps/web/src/runtime/flash-saves.js:61-62 + FlashPlayer.jsx:251

Trigger: local SWFs are loaded from a random `blob:` URL; Ruffle's SharedObject keys have no stable record id. The panel promised a feature that cannot work across restarts.

Fix (accepted limitation): the 存档 tab shows a clear note for `game.local`; catalog Flash slots still work. A stable same-origin URL for local SWFs is a follow-up.

### [P2] Packaged-app backup to Android Downloads fails for real backups — apps/mobile/App.tsx:136-146

Trigger: Android 10+ (`targetSdkVersion 36`) denies a path write to public Downloads; the share fallback was gated on 500 KB.

Fix: new `XiaochaoFileSaver` SAF module (`ACTION_CREATE_DOCUMENT`) registered in the host package and `MainActivity`; the page uses it for `files.share`, with the old Downloads/share fallback. Device verification is still required.

### [P3] Lower-risk items

- Verify script only asserted `scrollTop > 20` (direction); debug log; local `:has` dependency for the boot cover.
- Turned-scroll cleanup/listener lifecycle; second finger; popup outside `#root`.
- Flash scope used substring matching and ignored the host.
- J2ME backup dropped icon/source metadata; backup count vs actually exported.
- Backup button enabled during selection/removal.
- MRP restore had no pre-restore backup; MRP/Flash slots had no export.
- MRP full-FS snapshots on the main thread; empty-name manual slot named 「自动备份」.
- `.adm-popup` pan-y limits horizontal panning inside upright popups.
- Missing trailing newlines; RN bridge carries the whole base64 backup through `postMessage`.

## Verification

- Commands: `pnpm test:web` (392 pass), `pnpm --filter @xiaochao/web build`, `pnpm --filter @xiaochao/mobile typecheck`, `pnpm --filter @xiaochao/mobile test` (64), `verify-runtime-saves` 13/13, custom CDP probes for inversion, Flash busy, MRP/J2ME prompt exits and the MRP latch.
- Device/runtime: macOS headless Chrome 390×844 touch only; no Android/iOS device, no APK install.
- Result: 7 P2 findings; no P0/P1.

## Residual Risk

- Real-device touch feel; Android/iOS backup/SAF; real uninstall/reinstall; MRP long-run performance; local Flash SharedObject keys unconfirmed.
- The final boot implementation not re-checked in a browser at this head.

## Decision

- `fix_required` (7 P2)