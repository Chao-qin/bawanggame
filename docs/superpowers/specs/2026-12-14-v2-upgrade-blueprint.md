# 小潮霸王 V2 升级蓝图

> 状态：方向评审稿（R1，已补齐 R0 评审遗漏，未实施）
> 基线：`v1.7.1`（`c6b9cd7`）
> 设计稿：[Design Book](assets/2026-12-14-v2-design-book.html) · [整版 PNG](assets/2026-12-14-v2-design-book.png) · [方向速览](assets/2026-12-14-v2-ui-directions.html) · [毛玻璃默认皮肤预览](assets/2026-12-14-v2-design-book.html#glass)
> 范围：存档系统 / UI 体系 / 运行时系统（画面/键盘/内核） / 平台支持 / 玩家账号 / 新功能
> 新功能：[V2 新功能蓝图](2026-12-14-v2-feature-blueprint.md) · 设计系统：[V2 设计系统规格](2026-12-14-v2-design-system.md) · 运行时系统：[模拟器运行时系统升级](2026-12-14-v2-runtime-systems.md) · 联机：[V2 联机系统设计](2026-12-14-v2-netplay-design.md) · 兼容性：[现有功能兼容性总表](2026-12-14-v2-compatibility.md) · [Design Book](assets/2026-12-14-v2-design-book.html)
> 结论：推荐 **方案 C · 混血路线**——存档做“简单版”（复用现有三套 DB），平台按方案 B 的 Adapter 架构一次做对，UI 先按方案 A 上线，再切方案 B+ 的现代新壳。**R1 新增：默认皮肤改为毛玻璃（Glass），但保留纯色/高对比降级；所有 V2 验收按 R1 的宿主、存档、许可与安全闸门执行。**
> R1 修订摘要：见 [附录 A](#附录-a-r1-评审结论与处理状态)。

---

## 0. 先看结论

四句话：

1. **存档是当前最大的数据风险。** 三个运行时各有一套存档，导出只覆盖 J2ME 的隐藏入口；Flash 存档跨源会静默失败；MRP 没有导出，恢复还是覆盖式。换机、清站点数据、换域名/端口都会丢进度，而现有“备份”只备份游戏本体，不备份进度。
2. **UI 不是“不好看”，而是“不成体系”。** 颜色与动效 token 很克制，但字号、圆角、控件高度、阴影、z-index 仍是散落的字面量；弹层、状态提示、卡片各有多套实现；`App.jsx` 948 行同时承担路由、壳、播放器和直链状态机。平台页签已经 5 个，再加 GBA/NES/DOS 会横向溢出。
3. **弹层和挂件是重灾区。** 至少 6 套弹层（Sheet、RuntimeSheet、Popup、ActionSheet、Modal、Dialog）、多套状态提示，加上下载球、运行时工具栏、通知徽标、Hint，各自定义位置、阴影和层级。V2 把它们收进一套 Modal / Sheet / Toast / 浮件组件，并单独登记 24 个单元。
4. **平台扩展的成本不在“接模拟器”，而在“接大厅”。** 现在加一个平台要同时改路由、页签、目录、封面、播放器、输入、存档、验证脚本、打包和 Android 资源。V2 应该把它收敛成“平台清单 + 适配器 + 一份验证套件”。

两个整体方案（方案 B 另有 **B+ 现代媒体库** 视觉方向）：

| | 方案 A · 稳态演进 | 方案 B · 平台化重建 |
|---|---|---|
| 定位 | 本地优先，逐项上线，低风险 | 底座重建，一次到位，高上限 |
| 存档 | 存档中心：聚合现有三套存档 + 统一导出/导入 + 逐槽预备份/自动备份 | 同一套存档 + 账号云备份，不新建复杂存储引擎 |
| UI | 保留 5 个平台页签，系统化 token 与组件 | 游戏优先的新 IA；B+ 进一步升级为现代媒体库 + 玩家中心 |
| 平台 | HTML5 + 一个 libretro 核心做验证 | Runtime Adapter SDK + GBA/NES/SNES/MD + DOS |
| 新功能 | 只做体验增强 | 每日一局、成就、收藏、联机大厅、年报、分享卡等 10 项 |
| 工期 | 约 11–15 周（1–2 人并行） | 约 22–30 周（3–4 人并行） |
| 风险 | 低，可独立回滚 | 中高，需要集中回归与真机验证 |
| 适合 | 先解决丢档与 UI 债务 | V2 作为一次品牌级改版 |

**功能不是换皮**：V2 新增十项功能——每日一局、成就与奖杯、收藏与想玩、联机大厅、游戏年报、分享卡片、存档时光机、输入方案市场、每周挑战、游戏百科。每项都有行为、数据、接口、验收与阶段，详见 [V2 新功能蓝图](2026-12-14-v2-feature-blueprint.md)。

**我的建议**：不要二选一。按下面顺序做（即方案 C）：

1. **先修数据**：存档中心复用现有三套存档，做聚合列表、统一导出/导入、逐槽预备份、导入事务、自动备份和容量提示。约 4–6 周。
2. **同时系统化 UI**：不换导航，先把 token、组件、状态、封面语言统一，加入默认毛玻璃，首页加“继续游戏”和存档入口。约 4–6 周。
3. **升级运行时系统**：画面 DisplayHost、键盘/输入 InputHost、内核 KernelRegistry，先让 J2ME/Flash/冒泡行为不变。约 8–12 周。
4. **抽 Runtime Adapter**：现有 J2ME/Flash/冒泡迁到同一契约，行为不变，用验证脚本证明零回归。约 6–8 周。
5. **用新平台验证 SDK**：先 HTML5，再 NES/GBA 各一个核心；许可与 GeckoView 先过。约 6–10 周。
6. **最后换新壳**：方案 B+ 的底部导航、游戏详情页、玩家中心与登录放在 `?shell=v2` 后面灰度，稳定后默认；账号云备份放 V2.1。约 8–12 周。

这样玩家能先拿到“不丢档 + 毛玻璃 + 更整齐 + 运行时更顺手 + 新平台”，团队不会把风险堆在一次发布里，也不会先做一套很快要推倒的 UI。

### 需要拍板的 12 件事

| # | 决策 | 选项 | 建议 |
|---|---|---|---|
| D1 | UI 走 A 还是直接 B+ | A→B+ / 直接 B+ | A→B+，新壳放 feature flag |
| D2 | 存档范围 | 只做本机导出 / 加账号云备份 | 先做本机导出；账号云备份随玩家系统一起做 |
| D3 | 第一个新平台 | HTML5 / NES / GBA | HTML5 验证契约，随后 NES 或 GBA |
| D4 | GPL 核心的合规方式 | 直接打包 / 独立分发 / 只用宽松许可核心 | 先做**现有** GPL 组件盘点，再决定是否引入 |
| D5 | 存档引擎 | 保留三套 DB / 新建统一 Vault DB | **保留三套 DB**，只加聚合与导出层；不新建存储引擎 |
| D6 | 存档包格式 | ZIP 容器 / 目录式 JSON | **单个 ZIP**，包内一槽多文件；纯 JSON 作为调试回退 |
| D7 | 玩家账号 | 不做 / 游客 + 可选登录 / 强制登录 | **游客优先，可选登录**；登录只用于云备份与跨设备 |
| D8 | 导入策略 | 包覆盖 / 逐槽较新覆盖 / 手动选择 | **逐槽比较 + 导入前快照 + 默认跳过比包新的本地槽** |
| D9 | 云备份内容 | 仅存档与设置 / 连游戏本体 | **仅存档、设置与玩家数据**；游戏本体永不进云备份 |
| D10 | 宿主基线 | Chrome 87 WebView / GeckoView / 双基线 | **双宿主基线**：桌面 Chrome + Android GeckoView；iOS 只做能力探测 |
| D11 | 账号后端 | 文件存储 / SQLite / Postgres + 对象存储 | 先写 ADR；建议 Postgres + 对象存储，OTP 外包，限流必备 |
| D12 | 路由兼容 | 只保留旧路由 / 永久重定向 | **永久重定向 + 别名表**；旧分享链接、快捷方式、App Links 不得失效 |

> R1 说明：D1–D7 是 R0 原有决策；D8–D12 是评审中新增的阻塞项。D13–D16（默认缩放、默认键盘、内核更新策略、首批核心）见 [运行时系统升级 §11](2026-12-14-v2-runtime-systems.md#11-待拍板)。D1–D16 未冻结前，P1 之后不得开工。

---

## 1. 现状基线

### 1.1 产品与运行时

| 维度 | 现状 |
|---|---|
| Web | React 18 + Vite 5 + antd-mobile 5.43 + UnoCSS；5 个大厅页签（Java/冒泡/Flash/两个商城） |
| 运行时 | J2ME（pluotsorbet 系）、Flash（Ruffle 0.8）、冒泡 MRP（vmrp）；`local-revival` 是第四个 `kind`，服务端 HTML 游戏 |
| 宿主 | 浏览器 / PWA；Android 打包宿主使用 **GeckoView 146**（`XiaochaoGeckoBrowser`），iOS 使用 React Native WebView（`apps/mobile`）；固定回环端口保持 origin |
| 服务端 | NestJS：静态资源、JAR/52java 代理、Flash 代理、公告、遥测；**没有账号、没有存档接口、没有业务数据库** |
| 许可 | 仓库根 `LICENSE` 为 Apache-2.0，但 `runtime/mrp/vmrp` 为 GPLv3、`runtime/j2me/kernel` 为 GPLv2；**不是“干净 Apache-2.0”基线**，新核心与现有分发都必须先过许可盘点 |

最近一次构建产物（`apps/web/dist`，2026-12-12）：

| 文件 | 原始 | gzip |
|---|---:|---:|
| `index-*.js` | 1.04 MB | 349 KB |
| `index-*.css` | 126 KB | 24 KB |
| legacy + polyfills | 1.14 MB | — |

运行时资源是分离的：`runtime/j2me` 约 11 MB，`public/ruffle` 约 31 MB，`runtime/mrp` 约 2.1 MB。**首屏 JS 不是最大问题，交互卡顿和运行时启动更值得投入。**

### 1.2 存档现状

| 运行时 | 存档底座 | 自动保存 | 槽位 | 导出/导入 | 主要问题 |
|---|---|---|---|---|---|
| J2ME | IndexedDB `asyncStorage` v4（虚拟文件系统 + RecordStore）+ `xiaochao.saves` | 退出前 flush；**读档前**自动备份（保留 3 份），不是退出时备份 | 有 | 仅模拟器旧面板支持，统一「存档」页不支持 | 文件归属靠 hook 启发式；卸载不清理存储卡文件 |
| Flash | Ruffle SharedObject 写 localStorage + `xiaochao.flash-saves` | 依赖游戏/Ruffle 自己写；**没有自动备份** | 有 | 不支持 | 槽位键带 host 前缀，跨源恢复会静默写空；单槽 4 MiB 上限；本机 SWF 身份随重装变化 |
| MRP | vmrp 虚拟文件系统快照 + `xiaochao.mrp-saves` | 写文件后 1.5 s 防抖 + 隐藏/离开页面；**自动槽只保留 1 份** | 有 | 不支持 | 恢复只覆盖、不删除新文件；32 MiB 上限；无卸载清理 |
| 全部 | `localStorage` 设置、输入方案、游玩记录 | — | — | 不在任何备份内 | 换机后设置与进度一起丢；**本地没有游玩时长账本** |

现有备份链路的真实边界：

- `local-backup.js` 的 `xiaochao.local-games` **只导出某个页签的游戏本体**（J2ME 或 Flash），不含存档、设置、游玩记录；MRP 与 `local-revival` 完全不在备份内。
- 三个运行时槽位分别在 `xiaochao.saves`、`xiaochao.flash-saves`、`xiaochao.mrp-saves`，没有统一列表、校验、缩略图或容量视图。
- 版本校验很薄：J2ME 槽位只认 `format` 不认 `version`；Flash 同样；三个槽位 DB 都没有数据迁移。
- 配额处理不完整：下载有 `QuotaExceededError` 提示，槽位写入和多数 `localStorage` 写入失败会被吞掉；没有 `navigator.storage.estimate()` 预检。
- 没有冲突合并：导入只判重；Flash 恢复整片覆盖；J2ME 覆盖 RMS 并选择性删卡文件；MRP 叠加。V2 不引入逐槽冲突合并，导入按“较新的包覆盖较旧的包”处理。
- `cloud.js` 名字有误导：它只是本机 `localStorage` 的游玩历史，从不上传。

### 1.3 UI 现状

| 项 | 现状 |
|---|---|
| 壳 | `App.jsx` 948 行；路由、页签保活、直链状态机、`Player` 运行时壳、退出确认、弹层都在里面 |
| 样式 | `mobile-ui.css` 1,969 行 / 22 个 `@media`；Web 全部 CSS 3,381 行 / 21 个文件（R1 重新盘点） |
| 组件 | `components/` 36 个文件；已有 `PageBar`、`Hint`、`Fold`、`ChoiceSelect`、`ActionBar`、`SubPage`、`Sheet`、`ListView` 等好基础 |
| Token | 颜色、动效完整；字号、圆角、控件高度、阴影、z-index 仍有大量字面量（圆角 7–22，字号 10–28，控件 30–60） |
| 主题 | 夜潮 / 晴滩 / 复古掌机只换颜色，不换形状、密度、阴影或材质 |
| 弹层 | 至少 6 套：`Sheet`、`RuntimeSheet`、直连 `Popup`、`ActionSheet`、`Modal`、`Dialog`；焦点、返回、滚动策略各自实现 |
| 状态 | `StatusBanner`、`.listBanner`、`.status`、`.schemeError`、`ListState`、`RuntimeFailure` 等多套空/错/加载表达 |
| 内容 | 封面 64×64 小图标为主；MRP 已有 658 张封面；商城截图懒加载；没有“继续游戏”首屏入口 |
| 性能 | 路由级懒加载已有（键盘/管理页）；列表未虚拟化；封面/截图解码已做部分优化；`App.jsx` 体积使全局重渲染成本偏高 |

已经建立的正确方向（必须保留）：单一响应式 owner（`responsive.js`）、动效 token 与统一 reduced-motion、hover/press 媒体分离、44px 触控、返回键分层、横屏旋转、安全区、主题对比度自动测试、8 视口浏览器矩阵。**V2 不推翻这些契约。**

### 1.4 平台接入现状

当前加一个平台要动的点（以现有代码为准）：

1. `App.jsx` 的 `TABS`、`FRAME_RUNTIME_KINDS`、`routeForLibrary`、`Player`/`RuntimeFrame` 分支。
2. `names.js` 的运行时名称、`PlatformIcons.jsx` 图标。
3. `games.js` 的目录来源与归一化；`Library.jsx` 的列表、筛选、备份、卸载。
4. `localFlash.js` / `LocalJars` 一类的本机安装库。
5. 新的播放器组件、输入映射、键盘/手柄方案、横屏/缩放。
6. 存档适配：每个运行时自己一套 DB 与 pending 恢复。
7. 封面、截图、平台徽标；商城/直链入口。
8. `verify-*.mjs`、`pack-site.sh`、`apps/mobile/scripts/prepare-web.mjs`、Android assets。
9. 文档、公告、后台目录。

这就是“加平台贵”的根因：**平台逻辑散在大厅里，而不是收在平台目录里。**

### 1.5 V2 必须遵守的约束

- 现有运行时、输入方案、横屏旋转、返回键分层、APK/PWA 宿主契约不能破坏。
- 浏览器/宿主基线：桌面 Chrome 与 Android GeckoView 双基线；Chrome 87 只作为“旧内核最低策略”，必须由构建目标与冒烟脚本证明，不能假设。不能用 `:has()` 做关键布局，新 API 必须有回退。
- 存储是 origin 绑定；APK 用固定端口缓解，但卸载重装/清站点数据仍会清空。
- APK 体积敏感：新核心与 ROM 不能默认打进包，按需下载与缓存。
- 仓库根是 Apache-2.0，但已含 GPLv3/GPLv2 运行时；任何新核心与现有分发都必须先过许可盘点、NOTICE 与源码提供方式。
- 服务端目前没有账号体系；任何云同步都要先定义身份、数据存储、隐私、未成年人保护与滥用防护。
- 运行时画面/键盘/内核升级不能以“重写引擎”为代价；必须保留现有 iframe ready/exit/cancel、Ruffle 重挂载、MRP preRun/pending、`xiaochao.input.schemes.v2`。
- 默认毛玻璃不能牺牲对比度与帧率；不支持 blur/低端机/减少透明时必须回退为不透明表面。
- **V2 必须兼容现有所有功能**：旧路由/链接/快捷方式/App Links、三套存档、旧备份、旧输入方案、旧设置、下载/通知/PWA/APK/GeckoView 均不得回归；逐项见 [现有功能兼容性总表](2026-12-14-v2-compatibility.md)。不兼容项必须登记 C4 负责人/日期，不能静默删除。

---

### 1.6 R1 新增基线事实（评审补录）

| 事实 | 证据 | 对 V2 的影响 |
|---|---|---|
| Android 宿主是 GeckoView 146，不是系统 WebView | `apps/mobile/android/app/build.gradle:138`、`apps/mobile/App.tsx:18,302` | Chrome 87/WebView 矩阵不能代表 APK；WASM、IndexedDB、SW、SharedObject、存储驱逐都要在 GeckoView 真机验证 |
| Chrome 87 只是策略提示，没有被构建目标固化 | `vite.config.js` 的 legacy targets 是最近 2 个 Chrome；`webviewEngine.ts` 仅在 iOS 提示 | 需要显式浏览器目标与 CI 冒烟，不能把“Chrome 87 可用”写成已验证事实 |
| 仓库已含 GPLv3（vmrp）与 GPLv2（J2ME kernel） | `runtime/mrp/vmrp/LICENSE`、`runtime/j2me/kernel/LICENSE` | 许可盘点必须覆盖现有 Web/APK 分发，不只覆盖新核心 |
| 本地没有游玩时长账本 | `analytics.js` 只把 `active_ms` 发到 `/collect` 后清队列；`cloud.js` 只有次数与时间 | F02 十小时成就、F05 年报的“本地计算”不成立，需新增本地会话账本 |
| `/collect` 的 kind 白名单只有 4 个旧运行时 | `apps/server/src/reporting/report-record.ts:84` | 新平台事件会被拒绝；Adapter 迁移必须同步协议 |
| Flash 单槽上限 4 MiB；MRP 自动槽只留 1 份 | `flash-saves.js:8`、`mrp-runtime.js:394-395` | 存档中心容量提示、自动备份策略与验收矩阵都要按真实上限设计 |
| 已有持久化存储申请，但没有容量预检 | `storage-persistence.js` 存在；没有 `navigator.storage.estimate()` | 存档失败与浏览器驱逐风险仍未闭环；V2 要复用 persist 并加估算/提醒 |
| 旧域名迁移会换 origin | `2026-12-13-legacy-domain-migration-notice.md` | 迁移前应引导导出；V2 的导出/导入要接入旧域名提示流程 |
| 直链、快捷方式、App Links 已存在 | `share-links.js`、`2026-12-14-direct-game-links-design.md` | B+ 新路由必须做永久重定向与来源字段扩展，否则旧链接失效 |
| 现有 `verify.mjs` 已有 8 视口脚本，`pnpm test:web` 445 项通过 | `apps/web/verify.mjs`、R1 验证记录 | 可作为 UI 基线，但不等同于 GeckoView/真机/新核心验证 |

---

## 2. V2 想解决什么

### 2.1 目标行为

1. **玩家不会因为换设备、换域名、重装或误操作丢掉进度。** 每个运行时都能看到、导出、导入、自动备份自己的存档；导出的文件可以在另一台设备恢复。
2. **大厅像一个统一的现代应用，而不是五个平台页拼起来。** 找游戏、继续玩、管理存档都在一两步内完成；加载、空、错、离线、安装中都有统一表达。
3. **加一个平台是“填一张表 + 一个适配器”，不是改十个文件。** 新平台能复用目录、封面、输入、存档、验证和打包流程。
4. **玩家有一个可选的身份，而不是被账号挡在门外。** 游客可以完成全部核心操作；登录后能管理设备、查看统计、备份存档到云端，换设备可恢复。
5. **模拟器内部也同步现代化。** 画面、键盘/输入、内核三套系统用统一契约管理；缩放、旋转、全屏、按键方案、手柄、内核版本与崩溃恢复在 J2ME/Flash/冒泡/新平台之间一致。
6. **默认视觉是毛玻璃。** 新用户首次打开即看到毛玻璃皮肤；低端机/不支持 blur/降低透明度时自动回退为不透明表面，布局与操作不变。

### 2.2 成功指标

| 领域 | 指标 | 目标 |
|---|---|---|
| 存档 | 槽位写入成功率 | ≥ 99.5% |
| 存档 | 恢复成功率（含跨源、跨设备导入） | ≥ 99% |
| 存档 | 可恢复的自动备份覆盖率（J2ME/MRP/Flash） | ≥ 95% 的退出/后台 |
| 存档 | 数据丢失报告 | 0 |
| 存档 | 导出 → 清空 → 导入端到端 | 浏览器与 Android 真机均通过 |
| UI | 交互到下一帧（INP P75） | < 200 ms |
| UI | 滚动/转场帧间隔 P95 | < 20 ms（中端 Android） |
| UI | 冷启动到“继续游戏”可点 | < 2.5 s（4G，缓存已安装） |
| UI | 8 视口矩阵横向溢出 | 0 |
| 平台 | 新平台接入改动面 | ≤ 1 个平台目录 + 1 条注册 + 1 份验证 |
| 平台 | 每个平台启动（缓存后） | < 3 s |
| 平台 | 崩溃/白屏率 | < 1% |
| 运行时 | 启动（缓存后） | < 3 s |
| 运行时 | 游戏帧间隔 P95 | < 20 ms |
| 运行时 | 输入到游戏语义事件 P95 | < 16 ms |
| 运行时 | 画面缩放/旋转后触摸坐标偏差 | 0（自动化 + 真机） |
| 运行时 | 内核崩溃后可恢复（重试/回大厅/保留存档） | 100% |
| 视觉 | 毛玻璃支持率（能力探测） | 支持 blur 的设备默认开启；不支持时 0 布局差异 |
| 视觉 | 毛玻璃层帧率 | 中端 Android 滚动 P95 ≥ 50fps；低端机自动回退 |
| 账号 | 游客完成核心操作（游戏/存档/导出） | 100%，无强制登录墙 |
| 账号 | 登录后本机数据保留 | 100% |
| 账号 | 云备份恢复成功率 | ≥ 99% |
| 新功能 | 每日一局完成率（打开后玩满 10 分钟） | ≥ 25% |
| 新功能 | 成就解锁后 7 天回访率 | ≥ 40% |
| 新功能 | 分享卡生成成功率 | ≥ 99% |

### 2.3 非目标

- 不改游戏引擎内部实现，不重写 J2ME VM、Ruffle 或 vmrp。
- 不做公开排行榜、社交 feed、关注/评论、付费通行证或抽卡。
- 不做强制登录墙；账号只服务跨设备、云备份、设备管理与统计。
- 不做需要原生安装或闭源客户端的平台；不做 ROM 分发，新平台只支持用户自带文件与明确可再分发的免费/自制内容。
- 不在 V2 内解决 iOS 上的 JIT/WASM 性能极限；先给出能力探测与降级结论。
- 不做逐槽实时云同步、双写迁移、内容哈希 ID、四表数据模型；云备份按“包”恢复，不做实时合并。
- 不做公开 UGC 审核平台；玩家笔记默认私密，分享走文本/方案码。

---

### 2.4 新功能组合

V2 不能只换 UI。新增十项功能，详细规格见 [V2 新功能蓝图](2026-12-14-v2-feature-blueprint.md)：

| ID | 功能 | 一句话 | 阶段 |
|---|---|---|---|
| F01 | 每日一局 | 每天一款策展游戏，连续游玩有贴纸 | P2 |
| F02 | 成就与奖杯 | 时长、存档、平台、联机、彩蛋六类成就 | P2 |
| F03 | 收藏与想玩 | 心标、想玩清单、自建合集 | P2 |
| F04 | 联机大厅 | 房间码、邀请链接、J2ME 蓝牙 / Flash 共享控制 | P4 |
| F05 | 游戏年报 | 年度时长、平台占比、分享卡 | P3 |
| F06 | 分享卡片 | 1080×1440 截图卡 + 深链二维码 | P3 |
| F07 | 存档时光机 | 时间轴、回到任意存档、复制分支 | P1 |
| F08 | 输入方案市场 | 官方推荐 + 方案码/二维码导入 | P3 |
| F09 | 每周挑战 | 每周一款游戏 + 一个轻目标 | P4 |
| F10 | 游戏百科 | 简介、操作、秘籍、玩家笔记 | P4 |

这些功能都遵循：本地优先、不做付费通行证、不做公开排行榜、不做社交 feed。F04 是“房间大厅 + 两种数据面”：J2ME 复用 `/__bt`，Flash 复用 `2026-12-05-flash-netplay-design.md` 的 `/__play`；F07 复用三套现有存档；F01/F02/F05 不依赖后端。

## 3. 方案 A · 稳态演进（Evolve / Local-first）

**一句话**：保留现有 5 个平台页签和路由，先把存档做可靠、把 UI 做整齐，再用一个新平台验证扩展方式。

### 3.1 存档：存档中心（简单版，R1 加固）

> 这一版刻意不新建存储引擎。J2ME、Flash、冒泡已经各有一套可用的槽位 DB，重建一套只会增加迁移与双写风险。V2 只在它们之上加一层“看得见、带得走、导得安全”的聚合层。

- **保留三套现有 DB 作为唯一事实源。** 新增 `save-catalog.js`，为每个运行时提供完整适配器：`list / read / save / remove / restore / export / import / copy / flush / capabilities`。它不复制存档作为第二事实源，只在导出/导入和时光机分支时创建用户可见的副本。
- **统一列表**：把三个运行时的槽位映射成同一种行 `{platform, gameKey, gameName, slot, kind, at, bytes, format, formatVersion, files, capabilities}`；只读聚合，不迁移。
- **统一导出**：J2ME 复用 `xiaochao-j2me-saves`；Flash 导出时把 host 前缀归一化为相对 SWF 路径，导入时按当前 host 重写；MRP 补齐 `export/import`；三者都保留多文件/键值结构，不能压成单个 `.bin`。
- **导入安全（R1 新增）**：包按槽位拆开；导入前为当前游戏做一次自动快照；逐槽比较 `at`，默认跳过比包更新的本地槽；先写 staging，校验通过后再提交，失败回滚并给出逐槽报告。导入旧包不能静默覆盖新进度。
- **自动备份按运行时真实能力做**：J2ME 保留现有“读档前备份”，再补退出/后台备份；MRP 把自动槽从 1 份提升到 3 份并保留 1.5 s flush；Flash 新增退出/后台快照。三者都要提示容量，不共享一个假想的“自动槽”。
- **容量与驱逐**：复用 `storage-persistence.js` 申请持久化存储；写入前用 `navigator.storage.estimate()` 估算，Flash 4 MiB、MRP 32 MiB、J2ME 存储卡文件都要显示实际上限；配额不足时显式失败并保留旧槽。
- **设置与玩家数据随包走**：主题（含毛玻璃默认值）、每游戏输入方案、画面方案、键位偏好、收藏/成就/每日进度/笔记随同一个导出包保存，避免换机后重新设置。
- **错误要看得见**：写入失败、配额不足、包损坏、版本不兼容、跨游戏导入、部分失败都必须提示；不做静默失败。

**不做**：内容哈希 ID、跨设备自动同步、冲突合并、缩略图流水线、新的统一存档数据库。需要这些能力时，再在账号云备份上迭代。

> R1 结论：存档中心不是“加三个小函数”，而是“三套生命周期 + 一套包格式 + 一套导入事务”。工期必须按后者估算。

### 3.2 UI：系统化精修

信息架构不动，做五件事：

1. **补齐 token**：字号阶（28/24/20/17/15/13/11/9.5）、间距阶（2/4/8/12/16/20/24/32/40）、圆角阶（6/10/14/18/24/28/pill）、阴影阶（e0–e3）、z-index 阶（带旧值桥接）、状态透明度、毛玻璃材质 token。颜色与动效沿用现有 token；旧 token 的映射见设计系统 §13。
2. **收敛组件**：`Text`（文字基类，默认 span；所有玩家可见文字统一走它）、`SurfaceCard`（媒体位/标题/元数据/动作位）、`ListRow`、`Chip`、`Badge`、`Status`（banner/empty/error/skeleton）、`Layer`（统一 Sheet/Dialog/ActionSheet 的焦点、返回、滚动）、`GameCover`（方形/竖版两种比例、平台徽标、首字母回退）。
3. **首页加两个模块**：`继续游戏`（最近存档 + 上次游玩 + 直接继续/存档）和`存档中心`入口；平台页签保留，但改成可横向滚动的胶囊，避免加平台后溢出。
4. **默认毛玻璃皮肤**：V2 新用户默认使用毛玻璃材质（Glass），跟随系统明暗；老用户已保存的主题选择不被覆盖。毛玻璃只用于应用骨架层（头部、底栏、Sheet、下载球、播放器 HUD、Hint），不用于游戏画面和大面积列表卡；低端机/GeckoView/降透明度设置回退为不透明表面。现有夜潮/晴滩/复古掌机保留为可选主题，AMOLED/高对比用于无障碍与省电。修复 `LocalRevivalPlayer` 里绕过 token 的内联样式。
5. **浮层与挂件收敛**：Modal、Sheet、ActionSheet、Toast、下载球、运行时工具栏、通知/同步徽标、Hint 统一成一套组件与层级；覆盖清单 G 组 + R1 新增单元，不允许页面自己写 Portal 或 z-index。z-index 不能直接改成 0–60：现有 CSS 有 90–1010 的值，antd 弹层也有自己的层级；先做桥接表，再逐层替换。
6. **深层页面与嵌套导航**：L1 详情 / L2 子页 / L3 编辑统一 PageBar + 返回栈；最多 3 级页面 + 1 层 Sheet/Modal；深层页隐藏底栏，深链冷启动合成父级栈，刷新/返回/切换根页签保留各自栈；旧深层路由保留别名。详见设计系统 §8.1。

**不做**：底部导航、游戏详情页、播放器壳重写（这些放方案 B/B+）。

### 3.3 平台：HTML5 + 一个 libretro 核心

- 先接 **HTML5 小游戏**：不需要模拟器核心，正好用来验证“清单 + 适配器 + 存档桥 + 验证脚本”是否成立。**R1 新增安全要求**：不可信 HTML5 必须运行在独立 origin 的 sandbox iframe/worker 中，通过 postMessage 访问受控存档桥；不允许 `allow-scripts` + `allow-same-origin` 直接同源运行。
- 再选 **一个** libretro 核心（建议 NES 或 GBA）做技术验证：按需加载 wasm、音频、输入、存档 RAM、退出清理。只上一个平台，放在 feature flag 后。核心资源要内容哈希 URL、SW 缓存版本化、`sha256` 校验；需要线程的核心必须证明 COOP/COEP 方案可行，否则用单线程版本。
- 目录增加 `platform`、`license`、`provenance` 字段；现有三个运行时补上同样的 manifest，但暂时不改播放器架构。首批 fixture 只用可再分发的自制/免费内容，不使用商业 ROM 示例。
- **宿主基线**：桌面 Chrome + Android GeckoView 146；iOS WKWebView 只做能力探测与降级，不承诺全部核心可用。

### 3.4 阶段与工期（R1 重算）

| 阶段 | 内容 | 工期 |
|---|---|---|
| A1 | 存档中心聚合层 + 三运行时导出/导入 + 导入事务 + 自动备份 | 4–6 周 |
| A2 | 存档中心 UI + 首页「继续游戏」 | 2 周 |
| A3 | token/组件/状态收敛 + 默认毛玻璃 + 8 视口回归 | 4–6 周 |
| A4 | HTML5 平台 + 一个 libretro 核心验证（含许可/宿主） | 4–6 周 |

A1 → A2 → A3 → A4 串行约 **14–20 周**；A1/A3 并行、A4 在 A3 后半段启动，约 **11–15 周**（1–2 人）；3 人以上并行约 **8–12 周**。R0 的“6–8 周”是低估，不再使用。

### 3.5 风险与验收

- 风险：旧槽位格式差异导致迁移丢数据；Flash 跨源归一化需要兼容旧槽；本机 SWF 仍无稳定 SharedObject 键；新核心许可未定；GeckoView 性能未知；毛玻璃在低端机掉帧。
- 验收：三运行时“存档 → 退出 → 重进 → 读档”全部通过；导出 → 清站点数据 → 导入 → 读档通过；导入旧包不覆盖新槽；8 视口无溢出；现有 `verify:*` 全绿；新平台有独立验证脚本；毛玻璃有 `@supports` 回退与低端机降级证据。

---

## 4. 方案 B · 平台化重建（Platform V2）

**一句话**：以 Runtime Adapter SDK 和统一存档中心为地基，重做大厅信息架构与播放器壳，一次接入多个平台与玩家账号。

### 4.1 存档：同一套存档中心 + 账号云备份

方案 B 不再另造一套存档模型，仍然复用 3.1 的聚合层。增量只有一条：

- **账号云备份**：把同一个导出包上传到玩家账号，换机后下载并导入。
- **触发**：手动“立即备份”，或退出游戏后后台备份（可选开关）。
- **恢复**：走 3.1 的逐槽导入事务：导入前快照、逐槽比较、默认跳过比包新的本地槽；不做逐槽实时合并。导入前显示将覆盖/跳过的数量。
- **内容**：只包含存档、设置、玩家数据（收藏/成就/每日/笔记）；**永远不包含游戏本体**，避免存储成本与版权风险。
- **配额**：每账号最多 3 份、每份大小上限、TTL 与总容量上限；服务端只存不透明包，不解析游戏内容。
- **隐私**：备份包属于玩家；V2 先做访问令牌 + 服务端存储，端到端加密列为后续增强，不作为上线门槛；提供删除备份与删除账号。
- **不做**：内容哈希 ID、四表数据模型、双写迁移、逐槽 revision、实时同步。

**为什么简化**：三个运行时的槽位 API 已经稳定，数据量也不大；真正的风险是“丢档”，不是“缺少一套新数据库”。先让导出/导入和账号备份可靠，再根据真实需求决定是否升级存储层。

### 4.2 UI：新壳与 B+ 现代媒体库

方案 B 先建立新 IA，方案 B+ 是它的现代视觉升级；两者共用同一套路由与组件，只换布局方案与材质。

**共同 IA**

- `首页 / 发现 / 游戏库 / 我的` 四个底部页签；平台从“第一层页签”降为“过滤器 + 内容标签”。
- 新页面：游戏详情页（主视觉、简介、平台、存档、输入方案、开始/继续）；发现页（新平台、合集、最近更新）；我的（玩家资料、存档与同步、设备、统计、设置）。
- 新播放器壳：顶部极简状态条 + 底部浮动控制；手势返回；转场用 `View Transitions` 渐进增强，旧 WebView 回退为无动画。
- 迁移：`?shell=v2` feature flag，先灰度内部与公告用户，稳定后默认；旧路由保留重定向。

**B · 数字掌机**

- 深色优先，大封面、3:4 媒体卡、霓虹强调色、玻璃工具栏；像一台掌机的启动器。
- 适合理性、游戏优先的场景；夜潮/复古主题最自然。

**B+ · 现代媒体库（新增）**

- 明亮、编辑化排版：米白底、大留白、26–28px 圆角、柔和阴影、封面主视觉、3:4 竖版卡。
- **默认材质：毛玻璃（Glass）**。头部、底部导航、Sheet、下载球、播放器 HUD 使用半透明表面 + 背景模糊；内容卡保持不透明以保证可读性。浅色/深色跟随系统，老用户已保存主题不覆盖。
- 首页：大幅 Hero（继续游戏）+ “为你推荐”横向书架 + “最近游玩”列表；底部导航使用半透明材质。
- 游戏详情：全幅封面、平台/年份/大小标签、开始/继续双按钮、简介/存档/操作三个页签、截图横滑。
- **深层页面**：详情 → 存档 → 槽位、方案 → 编辑、我的 → 设备 → 详情等统一 L1–L3 导航；深链合成父级栈，返回逐级退出，不无限下钻。
- 动态取色：从封面提取强调色，只用于装饰层（按钮、进度、选中态），正文对比度仍由固定语义色保证。
- 动效：卡片按压缩放、封面淡入、页面转场 200ms；`prefers-reduced-motion` 下全部即时完成。
- 浮层与挂件：Modal、Sheet、Toast、下载球、运行时浮动工具栏、通知/同步徽标统一层级与材质；设计稿见 06，玻璃规范见 [设计系统 §1.4](2026-12-14-v2-design-system.md#14-毛玻璃默认皮肤glass)，清单见 G 组 + R1 新增。
- B+ 是推荐的新壳视觉；B 作为低亮度/复古场景的备选布局方案保留。A 经典页签在 V2.0 继续使用毛玻璃材质。

**玩家中心（两套视觉共用）**

- 我的（游客/已登录）、登录/注册、验证码或同步码、编辑资料、头像选择、设备与同步、云备份/恢复、游玩统计、设置、通知中心、退出登录。
- 详细设计见 [6.9 玩家账号与个人中心](#69-玩家账号与个人中心)，页面清单见 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)。

### 4.3 平台：Runtime Adapter SDK

现在不是没有契约，而是契约是隐性的：设计文档 `2026-11-15-simulator-app-shell-design.md:28-46` 已经写过 mount / ready / error / cleanup / exitPolicy，但实现仍靠 `App.jsx` 的 `GAME_KINDS` 白名单和三元表达式分发；R1 重新盘点：全 Web 代码有 **58 处 `.kind` 引用 / 46 处等值判断**，加一个平台仍至少牵动路由、目录、播放器、输入、存档、验证、打包、分享链接、快捷方式、原生宿主等十余类触点。V2 做的是把这份隐性契约变成显式的注册表：

- **平台目录**：`apps/web/src/platforms/<id>/`，只含 `manifest.js`（元数据、能力、输入预设、封面解析）与 `adapter.js`（懒加载）。大厅只依赖 Registry 的元数据。
- **统一宿主 `RuntimeHost`**：负责下载、加载、启动、错误、横屏、存档、退出、返回键、性能采样；平台适配器只实现引擎相关部分。
- **统一目录**：`/__catalog` 返回 `{id, platform, title, artwork, content, sha256, size, inputPreset, capabilities}`；本机安装与远程目录同构。
- **统一验证**：`verify:runtime --platform=<id> --fixture=<file>` 跑启动、输入、存档/读档、退出、截图、FPS/内存采样；每个平台一份 fixture 与基线。
- **打包**：`pack-site.sh`、Docker、nginx、`apps/mobile/prepare-web.mjs` 与 `verify-web-assets.mjs` 读取同一份平台清单，只复制声明资源；核心 wasm 按需下载，不进首包。

**与现有实现的对应关系**（迁移时逐项替换，不重写引擎）：

| 现在 | V2 |
|---|---|
| `GAME_KINDS` / `FRAME_RUNTIME_KINDS` | Registry 的 `id` / `isolation` |
| `App.jsx` 播放器三元分发 | `RuntimeHost` + `adapter.mount()` |
| `games.js` 的 `SERVER_LISTS` + Flash 常量 | Catalog adapter：`list/install/uninstall/artwork` |
| `keyboard/system.js` 的 `phone` / `flash` | Input family adapter：`phone` / `flash` / `pad` / `keyboard-mouse` |
| `EmulatorSavesPanel` 的 `Saves` / `MrpSaves` / Flash 分支 | Save adapter：`list/read/save/remove/restore/export/import/copy/flush` |
| `share-links.js`、`direct-play.js`、`game-shortcut.js`、App Links | 平台来源 schema + 路由别名 + 快捷方式/二维码 |
| `pack-site.sh`、Docker、nginx、mobile verifier 的硬编码目录 | 平台清单驱动的资源清单 |
| `report-record.ts` 的 kind 白名单 | Registry 校验 + 通用 kind 字段 |

**宿主、隔离与资源（R1 新增）**

| 项 | 要求 |
|---|---|
| 宿主矩阵 | 桌面 Chrome、Android GeckoView 146、iOS WKWebView；每个平台在三类宿主分别记录启动、输入、存档、退出、FPS/内存结论 |
| 运行隔离 | 现有 J2ME/冒泡继续用 iframe（`isolation: 'frame'`），Flash 用 in-page（`isolation: 'inline'`），HTML5 用独立 origin 的 sandbox frame，libretro 用 Worker/Canvas；manifest 必须声明 `isolation` |
| 不可信内容 | 独立 origin + CSP（`frame-src`/`script-src`/`connect-src`）+ `sandbox`，不允许 `allow-scripts` 与 `allow-same-origin` 同时开放；存档通过受控 postMessage 桥 |
| 线程/隔离头 | 需要 SharedArrayBuffer 的核心必须使用独立 runtime origin 的 COOP/COEP，避免影响主站跨域封面与商店图片；不满足则用单线程核心 |
| 资源缓存 | 核心 wasm 使用内容哈希 URL；`sw.js` 按版本缓存；manifest 的 `sha256` 在下载后校验；核心升级可回滚 |
| 原生宿主 | GeckoView 的 WebExtension 桥、SAF/分享、存储清理、后台音频、横屏与返回键都要纳入 RuntimeHost/验证，不得假设 Chrome WebView |

| 类型 | 例子 | 与现有架构的匹配 | 主要成本 |
|---|---|---|---|
| 卡带 ROM | GB/GBC/GBA/NES/SNES | 最高：单文件 + canvas + 键盘/手柄 + 即时存档 | 新安装 kind、目录、存档 API、资源路由 |
| 多文件/虚拟 FS | DOS | 中：需要磁盘镜像/目录、鼠标、虚拟 FS 快照 | 多文件安装、指针输入、配额 |
| 光盘/重型 | PS1/NDS/PSP/N64 | 低：大文件、内存、性能 | 流式下载、分块、低端机降级 |
| 原生 APK | Android 外部游戏 | 不匹配 Web 运行时 | 原生安装/返回，独立轨道 |
| WAP/网页 | 第三方 WAP | 不同安全模型 | 代理与页面重写，独立轨道 |

**首批平台**：

| 批次 | 平台 | 方式 | 说明 |
|---|---|---|---|
| P1 | HTML5 | 独立 origin sandbox + postMessage | 验证契约；无 ROM 许可问题 |
| P1 | NES / GBA | libretro wasm | 覆盖面最大；先各一个核心，先过许可 |
| P2 | SNES / Genesis | libretro wasm | 复用同一加载器 |
| P2 | DOS | js-dos / DOSBox wasm | 需评估许可与性能 |
| P3 | 街机 | FBNeo/MAME | ROM 体积与许可门槛高 |
| 观察 | PS1 / NDS / PSP | 重型 wasm | 中低端手机性能风险 |

**许可门槛（R1 修正）**：仓库根是 Apache-2.0，但已包含 GPLv3 的 vmrp 与 GPLv2 的 J2ME kernel，不能把许可问题推迟到“新核心”。在写第一行集成代码前必须完成：现有组件来源/许可证/NOTICE/源码提供方式盘点；EmulatorJS、libretro 核心、js-dos 的“打包分发/按需下载/独立进程/Worker 隔离”义务评估；GPLv2-only 与 GPLv3 的兼容性判断；ROM 只允许用户自带或明确可再分发的自制/免费内容。无法满足就只用宽松许可核心或放弃该平台。这是 P3/P4 的阻塞项，不是上线前补的文档。

### 4.4 阶段与工期（R1 重算）

| 阶段 | 内容 | 工期 |
|---|---|---|
| B1 | 账号后端 ADR + 游客档案 + 云备份（复用存档导出包） | 5–7 周 |
| B2 | Runtime Adapter SDK + 现有三运行时迁移 + 验证套件 | 6–8 周 |
| B3 | B+ 新壳 + 游戏详情 + 玩家中心 + 播放器壳（feature flag） | 8–10 周 |
| B4 | HTML5 + NES/GBA + SNES/MD + DOS（含许可/宿主） | 8–12 周 |

并行时约 **22–30 周**；串行会超过 30 周。B1 可先做游客档案，再补登录；B3 与 B4 可在 B2 后半段并行。

### 4.5 风险与验收

- 风险：新壳回归面大；SDK 抽象过度导致每个平台仍要特判；现有 GPL 与新核心许可；GeckoView/iOS 对新核心的限制；云同步的安全与滥用；毛玻璃性能。
- 验收：现有三运行时在 SDK 下行为与 V1 逐项对齐（启动、输入、存档、退出、横屏）；每个新平台有独立验证脚本与 GeckoView/桌面结论；新壳在 8 视口 + 6 主题 + reduced motion + 毛玻璃降级下通过；存档包跨设备恢复通过。

---

### 4.6 模拟器运行时系统升级（R1 新增）

V2 不能只换大厅、存档和 Adapter 外壳，模拟器内部的**画面、键盘/输入、内核**必须同步升级。详细规格见 [模拟器运行时系统升级](2026-12-14-v2-runtime-systems.md)。

| 系统 | 现状问题 | V2 目标 | 关键契约 |
|---|---|---|---|
| 画面 | 缩放/比例/旋转/全屏/安全区/滤镜/截图各自实现；像素对齐与帧率无统一预算 | 一套 `DisplayHost`：integer/aspect/fit/fill/custom、nearest/linear/CRT、旋转、全屏、安全区、截图 | `setScaleMode/setAspect/setFilter/setRotation/setFullscreen/capture` |
| 键盘/输入 | 屏幕键盘、实体键盘、手柄、鼠标、IME、触控坐标分散；方案格式与市场未统一 | 一套 `InputHost`：设备族、布局、透明度、左右手、冲突检测、方案导入导出、震动/延迟预算 | `attach/setScheme/setLayout/setHaptics/captureKey/flush` |
| 内核 | J2ME/Flash/MRP 各自加载；无版本注册、健康、缓存、崩溃恢复、许可登记 | 一套 `KernelRegistry`：版本、资源哈希、宿主能力、生命周期、崩溃回退、存档桥 | `resolve/ensure/instantiate/ready/pause/flush/destroy/report` |

- 这三套系统并入 `RuntimeHost`，Adapter 只声明能力，不再在 `App.jsx` 里写平台分支。
- 运行时系统是独立工作流，可与存档中心并行；**KernelRegistry 契约冻结前不得开始 P3 大规模迁移**。
- 现有 `orientation.js`、`responsive.js`、`rotated-scroll.js`、`xiaochao.input.schemes.v2`、iframe ready/exit/cancel、Ruffle 重挂载、MRP preRun/pending 都必须保留。
- 默认画面：J2ME/Flash/MRP `aspect`，libretro 像素核心 `integer`；默认键盘按平台预设，不强行统一键位。

### 4.7 联机系统（R1 新增）

V2 联机不是单一引擎，而是“房间大厅 + 两种数据面”。详细设计见 [V2 联机系统设计](2026-12-14-v2-netplay-design.md)。

| 模式 | 数据面 | 现状 | V2 交付 |
|---|---|---|---|
| J2ME 蓝牙 | `/__bt` WebRTC DataChannel 网状 + WS 中继 | 已实现，入口藏在游戏内 | 统一房间服务、大厅、邀请/二维码、TURN 凭据、成员/关闭 |
| Flash 共享控制 | `/__play` WebRTC 媒体 + DataChannel 输入 | 已有详细 spec，未实现 | 房主推流、客人观看/键盘、审批/踢人、自适应码率 |
| MRP/HTML5/libretro | — | 无通用联机 | `netplay=false`，V2 不承诺 |

- 统一 `RoomService`：房间码、密码哈希、可见性、成员、审批、TTL、限流、目录。
- `/__bt` 与 `/__play` 保留为数据面；旧 `?room=&pass=&btname=&mode=&net=` 继续可用。
- 公开目录默认关闭；房主审批；密码不进 URL/日志/二维码；TURN 用 `/__net/ice` 短时凭据。
- 验收：J2ME 两窗口发现/连接/收发；Flash 推流/共享键盘/断线释放；P2P/TURN/WS 回退；GeckoView 真机至少一条路径。

## 5. 方案对比与推荐

| 维度 | A | B（含 B+） | C（推荐） |
|---|---|---|---|
| 解决丢档 | 是（本机 + 文件） | 是（本机 + 文件 + 账号云备份） | 是，先本机后云 |
| 玩家账号 | 不做 | 游客 + 可选登录、设备、统计 | 先游客，再账号 |
| UI 现代感 | 中 | 高；B+ 为现代媒体库 + 玩家中心 | 先中后高 |
| 新平台数量 | 1–2 | 4–6 | 2–3 先行，再扩 |
| 架构债 | 部分偿还 | 一次偿还 | 分两步偿还 |
| 工期 | 11–15 周 | 22–30 周 | 约 26–36 周（1–2 人）；18–26 周（3–4 人） |
| 风险 | 低 | 中高 | 中，可分段回滚 |
| 适合 | 先稳住产品 | 品牌级改版 | 稳健地拿到两者大部分收益 |

**推荐 C 的理由**：

- 存档和平台适配层是“越晚越贵”的架构决策，值得按 B 做对。
- UI 新壳是“越早越贵”的审美决策，在没有新平台和存档中心稳定前重做，容易返工。
- A 的 UI 精修不是白做：token、组件、状态、封面语言都会成为 B 新壳的零件。

---

## 6. 关键设计

### 6.1 存档模型（简单版，R1 加固）

不新建数据库。三套现有 DB 仍然是事实源；V2 只定义一个统一的“导出项”和一个“包”：

```js
// 运行时适配器返回的统一行；只为展示与导出，不落库
SaveEntry {
  platform,        // j2me | flash | mrp | html5 | libretro:nes
  gameKey,         // 该运行时现有的稳定键；Flash 恢复后若有变化，用一张小别名表兜底
  gameName,
  slot,            // 槽位名
  kind,            // auto | manual | branch
  at,              // 时间戳
  bytes,           // 总大小
  format,          // 该运行时自己的格式标识
  formatVersion,   // 槽位级格式版本；必须校验
  files,           // [{path, bytes, sha256?}]：原样保留多文件/键值结构
  capabilities,    // { read, save, remove, restore, export, copy, flush }
}
```

规则：

- `list()` 只读聚合，失败就返回空并提示，不影响运行时自己的存档。
- `export()` 把每个槽位的文件原样放进包；不做内容哈希作为身份，不做转码。
- `import()` 走各运行时现有的恢复路径，但必须先在 staging 校验；同名槽位逐槽比较 `at`，默认“跳过比包新的本地槽”，导入前显示将覆盖/跳过的数量。
- **导入前自动快照当前游戏**；导入失败时回滚，不能留下半套数据。
- 自动备份按运行时真实能力：J2ME 读档前 + 退出/后台；MRP 写文件后 1.5 s + 退出/后台，自动槽保留 3 份；Flash 退出/后台快照。保留数与容量上限写进 capabilities。
- 包内附 `appVersion`、`runtimeVersion`、每槽 `formatVersion`；版本不一致时提示并允许“只导入兼容槽”，不能无条件覆盖。
- 时间线：槽位时间来自设备时钟，导入时以 `at` 排序但显示“设备时间”，不做服务端时间可信声明。

### 6.2 存档适配器契约

```js
// apps/web/src/saves/catalog.js
export const saveAdapter = {
  list(game): Promise<SaveEntry[]>,          // 聚合列表
  read(game, slot): Promise<SaveEntry>,      // 读单个槽位元数据/文件
  save(game, name, options): Promise<SaveEntry>, // 保存当前进度
  remove(game, slot): Promise<void>,
  restore(game, slot): Promise<void>,        // 走运行时 pending/restart
  export(game, slots): Promise<SaveEntry[]>, // 原样取 files
  import(game, entries, options): Promise<ImportReport>,
  copy(game, slot, name): Promise<SaveEntry>, // 时光机分支
  flush(game): Promise<void>,                // 退出/后台前落盘
  capabilities: {
    save, autoSave, slots, export, import, copy,
    maxBytes, maxFiles, autoKeep, restartRequired,
  },
}
```

- J2ME 复用 `runtime/j2me/saves.js` 的 `list/save/remove/restore/exportText/importText`，补 `flush` 与退出钩子。
- Flash 复用 `flash-saves.js`；导出时把 host 前缀归一化，导入时按当前 host 重写；本机 SWF 仍无稳定 SharedObject 键时，`capabilities.save=false` 并明确说明，不能假装可导出。
- MRP 在 `mrp-runtime.js` 里补 `export/import/copy/flush`，复用现有 `list/save/remove/restore` 与 pending 机制；自动槽从 1 份提升到 3 份。
- 新运行时按同一接口实现；没有存档能力的平台返回 `capabilities.save = false`，UI 显示说明。
- 缩略图是可选增强：有 canvas 就抓一张，没有就不显示，不阻塞保存。
- 契约测试覆盖：多文件、空槽、损坏槽、跨游戏、超大、并发保存、导入中断、版本不兼容。

### 6.3 `.xiaochao` 存档包（v2）

```text
xiaochao-2026-12-14.zip
├── manifest.json                 { format: "xiaochao-backup", version: 2, createdAt, appVersion, runtimeVersions, counts }
├── saves/<platform>/<gameKey>/
│   ├── <slot>.json               { name, kind, at, bytes, format, formatVersion, files: [{path, bytes, sha256}] }
│   └── files/<path>              运行时原样文件；J2ME 存储卡、MRP 虚拟 FS、Flash 键值都可多文件
├── settings.json                 主题（含毛玻璃选择）、输入方案、画面方案、键位偏好
├── profile.json                  收藏、想玩、成就、每日、挑战、笔记、本地游玩账本（可选但推荐）
├── thumbs/                       可选缩略图
└── checksums.json                可选：SHA-256
```

- 导入时先读 `manifest.json`，逐槽校验格式与 `formatVersion`；重复槽位按 6.1 规则处理，导入前显示摘要。
- **云备份包不包含 `games/`**；本机导出可勾选“包含游戏文件”，但默认不勾选，并明确体积。
- 文件用普通解压工具可打开，方便排障；ZIP 读写库必须懒加载，不能进首屏。
- 大文件流式处理，避免把整个包读进内存；损坏包、截断包、跨游戏包都要有明确错误。
- 保留旧版 `xiaochao.local-games` JSON 的导入兼容；V2 不能要求用户先丢旧备份。
- 不强制缩略图；有就放 `thumbs/`，没有也能导入。

### 6.4 账号云备份（不做实时同步）

- 依赖 6.9 的玩家账号；游客不强制登录，也不上传。
- 备份单位是**一个导出包**，不是逐槽同步：手动“立即备份”，或退出游戏后后台备份（开关）。
- 服务端 `POST /api/player/backup` 接收包，按玩家保存最近 3 份；`GET` 下载最新或指定版本。
- 恢复：下载包 → 走 6.3 的导入流程 → 逐槽比较/预备份 → 显示覆盖与跳过摘要。
- **云包只含存档、设置与玩家数据，不含游戏本体**；每份包大小上限与总配额由服务端强制，超限返回可读错误。
- 失败不影响本机存档；网络不可用时提示“仅保存在本机”。
- 隐私：包属于玩家；V2 先做访问令牌 + 服务端存储，端到端加密作为后续增强；提供“删除云端备份”和“删除账号”。

### 6.5 Runtime Adapter 契约

```js
interface RuntimeAdapter {
  manifest: {
    id, label, kind,               // j2me | flash | mrp | html5 | libretro
    isolation,                     // frame | inline | sandbox-origin | worker
    host,                          // browser | gecko | ios（可用能力，不是硬拒绝）
    contentTypes, inputPresets,
    capabilities: { save, saveRam, saveState, netplay, landscape, multiTouch, gamepad, screenshot },
    assets: [{ type, url, sha256, bytes, lazy, version }],
    controls,                      // 平台特有 UI 的声明，不允许 App.jsx 写分支
    performance: { memoryHintMB, bootBudgetMs, gpu, threads },
  }
  mount(container, game, prefs): Promise<RuntimeHandle>
  // handle: ready, pause, resume, destroy, resize, setInput, capture, restore, flush, emit
}
```

- 大厅只 import `manifest`（小、同步）；`adapter` 动态 `import()`，核心 wasm 再按需 fetch。
- `RuntimeHost` 统一处理：下载进度、错误页、横屏、安全区、返回键、存档、性能采样、退出确认、前后台 flush。
- 平台特有 UI 只能通过 manifest 的 `controls` 声明，不允许在 `App.jsx` 里写平台分支。
- 现有 iframe 运行时保留 `isRuntimeFrame()` / postMessage 的 ready/exit/cancel 契约；Adapter 迁移不能改变这条链路。
- 生命周期必须覆盖：首次启动、重复进入、返回、退出、刷新、网络失败、权限不足、后台/前台、崩溃恢复、存储不可用。

### 6.6 平台注册表与目录清单

```js
// apps/web/src/platforms/libretro-nes/manifest.js
export default {
  id: 'libretro-nes',
  label: 'NES',
  kind: 'libretro',
  isolation: 'worker',                 // frame | inline | sandbox-origin | worker
  host: { browser: true, gecko: 'supported', ios: 'probe' },
  contentTypes: ['.nes', '.zip'],
  inputPresets: ['gamepad-4key', 'keyboard-arrows'],
  capabilities: { save: true, saveRam: true, saveState: true, screenshot: true, landscape: true, netplay: false },
  assets: [{ type: 'core', url: '/runtime/libretro/nes-<sha8>.wasm', sha256: '…', bytes: 0, lazy: true, version: '1.0.0' }],
  performance: { memoryHintMB: 128, bootBudgetMs: 2500, gpu: 'optional', threads: false },
  license: { core: 'MIT', content: 'user-provided-or-homebrew' },
}
```

目录条目：

```json
{
  "id": "nes:homebrew-fixture",
  "platform": "libretro-nes",
  "title": "Homebrew Fixture",
  "artwork": "/artwork/nes/homebrew-fixture.webp",
  "content": { "url": "/games/nes/homebrew-fixture.nes", "sha256": "…", "size": 40960 },
  "inputPreset": "gamepad-4key",
  "license": "homebrew",
  "provenance": "internal-test-fixture",
  "save": { "adapter": "libretro", "ram": true, "state": true }
}
```

- 目录必须带 `license` 与 `provenance`；商业 ROM、来源不明 ROM 不进入目录，也不作为测试 fixture。
- 首批 fixture 使用可再分发的自制/免费 ROM；测试文件放仓库外或明确许可的 `fixtures/`，不提交商业 ROM。
- HTML5 目录额外声明 `sandboxOrigin`、`csp`、`storageBridge`，不能与主站同源直接运行。

### 6.7 UI 信息架构

**方案 A（保留）**

```text
大厅
├── 页签：Java / 冒泡 / Flash / 商城 / 全部
├── 首页模块：继续游戏 / 最近添加 / 存档中心
├── 游戏库：搜索、筛选、排序、选择、卸载、备份
└── 商城：Java / Flash / 直链
```

**方案 B（新壳）**

```text
底部导航
├── 首页：继续游戏 / 最近游玩 / 新平台 / 公告
├── 发现：合集 / 新上架 / 平台专题
├── 游戏库：全部游戏 / 平台筛选 / 搜索 / 存档
└── 我的：玩家资料 / 存档中心 / 设备与同步 / 游玩统计 / 下载 / 设置 / 关于
路由
├── /game/:id        游戏详情（主视觉、简介、存档、输入、开始）
└── /play/:id        播放器（RuntimeHost + 平台适配器）
```

### 6.8 设计 token 与性能预算

| 类别 | V2 增加 |
|---|---|
| 颜色 | 现有语义色不变；新增 AMOLED 纯黑、高对比主题包与 `--ui-accent-derived`（仅装饰） |
| 材质 | **毛玻璃默认**：`--ui-glass-blur / tint / border / highlight / shadow`；支持 `@supports` 与不透明回退 |
| 字号 | 9.5 / 11 / 13 / 15 / 17 / 20 / 24 / 28；权重 500/600/700/800 |
| 间距 | 2 / 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 |
| 圆角 | 6 / 10 / 14 / 18 / 24 / 28 / 999 |
| 阴影 | e0 平面 / e1 卡片 / e2 浮层 / e3 模态 |
| 层级 | 逻辑层：内容 0 / 头部 10 / 底栏 20 / 浮动 30 / Sheet 40 / Modal 50 / Toast 60；实现层用桥接表映射到现有 90–1010 值，不直接降级 |
| 状态 | pressed 8% / hover 6% / disabled 38% / selected 12% |
| 动效 | 现有 token；新增页面进入 200 ms、弹层 240 ms、列表项 160 ms |

性能预算：

- 首屏 JS gzip 不超过当前 349 KB 的 +10%；新增 UI 不引入大型运行时依赖。
- 应用 chrome CSS gzip ≤ 30 KB；组件 CSS 按路由/平台拆分。
- 封面/截图 `decoding="async"`、`loading="lazy"`、固定宽高比；列表超过 100 项启用虚拟化或分页。
- `App.jsx` 拆出 Shell / Player / DirectPlay 三个模块，减少全局重渲染。
- 运行时启动与切页做 `startTransition`/预取；游戏资源在“点击进入”时预取，不在首屏加载。
- 所有新动画走 `motion.css` token；reduced motion 一次关闭。

---

### 6.9 玩家账号与个人中心

**原则**：游客优先，登录可选；不强制注册，不把账号当作使用游戏的前提。账号只解决“跨设备、云备份、设备管理、统计”，不解决“能不能玩”。

**身份模型**

```js
Player {
  id,                 // guest:<deviceId> 或 player:<uuid>
  type,               // guest | account
  nickname, avatar,   // 头像可用内置预设，也可上传
  code,               // 展示用玩家编号，不含个人信息
  createdAt, lastSeenAt,
  syncEnabled,        // 是否开启云备份
}
Device { id, name, platform, lastSeenAt, current }
Stats  { gamesPlayed, totalPlaytimeMs, saves, lastPlayedAt, streakDays }
```

**页面与流程**

| 页面 | 内容 | 关键行为 |
|---|---|---|
| 我的（游客） | 游客头像、随机昵称、玩家编号、本地统计 | “登录以同步”入口；不阻挡游戏 |
| 我的（已登录） | 头像、昵称、编号、同步状态、统计三项 | 编辑资料、立即备份、设备管理 |
| 登录/注册 | 邮箱验证码 / 手机验证码 / 同步短语；游客继续 | 不设密码；验证码限流 |
| 编辑资料 | 昵称、头像（预设/上传）、简介（可选） | 保存即同步；失败保留本地 |
| 设备与同步 | 当前设备、其他设备、最后活跃、移除设备 | 最多保留 5 台；移除需确认 |
| 云备份 | 最近 3 份、时间、大小、恢复/删除 | 恢复前显示将覆盖的存档摘要 |
| 游玩统计 | 游戏数、总时长、存档数、最近游玩、连续天数 | 数据来自本机；登录后合并 |
| 设置 | 主题、布局方案、密度、动效、语言、隐私 | 与 6.10 的方案矩阵联动 |
| 通知中心 | 公告、版本、同步失败 | 已读状态本地保存 |

**合并规则**

1. 游客首次登录：本机档案与统计保留，账号为空则直接接管；账号已有数据则按“较新的覆盖较旧的”，并显示摘要。
2. 新设备登录：先拉云端备份，再与本地比较；用户可选择“恢复云端”或“保留本机”。
3. 退出登录：保留本机游客档案与存档，不删数据；云端数据保留，除非用户选择删除。
4. 删除账号：二次确认 + 输入玩家编号；删除服务端备份、设备与资料；本机数据保留为游客。

**后端最小接口**

```text
POST   /api/player/guest            创建/恢复游客身份（设备令牌）
POST   /api/player/code/request     发送邮箱/手机验证码（限流）
POST   /api/player/code/verify      校验并签发会话
GET    /api/player/me               资料 + 统计
PATCH  /api/player/me               昵称/头像/设置同步开关
GET    /api/player/devices          设备列表
DELETE /api/player/devices/:id      移除设备
POST   /api/player/backup           上传导出包（最多 3 份）
GET    /api/player/backup/latest    下载最新备份
DELETE /api/player/backup/:id       删除备份
DELETE /api/player/me               删除账号
```

- 会话：`Authorization: Bearer <token>` 或 httpOnly cookie；令牌可撤销；设备移除后旧令牌失效。
- 隐私：邮箱/手机只在登录时收集；不进入分析事件；提供数据导出与删除。
- 安全：验证码限流、备份大小上限、下载签名、服务端不解析包内容；端到端加密列为后续增强。
- 兼容：打包 App 通过 host bridge 存储令牌；WebView 清数据后需重新登录；游客身份随 origin 丢失，提示用账号恢复。

**验收**

- 游客不登录可以完成游戏、存档、导出；界面不出现强制登录墙。
- 登录后本机存档与统计不丢；换设备登录能恢复云端备份。
- 退出登录不丢本机数据；删除账号后服务端查不到备份与设备。
- 弱网/离线时登录与备份失败有明确提示，不影响本机游戏。
- 隐私政策/用户协议可在应用内打开；未成年人、数据导出、删除账号路径可用。

**6.9.1 后端落地要求（R1 新增，P6 阻塞项）**

| 项 | 要求 |
|---|---|
| 数据存储 | 先写 ADR：Postgres（玩家/设备/备份元数据）+ 对象存储（备份包）；不用文件目录硬扛并发与多实例 |
| 会话 | 可撤销 token、设备级 session、过期/刷新、移除设备即失效；App 令牌放原生安全存储，不放 localStorage |
| OTP | 邮箱优先、短信可选；供应商、模板、限流、风控、成本上限写清楚；同步短语要有熵与限速 |
| 云备份 | 只存存档/设置/玩家数据；每账号 3 份、单包上限、TTL、总配额；服务端不解析包，下载签名/鉴权 |
| 隐私/合规 | 隐私政策、用户协议、未成年人保护、数据导出、删除账号、日志脱敏；不把邮箱/手机写入分析事件 |
| 运维 | 数据库迁移、备份/恢复、监控告警、速率限制、滥用处置、灾难恢复演练 |
| 兼容 | API 版本前缀/协商；旧 APK 至少保留只读兼容；服务端变更不能让旧客户端白屏 |

> 3 周只够“游客档案 + 手动备份”的 PoC；完整 P6 必须按上表重估。账号是 V2 唯一需要新建服务端数据层的模块，不能按静态站点的经验排期。

### 6.10 设计系统方案矩阵（支持更多方案）

> 详细 token、组件、状态、无障碍与治理见 [V2 设计系统规格](2026-12-14-v2-design-system.md)。

设计系统不再按“主题”堆叠，而是由五个正交维度组合：

| 维度 | 可选值 | 说明 |
|---|---|---|
| 布局方案 | A 经典页签 / B 数字掌机 / B+ 现代媒体库 | 决定导航、密度、卡片语言 |
| 材质 | **毛玻璃（默认）** / 纯色 / 高对比 | 决定表面透明度、模糊、边框、阴影；默认毛玻璃，可降级 |
| 主题包 | 夜潮 / 晴滩 / 复古掌机 / AMOLED 纯黑 / 高对比 | 颜色 + 阴影；高对比用于无障碍 |
| 密度 | 舒适 / 紧凑 | 间距、行高、控件高度；平板默认舒适 |
| 媒体比例 | 方形 / 竖版 3:4 | 列表、书架、详情页共用 |

- 默认组合：**毛玻璃材质 + 跟随系统明暗 + A 布局（V2.0）/ B+ 布局（V2.1）**。新用户首次启动使用毛玻璃；老用户已保存的 `xiaochao.theme.v1` 选择不被覆盖。
- 主题包仍只覆盖 token，不复制页面；材质只覆盖表面 token 与组件变体，不改变布局。
- 毛玻璃在 `@supports (backdrop-filter: blur(1px))` 下启用；不支持、低端机、`prefers-reduced-transparency` 或用户手动关闭时回退为不透明表面，布局不变。
- 方案注册在 `ui-schemes.js`：每个方案只声明 token 覆盖与组件变体，不复制页面。
- 页面模板：列表、详情、播放器、设置、商城、状态（空/错/离线）、账号、中心，共 8 类；87 个页面表面归入模板，差异用变体表达。
- 组件变体：导航（顶部页签/底部导航/侧栏）、卡片（列表/网格/Hero/书架）、弹层（居中 Modal/半屏 Sheet/全屏 Sheet/操作表/Toast）、浮件（下载球/运行时工具栏/通知徽标/Hint）、状态（banner/空/错/离线/骨架）、表单（OTP/分段/开关/滑杆/步进/Picker）、玩家（头像/统计/设备/验证码）。
- 主题包必须通过现有 `theme.test.js` 的对比度检查；新增主题先加 token，再加页面。
- 动效预设：标准 / 舒缓；都遵守 `motion.css` 与 reduced-motion。
- 治理：页面只能用方案注册表里的 token 与组件；禁止新增一次性字号、圆角、阴影和 z-index。
- 覆盖率：所有玩家可达页面、浮层与关键状态登记在 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)，新增页必须先登记再实现。

### 6.11 浮层与挂件规范

页面之外还有一整套“浮动 UI”。V2 不再让每个页面自己写 Portal、z-index、阴影和返回逻辑，而是统一成一个 `Layer` 家族：

| 类型 | 用途 | 规则 |
|---|---|---|
| Modal（居中） | 确认、删除、账号操作 | 最大宽 400；标题/正文/按钮三段；危险操作红色且默认焦点在取消 |
| Sheet（半屏） | 筛选、主题、存档操作、分享 | 顶部抓手；高度不超过 80%；内容自己滚动；背景可点关闭可配置 |
| Sheet（全屏） | 通知中心、下载中心、存档中心 | 固定 PageBar；内容独立滚动；返回先关层 |
| ActionSheet | 存档槽、游戏卡长按、更多 | 每行 44px；危险行分隔；取消固定底部 |
| Toast | 保存成功/失败、同步、离线 | 最多 3 条；3–5 秒自动消失；带操作时停留更久；不阻塞触摸 |
| 浮件 | 下载球、运行时工具栏、通知/同步徽标、Hint | 同时只保留一个主浮件；避开安全区与底部导航；弹层打开时让位 |

**层级与返回**

- 逻辑层级：内容 0 / 头部 10 / 底栏 20 / 浮件 30 / Sheet 40 / Modal 50 / Toast·通知 60。
- **实现桥接**：现有 CSS 使用 90–1010，antd 弹层也有自己的 z-index；V2 保留 `--z-*` 逻辑 token，并在 `mobile-ui.css` 维护 `--z-layer-*` 到现有值的映射，逐层替换。不允许直接把 antd 层降到 40–60，否则会被旧层压住。
- 返回键 / Escape 顺序：Toast → ActionSheet → Sheet → Modal → 页面；关闭最上层，不跳层。
- 焦点：Modal 与 Sheet 必须 focus trap；关闭后焦点回到触发元素；`aria-modal` / `role="dialog"` / 可访问名称。
- 滚动：浮层自己的滚动容器负责滚动；文档不滚动；旋转态沿用 `rotated-scroll.js` 契约，不新增局部触摸滚动。
- 动效：进入/退出只用 `motion.css` token；reduced motion 下即时完成。
- 材质：浮层默认毛玻璃（`--ui-glass-*`），文字必须放在足够不透明的 content scrim 上；深色游戏画面上打开浅色浮层不得出现白底白字；不支持 blur 时用不透明表面。
- 挂件冲突：下载球与运行时工具栏不同时占据同一角；通知徽标只出现在头部；同步徽标只出现在“我的”和存档中心。
- 组件清单：`Modal`、`Sheet`、`ActionSheet`、`Toast`、`DownloadBall`、`RuntimeToolbar`、`NoticeBadge`、`SyncBadge`、`Hint`、`StateView`、`OtpInput`、`Segmented`、`Switch`、`Slider`、`Stepper`、`Picker`、`GameCard`、`PlayerAvatar`、`StatTile`、`GlassSurface`。

设计稿见 06；覆盖清单 G 组 24 个单元 + R1 新增单元；新增浮层必须复用这些组件，不得在页面里写新的 Portal 或 z-index。

设计稿见 06；覆盖清单 G 组 24 个单元；新增浮层必须复用这些组件，不得在页面里写新的 Portal 或 z-index。

## 7. 推荐路线（方案 C）与验收闸门（R1 重算）

### 7.1 工作流与闸门

| 阶段 | 交付 | 退出条件（必须全部满足） | 预估 |
|---|---|---|---|
| P0 · 基线与决策 | D1–D16 冻结；v1.7.1 基线复核；**现有功能兼容矩阵**；许可盘点；宿主矩阵；存档包 ADR；后端 ADR；路由别名表；设计源唯一化；指标定义 | 兼容矩阵覆盖所有路由/页面/组件/存储键/宿主；能复现三运行时丢档；8 视口 + GeckoView 基线；许可清单有结论；文档进入 worktree/PR | 2–3 周 |
| P1 · 存档中心 | 聚合列表、三运行时导出/导入、逐槽预备份、导入事务、自动备份、容量提示 | 导出→清数据→导入→读档全绿；旧包不覆盖新槽；真机卸载重装后恢复 | 4–6 周 |
| P2 · UI 系统化 + 默认毛玻璃 | token、组件、状态、首页继续游戏、毛玻璃默认、8 视口回归；不换 IA | 8 视口/6 主题/reduced motion/降透明度通过；旧主题不被覆盖；CSS 预算达标 | 4–6 周 |
| P3 · 运行时系统升级 | DisplayHost、InputHost、KernelRegistry；三运行时行为对齐；画面/键盘/内核基线 | 启动/输入/存档/退出/横屏与 V1 对齐；FPS P95、输入延迟 P95 有证据；GeckoView 真机通过 | 8–12 周 |
| P4 · Adapter SDK + 传播功能 | 现有三运行时迁移、RuntimeHost、统一验证；游戏年报、分享卡、方案市场 | 行为与 V1 逐项对齐；Adapter 契约测试全绿；分享/恢复有证据 | 6–8 周 |
| P5 · 首批新平台 + 联机 | HTML5 + 一个 libretro 核心（feature flag）；J2ME 联机大厅；Flash 共享控制（V2.1）；每周挑战、游戏百科 | 每个平台启动/输入/存档/退出/性能有证据；联机房间/审批/断线/满员/TURN 有证据；许可通过 | 8–12 周 |
| P6 · B+ 新壳 + 玩家中心 + 账号 | 底部导航、详情页、我的/登录/设备/统计、播放器壳、云备份（灰度） | 覆盖清单全部有实现或明确保留；灰度期无 P0/P1；回退开关可用；安全/隐私/限流通过 | 8–12 周 |

### 7.2 关键路径与发布切分

- **串行**：P0 → P1 → P2 → P3 → P4 → P5 → P6 = **40–59 周**，不可接受。
- **并行关键路径**：P0 后，P1（数据）与 P2（UI）并行；P3（运行时）在 P1/P2 后启动；P4 在 P3 契约冻结后启动；P5 与 P6 可在 P4 后半段并行。按 1–2 人约 **26–36 周**；3–4 人并行约 **18–26 周**。
- **V2.0（先发）**：P0 + P1 + P2 + P3 + P4 + P5 的 HTML5 + J2ME 联机大厅；旧 IA/路由保留，默认毛玻璃。目标 18–24 周（3 人）。
- **V2.1（后发）**：B+ 新壳 + 玩家中心 + 账号云备份 + Flash 共享控制 + 更多核心。目标再加 10–14 周。
- 不再承诺“12–14 周”；那是 R0 只算 UI 与存档、没有算运行时系统、联机、账号后端和 review/真机验证的数字。

每个阶段按 `AGENTS.md` 使用独立 worktree、分支与 PR；P3/P4 的适配器迁移不改变用户可见行为，单独 PR 便于回滚。P5 开始前必须冻结 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)，任何未登记页面不得进入开发。P6 开始前必须冻结后端 ADR 与隐私/协议页面。

---

## 8. 验证与证据计划

### 8.1 存档矩阵

| 场景 | 浏览器 | Android 真机 | iOS |
|---|---|---|---|
| J2ME 保存 → 退出 → 重进 → 读档 | 必测 | 必测 | 标注未验证 |
| Flash 保存 → 重载 → 读档 | 必测 | 必测 | 标注未验证 |
| MRP 自动备份 → 重启恢复 | 必测 | 必测 | 标注未验证 |
| 导出 → 清站点数据 → 导入 → 读档 | 必测 | 必测（含 SAF 文件） | 标注未验证 |
| 换端口/换 host 后导入 | 必测 | 固定端口场景必测 | — |
| 导入旧包，本地有更新的槽 | 必测（应跳过新槽） | 必测 | — |
| 导入中断/部分失败/损坏包/错版本/跨游戏 | 必测 | 必测 | — |
| 两个标签页同时写/导入同一游戏 | 必测 | 必测 | — |
| Flash 4 MiB / MRP 32 MiB / J2ME 存储卡上限 | 必测 | 必测 | — |
| 本机 Flash SWF（无稳定 SharedObject 键） | 必测（应明确不支持） | 必测 | — |
| 旧版 `xiaochao.local-games` JSON 导入 | 必测 | 必测 | — |
| 浏览器驱逐存储 / persist 未授予 | 必测 | 必测 | — |
| 云备份恢复（同槽位新旧覆盖） | 双端模拟 | 双端真机 | — |

### 8.2 UI 矩阵

- 8 视口：`320×568`、`365×708`、`390×844`、`430×932`、`844×390`、`667×375`、`1024×768`、`1365×768`。
- 6 主题：毛玻璃（默认，浅/深）、夜潮、晴滩、复古掌机、AMOLED、高对比 + reduced motion + reduced transparency + 横屏旋转 + 打包宿主 `?host=rn`。
- 毛玻璃专项：`@supports` 支持/不支持、低端机降级、200% 文字、动态取色对比度、游戏画面上打开浅色 Sheet。
- 深层页面专项：L1–L3 逐页做冷启动深链、刷新、返回、Android 返回键、横竖屏、Sheet 叠加、8 视口；确认最多 3 级、深层页隐藏底栏、父级栈可合成。
- 浮层/挂件：G 组 24 个单元 + R1 新增单元逐个截图；Modal/Sheet 的返回键、焦点、滚动、旋转、reduced motion 各测一次。
- 现有 `verify.mjs`、`verify-app-contract.mjs`、`verify-dropdowns.mjs`、`verify-runtime-sheets.mjs`、`verify-keypad-passthrough.mjs` 全绿。
- 性能：Chrome Performance trace + Android GeckoView 真机，记录 INP、长任务、滚动帧间隔 P95、毛玻璃层帧率；不能只用桌面 Chrome 结论。

### 8.3 平台矩阵

每个新平台一份：

```bash
pnpm verify:runtime --platform=<id> --fixture=<file>
```

检查：启动、首帧、输入、存档/读档、横屏、退出、内存、FPS P95、离线失败提示、资源是否按需加载。

**运行时系统矩阵（R1 新增）**：每个现有运行时与每个新平台都要过一遍：

| 系统 | 检查 |
|---|---|
| 画面 | integer/aspect/fit/fill/custom；旋转/全屏/安全区；nearest/linear/CRT；截图；折叠/分屏 |
| 键盘 | 停靠/浮动、拖拽/缩放、透明度、左右手、实体键盘、手柄、指针、IME；方案导入/导出/冲突 |
| 内核 | 首次/重复启动、缓存、更新、回滚、崩溃、白屏、后台恢复、音频解锁 |
| 性能 | 启动 <3s（缓存后）、FPS P95、帧间隔 P95 <20ms、输入延迟 P95 <16ms、内存 |
| 许可 | 内核/内容 license/provenance；NOTICE；源码提供方式 |

Android：APK 安装与启动、assets 中关键资源、GeckoView 上跑同一矩阵、真机导入 ROM/ROM 包、存储权限与 SAF、卸载重装后的本机数据行为。没有真机时必须标注“未完成真机验证”。

### 8.4 玩家系统矩阵

| 场景 | 浏览器 | Android 真机 |
|---|---|---|
| 游客进入、游玩、存档、导出 | 必测 | 必测 |
| 游客登录后本机数据保留 | 必测 | 必测 |
| 验证码错误/过期/限流 | 必测 | 必测 |
| 换设备登录 → 恢复云备份 | 双端模拟 | 双端真机 |
| 退出登录不丢本机存档 | 必测 | 必测 |
| 移除设备后旧令牌失效 | 接口测试 | 必测 |
| 删除账号后服务端无数据 | 接口测试 + 审计 | 必测 |
| 隐私政策/用户协议/未成年人提示可打开 | 必测 | 必测 |
| 数据导出（玩家数据/存档） | 必测 | 必测 |
| 云备份超限/过期/删除 | 接口 + UI | 必测 |
| 离线/弱网登录与备份失败提示 | 必测 | 必测 |

### 8.5 UI 覆盖率检查

- 以 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md) 为唯一范围定义；每个页面/浮层/挂件/关键状态都有 ID。
- 基线 **111 个 UI 单元**（87 页面/表面 + 24 浮层/挂件）；R1 新增 **15 个单元**（导航壳、原生宿主、ROM 导入、孤儿存档、隐私/协议、数据导出、云备份进度、同步冲突、导入预览、材质设置、毛玻璃概念、画面缩放/滤镜、内核健康、引擎版本提示、Text 文字基类），V2 范围合计 **126**。
- 基线设计覆盖 **108 / 111 = 97.3%**；R1 新增 15 个单元中，1 个毛玻璃稿 + 13 个 R1 页面稿 + Text 组件稿已补，整体 V2 设计覆盖 **123 / 126 = 97.6%**，**达到 95% 门槛**（3 个保留项已登记）。P5 可以进入，但线框稿必须在实现时替换为真实组件。
- 开发前：清单覆盖率 ≥95%；未覆盖项必须有负责人、原因与目标日期。
- 开发后：逐项截图（320/390/844×390 + 6 主题 + reduced motion + 降透明度），与设计稿对照；缺失项不得合入。
- 自动检查：路由清单与截图清单对比；新增路由没有清单条目时 CI 失败（新增脚本 `verify:ui-coverage`）。原生宿主页面与 GeckoView 页面单独维护清单，不能只查 Web 路由。
- 手工检查：空/错/离线/安装中/已安装/禁用/选中/登录墙/同步失败九种状态各至少一页；毛玻璃不支持/低端机降级各至少一页。

### 8.6 现有功能兼容矩阵

- 以 [现有功能兼容性总表](2026-12-14-v2-compatibility.md) 为唯一范围：大厅/路由、J2ME/Flash/MRP/local-revival、键盘/输入/手柄、画面/旋转/全屏、存档/数据、下载/公告、主题/动效/无障碍、PWA/APK/GeckoView、服务端/构建/内容，共 **71 行**。
- 每行必须有兼容级别（C0–C4）与验证证据；C0/C1 必须自动化或手工回归，C2 必须有旧/新入口测试，C3 必须有迁移/回滚，C4 必须有负责人和到期日。
- G-COMP-0 到 G-COMP-7 全部通过才允许发 V2.0；`?shell` 关闭时必须与 V1 行为一致。
- 旧路由、旧 query、旧 App Links/快捷方式、旧存档/旧备份/旧输入方案/旧设置逐项验证；不能只测新路径。
- 默认毛玻璃只对无保存值的新用户生效；老用户主题选择不被覆盖。

---

## 9. 风险与未决问题

| 风险 | 影响 | 缓解 |
|---|---|---|
| 现有 GPLv2/GPLv3 组件 + 新核心许可 | 可能无法分发 | P0 完成现有许可盘点、NOTICE、源码提供方式；新核心单独评估；必要时独立分发/独立进程 |
| ROM 来源与再分发 | 法律与平台风险 | 只支持用户自带与明确免费/自制内容；不提供 ROM 下载；目录带 license/provenance |
| Android GeckoView 与桌面 Chrome 行为不同 | APK 通过不了/性能误判 | 双宿主矩阵；每个阶段 GeckoView 真机验证；能力探测与降级 |
| iOS WebView 无 JIT / 内存限制 | 新核心不可用或极慢 | 先做能力探测与降级；iOS 列入残余风险 |
| 低端 Android 性能 | 新平台卡顿 | 每平台内存/帧率预算；核心懒加载；低端机降级 |
| 毛玻璃在低端机掉帧 | 观感与流畅度下降 | 游戏舞台禁用 blur；HUD 限制层数；`@supports`/降透明度/低端机回退；帧率预算 |
| 运行时画面/键盘/内核迁移回归 | 黑边、错位、输入延迟、白屏 | DisplayHost/InputHost/KernelRegistry 契约测试；行为对齐 PR 与视觉 PR 分开；feature flag |
| 输入延迟回退 | 玩家感知“更卡” | 独立性能基线；P95 <16ms；不允许用 React 重渲染驱动按键 |
| 存储配额/驱逐 | 大存档失败 | persist、estimate、压缩、LRU、容量视图、显式错误 |
| 换 origin / 清站点数据 | 本机数据全丢 | 导出/导入 + 可选云同步；APK 固定端口；旧域名迁移前引导导出 |
| Flash 槽位跨源 / 本机 SWF | 静默失败/无法导出 | V2 键名归一化 + 导入时重写 host；本机 SWF 明确 `save=false` 或改稳定同源 URL |
| MRP 32 MiB / Flash 4 MiB 上限 | 大存档截断 | 压缩、排除预载、显式提示、容量视图 |
| 新壳/B+ 回归面 | P0/P1 缺陷 | feature flag、灰度、旧路由永久重定向、完整 review、覆盖清单 |
| 账号安全与隐私 | 数据泄露、合规 | 最小 PII、令牌可撤销、限流、删除账号、日志脱敏、隐私/协议/未成年人页面 |
| 验证码成本/滥用 | 短信费用、骚扰 | 限流、图形/设备风控、优先邮箱/同步短语 |
| 云备份滥用 | 存储成本 | 每账号 3 份、大小上限、TTL、限流、不含游戏本体 |
| 旧链接/快捷方式/App Links 失效 | 分享与留存受损 | 路由别名/永久重定向；来源 schema 扩展；回归测试 |
| 联机房间枚举/滥用 | 骚扰、公开房间被刷 | 6 位码、默认私密、审批、设备+IP 限流、踢人/关闭 |
| TURN 容量/成本 | 高并发失败 | 配额、并发监控、区域部署、relay-only 提示 |
| GeckoView WebRTC 差异 | APK 联机失败 | 真机矩阵、能力探测、回退 WS/TURN |
| Flash 共享键盘被部分 SWF 忽略 | 客人按键无效 | Fruit Madness 冒烟、能力提示、不承诺所有游戏 |
| 房主离开/断线 | 房间崩溃 | 明确关闭/30s 重连/主机迁移（待拍板） |
| 本地没有游玩时长账本 | 成就/年报无法本地计算 | 新增本地 session ledger；扩展 `/collect` kind/事件 |
| 覆盖清单执行不到位 | 重构漏页 | 清单入 CI；新增路由无条目即失败；原生宿主单独清单 |
| `apps/mobile/web` 与 `runtime/j2me/style` 分叉 | 样式修复丢失 | V2 先确定权威副本与 staging 生成方式 |

**未决问题**（需要产品/法务/负责人拍板）：

1. 首批新平台到底选 HTML5 + 哪一个 libretro 核心？
2. 现有 GPLv2/GPLv3 与新核心是否允许进入分发？源码提供方式是什么？备选核心是谁？
3. 账号登录方式先做哪一种：邮箱验证码 / 手机验证码 / 同步短语？是否接入第三方登录？
4. B+ 是否作为默认新壳，还是先作为可选方案与 B 并存？默认毛玻璃与 B+ 是否同批上线？
5. 存档包是否默认包含游戏本体（建议默认不含；云备份强制不含）？
6. 云备份是否接受“服务端明文包 + 访问令牌”，还是必须端到端加密才上线？
7. 是否允许匿名遥测用于存档成功率/性能指标？现有 `/collect` 如何扩展事件类型与 kind？
8. 默认画面缩放模式与默认键盘布局是否按平台预设，还是让用户首次选择？
9. 内核更新策略：服务端推荐版本 + 客户端回滚，是否允许强制最低版本？
10. 旧域名迁移前是否强制引导导出存档/游戏？不导出会造成一次真实丢档。
11. V2.0 联机是否只做 J2ME 蓝牙大厅？Flash 共享控制放 V2.1 是否可接受？
12. 公开房间目录是否默认关闭、只允许房主 opt-in？“同一网络”是否保留？
13. TURN 部署是否接受按房间/账号限流与 relay-only；容量预算多少？
14. 房主离开是直接关闭房间，还是需要 30 秒重连窗口/主机迁移？

---

## 10. 下一步（评审后）

1. 确认 D1–D16，尤其是 UI 路线（A→B+）、毛玻璃默认、存档包/导入策略、运行时系统、宿主基线与首个新平台。
2. 评审并冻结 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)；当前整体设计覆盖 **97.6%**，已达到 95% 门槛；线框稿在 P2/P5 用真实组件替换。
3. 按 [R1 实施计划](../plans/2026-12-14-v2-r1-implementation-plan.md) 拆成工作包，每阶段一个 worktree/分支/PR。
4. P0 先做六件事：复现并记录丢档场景、量化 UI/性能/运行时基线、完成现有与新核心许可盘点、确认账号后端方案、建 GeckoView 宿主矩阵、冻结存档包与路由别名 ADR。
5. 设计稿以本文件旁的 HTML 与 [毛玻璃预览](assets/2026-12-14-v2-design-book.html#glass) 为准；像素级细节在 P2/P5 用真实组件替换静态示意。
6. V2.0 先发“存档 + UI 系统化 + 毛玻璃 + 运行时系统 + 一个 HTML5 平台 + 旧壳”；B+ 新壳、账号云备份放 V2.1。

---

## 11. 剩余缺口（R1 明确登记，不假装已解决）

以下不是“忘了”，而是 R1 判断可以后置或明确排除的项；已经登记负责人/阶段，不能当作已完成。

| 缺口 | 现状 | R1 处理 | 阶段 |
|---|---|---|---|
| 应用级 i18n | Web UI 中文；J2ME 运行时已有 zh/en/ru 三语 | V2 应用 UI 先只做中文，保留运行时三语；若要做多语言，单独项目，不在 V2.0 承诺 | V2.1 / 后续 |
| 运营后台 | 每日一局、成就、目录策展、联机公开目录需要人工配置 | V2 先用目录 manifest/配置文件，不做完整后台；公开目录默认关闭 | P4/P5 |
| 服务端灾备/成本 | 账号、云备份、TURN 需要容量与恢复演练 | 6.9.1 要求 DB 备份/恢复、TURN 配额、监控告警；不把“能跑”当“可运营” | P6/N5 |
| 真机性能 | GeckoView、低端 Android、iOS 未实测 | 每阶段真机矩阵；没有真机就标注未验证 | P3/P5 |
| 内容合规/举报 | ROM/核心许可、公开房间滥用 | 许可盘点 + 目录 provenance + 公开目录默认关闭；举报入口可后置 | P0/P5 |
| 多标签并发 | 存档/导入/房间可能并发 | 存档矩阵加并发测试；房间服务单实例限制写清 | P1/N1 |
| 完整无障碍 | 视觉/触控已覆盖，屏幕阅读器未逐页验收 | 新组件焦点/名称/200% 文字；画布游戏不做屏幕阅读器承诺 | P2/P5 |

## 附录 A：R1 评审结论与处理状态

> R1 是对 R0 方向稿的完整评审，不是 PR diff review。以下问题已在本文 R1 修订中处理；标“待办”的仍需产品/法务/实现负责人确认。

| ID | 级别 | 问题 | R1 处理 |
|---|---|---|---|
| R1-01 | P0 | 存档包单 `.bin` 无法表达 J2ME/MRP 多文件、Flash 键值槽 | 6.1/6.3 改为 `files[]` + 一槽多文件；补 `formatVersion` |
| R1-02 | P0 | 导入“包覆盖”可能覆盖更新本地进度 | D8 + 6.1：导入前快照、逐槽比较、默认跳过更新槽、staging/回滚 |
| R1-03 | P0 | 自动备份“统一保留 3 份”与现状不符 | 3.1/6.2：按 J2ME/MRP/Flash 分别定义触发与保留数；MRP 1→3 |
| R1-04 | P0 | HTML5 沙箱/存储/CSP/线程隔离未设计 | 3.3/4.3/6.6：独立 origin、CSP、storage bridge、COOP/COEP、内容哈希资源 |
| R1-05 | P0 | 仓库已含 GPLv2/GPLv3，却把许可当成未来风险 | 1.1/4.3/6.2/6.9：现有许可盘点、NOTICE、源码提供；ROM 示例改 homebrew |
| R1-06 | P1 | 非目标与账号/成就/云备份矛盾 | 2.3 重写；账号/成就/云备份明确在 V2 范围，只排除排行榜/社交/付费 |
| R1-07 | P1 | A/B/C 三套工期数字互相矛盾 | 3.4/4.4/5/7 全部重算；删除 12–14 周承诺；给出 V2.0/V2.1 |
| R1-08 | P1 | 存档适配器只有 list/export/import | 6.2 扩为 read/save/remove/restore/copy/flush + capabilities |
| R1-09 | P1 | Android 实际是 GeckoView，Chrome 87 未固化 | 1.1/1.6/4.3/8.3：双宿主矩阵；GeckoView 真机验证；Chrome 87 需 CI 证明 |
| R1-10 | P1 | 账号后端没有 DB/存储/会话/OTP/隐私设计 | 6.9.1：Postgres + 对象存储、会话、OTP、配额、隐私/协议/未成年人/DR |
| R1-11 | P1 | 新路由与旧分享链接/快捷方式/App Links 冲突 | D12 + 6.5/6.6：路由别名/永久重定向、来源 schema 扩展 |
| R1-12 | P1 | 本地没有游玩时长，成就/年报无法本地计算 | 3.1/6.3 + 新功能蓝图：本地 session ledger；`/collect` 扩展 |
| R1-13 | P1 | UI 设计系统多源、覆盖率被高估、z-index 冲突 | 6.10/6.11 + 设计系统 §13：唯一源、token 映射、z-index 桥接、覆盖拆分 |
| R1-14 | P1 | 基准 v1.6.0 与当前 v1.7.1 不一致；文档未进 worktree/PR | 头部与 1.6 更新；文档移入 `spec/v2-blueprint-r1` worktree/PR |
| R1-15 | P1 | 画面/键盘/内核系统未同步升级 | 新增 [运行时系统升级](2026-12-14-v2-runtime-systems.md)；4.6 + P3/RS0–RS4 |
| R1-16 | 新增 | 默认皮肤要求毛玻璃 | 设计系统 §1.4、6.10、8.2；新增 [毛玻璃预览](assets/2026-12-14-v2-design-book.html#glass) |
| R1-18 | P1 | 联机只有一句话，未区分 J2ME 蓝牙与 Flash 共享控制，也未设计房间服务/安全/TURN | 新增 [V2 联机系统设计](2026-12-14-v2-netplay-design.md)；4.7/F04/P5/UI 覆盖同步；V2.0 先 J2ME 大厅，V2.1 Flash stream |
| R1-19 | P1 | V2 没有“现有所有功能兼容”总表，容易在换壳/路由/数据迁移时回归 | 新增 [现有功能兼容性总表](2026-12-14-v2-compatibility.md)；1.5/7.1/8.6/附录同步；G-COMP-0–7 闸门 |
| R1-20 | 文案 | 原存档入口名称不自然 | 统一改为“存档中心”；所有文档与设计资产同步，不再使用旧名 |
| R1-21 | P1 | 嵌套/深层页面（详情→存档→槽位、方案→编辑等）没有升级方案 | 设计系统 §8.1：L0–L3 层级、返回栈、深链父级合成、底栏隐藏、迁移顺序；3.2/4.2/8.2/实施计划同步 |
| R1-22 | P1 | 文字样式散落在页面，无法统一改字号/字重/行高 | 设计系统 §6.5 + Design Book `#text`：`Text` 基类（默认 span）承载所有玩家可见文字；lint/CI 禁止字面量字号/字重/颜色 |
| R1-17 | 待办 | D8–D16、许可结论、后端 ADR、路由别名表、默认画面/键盘 | P0 必须冻结；未冻结不得进 P1+ |

**R1 结论**：方向 C 保留，但范围从“换 UI + 存档”扩大为“存档 + UI/毛玻璃 + 运行时系统 + 联机 + Adapter + 平台 + 账号”。按 1–2 人 26–36 周、3–4 人 18–26 周；先发 V2.0，再发 V2.1。联机 V2.0 只做 J2ME 大厅，Flash 共享控制放 V2.1。
