# Review Report

## Context

- PR: #146 `feat: 内置黄金矿工并修正列表骨架高度` (branch `feat/flash-gold-miner-list-skeleton`)
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `0ad4323` (code `3a4230d` + R3 validation report)
- Reviewer model: `claude-code-agent (Claude)` (harness runtime model: `deepseek/deepseek-v4.1-flash`)
- Reasoning: not exposed by the runner
- Context budget: 300k tokens (respected)
- Review round: `R3`
- Review pass: `feature-audit`

## Findings

No P0/P1/P2 findings.

One P3 remains from the boundary of the R2 P3 fix.

### [P3] 同字节 SWF 经非规范地址（直链添加或 `src=swf` 链接）仍会下载并落成本机副本，与商店地址入口的「已内置」语义不一致 — `apps/web/src/components/Stores.jsx:99` / `apps/web/src/direct-play.js:213`

Trigger -> call path -> incorrect result -> affected scenario.

- Trigger: 在 Flash 商城「直链添加」填入返回同字节的内置文件地址（例如本站 `/flash/gold-miner.swf`，或本站/上游的 `/__flash/download/1GYM-20M5-TTD3`），或打开 `src=swf&url=<该类地址>` 的共享链接。
- Call path: `DirectLinkSheet.submit` 只用 `flashStoreCode(url)` 识别 `/__flash/download/<code>` 形状（`Stores.jsx:99`）；其它地址进入 `addFromUrl`。`ensureDirectSwf`（`direct-play.js:213`）完全没有内置检查，直接 `addFromUrl`。`add()` 现在会持久化 `sha256`（`localFlash.js:267`），因此 `matchesBundledFlash`（`flash-games.js:20`）随后能识别该记录，`Library.jsx:244` 隐藏内置卡。
- Incorrect result: 仍下载 298 KB 并创建本机记录（`local=1`，`file=<uuid>`），库由「内置」切换为「本机已安装」。对先玩过内置卡的用户，副本存在期间内置存档/按键身份（`gold-miner.swf`）不被使用。实测：非商店地址直链添加后记录为 `dedupeKey: url:http://127.0.0.1:8399/flash/gold-miner.swf`、`sha256: 0c3d…eeb`，库只有 1 张黄金矿工卡；`src=swf&url=…/__flash/download/1GYM-20M5-TTD3` 产生 1 次 `/__flash/download/` 200 下载并以 `local=1` 路由播放。重复卡问题已被遮蔽（这是 R2 P3 的改善），剩余的是多余副本与身份切换。
- Affected scenario: 仅限用户手动输入非商店规范地址或使用人工构造/旧式 `src=swf` 链接；正常 UI 不会为内置游戏生成这类链接（`shareSource` 对有 store code 的记录返回 `src=flash`）。无数据丢失：卸载副本后内置卡恢复。
- Fix: 取得 blob 后比较其 SHA-256 与 `FLASH_GAMES[].sha256`，命中时拒绝落库并复用现有「已内置」提示/启动内置身份，覆盖 `DirectLinkSheet` 与 `ensureDirectSwf`；补一条「`src=swf` 指向商店下载地址」回归用例。低风险，可进入后续任务。

## Verification

Commands:

```bash
cd /Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton
pnpm test:web                                             # 442/442 pass, 0 fail (~2.9s)
node --test apps/web/src/games.test.js apps/web/src/list-view.test.js   # 5/5 pass
git diff --check origin/main...HEAD                       # clean, exit 0
git status --short                                        # empty
node /tmp/audit-r3.mjs {1,2,3,45,6,7,8,9}                 # CDP probes below
```

Device/runtime: macOS Darwin 25.5.0; Node v22.22.0; Chrome 159.0.8154.59 headless (`--headless=new`, SwiftShader, fresh temporary profile per scenario, cache disabled, CDP), 390x844 mobile emulation. Production build served at `http://127.0.0.1:8399` (built 18:01, `public/flash/gold-miner.swf` 298,548 bytes). Vite 5186 not used for playback.

Results (390x844):

| Check | Result |
|---|---|
| (1) Legacy store copy (sourceUrl `/__flash/download/1GYM-20M5-TTD3`, no `sha256`, cross-origin dedupeKey) + shared `src=flash&code=1GYM-20M5-TTD3` | route `#/play/flash/audit-legacy-store-copy?...&local=1&src=flash&code=1GYM-20M5-TTD3`; `/flash/gold-miner.swf` = 0; `/__flash/download/` = 0; `/__flash/detail/` = 0; IDB = 1; library 3 cards, 黄金矿工 exactly 1 `本机已安装` (84px) |
| (2) No local record, same link | route `#/play/flash/gold-miner.swf?...&src=flash&code=1GYM-20M5-TTD3`; `/flash/gold-miner.swf` = 1x200; downloads = 0; detail = 0; IDB = 0 |
| (3) File-import record (`sha256:…`, hash on record) | library 3 cards, 黄金矿工 1 `本机已安装`; shared link resolves `local=1` to `audit-file-import`; `/flash/gold-miner.swf` = 0; downloads = 0 |
| (4) Direct-link add `https://bawanggame.asia/__flash/download/1GYM-20M5-TTD3` | banner `「黄金矿工」已内置，无需添加，直接去 Flash 游戏页启动。`; sheet closes; IDB 0 -> 0; downloads = 0 |
| (5) Store row | exact 黄金矿工 `已内置`, `disabled=true`; variant 小猴海底黄金矿工 `加入库`, enabled; search issues no downloads |
| (6) Normal non-bundled store download | 熊出没消消看 (`00AD-3AAT-FMBW`) 1x200 download; banner `已加入「熊出没消消看」…`; IDB = 1; library 4 cards, gold stays `内置` |
| (7) Uninstall | menu `卸载` -> confirm `卸载「黄金矿工」及其存档？` -> banner `已卸载 1 款`; library returns to 3 cards, gold `内置`; IDB = 0 |
| (8) Non-store same-byte direct import | record persisted with `sha256` and URL dedupeKey; library 3 cards, gold 1 `本机已安装` (R2 P3 duplicate-card part resolved) |
| (9) `src=swf&url=…/__flash/download/1GYM-20M5-TTD3` | 1x200 download; route `local=1`; library 1 gold card (evidence for P3 above) |
| Console | no errors/exceptions/network failures/HTTP>=400 in any scenario |

The R3-specific behavior is proven by check (1): the same link under the R2 code played the bundled file, while this head resolves the injected legacy record locally with zero bundled-SWF and zero download requests.

## Residual Risk

- 未验证的平台或场景:
  - **Android APK 安装/启动/关键 assets 与 Android WebView 播放、存档、离线重放未验证。** 本 worktree 缺 `maopao-revival/vendor`、`games/jar/*.jar`，无法构建 APK；未使用模拟器或真机。
  - 仅验证 390x844；桌面/宽屏布局本轮未重跑（R2 已覆盖）。
  - 共享链接只在本机 `127.0.0.1:8399` 驱动；未从生产域名打开。`flashStoreCode` 只解析 pathname，预期与 host 无关。
  - 本轮未重跑网络失败、离线首次冷启动、中断恢复、返回/退出路径（R2 已覆盖退出与商城失败；R3 验证覆盖播放挂载）。
  - 实际存档与按键方案的应用未逐项驱动；本轮只验证了路由/记录身份（`local=1` 与 `file=<record id>`）。
  - 未做 FPS/帧间隔测量（feature-audit 范围外）。
- 外部依赖:
  - 内置 SWF 来自 `flash.homes` 镜像，再分发许可风险仍由 owner 时间盒接受（`games/flash/gold-miner/NOTICE.md`，2027-06-30）。
  - Flash 商城目录/下载依赖上游可用性；本次探测正常（目录 244,674 款，`1GYM-20M5-TTD3` 大写）。
- 仍需人工确认:
  - 同一字节同时以「商店副本 + 文件导入」两种记录存在时，库仍显示两张 `本机已安装` 卡（R2 已记录的跨来源去重缺口；本 PR 未引入，也未在本轮实测复现）。
  - 非商店地址同文件导入采用「本机优先」语义（P3）是否符合产品预期，或应改为拒绝并提示已内置。

#### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — no P2 findings remain.

## Decision

- `pass`
