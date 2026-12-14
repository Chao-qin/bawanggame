# Review Report

## Context

- PR: #146 (`feat: 内置黄金矿工并修正列表骨架高度`), branch `feat/flash-gold-miner-list-skeleton`
- Base SHA: `2e3ffa1` (`git merge-base origin/main HEAD`; local `origin/main` advanced to `81e067a` via #149/#145, whose files do not overlap this PR)
- Head SHA: `49e36a0` (`fix: 内置链接同样优先本机副本并拒绝伪造哈希`)
- Reviewer model: `claude-code-agent (Claude)` (harness runtime reported as `deepseek/deepseek-v4.1-flash`)
- Reasoning: not exposed by the runner
- Context budget: 300k tokens (respected)
- Review round: `R3 (final re-audit after fixer)`
- Review pass: `feature-audit`

## Findings

No findings.

The R3 diff-review P2 and both P3s are resolved by `49e36a0`, and the fix is present in the served production bundle (`public/assets/index-76AlxkGf.js`):

- `apps/web/src/direct-play.js:280-288` — `case 'bundled'` resolves a local record through `localCopyOfBundled` and returns `installedFlash`, falling back to the shipped file on no record or failed storage.
- `apps/web/src/direct-play.js:165-176` — `ensureFlashStore` wraps the bundled local lookup in `try/catch`, so unavailable storage still opens the bundled asset.
- `apps/web/src/flash-games.js:20-30` — `matchesBundledFlash` now believes a persisted `sha256` over `sourceUrl`/`dedupeKey`; only legacy records without a hash use the address identities.
- `apps/web/src/flash-games.js:32-36` — `localCopyOfBundled` maps the route's `file` to the bundled game and scans local records by hash-first identity.
- `apps/web/src/games.test.js:29-38` — regression assertions for spoofed `sourceUrl`, spoofed `dedupeKey`, and the new resolver.

## Verification

### Commands

```bash
cd /Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton
git rev-parse HEAD                     # 49e36a0
git diff --check origin/main...HEAD    # exit 0
git status --short                     # empty (no reviewer edits)
node -e '<inspect public/assets/index-76AlxkGf.js>'   # confirmed fixed case"bundled" + hash-first matcher in served bundle
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' http://127.0.0.1:8399/flash/gold-miner.swf   # 200 298548
node /tmp/audit-final-r3.mjs 1 1b 2 3 4 5 6 7          # CDP probes below
pnpm test:web                          # 442 tests, 442 pass, 0 fail (~6.6s)
node --test apps/web/src/games.test.js # 2 tests, 2 pass
```

### Device/runtime

macOS Darwin 25.5.0; Node v22.22.0; Chrome 159.0.8154.59 headless (`--headless=new`, SwiftShader, fresh `--user-data-dir` per scenario, cache disabled, CDP). 390x844 mobile emulation. Production build served at `http://127.0.0.1:8399` (`public/flash/gold-miner.swf` 298,548 bytes). Vite 5186 not used.

### Results (390x844)

| # | Check | Result |
|---|---|---|
| 1 | `src=bundled&name=黄金矿工` + injected legacy store copy (no `sha256`, `sourceUrl=/__flash/download/1GYM-20M5-TTD3`) | route `#/play/flash/audit-legacy?...&local=1&src=bundled&url=%2F__flash%2Fdownload%2F1GYM-20M5-TTD3`; `/flash/gold-miner.swf` = **0**; downloads = **0**; detail = **0**; IDB stays 1; library showed only 黄金矿工 `本机已安装` (bundled card hidden) |
| 1b (supplementary) | legacy **no-`src`** `#/play/flash/gold-miner.swf?...` + same copy | route `local=1` to `audit-legacy`; `/flash/gold-miner.swf` = **0**; downloads = **0** |
| 2 | same `src=bundled` link, no local copy | route `.../gold-miner.swf?...&src=bundled` (no `local=1`); `/flash/gold-miner.swf` = **1x200**; downloads = **0**; detail = **0**; IDB 0 |
| 3 | `src=flash&code=1GYM-20M5-TTD3` + legacy copy | route `local=1` to `audit-legacy`; `/flash/gold-miner.swf` = **0**; downloads = **0**; detail = **0**; IDB stays 1 |
| 4 | same `src=flash&code`, no local copy | route `.../gold-miner.swf?...&src=flash&code=...`; `/flash/gold-miner.swf` = **1x200**; downloads = **0**; detail = **0**; IDB 0 |
| 5 | direct-link add `https://bawanggame.asia/__flash/download/1GYM-20M5-TTD3` + store row | banner `「黄金矿工」已内置，无需添加，直接去 Flash 游戏页启动。`; sheet closed; IDB 0→0; downloads = **0**; store row 黄金矿工 `已内置`, `disabled=true`; variant 小猴海底黄金矿工 `加入库`, enabled; search downloads = **0** |
| 6 | spoofed record (`sourceUrl=https://evil.example/__flash/download/1GYM-20M5-TTD3`, `sha256=deadbeef`) | library shows bundled `黄金矿工` `内置` (flash.homes meter) **and** `伪造矿工` `本机已安装` — bundled card NOT hidden; direct `src=bundled` link still plays `/flash/gold-miner.swf` 1x200, no `local=1`, downloads 0 |
| 7 | uninstall | before: 黄金矿工 `本机已安装`; menu `卸载` → confirm `卸载「黄金矿工」及其存档？` → banner `已卸载 1 款`; after: 黄金矿工 `内置`; IDB 0 |
| 8 | console | no errors/exceptions/log errors and no HTTP ≥ 400 in any scenario |

The R3-specific behavior is proven by (1): under the pre-fix build the same link played the bundled file; this head resolves the injected legacy record locally with zero bundled-SWF and zero download requests. The served bundle inspection independently confirms the fix (minified `case"bundled":{try{const r=die(e,(await Aa()).records);if(r)return Fu(e,r)}catch(r){}return e}` and `t.sha256?!!(e.sha256&&t.sha256===e.sha256):...`).

## Residual Risk

- 未验证的平台或场景:
  - **Android APK install/launch/assets and Android WebView playback/save/offline are NOT verified.** This worktree lacks `maopao-revival/vendor`, `games/jar/*.jar`, and `apps/mobile/web`; no emulator or real device was used.
  - Only 390x844 was exercised this round; desktop/wide layout (last covered in R2) was not re-run.
  - Shared links were driven only against `127.0.0.1:8399`; opening from the production host was not separately driven. `flashStoreCode` parses only the pathname, so this is expected to hold.
  - Storage-unavailable fallback (`case 'bundled'` / `ensureFlashStore` `try/catch`) is **code-level only**: blocking IndexedDB breaks the whole app at render (pre-existing), so it was not isolated in the browser.
  - The injected legacy record mirrors the pre-fix schema (no `sha256`); it was written directly to IndexedDB, not produced by an actual old app build.
  - No FPS/frame-interval measurement (out of feature-audit scope).
- 外部依赖:
  - Bundled SWF redistribution licensing remains owner-accepted and time-boxed in `games/flash/gold-miner/NOTICE.md` (`2027-06-30`).
  - Flash store catalog/download depends on upstream availability; it responded normally (244,674 titles, uppercase `1GYM-20M5-TTD3`).
- 仍需人工确认:
  - `ensureFlashStore` still selects a record by exact `record.dedupeKey === dedupeKey` before `matchesBundledFlash` (`apps/web/src/direct-play.js:169`). This is the pre-existing store-by-URL dedupe contract, unchanged by this PR; a record carrying the canonical store URL but different bytes would be played by `src=flash&code` (the bundled card is no longer hidden, and `src=bundled` still plays bundled). Not a regression; if the product wants store links hash-gated too, that is a separate task.
  - Same-byte SWF imported via a non-store address still creates a local copy rather than being refused (the R3 feature-audit P3 from the previous pass; no data loss, uninstall restores the bundled card).
  - Backup import recomputes `sha256` from bytes and does not restore a backup-supplied hash, so the hash-first trust cannot be forged through backups (code-read: `apps/web/src/local-backup.js:96-102` + `localFlash.js:267`).

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
