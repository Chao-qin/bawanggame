# Review Report

## Context

- PR: #146 `feat: 内置黄金矿工并修正列表骨架高度`（`feat/flash-gold-miner-list-skeleton`）
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `761d265`
- Reviewer model: `claude-code-agent (Claude)` (harness runtime model: `deepseek/deepseek-v4.1-flash`)
- Reasoning: not exposed by the runner
- Context budget: 300k tokens (respected)
- Review round: `R2`
- Review pass: `feature-audit`

## Findings

No P0/P1/P2 findings. Two P3 residuals from the R1 fix's URL-shape/identity boundaries are recorded below.

### [P3] 非 `/__flash/download/<code>` 的同文件直链仍会创建内置游戏的本机副本并显示两张「黄金矿工」 — `apps/web/src/components/Stores.jsx:99` / `apps/web/src/localFlash.js:327`

Trigger -> call path -> incorrect result -> affected scenario.

- Trigger: 在 Flash 商城「直链添加」中填入一个能返回与内置文件相同字节、但路径不是 `/__flash/download/<code>` 的地址（例如站点自身的 `/flash/gold-miner.swf`，或上游 `flash.homes` 的下载地址）。用户也可以从 `src=swf&url=…` 的共享链接进入。
- Call path: `DirectLinkSheet.submit` 只用 `flashStoreCode()` 识别 `/__flash/download/<code>`（`Stores.jsx:99`），其它地址直接走 `addFromUrl`（`Stores.jsx:108`）。`addFromUrl` 仅以 `url:<地址>` 作为 `dedupeKey`，不计算或持久化 `sha256`（`localFlash.js:327-339`）。随后 `matchesBundledFlash`（`flash-games.js:17-23`）既无法从该 `sourceUrl` 得到 store code，也没有 `sha256` 可比较，因此 `Library.jsx:244` 不隐藏内置卡。
- Incorrect result: 实测直链添加 `http://127.0.0.1:8399/flash/gold-miner.swf` 提示「已加入「黄金矿工」」，IndexedDB 新增 `dedupeKey: url:http://127.0.0.1:8399/flash/gold-miner.swf`；游戏库出现 4 张卡，黄金矿工 2 张（内置 + 本机已安装），按键方案选择器同样会出现两个同名选项。存档/方案身份分裂（`gold-miner.swf` 与 `local-flash-<id>.swf`）依然成立。
- Affected scenario: 仅限用户手动提供非商店规范地址的同文件直链；页面 UI 不暴露这种地址，但 R1 的 diff review 已把「different host direct link needs persisted hash」列为残余风险，本次修复没有覆盖这一 URL 形状。
- Fix: 在 `addFromUrl` 取得并校验 blob 后计算 SHA-256；若命中任一 `FLASH_GAMES[].sha256`，拒绝落库并提示「已内置」，或把记录直接映射为内置身份。也可在添加前用 `normalizeSwfUrl` 后比较已知内置地址。补一条「非 store 路径的同文件直链」用例。

### [P3] 已存在本机副本时，共享商店链接播放内置资产，与游戏库所示本机副本使用不同的存档区与按键方案身份 — `apps/web/src/direct-play.js:162`

Trigger -> call path -> incorrect result -> affected scenario.

- Trigger: 设备上已有黄金矿工的本机副本（旧版本从 Flash 商城下载的副本，或用户通过「添加」导入的同文件），随后打开 `#/play/flash/…?src=flash&code=1GYM-20M5-TTD3` 共享链接。
- Call path: `ensureFlashStore` 先按 code 命中 `bundledFlashForStoreCode` 并立即返回内置文件（`direct-play.js:162-166`），这一步在 `findLocalFlash(dedupeKey)` 之前，因此已安装副本被忽略。返回对象为 `local:false, file:'gold-miner.swf'`；游戏库中的本机卡则是 `local:true, file:<record.id>`（`Library.jsx:244`、`lobby-data.js:251-263`）。存档作用域由 `flashSaveScope` 决定：内置为 `gold-miner.swf`，本机为 `local-flash-<id>.swf`（`flash-saves.js:70-73`）；方案 id 由 `schemeGame` 决定：内置为 `gold-miner.swf`，本机为 `local:<id>`（`schemes.js:32`）。
- Incorrect result: 实测注入 `sha256:<gold hash>` 的导入记录后，游戏库只显示一张「黄金矿工 · 本机已安装」；共享链接把地址解析为 `#/play/flash/gold-miner.swf?...src=flash&code=…` 并播放内置 `/flash/gold-miner.swf`（`/__flash/download/` 请求 0，`/flash/gold-miner.swf` 1），而从游戏库本机卡启动得到 `#/play/flash/audit-combined-1?...local=1`。同一游戏经两条入口进入时，进度与方案不在同一身份下。
- Affected scenario: 升级前已有本机黄金矿工副本的用户，或同版本内导入同文件后又收到商店共享链接的用户。全新设备（无本机副本）的共享链接路径完全符合验收要求（内置播放、零下载）。
- Fix: 在 `ensureFlashStore`（`direct-play.js:157`）中先查找与内置游戏匹配的本机记录（store code 大小写不敏感，或 `sha256` 命中），命中则返回 `installedFlash`；只有在无本机副本时才返回内置资产。或者把匹配内置游戏的本机记录统一映射到 `gold-miner.swf` 身份，使两条入口的存档与方案一致。补一条「本机副本 + 共享商店链接」回归用例。

## Verification

### Commands

```bash
cd /Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton
pnpm test:web                                   # 442/442 pass
node --test apps/web/src/games.test.js          # 2/2 pass
git diff --check origin/main...HEAD             # clean, exit 0
git status --short                              # only another pass's untracked r2-validation.md
curl -s http://127.0.0.1:8399/__flash/catalog…  # codes returned uppercase, incl. 1GYM-20M5-TTD3
grep -rl '已内置，无需添加' public/assets       # fresh build contains the R2 fix
node /tmp/audit-r2-a.mjs                        # requirements 1, 2, 4, return path
node /tmp/audit-r2-b.mjs                        # requirement 3 + uninstall + store-copy dedupe
node /tmp/audit-r2-c.mjs                        # local copy + shared-link identity probe
node /tmp/audit-r2-d.mjs                        # normal store download regression
node /tmp/audit-r2-e.mjs                        # alternate URL / cross-source duplicate probe
node /tmp/audit-r2-f.mjs                        # exact catalog row + other store sanity
```

### Device/runtime

macOS Darwin 25.5.0; Node v22.22.0; pnpm 10.20.0; Chrome 159 headless (`SwiftShader`, fresh temporary profile per probe, CDP); 390x844 mobile emulation. Production build served by the fresh Node server at `http://127.0.0.1:8399` (`public/` contains the R2 code and `gold-miner.swf`, sha256 `0c3d4102…eeb`). Vite `5186` was used only for availability; playback checks were run on `8399` because its `/flash` proxy targets the stale Docker build.

### Results

| Check | Result |
|---|---|
| Baseline Library -> Flash 游戏 | 3 cards; 黄金矿工 exactly 1, meta `内置` |
| Flash 商城 search 黄金矿工 | exact card 黄金矿工 button `已内置`, `disabled=true`; 15 other variants `加入库`, enabled; variant 「小猴海底黄金矿工」 also `加入库` enabled |
| Requirement (1) 直链添加 `https://bawanggame.asia/__flash/download/1GYM-20M5-TTD3` | banner `「黄金矿工」已内置，无需添加，直接去 Flash 游戏页启动。`; sheet closed; `/__flash/download/` requests 0; IndexedDB records 0; Library still 3 cards, one 黄金矿工 `内置` |
| Requirement (2) shared `#/play/flash/…?src=flash&code=1GYM-20M5-TTD3` | resolved hash `#/play/flash/gold-miner.swf?tab=flash&name=黄金矿工&src=flash&code=1GYM-20M5-TTD3`; Ruffle player mounted; `/__flash/download/` requests 0; `/flash/gold-miner.swf` 1; no console errors |
| Requirement (3) file import `dedupeKey: sha256:<gold hash>` | Library 3 cards; 黄金矿工 exactly 1, meta `本机已安装`; scheme picker `["所有 Flash 游戏","黄金矿工","Fruit Madness","Star Catcher"]`, gold count 1 |
| Requirement (4) store catalog | exact 黄金矿工 `已内置` disabled; non-bundled games `加入库` enabled |
| Requirement (5) uninstall/return | uninstalling the file-import card restores the bundled 黄金矿工 card and banner `已卸载 1 款`; shared-link back + 「退出游戏」 returns to `#/library/flash` with no player and 3 bundled cards; direct-link success does not create a record |
| Regression: normal store download | 熊出没消消看 (non-bundled, code `00AD-3AAT-FMBW`) downloaded via catalog, banner `已加入…`, 1 download request, record `url:…/__flash/download/00AD-3AAT-FMBW`, Library shows 4 cards |
| Regression: normal shared store link | non-bundled code `20F3-H245-0JB8` downloaded and resolved to a `local=1` play route (1 download request), so the normal install path still works |
| R1 P3 doc fixes | `.changeset` is `minor`; `NOTICE.md` review date `2027-06-30`; `games.js` comment now points bundled games to `flash-games.js` |
| Console | no errors/exceptions in any probe |

## Residual Risk

- 未验证的平台或场景:
  - Android APK 安装/启动、WebView 播放与存档、离线重放未验证（本 pass 仅桌面 headless Chrome；worktree 仍缺 `maopao-revival/vendor` 与 `games/jar`，无法构建 APK）。
  - Java 商城（`store` tab）未重新走完整下载；该组件不在本 PR diff 中，本次只确认 Flash 商城回归。
  - `site-deploy` 与完整站点打包未重新执行；APK assets staging 未检查。
  - 骨架高度、FPS/帧间隔等性能项不在本 feature-audit pass 的范围内（R1 diff/validation 已覆盖布局高度）。
- 外部依赖:
  - 内置 SWF 来自 `flash.homes` 镜像，再分发许可风险仍未解决；`NOTICE.md` 仅记录 owner 风险接受并把复查日期改为 `2027-06-30`。
  - Flash 商城目录与下载依赖上游 `flash.homes` 可用性；本次探测时可达。
- 仍需人工确认:
  - 两条 P3 是否进入后续任务：非同 store 路径的同文件直链仍可创建内置副本；已有本机副本时共享商店链接与本机卡身份不一致。
  - 同一字节同时以「商店副本 + 文件导入」两种 dedupeKey 存在时，游戏库仍会显示两张 `本机已安装` 卡（实测）。这是本 PR 之前就存在的跨来源去重缺口（`addFromFile` 只按 sha256、`addFromUrl` 只按 URL 去重），不是本次修复引入，但若团队要求任意来源只保留一张卡，需要另行处理。
  - 用户级入口是否接受「共享商店链接始终播放内置资产」作为最终语义（P3 #2 的取舍）。

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
