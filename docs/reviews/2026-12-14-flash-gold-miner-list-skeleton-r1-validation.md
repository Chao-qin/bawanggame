# Review Report

## Context

- PR: #146 — `feat/flash-gold-miner-list-skeleton` (feat: 内置黄金矿工并修正列表骨架高度)
- Base SHA: `2e3ffa1`
- Head SHA: `42fb7d4`
- Reviewer model: `claude-code-agent (Claude)` (harness runtime model string: `deepseek-v4.1-flash`)
- Reasoning: not configurable/exposed in this run
- Context budget: 300k tokens (limit respected)
- Review round: `R1`
- Review pass: `validation`
- Worktree: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton`

## Findings

No findings.

Verification-brief note (not a PR defect): the requested path `apps/web/public/flash/gold-miner.swf` does not exist. The build intentionally stages the deployed asset at the repo-root `public/flash/gold-miner.swf` (`apps/web/scripts/stage-flash-assets.mjs:4-6,15`; `apps/web/package.json:8`), which is the Node server's `WEB_ROOT` (`apps/server/src/common/project-paths.ts:8`), and `pack-site.sh:29,49` plus `apps/mobile/scripts/verify-web-assets.mjs:43-44` consume that same path. Runtime packaging is consistent; only the brief's path is inaccurate.

## Verification

### Commands

```bash
cd /Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton
pnpm test:web
pnpm build
stat -f '%z %N' public/flash/gold-miner.swf
shasum -a 256 public/flash/gold-miner.swf
shasum -a 256 public/flash/gold-miner-NOTICE.md games/flash/gold-miner/NOTICE.md
# fresh worktree server serving the built public/ (dev proxy on 5186 targets stale Docker 8080)
cd apps/server && PORT=8399 HOST=127.0.0.1 ./node_modules/.bin/tsx src/main.ts
curl -s ... http://127.0.0.1:8399/flash/gold-miner.swf
curl -s --get --data-urlencode 'query=黄金矿工' ... http://127.0.0.1:8399/__flash/catalog
bash pack-site.sh          # expected to reach the untracked vendor copy and fail there
# Chrome 159.0.8154.59 headless=new, fresh --user-data-dir, CDP port 9333
node /tmp/gm-cdp.mjs <origin> 390 844 1 <label>
node /tmp/gm-cdp.mjs <origin> 1024 768 0 <label>
```

### Device/runtime

macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0; Chrome 159.0.8154.59 headless (SwiftShader, fresh profile, CDP); viewports 390x844 mobile and 1024x768 desktop. Two origins: requested dev server `http://127.0.0.1:5186`, and a fresh worktree server `http://127.0.0.1:8399` serving the built `public/`.

### Results

| Check | 390x844 (5186 and 8399) | 1024x768 (5186 and 8399) |
|---|---|---|
| `pnpm test:web` | 442 tests, 442 pass, 0 fail (~3964 ms) | same run |
| `pnpm build` | Vite 5.4.21, 1292 modules, built in 15.65 s; staging script completed; only chunk-size warnings | same run |
| Staged SWF | `public/flash/gold-miner.swf`, 298,548 bytes | same |
| SHA-256 | `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb` (source and staged identical) | same |
| Staged notice | `public/flash/gold-miner-NOTICE.md`, 1290 bytes, sha256 `46d02189…f26502` (identical to `games/flash/gold-miner/NOTICE.md`) | same |
| Flash 游戏 list | 3 cards; 黄金矿工 exactly 1 time; card heights `[84,84,84]`; injected `.skeletonCard` = **84**; artwork 56x56 | 3 cards; 黄金矿工 exactly 1; card heights `[86,86,86]`; injected `.skeletonCard` = **86**; artwork 64x64; grid 4x237 px |
| Flash 商城 search 黄金矿工 | exactly 1 exact-title card; button label `已内置`, `disabled=true`; `/__flash/download/*` requests = **0** | same; exactly 1; `已内置`, disabled; downloads = 0 |
| Store skeleton vs real `.storeCard` | skeleton **86**; exact gold store card **86** | skeleton **86**; exact gold store card **86** |
| Console errors (8399, built app) | none | none |
| Playback (8399, built app) | `/flash/gold-miner.swf` **200**; `ruffle-player` present; canvas 390x284; Ruffle metadata 550x400 @ 18 fps; Gold Miner start screen rendered; zero console errors/exceptions/network failures | same; `/flash/gold-miner.swf` **200**; canvas 1024x745; metadata 550x400 @ 18 fps; zero console errors |
| Playback (5186 dev) | `/flash/gold-miner.swf` **404**; Ruffle never mounts; one console error (`Failed to load resource: 404`) | same 404 |

Playback on 5186 is blocked by environment staleness: the Vite config proxies `/flash` to `127.0.0.1:8080` (`apps/web/vite.config.js:9,55-57`), which is a stale Docker build without the new asset. Direct `curl http://127.0.0.1:8080/flash/gold-miner.swf` also returns 404. The same built bundle played correctly when served by the fresh worktree server on 8399, and a screenshot confirmed the game's actual start screen (`/tmp/gm-play-clicked-mobile.png`).

License/risk record: `games/flash/gold-miner/NOTICE.md` contains source URL `https://flash.homes/flash/1GYM-20M5-TTD3`, catalog code `1GYM-20M5-TTD3`, size 298,548 bytes, SHA-256, Flash 5, owner risk-acceptance date `2026-12-14`, owner (`Chao-qin`), scope (blocking Web site, `site-deploy` archive, Android APK/web assets), traceable PR #146, follow-up owner, and review-on-or-before `2026-06-30`. The notice is copied into the staged assets as `public/flash/gold-miner-NOTICE.md`.

Packaging agreement: `pack-site.sh` passed the Fruit Madness/Gold Miner presence checks and staged `site-deploy/flash/gold-miner.swf` (298,548 bytes, correct hash) plus `gold-miner-NOTICE.md`; it then exited 1 only at `cp -R maopao-revival/vendor/vmrp.github.io/vmrp_v1.0/fs` because that untracked vendor checkout is absent. `pack-site.sh` was inspected, and `site-deploy/` was removed after verification.

Cleanup: temporary server and Chrome were stopped; the Chrome profile and `site-deploy/` were removed. `public/` and `apps/web/dist` are gitignored build outputs and remain. `git status` shows only an untracked `docs/reviews/2026-12-14-flash-gold-miner-list-skeleton-r1-diff.md` authored by another review pass; this reviewer created no repo files.

## Residual Risk

- 未验证的平台或场景:
  - Android APK install/launch/assets and Android WebView playback were **not** verified. This worktree cannot build the APK: `maopao-revival/vendor/vmrp.github.io` is absent, `games/jar/*.jar` is empty, and `apps/mobile/web` does not exist; `prepare-web` fails before packaging.
  - No real device or emulator testing. Playback evidence is desktop headless Chrome with SwiftShader.
  - Playback at the requested origin `127.0.0.1:5186` could not be validated because its `/flash` proxy targets the stale Docker build on 8080; playback was validated on the fresh worktree server.
  - Dedupe when a user has actually downloaded the store copy (bundled card replaced by local store copy, including `sourceUrl`/SHA-256 matching) was exercised only by the new unit tests, not by an end-to-end IndexedDB download.
  - The skeleton measurement covered all 3 library cards and the exact Gold Miner store card; long-title store cards that could wrap to two lines were not exhaustively measured.
- 外部依赖: `flash.homes` catalog and detail endpoints were reachable (200) during validation; the bundled SWF itself is local.
- 仍需人工确认: owner risk acceptance for redistributing the mirrored SWF exists, but the underlying licensing risk remains unresolved by design and is time-boxed to 2026-06-30.

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
