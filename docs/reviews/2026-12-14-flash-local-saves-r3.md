# Review Report — R3

## Context

- PR: pending (branch `fix/flash-local-shared-save`)
- Base SHA: `eae6fcc` (`origin/main`)
- Head SHA: `0f45a08`
- Reviewer model: `sub2api/deepseek-v4.1-flash`
- Reasoning: harness default
- Context budget: full diff plus the Flash/save, library and APK host call chains
- Review round: `R3`
- Review pass: `diff`, `feature-audit`, `validation`

## Diff Review Findings

### [P3] Naming `localStorage` can throw before the guard — `apps/web/src/runtime/flash-saves.js:78,197`

Trigger: a browser that denies Web Storage but still allows IndexedDB. The default parameter `storage = globalThis.localStorage` is evaluated before the function body, so `clearBlobSaveArea()` can throw on local game startup and `removeGameFlashSaves()` can throw before `.catch()` is attached on uninstall.

Wrong result: the game shows a startup failure in that narrow environment, or uninstall reports failure after the record was already removed.

Fix: resolve storage through the existing `browserStorage()` helper or a try/catch default. Recorded as P3; no code change after R3 (no R4 allowed). Normal browsers and Android WebView with Web Storage enabled are unaffected.

No P0/P1/P2.

## Feature Audit Findings

### [P3] The spec promised exporting Flash emulator slots, but the panel has no export — `docs/superpowers/specs/2026-12-14-flash-local-sharedobject-saves.md:37`

Trigger: a user follows the compatibility note to preserve progress across a reinstall.

Wrong result: the note says to export the emulator slot, but the Flash save panel only has 保存/读取/删除. The actual uninstall confirmation is accurate and says the save is deleted.

Fix: documentation corrected to say Flash slots have no export and the game should not be uninstalled when progress must be kept. No behavior change; applied after R3 as the documented P3 correction.

No P0/P1/P2.

## Validation

A separate validation report is in `docs/reviews/2026-12-14-flash-local-saves-validation.md`. It exercised the production build in headless Chrome, including local save read-back, old-key cleanup, emulator slot save/restore, uninstall cleanup, and online Flash save/restore. No findings.

## Verification

- `node --test apps/web/src/runtime/flash-saves.test.js` — 7/7.
- `pnpm test:web` — 423/423.
- `pnpm build` — pass.
- `pnpm verify:flash-local-save` — 5/5 on production build 8093.
- `pnpm verify:runtime-saves` — all applicable pass; `verify-local-flash` pass.
- Validation: local restore `ALL PASS (5)`; console events were third-party warnings only.

## Residual Risk

- No Android/iOS real-device or APK run; WebView localStorage/IndexedDB persistence is code-reviewed but unverified.
- Large local SWFs (up to 64 MiB) were not memory-measured; the extra JS copies were removed, but Ruffle still copies into wasm.
- Sub-path deployment, Web Storage disabled, quota exhaustion, and continuously flushing games around restore were not exercised.
- R3 diff P3 (localStorage naming) remains recorded and non-blocking.

## Decision

- `pass`