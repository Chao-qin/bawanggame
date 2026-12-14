# Review Report

## Context

- PR: #146 — `feat/flash-gold-miner-list-skeleton` (内置黄金矿工并修正列表骨架高度)
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `3a4230d` (`fix: 共享链接优先复用已安装的内置游戏副本`)
- Reviewer model: `claude-code-agent (Claude)` (harness runtime string: `deepseek-v4.1-flash`)
- Reasoning: not exposed by the runner
- Context budget: 300k tokens (respected)
- Review round: `R3`
- Review pass: `validation`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton`

## Findings

No findings.

The R3 fix was re-validated end-to-end at 390x844. Specifically:
- Local-record priority in `ensureFlashStore` (`apps/web/src/direct-play.js:163-172`) now returns the installed local record before the bundled-file branch; verified with an injected old-format store copy (no `sha256`): the shared link resolved to `local=1` on the local record with zero bundled-file and zero `/__flash/download/` requests.
- `matchesBundledFlash` (`apps/web/src/flash-games.js:18-25`) matches the old record through its `sourceUrl` (`/__flash/download/<code>`), so no `sha256` field is required.
- Record persistence in `localFlash.add` (`apps/web/src/localFlash.js:258-281`) and `addFromFile` (`:317-330`) writes `sha256` for new records; `validRecord` (`:210-215`) still accepts legacy records without it, confirmed by both `list()` (library card shown) and direct-play resolution.

## Verification

### Commands

```bash
cd /Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton
pnpm test:web
pnpm build
stat -f '%z %N' public/flash/gold-miner.swf games/flash/gold-miner.swf
shasum -a 256 public/flash/gold-miner.swf games/flash/gold-miner.swf
grep -n "Review on or before" public/flash/gold-miner-NOTICE.md games/flash/gold-miner/NOTICE.md
curl -s -o /dev/null -w 'swf=%{http_code} %{size_download}\n' http://127.0.0.1:8399/flash/gold-miner.swf
node /tmp/gm-r3-cdp.mjs http://127.0.0.1:8399 390 844 1 mobile 9341
node /tmp/gm-r3-lib.mjs http://127.0.0.1:8399 9341   # full reload with injected legacy record
git diff --check && git status --short
```

### Device/runtime

macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0; Chrome 159.0.8154.59 headless (`--headless=new`, SwiftShader, fresh `--user-data-dir=/tmp/gm-r3-profile`, CDP 9341, cache disabled), 390x844 mobile emulation. App served by the pre-existing worktree Nest server on `http://127.0.0.1:8399`, which resolves its web root to this worktree's freshly built `public/`.

### Results (390x844)

| Check | Result |
|---|---|
| `pnpm test:web` | 442 tests, 442 pass, 0 fail (~2.9 s) |
| `pnpm build` | Vite 5.4.21, 1292 modules, built in 11.99 s; only chunk-size warnings; flash staging completed |
| `public/flash/gold-miner.swf` | 298,548 bytes, sha256 `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb` (identical to source) |
| `public/flash/gold-miner-NOTICE.md` | line 24 `Review on or before 2027-06-30`; 1290 bytes staged |
| HTTP `/flash/gold-miner.swf` | 200, 298548 bytes |
| Library Gold Miner | 3 cards; 黄金矿工 exactly 1; card heights `[84,84,84]`; injected `.skeletonCard` = **84**; artwork 56x56 |
| Store search 黄金矿工 | exact gold exactly 1; label `已内置`, `disabled=true`; card height 86; `/__flash/download/*` during search = **0** |
| Direct-link add `https://bawanggame.asia/__flash/download/1GYM-20M5-TTD3` | banner `「黄金矿工」已内置，无需添加，直接去 Flash 游戏页启动。`; sheet closed; IndexedDB records 0 -> 0; download requests = **0** |
| Shared `src=flash&code=1GYM-20M5-TTD3` (no local record) | Ruffle mounts; `/flash/gold-miner.swf` **200**; canvas 390x284; metadata 550x400 @ 18 fps, swfVersion 5; `/__flash/download/` = **0**; IDB records still 0 |
| Shared link **with injected local store copy (no `sha256`)** | resolved hash `#/play/flash/audit-old-store-copy?...&local=1&src=flash&...&code=1GYM-20M5-TTD3`; local record selected; Ruffle mounts (550x400 @ 18 fps); `/flash/gold-miner.swf` requests = **0**; `/__flash/download/` = **0** |
| Legacy record without `sha256` loads | Full reload `#/library/flash`: 3 cards, 黄金矿工 exactly 1, meta `本机已安装` (bundled card hidden); no exceptions |
| Console errors / exceptions / network failures / HTTP>=400 | none in any phase |

`git status --short` is empty and `git diff --check` is clean; `public/` is a gitignored build output. Temporary Chrome process and `/tmp/gm-r3-profile` were removed.

## Residual Risk

- 未验证的平台或场景:
  - **Android APK install/launch/assets and Android WebView playback are NOT verified.** This worktree lacks `maopao-revival/vendor`, `games/jar/*.jar`, and `apps/mobile/web`, so no APK was built; no emulator or real device was used.
  - Only the 390x844 mobile viewport was exercised this round (per task); desktop layout was last validated in R2.
  - The shared-link fix was validated against `127.0.0.1:8399`; a link opened from the production host was not separately driven. `flashStoreCode` is host-agnostic (parses the pathname), so this is expected to hold.
  - The `sha256`-based branch of `matchesBundledFlash` (new-format file-import record) is covered by `apps/web/src/games.test.js` but was not browser-driven; the legacy `sourceUrl` branch was browser-driven.
  - The injected legacy record was written directly to IndexedDB mirroring the pre-fix schema (no `sha256`), not produced by an actual old app build.
- 外部依赖: Flash catalog on `flash.homes` was reachable and returned uppercase code `1GYM-20M5-TTD3`; bundled SWF is local.
- 仍需人工确认: licensing risk for redistributing the mirrored SWF remains owner-accepted and time-boxed in `games/flash/gold-miner/NOTICE.md` to `2027-06-30`.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
