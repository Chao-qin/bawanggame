# Review Report

## Context

- PR: #146 (`feat: 内置黄金矿工并修正列表骨架高度`, branch `feat/flash-gold-miner-list-skeleton`)
- Base SHA: `2e3ffa1` (`origin/main`)
- Head SHA: `761d265`
- Reviewer model: `claude-code-agent (Claude)` (harness runtime reported as `deepseek-v4.1-flash`)
- Reasoning: default (not exposed)
- Context budget: 300k tokens
- Review round: `R2`
- Review pass: `diff`

## Findings

### [P2] 直链/共享链接与桌面快捷方式命中内置 code 时绕过本机已有副本，存档与按键方案身份分裂 — `apps/web/src/direct-play.js:162`

Trigger -> call path -> incorrect result -> affected scenario.

- Trigger: 设备上已经存在 `1GYM-20M5-TTD3` 的本机 Flash 记录（在已发布的 1.6.0 上从 Flash 商城安装；或通过 `local-backup.js:96-103` 的备份导入恢复，导入会原样保留 `source`/`sourceUrl`/`dedupeKey`）。用户打开指向该 code 的共享链接 `src=flash&code=1GYM-20M5-TTD3`，或点击从该本机卡片创建的桌面快捷方式（`Library.jsx:230` -> `shortcutRoute` -> `shareRoute`，`share-links.js:34,80-96`）。
- Call path: `directSource` 返回 `'flash'` -> `ensureFlashStore` 先执行 `code = ...toUpperCase()`（`direct-play.js:158`），`bundledFlashForStoreCode(code)` 命中（`:162`）并在 `:165` 直接返回内置对象，**早于** `:167-171` 计算 `downloadUrl`/`dedupeKey` 并调用 `findLocalFlash`。`git show 42fb7d4:apps/web/src/direct-play.js` 显示上一版正是先查本机记录。
- Incorrect result: 链接播放 `{file:'gold-miner.swf', local:false}`，因此 `schemeGame` 得到 `gold-miner.swf`（`keyboard/schemes.js:32`）、`flashSaveScope` 得到 `gold-miner.swf`（`runtime/flash-saves.js:70-73`）。而 `Library.jsx:243-245` 用 `bundledFlashWithoutCopies` 在本机记录存在时隐藏内置卡，库中显示的是 `local:<record id>` / `local-flash-<record id>.swf` 身份。同一游戏因此有两套存档区和两个方案 id：通过链接/快捷方式产生的进度和方案在库内卡片中不可见，反之亦然。相对 `42fb7d4` 这是新内置分支引入的回归。
- Affected scenario: 升级时已持有黄金矿工商城副本的用户、恢复了含该副本备份的用户、上述副本的既有桌面快捷方式和分享链接。
- Fix: 先解析本机记录再做内置分支。把 `suffix`/`downloadUrl`/`dedupeKey`/`findLocalFlash(dedupeKey)` 移到内置判断之前，命中则 `return installedFlash(...)`；仅在确实没有本机记录时返回内置文件。可再用 `matchesBundledFlash` 扫描 `listLocalFlash()` 以复用文件导入副本。为「已有本机记录 + `src=flash` 链接」补一条回归测试（可抽出纯 resolver）。

### [P3] `bundledFlashForStoreCode` 区分大小写，而商城目录路径直接传入原始 `game.code` — `apps/web/src/flash-games.js:12`

- Trigger: 上游目录返回的 code 不是全大写。服务端 `apps/server/src/flash/flashCatalog.ts:38-39` 的正则带 `/i` 且捕获保留 href 原始大小写。
- Call path: `Stores.jsx:157`（`isAdded`）、`:161`（`download` 守卫）、`:221`（disabled/label）都调用 `bundledFlashForStoreCode(game.code)`，helper 用 `game.storeCode === code` 精确比较；另外两处入口 `ensureFlashStore`（`direct-play.js:158`）与 `DirectLinkSheet`（`Stores.jsx:99` 经 `flashStoreCode` 返回大写）不区分大小写。
- Incorrect result: 非大写目录 code 不会显示「已内置」、按钮仍可点；在无本机副本的设备上点击会走 `download()` 并创建本机副本，重新引入本 PR 要消除的身份分裂（已有副本时 `:172` 的 dedupeKey 检查仍会拦住）。
- Affected scenario: 上游目录 code 非大写；R1 运行时证据显示当前为 `1GYM-20M5-TTD3` 大写，因此风险低。
- Fix: 在 helper 内归一化 `String(code || '').toUpperCase()`，并在 `games.test.js` 增加小写用例。

### [P3] `matchesBundledFlash` 的 `local.sha256` 分支不可达；从非商城地址添加同字节 SWF 仍出现两张卡并分裂身份 — `apps/web/src/flash-games.js:21`

- Trigger: 用户通过「直链添加」填入一个不是 `/__flash/download/<code>` 的 `.swf` 地址（镜像或直链文件）下载同一份黄金矿工；或恢复/分享该方式产生的记录。
- Call path: `addFromUrl` 只保存 `dedupeKey: 'url:<normalizedUrl>'` 和 `source:'remote'`，不写 `sha256`（`localFlash.js:327-339`）；`add()` 也不持久化 `sha256`（`localFlash.js:258-286`）。因此 `matchesBundledFlash` 的 `local.sha256 === game.sha256` 永远为 false，只有 `dedupeKey === 'sha256:'+hash` 的文件导入才命中。
- Incorrect result: 探测确认 `bundledFlashWithoutCopies([{sourceUrl:'https://other.test/gold-miner.swf', dedupeKey:'url:…'}])` 仍包含 `gold-miner.swf`，即库中出现内置卡与本机副本两张卡；副本仍使用 `local:<id>` 身份，方案/存档身份分裂。R1 已记录为残余（“a direct link to a different host still needs a persisted hash”）。
- Affected scenario: 从非商城地址导入同字节 SWF；不影响本次验收的商城副本路径。
- Fix: 在远端记录上持久化 SHA-256（例如 `addFromUrl` 对已获取的 blob 计算 `sha256` 并写入记录，使现有分支生效），或在直链添加路径把下载字节的摘要与内置哈希比较并导向内置身份。注意仅隐藏重复卡还不能统一存档/方案身份。

## Verification

- Commands:
  - `git diff --check origin/main...HEAD` -> exit 0；`git status --short` -> 无本 reviewer 产生的改动（期间出现另一 review pass 写入的未跟踪 `docs/reviews/2026-12-14-flash-gold-miner-list-skeleton-r2-validation.md`）。
  - `pnpm test:web` -> 442 tests, 442 pass, 0 fail (~6.3 s)。
  - `node --test apps/web/src/games.test.js apps/web/src/list-view.test.js` -> 5 pass（含 dedupeKey 哈希导入、小写 URL、`bundledFlashWithoutCopies` 用例）。
  - `esbuild` 语法检查 `Stores.jsx`/`SchemeFields.jsx`/`Library.jsx` -> exit 0。
  - `shasum -a 256 games/flash/gold-miner.swf` -> `0c3d4102…22eeb`，大小 298548，header `FWS` version 5，与 `FLASH_GAMES`/NOTICE/README 一致。
  - 身份探测：`flashStoreCode('') === ''`、`flashStoreCode(undefined) === ''`、路径/带 query URL 返回大写 code、小写 URL 命中；`matchesBundledFlash(gold,{sourceUrl:'',dedupeKey:'sha256:<hash>'}) === true`；`bundledFlashForStoreCode('1gym-20m5-ttd3') === undefined`；远端 URL 副本不命中。
- Device/runtime: macOS 本 worktree，Node test runner；本轮未启动浏览器或 Android。
- Result:
  - R1 的 P3 已核销：NOTICE 复查日期为 `2027-06-30`（`games/flash/gold-miner/NOTICE.md:24`）；changeset 为 `minor`；`games.js` 注释已指向 `flash-games.js`；`matchesBundledFlash` 改用 `dedupeKey`，`SchemeFields.jsx:50` 已映射 `sourceUrl`/`dedupeKey`。
  - R1 diff P2（哈希导入去重）已修复并可复现为 true；小写 store code 的 URL 去重已修复。
  - `DirectLinkSheet` 的 `onBuiltIn` 接线正确（`Stores.jsx:79,99-104,223-226`）：命中内置 code 时清空表单、关闭 sheet、显示成功提示，不创建下载任务。`DirectLinkSheet` 仅在 `FlashStore` 内渲染，不存在缺少 prop 的调用点。
  - 循环依赖：`flash-games.js -> share-links.js`，`share-links.js` 无顶层 import，无回边；`flash-games.js` 在 Node 下可加载（测试通过），保持 Vite-free（`import.meta.env` 只在 `shareOrigin` 默认参数内，Node 安全）。
  - `ensureFlashStore` 返回对象字段正确：`kind:'flash'`、`file: bundled.file`、`local:false`、`sourceUrl:''`、`dedupeKey:''`，`buildPlayRoute` 仍保留 `src`/`storeCode`，重进路由可再次解析。问题在于该分支排在已有副本检查之前（见 P2）。
  - 商城目录「已内置」/disabled、`download()` 守卫、`bundledFlashWithoutCopies`（库）与 `SchemeFields` 过滤逻辑均与 R1 修复目标一致；`isAdded` 的内置分支与 label 三元式重复但无害。
  - 打包脚本一致：`stage-flash-assets.mjs` 复制 SWF/NOTICE，`pack-site.sh:49-52` 与 `verify-web-assets.mjs:43-44` 校验同名文件，`prepare-web` 走 `build`+`pack` 后复制并 verify。

## Residual Risk

- 未验证的平台或场景:
  - 本轮未运行浏览器冒烟；R1 的浏览器/Android 验证针对 `42fb7d4`，未覆盖 `761d265` 新增的直链/快捷方式/商城按钮分支。
  - Android APK 安装/启动、WebView 存档与 MIME 未验证；本 worktree 仍缺 `maopao-revival/vendor` 与 `games/jar`，无法完成 `prepare-web`。
  - `ensureFlashStore` 的内置分支与「已有本机副本」排序无单元测试或端到端测试。
- 外部依赖:
  - 商城目录 code 的大小写依赖上游返回；当前证据为全大写。
  - 从 `flash.homes` 镜像内置 SWF 的再分发许可仍未解决，仅由 owner 风险接受时间盒（2027-06-30）覆盖。
  - 非商城地址的同字节 SWF 去重需要持久化哈希，R1 已列为残余。
- 仍需人工确认:
  - 对已持有黄金矿工商城副本的用户，产品预期是「继续使用本机副本（与库一致）」还是「统一迁移到内置身份」；这决定 P2 的修复方向。
  - 备份导入（`local-backup.js`）仍会原样恢复商城副本记录，可与内置卡并存；修复 P2 后链接/快捷方式应复用该记录。

### P2 Risk Acceptance (required only when P2 remains after R3)

Not applicable — this is `R2`; the P2 above is being sent to a fixer.

## Decision

- `fix_required`
