# Review Report — R1

## Context

- PR: pending (branch `fix/flash-local-shared-save`)
- Base SHA: `eae6fcc` (`origin/main`)
- Head SHA: `177d6e6`
- Reviewer model: `sub2api/deepseek-v4.1-flash`
- Reasoning: harness default
- Context budget: full diff plus the Flash/save call chain
- Review round: `R1`
- Review pass: `diff`, `feature-audit`

## Diff Review Findings

### [P3] Uninstall/reinstall orphans the new per-game save area — `apps/web/src/lobby-data.js:217`

Trigger: a downloaded Flash game has saved, then the user uninstalls it or restores a library backup. The save area is keyed by the install record id, and a reinstall gets a new id.

Wrong result: old `host/local-flash-<old id>.swf/**` keys and `flash:<old id>` slots are unreachable and retained; a reinstall starts empty. Not a regression versus the pre-fix behavior.

Fix: delete the save area and slots on uninstall, or key saves by the stable game identity. Follow-up applied in `0f45a08` for uninstall; reinstall limitation documented.

### [P3] New files had no trailing newline — verify script and spec

Fixed before R2.

Decision: `pass`; no P0/P1/P2.

## Feature Audit Findings

### [P3] Large local SWF was copied repeatedly before reaching wasm — `apps/web/src/runtime/FlashPlayer.jsx:247`

Trigger/call path: `record.data.arrayBuffer()` → `new Uint8Array(...)` → Ruffle `load()` → `load_data` copies into wasm. A 64 MiB local game could peak at several copies on a low-memory WebView.

Fix: pass the `ArrayBuffer` straight to `load({ data })`; applied in `f0ca684`.

### [P3] Old blob-era save keys stay in localStorage and can consume quota — `apps/web/src/runtime/flash-saves.js:88`

Trigger: pre-fix local launches left keys shaped `/<origin>/<random uuid>/<name>`, unreachable after upgrade but sharing the same quota. A full quota silently stops new saves.

Fix: one-time cleanup of unreachable current-origin blob keys on local game start; applied in `f0ca684`, verified in browser.

Decision: `pass`; no P0/P1/P2.

## Verification

- `node --test apps/web/src/runtime/flash-saves.test.js` — 6/6 at `177d6e6`.
- `pnpm test:web` — 422/422; server 91/91; typecheck; build.
- `pnpm verify:flash-local-save` — 3/3 on production build.
- `pnpm verify:runtime-saves`, `verify-local-flash` — pass.

## Residual Risk

- No Android/iOS real-device or large-SWF memory measurement.
- Reinstall/backup restore does not carry progress by design.
- Online and downloaded copies keep separate save areas.

## Decision

- `pass`