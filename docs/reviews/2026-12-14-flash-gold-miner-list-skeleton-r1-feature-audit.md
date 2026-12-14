# Review Report

## Context

- PR: #146 `feat: 内置黄金矿工并修正列表骨架高度`（`feat/flash-gold-miner-list-skeleton`）
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `42fb7d4`
- Reviewer model: `claude-code-agent (Claude)` (runtime model: `deepseek/deepseek-v4.1-flash`)
- Reasoning: runner 未暴露 reasoning 设置
- Context budget: 300k
- Review round: `R1`
- Review pass: `feature-audit`
- Worktree root: `/Users/huangqinchao/work/project/xiaochao-bawang-wt-flash-gold-miner-list-skeleton`

## Findings

### [P2] 直链添加/共享商店链接可为已内置游戏创建本机副本，副本替换内置卡后按键方案与存档身份改变 — `apps/web/src/components/Stores.jsx:91`

Trigger：在 Flash 商城页点击「直链添加」，地址填 `…/__flash/download/1GYM-20M5-TTD3`；或打开指向该 code 的共享商店链接。此时商店卡片已显示「已内置」，但设备上可能已经为该内置游戏创建了单独按键方案，或游戏已经产生存档。

Call path：`DirectLinkSheet.submit`（`Stores.jsx:91-126`）和 `ensureFlashStore`（`direct-play.js:156-199`）都直接调用 `addFromUrl`，没有检查 `bundledFlashForStoreCode`；`download` 里新增的 guard（`Stores.jsx:152-155`）只覆盖目录卡片的按钮。新记录以 `record.id` 作为 `file`；随后 `Library.jsx:243-246` 的 `bundledFlashWithoutCopies` 隐藏内置卡。身份随之改变：

- `schemeGame`（`apps/web/src/keyboard/schemes.js:32`）对内置卡返回 `gold-miner.swf`，对本机副本返回 `local:<uuid>`；`useSchemeSession`（`apps/web/src/runtime/scheme-session.js:23`）按该 id 解析方案。
- `FlashPlayer.jsx:245-255` 对本机副本用 `localFlashName(uuid)` 从 data 加载，内置卡用 `/flash/gold-miner.swf` 加载；`flashSaveScope`（`apps/web/src/runtime/flash-saves.js:76-79`）因此落入不同的存档区域。
- `GameField`（`apps/web/src/keyboard/SchemeFields.jsx:79`）会把方案里旧的 `gold-miner.swf` 作为当前值重新加进选项，而 `useOwnGames` 又加入了 `local:<uuid>`。

Incorrect result：重复下载 298 KB 并安装一份本机副本；内置卡消失；原有单游戏方案不再匹配当前运行的副本；编辑该方案时游戏选择器出现两个同名「黄金矿工」。浏览器复现（Vite 5186）结果：直链添加成功提示「已加入「黄金矿工」，可以在 Flash 游戏页启动。」，游戏库只剩一张本机卡，`buttons` 为 `["所有 Flash 游戏","黄金矿工","黄金矿工","Fruit Madness","Star Catcher"]`，黄金矿工计数为 2。存档区域也不同：代码验证 `flashSaveScope({file:'gold-miner.swf',local:false})` 为 `gold-miner.swf`，`flashSaveScope({file:'uuid',local:true})` 为 `local-flash-uuid.swf`，因此内置进度在副本存在期间不可见，副本进度在卸载时删除。

Affected scenario：用户先用内置黄金矿工创建按键方案或产生存档，之后通过「直链添加」、共享商店链接或恢复包含该商店副本的备份安装了同款本机副本。正常的商城目录路径已正确禁用（见 Verification），受影响的是同一 Flash 商城页上的直链入口和共享链接入口。

Fix：在 `DirectLinkSheet.submit` 与 `ensureFlashStore` 中先解析 store code（复用 `flashStoreCode`），命中 `bundledFlashForStoreCode` 时直接返回/启动内置游戏，不创建下载任务和本机记录；对已经存在的本机副本，为这一对表示建立稳定的方案/存档身份（例如把匹配内置游戏的 local 记录映射到 `gold-miner.swf`，并让 `schemeGame`、`useSchemeSession`、`FlashPlayer` 存档作用域一致），或在存在本机副本时仍以内置卡作为可玩入口并合并选择器里的旧选项。为「内置游戏 + 本机副本 + 旧方案」补一条 picker/方案解析回归测试。

### [P3] 同文件导入的黄金矿工无法按 SHA-256 去重，列表出现两个同名游戏 — `apps/web/src/flash-games.js:18`

Trigger：通过「添加」导入与内置文件相同的 `gold-miner.swf`，记录为 `sourceUrl: ''`、`dedupeKey: 'sha256:<hash>'`。或手动用全小写 store code 的直链添加同一文件。

Call path：`matchesBundledFlash` 检查 `local.sha256 === game.sha256`，但 `localFlash.add` 从不持久化 `sha256`（`apps/web/src/localFlash.js:274-286`），`addFromFile` 只把哈希放进 `dedupeKey`（`localFlash.js:313-324`），`useLocalFlash` 和 SchemeFields 也没有把 `sha256` 映射进 local 对象（`apps/web/src/lobby-data.js:251-263`、`apps/web/src/keyboard/SchemeFields.jsx:50`）。同时 `sourceUrl?.includes('/__flash/download/1GYM...')` 区分大小写，而服务端对 code 大小写不敏感（`apps/server/src/flash/flash.module.ts:112-127`）。

Incorrect result：浏览器注入真实 SWF 字节和 `sha256:<hash>` 记录后，Flash 游戏库为 4 张卡、黄金矿工计数为 2（「内置」+「本机已安装」）；Node 验证相同。小写 sourceUrl 的直链副本同样不会被识别。

Affected scenario：从文件导入同款 SWF，或手动输入小写 code 的直链副本；不影响已验收的「本机商店副本」路径（该路径已验证可去重）。

Fix：按实际存储键匹配 `local.dedupeKey === 'sha256:' + game.sha256`（或持久化/映射 `sha256`），并用 `flashStoreCode(local.sourceUrl)` 取大写 code 后比较，而不是字面量 `includes`；为 hash 导入记录和小写 URL 增加用例。

## Verification

- Commands:
  - `pnpm test:web` -> `442` pass / `0` fail（约 4.9s）。
  - `git diff --check origin/main...HEAD` -> 无输出，exit 0。
  - `shasum -a 256 games/flash/gold-miner.swf` -> `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb`；`xxd` header `FWS`；大小 `298548`，与 `FLASH_GAMES`、测试、README、NOTICE 一致。
- Device/runtime:
  - macOS Darwin 25.5.0；Chrome headless + CDP，`390x844` 移动模拟、独立临时 profile。
  - 生产构建 `public/`（17:20 生成，包含 `gold-miner.swf`、`已内置`、`1GYM-20M5-TTD3`）由本地静态服务 `127.0.0.1:8093` 提供，并补齐 `/runtime/j2me`、`/config` 别名以复现打包后的本地资源。
  - Flash 商城直链端到端使用已运行的 Vite `127.0.0.1:5186`。未使用 Android 模拟器或真机。
- Result:
  - 游戏库：Flash 3 张卡、黄金矿工 1 张、高度均为 84px；J2ME 首载骨架 12 张、84px，真实卡 84px。
  - Flash 商城：首载骨架 12 张、86px（art 56x56），真实商店卡 16 张、86px；搜索「黄金矿工」精确条目按钮为「已内置」且 disabled，其它黄金矿工变体为「加入库」。
  - 目录失败：阻断 catalog 后显示 `加载失败 · 商城目录加载失败（网络不可用）` 与「重试」；点击重试后恢复 16 行。空搜索显示「没有找到」，无骨架。
  - 内置黄金矿工播放：`/flash/gold-miner.swf` 200；Ruffle metadata `550x400`、`frameRate 18`、`swfVersion 5`；开始界面渲染，点击 Start 后进入 Level 1（Money $0 / Goal $550）。播放期间无跨域请求；退出确认后回到 `#/library/flash` 并可再次进入。截图：`/tmp/xc-gold-before-click.png`、`/tmp/xc-gold-after-click.png`。
  - 本地商店副本去重：注入 sourceUrl 命中 `1GYM-20M5-TTD3` 的记录后，游戏库黄金矿工 1 张（本机已安装），按键方案选择器 1 个黄金矿工；通过 UI 卸载后恢复内置卡并提示「已卸载 1 款」。
  - P2 复现：Vite 5186 直链添加该 code 成功，随后旧方案的选择器出现两个黄金矿工（上述证据）。
  - P3 复现：真实 SWF 的 `sha256:<hash>` 文件导入记录导致 4 张卡、2 个黄金矿工。
  - 静态服务的 404（`/api/notices`、`/collect` 等）来自只提供静态文件的最小服务，不是 PR 问题；Vite 探针无 console 错误。开发代理 8080 为旧 Docker 构建，`/flash/gold-miner.swf` 在该代理上 404，因此播放验证使用构建产物而非 8080。

## Residual Risk

- 未验证的平台或场景：Android APK 安装/启动、模拟器或真机上的离线重放、WebView 触摸/MIME/存档行为；浏览器 PWA 在从未联网播放过黄金矿工时的首次冷离线（依赖 service worker 运行时缓存）；站点 `site-deploy` 与 APK 完整打包未运行（本 worktree 缺少 `maopao-revival/vendor` 与 `games/jar`，只检查了 stage/verify 脚本和 `public/flash` 内容）。
- 外部依赖：内置 SWF 来自 `flash.homes` 镜像，未找到明确再分发许可；`games/flash/gold-miner/NOTICE.md` 记录了 owner 风险接受（PR #146，复核日期 2026-06-30），法律审查不在本次范围。
- 仍需人工确认：Fruit Madness、Star Catcher 未重新实际游玩（路径与资源未改）；Java 商城及其它商店未重新走完整流程；P2/P3 未修复（本次只读审计）；未做 FPS/帧间隔性能测量（本次骨架改动仅涉及布局，浏览器已核对高度）。

## Decision

- `fix_required`

R1 存在一个 P2：直链/共享商店链接绕过「已内置」并引入本机副本，导致方案与存档身份分裂、选择器出现两个同名游戏。修复后需重新执行 diff review 与 feature audit；若修复触及商城/直链/播放路径，再执行对应浏览器验证。P3 建议一并修复。P2 风险接受字段在 R1 不适用。
