# Review Report

## Context

- PR: #146 — `feat/flash-gold-miner-list-skeleton` (内置黄金矿工并修正列表骨架高度)
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `761d265` (branch head; fix commit `761d265` "fix: 内置游戏不再被直链或共享链接复制成本机副本")
- Reviewer model: `claude-code-agent (Claude)` (harness runtime model string: `deepseek-v4.1-flash`)
- Reasoning: not configurable/exposed in this run
- Context budget: 300k tokens (respected)
- Review round: `R2`
- Review pass: `validation`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton`

## Findings

No findings.

R1 P2/P3 fixes were re-checked and are resolved: direct-link/shared store links to the bundled code no longer create a local copy; SHA-256 `dedupeKey` identity and case-insensitive store-code matching are implemented (`apps/web/src/flash-games.js:17-23`, `apps/web/src/direct-play.js:157-166`, `apps/web/src/components/Stores.jsx:92-104`, `apps/web/src/keyboard/SchemeFields.jsx:50`); changeset is `minor`; NOTICE date is `2027-06-30`; the stale `games.js` comment was corrected.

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
# pre-existing worktree server on 8399 (cwd apps/server of this worktree), serving public/ from disk
node /tmp/gm-r2-cdp.mjs http://127.0.0.1:8399 390 844 1 mobile 9334
node /tmp/gm-r2-cdp.mjs http://127.0.0.1:8399 1024 768 0 desktop 9334
node /tmp/gm-r2-play2.mjs http://127.0.0.1:8399 9334   # trusted click to confirm real render
node --input-type=module -e '...flash-games.js identity probes...'
git status --short
```

### Device/runtime

macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0; Chrome 159.0.8154.59 headless (`--headless=new`, SwiftShader, fresh `--user-data-dir=/tmp/gm-r2-profile`, CDP 9334). Viewports 390x844 (mobile emulation) and 1024x768 (desktop). App served by the worktree Nest server on `http://127.0.0.1:8399`, which resolves `WEB_ROOT` to this worktree's built `public/`.

### Results

| Check | 390x844 | 1024x768 |
|---|---|---|
| `pnpm test:web` | 442 tests, 442 pass, 0 fail (~3.1 s) | same run |
| `pnpm build` | Vite 5.4.21, 1292 modules, built in 17.92 s; only chunk-size warnings; staging completed | same run |
| `public/flash/gold-miner.swf` | 298,548 bytes, sha256 `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb` (identical to source) | same |
| `public/flash/gold-miner-NOTICE.md` | line 24: `Review on or before 2027-06-30`; staged notice 1290 bytes | same |
| HTTP `/flash/gold-miner.swf` | 200, 298548 bytes | same |
| Library Gold Miner | 3 cards; 黄金矿工 exactly 1; card heights `[84,84,84]`; injected `.skeletonCard` = **84**; artwork 56x56 | 3 cards; 黄金矿工 exactly 1; heights `[86,86,86]`; skeleton = **86**; artwork 64x64; grid `237px x4` |
| Store search 黄金矿工 | exactly 1 exact-title card; label `已内置`, `disabled=true`; height 86; `/__flash/download/*` requests during search = **0** | same |
| Direct-link add `https://bawanggame.asia/__flash/download/1GYM-20M5-TTD3` | message `「黄金矿工」已内置，无需添加，直接去 Flash 游戏页启动。`; sheet closed; IndexedDB `flash-local.games` count 0 -> 0; download requests = **0** | same |
| Shared `src=flash&code=1GYM-20M5-TTD3` link | Ruffle mounts; `/flash/gold-miner.swf` **200**; canvas 390x284; metadata 550x400 @ 18 fps, swfVersion 5; download requests = **0**; IDB records still 0 | Ruffle mounts; SWF 200; canvas 1024x745; metadata 550x400 @ 18 fps; downloads = **0** |
| Console errors / exceptions / network failures / HTTP>=400 | none | none |
| Trusted-click render | — | Gold Miner start screen rendered (`/tmp/gm-r2-play-clicked2.png`) |

Pure-module identity probes (`flash-games.js`): store code upper **true**, lower-case code **true**, file-import `sha256` dedupeKey **true**, unrelated hash **false**, other store code **false**; `bundledFlashWithoutCopies` hides exactly one bundled card for the matching import (3 -> 2).

`git status --short` is clean; `public/` and `apps/web/dist/` are gitignored build outputs. Temporary Chrome and profile were removed. The 8399 server was pre-existing from this worktree and was left running; it served the fresh build from disk.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch/assets and Android WebView playback are **not verified**. This worktree cannot build the APK (`maopao-revival/vendor`, `games/jar/*.jar`, `apps/mobile/web` are absent). No emulator or real device was used.
  - File-import end-to-end dedupe through the real FilePicker/IndexedDB path was not browser-driven; it is covered by `apps/web/src/games.test.js` and the pure-module probe. The keyboard scheme picker dedupe (`SchemeFields.jsx:56-63`) was code-traced, not browser-driven.
  - Reloading the final resolved play URL (after the shared-link redirect) was not separately exercised; the same `ensureFlashStore` bundled branch re-runs on reload and is expected to remain download-free.
  - Skeleton height was measured for all three library cards and the exact Gold Miner store card; store cards with wrapping long titles were not exhaustively measured.
- 外部依赖: the Flash catalog on `flash.homes` was reachable during validation and returned the uppercase code; the bundled SWF itself is local. `flashStoreCode` case handling depends on `bundledFlashForStoreCode` receiving an uppercased code, which all current production call sites do (`direct-play.js:158`, `Stores.jsx:99`; catalog codes are uppercase).
- 仍需人工确认: the licensing risk for redistributing the mirrored SWF remains owner-accepted (NOTICE, PR #146) and time-boxed to `2027-06-30`.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
