# Review Report

## Context

- PR: #146 (`feat: 内置黄金矿工并修正列表骨架高度`), branch `feat/flash-gold-miner-list-skeleton`
- Base SHA: `2e3ffa1` (`git merge-base origin/main HEAD`). Local `origin/main` advanced to `81e067a` via #149/#145, whose files do not overlap this PR.
- Head SHA: `49e36a0` (`fix: 内置链接同样优先本机副本并拒绝伪造哈希`)
- Reviewer model: `claude-code-agent (Claude)`
- Reasoning: not exposed
- Context budget: 300k tokens (respected)
- Review round: `R3` (final re-audit after fixer)
- Review pass: `diff`

## Findings

The three findings from the R3 diff report are resolved or resolved-as-scoped:

- **R3 P2 (`src=bundled` / no-`src` links bypassed an existing local copy): fixed.** `ensureDirectGame` `case 'bundled'` now resolves `localCopyOfBundled` against `FLASH_GAMES` and returns `installedFlash(game, record)` (`apps/web/src/direct-play.js:280-288`). The returned identity matches the library's local card: `file = record.id`, `local = true`, `sourceUrl/dedupeKey` from the record. `schemeGame` therefore yields `local:<record id>` and `flashSaveScope` yields `localFlashName(record.id)` on both entry paths. Probe confirmed `localCopyOfBundled({file:'gold-miner.swf'}, [store copy])` resolves, and `shortcutRoute` for the bundled card is `.../play/flash/gold-miner.swf?...&src=bundled`.
- **R3 P3 (unvalidated identity fields): fixed as scoped.** `matchesBundledFlash` short-circuits on the persisted hash: when `local.sha256` exists, only `local.sha256 === game.sha256` matches (`apps/web/src/flash-games.js:20-30`). Probes: spoofed sourceUrl + wrong sha -> false; spoofed dedupeKey + wrong sha -> false; legacy record without hash still matches -> true (accepted); remote same-hash -> true.
- **R3 P3 (IndexedDB-first regression): fixed.** Both local lookups are wrapped: `ensureFlashStore` falls back to the bundled file on storage failure (`direct-play.js:165-181`), and `case 'bundled'` returns the shipped game on storage failure (`:283-287`).

One new low-risk issue is introduced by the new `case 'bundled'` resolution:

### [P3] `localCopyOfBundled` matches by file name only, so `src=bundled` on a non-Flash route can be rewritten to a Flash local record — `apps/web/src/flash-games.js:33`

- Trigger: A crafted/malformed route such as `/play/j2me/gold-miner.swf?...&src=bundled` (or an imported history entry) opened on a device that has a local Gold Miner Flash record.
- Call path: `directSource` returns `game.src` before checking `kind` (`share-links.js:43`) -> `ensureDirectGame` `case 'bundled'` (`direct-play.js:280`) -> `localCopyOfBundled` finds the bundled entry with `item.file === game.file` and never checks `game.kind` (`flash-games.js:34`) -> `installedFlash` spreads the original game, keeping `kind:'j2me'` while setting `file:<flash record id>`, `local:true`.
- Incorrect result: `J2MEPlayer` sets `window.__XIAOCHAO_RUNTIME_JAR = local:<flash record id>` (`runtime/J2MEPlayer.jsx:61-63`), which is not a JAR; the runtime/error page fails instead of the direct-link explanation page. Before this fix the same crafted route failed as a missing `jar/<file>`; the difference is the new wrong-identity local record, not a new crash class.
- Affected scenario: only hand-crafted or malformed URLs. Normal share/shortcut generation never emits `src=bundled` for `j2me`/`mrp` (`shareSource` emits it only for non-local Flash), so no normal flow is affected and no data is lost.
- Evidence: probe `localCopyOfBundled({kind:'j2me', file:'gold-miner.swf'}, [{sourceUrl:'.../__flash/download/1GYM-20M5-TTD3'}])` -> matched.
- Fix: require `game?.kind === 'flash'` in `localCopyOfBundled` (or match `kind` on the `FLASH_GAMES` entry), and add a negative test asserting a non-Flash game is not resolved.

## Verification

- Commands / results:
  - `git diff --stat 2e3ffa1...HEAD` -> 28 files, 1016 insertions(+), 23 deletions(-): task source, tests, SWF/NOTICE, build scripts, changeset and R1-R3 review reports. No `public/`, `site-deploy/`, APK, staging or logs.
  - `git diff --check 2e3ffa1...HEAD` -> exit 0. `git status --short` -> empty.
  - `pnpm test:web` -> 442 tests, 442 pass, 0 fail (~4.2 s).
  - `node --test apps/web/src/games.test.js apps/web/src/share-links.test.js` -> 9 tests, 9 pass, 0 fail.
  - `pnpm build` -> Vite built successfully in 23.16 s; staged `public/flash/gold-miner.swf` 298,548 bytes, sha256 `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb`, `gold-miner-NOTICE.md` staged.
  - Pure-module probe of `flash-games.js`/`share-links.js`: spoofed sourceUrl + wrong sha -> false; spoofed dedupeKey + wrong sha -> false; legacy hash-less spoof -> true (by design); remote same-hash -> true; bundled store copy resolves; bundled card hidden for a legacy store copy and not hidden for a forged-hash record; `src=bundled` and no-`src` routes both classify as `bundled`.
  - Test correctness: the added assertions in `games.test.js:8-42` match the probed behavior.
- Device/runtime: macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0. Diff/static plus Node probes and a Vite build; no browser or Android run.
- Result: R3 P2 and both R3 P3s are fixed; the fix introduces one P3 above. No P0/P1/P2 remains in the diff.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch/assets and Android WebView playback/save behavior are **not verified**; this worktree lacks `maopao-revival/vendor`, `games/jar/*.jar`, and `apps/mobile/web`.
  - The new `src=bundled` local-copy resolution and the storage-unavailable fallback were **not browser-driven** in this pass; the R3 feature-audit re-audit (`2026-12-14-...-r3-reaudit-feature-audit.md`) covers them in a browser.
  - `listLocalFlash` rejection -> bundled fallback and the `case 'bundled'` wiring have no automated test; `localCopyOfBundled` is unit-tested.
  - Only 390x844 was covered in prior rounds; desktop, production-domain links, offline cold start and full `site-deploy` were not re-run at this head.
- 外部依赖:
  - Bundled SWF redistribution is covered only by the owner acceptance time-box in `games/flash/gold-miner/NOTICE.md` (2027-06-30).
  - Flash store catalog/download depends on upstream availability; `flashStoreCode` is host-agnostic.
- 仍需人工确认:
  - Legacy (no `sha256`) records still match by `sourceUrl`/`dedupeKey` without host validation; explicit R3-approved fallback; normal paths recompute hashes on import.
  - `ensureFlashStore` retains `record.dedupeKey === dedupeKey` as an exact-URL identity before the hash check (`direct-play.js:169`). A crafted backup could still make `src=flash&code` play non-bundled bytes while the library shows the bundled card. Predates the fix; no new code-execution boundary.
  - Replaying a resolved `src=bundled` history entry after the record is deleted produces a missing-record runtime failure, same class as any local play route with a deleted record.
  - Same-byte duplicates across "store copy + file import" still show two local cards; pre-existing cross-source dedupe gap.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
