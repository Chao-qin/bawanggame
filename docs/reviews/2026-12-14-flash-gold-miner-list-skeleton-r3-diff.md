# Review Report

## Context

- PR: #146 (`feat: 内置黄金矿工并修正列表骨架高度`), branch `feat/flash-gold-miner-list-skeleton`
- Base SHA: `2e3ffa1` (`origin/main` at task start; `git merge-base origin/main HEAD` is still `2e3ffa1`. The local `origin/main` ref later advanced to `81e067a` via PRs #149/#145, but none of those files overlap this PR.)
- Head SHA: `0ad4323` (`3a4230d` code fix + R3 validation report; `git diff 3a4230d 0ad4323` is exactly the 81-line report)
- Reviewer model: `claude-code-agent (Claude)` (harness runtime reported as `deepseek-v4.1-flash`)
- Reasoning: not exposed
- Context budget: 300k tokens
- Review round: `R3`
- Review pass: `diff`

## Findings

### [P2] `src=bundled` / 无 `src` 的内置 Flash 链接与桌面快捷方式仍绕过本机已有副本，存档与按键方案身份再次分裂 — `apps/web/src/direct-play.js:268`

- Trigger: 设备上已有 `1GYM-20M5-TTD3` 的本机记录（1.6.0 上从 Flash 商城安装；或从备份恢复；或通过「添加」导入同字节 SWF），因此游戏库用 `bundledFlashWithoutCopies` 隐藏内置卡、只显示本机卡。用户随后打开内置卡的分享链接/桌面快捷方式（`src=bundled`），或旧的无 `src` 地址 `#/play/flash/gold-miner.swf?...`（本 PR 之前创建、仍保留的链接）。
- Call path: 内置卡 `shareSource` 对非本机 Flash 固定返回 `{src:'bundled'}`（`share-links.js:31-35`）→ `shareRoute`/`shortcutRoute` 生成 `src=bundled` 路由（`:80-96`）→ `App.jsx` 的 `resolveDirectPlay` 调 `ensureDirectGame`（`App.jsx:690-713`）→ `directSource` 返回 `'bundled'`（`share-links.js:41-53`）→ `ensureDirectGame` 的 `case 'bundled': return game` 原样返回，**不查 `flash-local`**（`direct-play.js:268-272`）。
- Incorrect result: 链接播放 `/flash/gold-miner.swf`、`local:false`（`FlashPlayer.jsx:245-254`），存档作用域为 `gold-miner.swf`（`flash-saves.js:70-73`），方案 id 为 `gold-miner.swf`（`keyboard/schemes.js:32`）。而游戏库该游戏的本机卡是 `local-flash-<record id>.swf` / `local:<record id>`（`lobby-data.js:251-264`、`Library.jsx:243-245`、`flash-games.js:29`）。同一游戏经链接/快捷方式与库内卡片进入时，进度与方案仍在两个身份下，与 R2 P2 的症状完全相同。
- Affected scenario: 无本机副本的设备把内置卡分享给已有本机副本的接收方（升级前从商城安装过黄金矿工的用户、恢复含该副本备份的用户）；或同一设备先创建内置卡快捷方式、其后通过导入/恢复获得本机副本，再点击旧快捷方式。全新设备（无本机副本）不受影响。
- Evidence: 纯模块探测确认 `directSource({kind:'flash',file:'gold-miner.swf',local:false,src:'bundled'}) === 'bundled'`；`shortcutRoute` 对内置黄金矿工生成 `/play/flash/gold-miner.swf?...&src=bundled`；`matchesBundledFlash` 对无 `sha256` 的绝对/相对商店副本和带 `sha256` 的远端同字节副本都为 `true`，即库确实隐藏内置卡。`git show 3a4230d^` 与当前 `case 'bundled'` 均未接入本地记录解析。
- Fix: 把 `ensureDirectGame` 的 `case 'bundled'` 改为 Flash 专用解析：用 `FLASH_GAMES.find(g => g.file === game.file)` 找到对应内置项，读取 `listLocalFlash()`，若任一记录满足 `matchesBundledFlash` 则返回 `installedFlash(game, record)`，否则原样返回内置文件。该路径不下载，仍满足 spec 第 35 行“旧的无 `src` 链接继续直接播放内置 Flash”的兼容要求。补一条“`src=bundled` + 已有本机副本”的回归测试（可抽出纯 resolver）。若本地存储不可用，按 Finding 3 回退到内置文件。
- Severity note: `docs/superpowers/specs/2026-12-14-direct-game-links-design.md:30` 要求直达流程“先查本机”，第 35 行的兼容条款只要求“不下载、直接播放”。R2 已把同一症状定为 P2 并选择“本机副本优先（与库一致）”；该原则应同样覆盖 `src=bundled`/无 `src` 的内置入口。若产品负责人明确“内置来源始终播内置资产，即使已有本机副本”，需单独记录该决定（则可降为 P3）。

### [P3] `matchesBundledFlash` 信任未校验的身份字段：任意主机的同路径 `sourceUrl` 或备份提供的 `dedupeKey` 可伪装成内置游戏 — `apps/web/src/flash-games.js:20`

- Trigger: 本机存在一条 `sourceUrl` 路径为 `/__flash/download/1GYM-20M5-TTD3`、但字节不同的记录（通过 `src=swf&url=https://evil.example/__flash/download/1GYM-20M5-TTD3` 链接安装，或在「直链添加」填这种地址）；或导入一份 `dedupeKey: 'sha256:<黄金矿工哈希>'` 但字节不同的备份。
- Call path: `addFromUrl` 原样保存地址与 dedupeKey（`localFlash.js:333-345`），`add` 按真实字节计算并持久化 `sha256`（同文件 `:267,280`）；备份导入保留备份里的 `dedupeKey`（`local-backup.js:95-102`）。`matchesBundledFlash` 的 `flashStoreCode(local.sourceUrl)` 分支不校验主机（`share-links.js:11-19`），`dedupeKey` 分支也不与已计算的 `local.sha256` 交叉校验（`flash-games.js:20-26`），且这两个分支先于哈希分支短路。
- Incorrect result: `bundledFlashWithoutCopies` 隐藏官方内置卡（`flash-games.js:29`、`Library.jsx:244`），游戏库把该非内置文件显示为“本机已安装”的黄金矿工；后续 `src=flash&code=1GYM-20M5-TTD3` 链接经 `ensureFlashStore`（`direct-play.js:165-169`）播放这份本机文件而非内置资产。
- Affected scenario: 用户主动打开构造的 `src=swf` 链接、手动直链添加同路径地址、或导入他人备份。该 SWF 在添加时本来就会被执行，因此新增危害主要是身份/展示被伪造与内置卡被遮蔽，不是新的代码执行边界。
- Evidence: 探测确认 `flashStoreCode('https://evil.example/__flash/download/1GYM-20M5-TTD3') === '1GYM-20M5-TTD3'`；`matchesBundledFlash(gold, {sourceUrl:'https://evil.example/__flash/download/1GYM-20M5-TTD3', sha256:'deadbeef'}) === true`；`matchesBundledFlash(gold, {sourceUrl:'', dedupeKey:'sha256:<gold hash>', sha256:'deadbeef'}) === true`；两者都会隐藏内置卡。
- Fix: 记录已有 `local.sha256` 时要求 `local.sha256 === game.sha256`，只在遗留记录（无持久化哈希）上回退到 `sourceUrl`/`dedupeKey` 身份；或把 `sourceUrl` 分支限制为相对路径/项目已知的商店来源（`PUBLIC_SITE_URL`、`app.xiaochao.invalid`、当前站点 origin）。补“伪造主机路径”和“伪造 dedupeKey + 不同 sha256”两条用例。

### [P3] 内置 code 的直达链接现在先访问 IndexedDB 才回退内置文件；存储不可用时内置游戏反而无法打开 — `apps/web/src/direct-play.js:165`

- Trigger: IndexedDB 不可用或被阻止（WebView/浏览器禁用存储、`indexedDB` 未定义、打开数据库失败/被占用），用户打开 `src=flash&code=1GYM-20M5-TTD3` 的分享链接或桌面快捷方式。
- Call path: `ensureFlashStore` 在 `bundled` 分支之前 `await listLocalFlash()`（`direct-play.js:160-173`）；`database()` 以 `storage_unavailable`/`storage_blocked` 拒绝（`localFlash.js:63-65,93-94`）；异常冒泡到直达页（`App.jsx:709-711`），`messageOf` 显示“本机存储不可用，无法安装游戏。”（`direct-play.js:32`）。
- Incorrect result: 本来随站点提供、完全不需要存储的内置游戏无法通过链接打开；`3a4230d^` 的内置分支在任何 IndexedDB 访问之前返回，因此这是该修复引入的行为回归。游戏库里的内置卡仍可播放，只影响链接/快捷方式入口。
- Evidence: Node 探测在无 `indexedDB` 环境下 `list()` 以 `code: 'storage_unavailable'` 拒绝；`git show 3a4230d^:apps/web/src/direct-play.js` 显示原实现先返回内置文件。
- Fix: 用 `try/catch` 包住本地记录查询（或先判定 `bundled`，把存储错误当作“无本机副本”）并回退到内置文件；补一条 `listLocalFlash` 拒绝时仍返回内置资产的单元测试。这同时保护 Finding 1 新增的解析路径。

## Verification

- Commands:
  - `git diff --check origin/main...HEAD` → exit 0；`git diff --stat origin/main...HEAD` → 26 files, 812 insertions(+), 22 deletions(-)，全部为本任务文件与 review 报告，无 `public/`、`site-deploy/`、APK、staging 或日志。
  - `git status --short` → 本 pass 开始时为空；结束时出现另一并行 review pass 生成、未被本 reviewer 读取或改动的 `docs/reviews/2026-12-14-flash-gold-miner-list-skeleton-r3-feature-audit.md`（untracked，不在 `HEAD`）。本 reviewer 未编辑/提交/推送，未写任何仓库内文件。
  - `git show --stat 0ad4323` → 仅新增 R3 validation 报告（1 file, 81 lines）。
  - `pnpm test:web` → 442 tests, 442 pass, 0 fail（约 4.0 s）。
  - `node --test apps/web/src/games.test.js apps/web/src/list-view.test.js apps/web/src/share-links.test.js` → 12 tests, 12 pass, 0 fail。
  - `shasum -a 256 games/flash/gold-miner.swf` → `0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb`；`298548` bytes；header `FWS` v5，与 `FLASH_GAMES`/`NOTICE.md`/`README.md` 一致。
  - Node 身份探测（`flash-games.js`/`share-links.js`/`localFlash.js`）：大写/小写/空 code；无 `sha256` 的绝对与相对商店副本、`sha256` 远期同字节副本都匹配并只隐藏内置卡；伪造主机同路径与伪造 `dedupeKey` 的误匹配；`src=bundled` 路由与本地卡的身份差异；无 IndexedDB 时 `list()` 拒绝码。
- Device/runtime: macOS Darwin 25.5.0；Node v22.22.0；pnpm 10.20.0。本 pass 为纯 Node/静态 diff review，未启动浏览器或 Android。
- Result:
  - R2 P2（`ensureFlashStore` 先查本机再做内置回退）已按 R2 要求实现：`bundled` code 下按 dedupeKey 或 `matchesBundledFlash` 选择本机记录，再回退内置文件；遗留无 `sha256` 记录经 `sourceUrl`/`dedupeKey` 仍可匹配。
  - R2 P3（code 大小写）已修复：`bundledFlashForStoreCode` 归一化并有大写/小写/空值用例。
  - R2 P3（`sha256` 持久化）已修复：`add` 对所有记录写入摘要，`addFromFile` 复用已算摘要，`useLocalFlash`/`SchemeFields` 已映射；远端同字节记录可隐藏内置卡；备份导入经 `add` 重算摘要，因此导出不包含 `sha256` 也不丢身份。
  - IndexedDB 兼容：`DB_VERSION` 未变、`validRecord` 不要求 `sha256`，遗留记录仍被 `list()` 接受（R3 validation 注入旧格式记录并通过完整刷新验证）。
  - Node 测试兼容：新增模块不依赖 Vite，`flash-games.js -> share-links.js` 无顶层 `window`/Vite 访问，测试通过。
  - `origin/main` 已前进到 `81e067a`（#149、#145），与本 PR 变更文件无交集；合并前仍需按流程 rebase，但不构成本 diff 的冲突风险。
  - 仍存在上述 1 个 P2 和 2 个 P3。

## Residual Risk

- 未验证的平台或场景:
  - Android APK 安装/启动、WebView 播放与存档、APK assets staging 未验证；本 worktree 缺 `maopao-revival/vendor`、`games/jar`、`apps/mobile/web`，无模拟器/真机。
  - R3 浏览器验证仅覆盖 390x844 与 `127.0.0.1:8399`；桌面宽度、生产域名链接、`site-deploy` 完整打包未在本轮重跑。
  - `ensureFlashStore` 的本地优先排序与 `src=bundled` 解析无单元测试，仅有代码追踪与 R3 浏览器证据（后者未覆盖 `src=bundled`）。
- 外部依赖: 内置 SWF 再分发许可仍未解决，仅由 `games/flash/gold-miner/NOTICE.md` 的 owner 风险接受时间盒（2027-06-30）覆盖；Flash 商城目录当前返回大写 code。
- 仍需人工确认:
  - `src=bundled`/无 `src` 内置链接在已有本机副本时的产品语义（Finding 1）；若确认“始终播内置资产”，需记录该决定。
  - Finding 2 的身份字段加固是否随本 PR 处理，还是转为后续任务。
  - 同一字节以“商店副本 + 文件导入/其它地址”并存时，游戏库仍显示两张本机卡；这是本 PR 之前的跨来源去重缺口，本次未改变。
  - `localFlash.add` 现在对每个记录读取完整 `arrayBuffer` 计算 SHA-256；安全上下文下走原生 WebCrypto，无 `crypto.subtle` 时走主线程 JS 回退，大 SWF 上可能阻塞；本轮未做性能测量。
  - 非内置商店 game code 在 `Stores.download`/`isAdded` 仍用原始大小写（上游目前为大写）；属既有行为，未在本 PR 修改。

### P2 Risk Acceptance (required only when P2 remains after R3)

- Authorized owner: Not provided — no authorized risk-acceptance artifact was supplied to this reviewer.
- Traceable artifact/issue ID: Not provided.
- Follow-up owner: Not provided.
- Expiry or target date: Not provided.
- Risk acceptance record/link: Not provided.

## Decision

- `blocked`
