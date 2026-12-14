# Review Report

## Context

- PR: #146
- Base SHA: `2e3ffa1`
- Head SHA: `42fb7d4`
- Reviewer model: `claude-code-agent (Claude)` (harness-serving model reported as `deepseek-v4.1-flash`)
- Reasoning: default (not exposed)
- Context budget: 300k tokens
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P2] Bundled-game hash identity never matches: a file-imported copy of Gold Miner shows two cards — `apps/web/src/flash-games.js:18`

Trigger -> call path -> incorrect result -> affected scenario.

- Trigger: the user installs a copy of the exact bundled SWF through the Library's 「添加」 file picker (`addFromFile` stores `source:'file'`, `sourceUrl:''`, `dedupeKey:'sha256:<digest>'`), or adds the same file via 直链添加 from an address that is not `/__flash/download/<code>`.
- Call path: `localFlash.js:313-323` (`addFromFile`) -> `lobby-data.js:251-263` (`useLocalFlash`) maps the record **without a `sha256` field** (it keeps `sourceUrl` and `dedupeKey`) -> `Library.jsx:244` calls `bundledFlashWithoutCopies(localFlash.games)` -> `matchesBundledFlash` (`flash-games.js:15-19`) checks `local.sourceUrl?.includes(address)` (false for `''`) and `local.sha256 === game.sha256` (false because `local.sha256` is `undefined`). The SchemeFields path is the same: `SchemeFields.jsx:50` maps records to `{file,name,local,sourceUrl}` (no `sha256`/`dedupeKey`), and `SchemeFields.jsx:60-62` filters with the same helper.
- Incorrect result: the bundled 黄金矿工 card is **not** removed, and `Library.jsx:244` appends `localFlash.games`, so the Library shows the bundled card **and** the imported card. The keyboard 游戏 picker (`SchemeFields`) shows two options for the same game (`gold-miner.swf` and `local:<record.id>`). Before this PR the same import produced one card, so this is a regression on that path.
- Affected scenario: browser/APK Library flash tab and 设置 → 按键映射 → 游戏 picker, for a file-imported or alternately-addressed copy of the bundled SWF.
- Evidence: probe with the real mapped shape returns `matchesBundledFlash(gold, {sourceUrl:'', dedupeKey:'sha256:<hash>'}) === false` and `bundledFlashWithoutCopies([mappedImport]).length === 3`; only a raw object carrying an actual `sha256` field returns `true`. The new `games.test.js` only builds `{sourceUrl}` objects, so this branch is untested and unreachable in production. The helper's own comment ("the hash is a second identity for records whose source address was not kept") is therefore false.

Fix: match the identity that is actually persisted — `local.dedupeKey === 'sha256:' + game.sha256` in addition to the `sourceUrl` check — and add `dedupeKey: record.dedupeKey` to the SchemeFields mapping (`SchemeFields.jsx:50`). Alternatively persist/map an actual `sha256` on records. Add a test using the real mapped shape (dedupeKey present, `sha256` absent). Note: a direct link to a *different* host still needs a persisted hash to dedupe.

### [P3] Risk-acceptance follow-up date is before the acceptance date — `games/flash/gold-miner/NOTICE.md:24`

- Trigger: a maintainer or reviewer reads the licensing record and schedules the required follow-up review.
- Call path/state: the record says `Date: 2026-12-14` (line 17) but `Review on or before 2026-06-30` (line 24), which is in the past relative to both the acceptance date and the current date (2026-12-14).
- Incorrect result: the follow-up clause is unactionable/missed; the licensing risk record required by the acceptance criteria is internally inconsistent.
- Affected scenario: release/compliance follow-up for the bundled Gold Miner asset.
- Fix: correct the date to a future target (likely `2027-06-30`) and keep it consistent with the owner's acceptance.

### [P3] Changeset classifies a user-visible new game as `patch` — `.changeset/flash-gold-miner-list-skeleton.md:2`

- Trigger: `changeset version` / release notes generation.
- Call path/state: the changeset declares `"@xiaochao/web": patch`; the repo's `apps/web/CHANGELOG.md` uses `Minor` for user-visible features (1.6.0 direct links, 1.5.0 download-ball redesign, 1.4.0 download flow) and `Patch` for fixes.
- Incorrect result: a new bundled game is released as a patch, understating the feature and diverging from the established changelog convention.
- Affected scenario: release notes and version number for the next web/APK release.
- Fix: change to `minor` (the skeleton-jump fix can ride along), or record a deliberate reason for treating content-only additions as patch.

### [P3] Stale module comment after moving `FLASH_GAMES` — `apps/web/src/games.js:1-2`

- Trigger: a maintainer follows the module comment to locate the bundled Flash list.
- Call path/state: the comment still reads "the server's lists and the bundled Flash games. Shared by the library and the 「键盘」 page", but `FLASH_GAMES` now lives in `flash-games.js` and both `Library.jsx` and `SchemeFields.jsx` import it from there; `games.js` only exposes server lists.
- Incorrect result: misleading documentation; the stated ownership no longer matches the code.
- Affected scenario: future maintenance of the Flash game list.
- Fix: update the comment to point at `flash-games.js` for bundled games, leaving `games.js` described as the server lists.

## Verification

- Commands:
  - `git diff --stat origin/main...HEAD`, `git diff --name-status origin/main...HEAD`: 16 files, all task-related; no `public/`, `site-deploy/`, `apps/mobile/web/`, APK, or logs.
  - `git diff --check origin/main...HEAD`: clean. `git status --short`: clean worktree.
  - `stat -f%z games/flash/gold-miner.swf`: 298548 bytes. `shasum -a 256`: `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb`. Header `46 57 53 05` (`FWS`, version 5) — all three claims match `README.md`, `NOTICE.md`, and `FLASH_GAMES`.
  - `node --test apps/web/src/games.test.js apps/web/src/list-view.test.js`: 5/5 pass.
  - `pnpm test:web`: 442/442 pass.
  - Identity probe against `flash-games.js` with the real mapped record shape (quoted under Finding 1).
  - Static trace: `stage-flash-assets.mjs` copies `gold-miner.swf` + `gold-miner-NOTICE.md` into `public/flash`; `pack-site.sh` requires both in `site-deploy`; `prepare-web.mjs` runs build + pack then `verify-web-assets.mjs` (which requires both); `FlashPlayer.jsx:254` loads `/flash/<game.file>`.
- Device/runtime: local macOS worktree; Node test runner; no browser or Android device used in this pass.
- Result: no P0/P1 found. Skeleton geometry is consistent at every breakpoint once the Tailwind reset sets `box-sizing: border-box` globally: library skeleton and `.card` are both 84 at ≤767px and both grow to 86 at ≥768px because both use the same responsive `.gameArtwork`; store skeleton 86 equals `.storeCardBody` 84 + 2px border at all widths. Dedupe for the store-copy path is logically correct (`sourceUrl` contains `/__flash/download/<code>`), and the store button disable/`已内置` logic is consistent across `isAdded`, `disabled`, `label`, and the `download` guard.

## Residual Risk

- 未验证的平台或场景:
  - The keyboard scheme picker dedupe (`SchemeFields.jsx:60-62`) was code-traced but not browser-verified, and has no unit test.
  - `pnpm build`, the 390x844 browser smoke, and Android APK install/launch were not re-run in this pass; only the provided evidence and static script inspection back those claims.
  - The `sha256` branch of `matchesBundledFlash` has no test coverage at all.
- 外部依赖:
  - Store code matching is exact-case (`bundledFlashForStoreCode`, and the `/__flash/download/<code>` address check); it relies on the catalog returning `1GYM-20M5-TTD3` uppercase. Runtime evidence says it does, but `direct-play.js:157` normalizes with `.toUpperCase()` while these helpers do not.
  - A shared `src=flash` link to the bundled game still downloads a local copy via `ensureFlashStore` rather than using the bundled asset; identity dedupe is not wired into `direct-play.js` (outside the stated acceptance).
  - Deduping a same-file copy added from a different host (e.g. `flash.homes` direct link) would require persisting `sha256` on records.
- 仍需人工确认:
  - Whether the `patch` changeset is intentional for content-only additions.
  - The licensing follow-up date in `NOTICE.md` needs an owner correction; the acceptance itself is recorded and traceable to PR #146.
  - Android APK asset inclusion should be confirmed in the validation/feature-audit pass (`pnpm mobile:verify-web`).

## Decision

- `fix_required` (one P2; no P0/P1. P3s should be recorded, not necessarily blocking.)

Note: this is the Diff Review pass only; the quality gate requires the Feature Audit (and Validation where applicable) to complete before a fixer is started.
