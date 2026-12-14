# Review Report — R2

## Context

- PR: pending (branch `fix/flash-local-shared-save`)
- Base SHA: `eae6fcc` (`origin/main`)
- Head SHA: `f0ca684`
- Reviewer model: `sub2api/deepseek-v4.1-flash`
- Reasoning: harness default
- Context budget: full diff plus the Flash/save call chain
- Review round: `R2`
- Review pass: `diff`

## Findings

### [P3] Uninstalling a local Flash game leaves its stable save area and slots — `apps/web/src/lobby-data.js:217`

Trigger: uninstall after the game saved or after the user saved an emulator slot. The record id is removed, but `host/local-flash-<id>.swf/**` and `flash:<id>` slots remain and have no UI path back.

Fix: on flash uninstall, remove the save area and all emulator slots for that game, and say so in the confirmation. Applied in `0f45a08`; browser check `LOCAL-SAVE-5` covers it.

### [P3] `LOCAL-SAVE-3` could not prove a read-back — `apps/web/verify-flash-local-save.mjs:177`

Trigger: the first fixture always wrote the same `saved = true` value, so an equal value after re-entry could come from writing, not reading.

Fix: the fixture now writes `so.data.size = so.getSize()`; a second launch only sees a larger size if it read the first object. `LOCAL-SAVE-3` now requires the value to change. Applied and passed in `0f45a08`.

R1 P3s: missing EOF newlines fixed; uninstall retention fixed above. Large-SWF copies and old blob quota were fixed in `f0ca684` (see R3).

Decision: `pass`; no P0/P1/P2.

## Verification

- `node --test apps/web/src/runtime/flash-saves.test.js` — 7/7.
- `pnpm test:web` — 423/423.
- Production build served on 8093; `verify:flash-local-save` 4/4 (before the read-back change), `verify:runtime-saves` pass.

## Residual Risk

- Local slot restore was not directly browser-verified in this round; covered by R3 validation.
- Android WebView/iOS and large local SWFs remain unverified.
- Reinstall still gets a new record id; documented.

## Decision

- `pass`