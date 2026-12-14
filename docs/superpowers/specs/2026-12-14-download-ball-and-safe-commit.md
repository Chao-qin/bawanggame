# 下载悬浮球与「下载完成待入库」安全提交

## 背景与调查结论

1.3.0 的下载中心在 `finish()` 里先把 IndexedDB 分块删掉，再把 Blob 交给商店/运行时。商店把 Blob 写进 `j2me-local` / `flash-local` 是另一段异步流程，中间还要抓封面图、读整库记录、解析 JAR。实测（headless Chrome，`LocalJars.add` 延迟 8 秒模拟慢设备）：

- 网络部分完成时任务记录和分块已被删除；
- 此时刷新/关闭页面，下载中心没有任务、商城仍显示「加入库」、本机库也没有游戏；
- 游戏就这样「下载完却消失」，没有任何恢复入口。

同类窗口还包括：封面图抓取最长 4 秒、`LocalJars.add` 配额/解析失败、商店页在写入前被关闭。Android WebView 的 origin 级存储回收会放大这个问题，但本次修复先消除应用自己制造的静默丢失。

实测记录（修复前）：headless Chrome 中把 `LocalJars.add` 延迟 8 秒，点商城首个游戏；网络完成后检查 `xiaochao-downloads`：`jobs=[]`、`chunks=0`，`LocalJars.list()` 为空；刷新后商城仍显示「加入库」，本机库仍为空，没有任何恢复入口。修复后同一流程：任务保持 `status=ready`、`loaded=total=301807`、`chunks=31`，刷新后下载中心显示「待入库」；点「入库」后 `LocalJars.list()` 出现 `仙剑奇侠传.jar`，随后 `jobs=0`、`chunks=0`，商城显示「已加入」。

## 目标行为

1. **下载完成不等于删除**：网络字节完成后任务进入 `ready`（已下载、待入库），分块保留，直到调用方成功写入本机库或模拟器真正使用后调用 `ack`。`ready` 不受「中断任务 7 天清理」影响：未入库的完成下载只能由用户删除或 `ack`，避免 7 天后再次静默消失。
2. **刷新可恢复**：刷新后 `ready` 任务仍在下载中心，提供「入库」按钮；没有入库参数的任务显示「已缓存」。
3. **中断任务可直接继续**：刷新后商店任务在下载中心有「继续」按钮，续传完成后自动入库，不需要回商城重新搜索。运行时资源继续后进入 `ready`，下次打开游戏直接复用。
4. **悬浮球**：所有站内下载用一个悬浮球呈现，替代底部下载条。球显示总进度/任务数；2 秒无操作自动停靠屏幕边缘并只露出半球；点击后展开重新设计的下载中心。球的位置避开模拟器虚拟屏幕（画布/`#display`），优先落在上下留白。没有留白的全屏画面（例如未来的全屏 MP 游戏）只能接受球停在屏幕边缘：这是已记录的降级，不阻塞当前 J2ME/MRP 夹具。J2ME/MRP 在 iframe 中运行时只显示 frame 内的球，大厅不再叠一个球在模拟器画面上；商店下载仍在后台继续，退出游戏后回到大厅悬浮球可见。
5. **下载中心重设计**：底部面板，按「进行中 / 待处理 / 已完成」分组；每个任务有状态标签、进度、速度、大小与上下文操作；展开/收起有动画，可用 Esc 或点空白关闭。
6. **存储保护**：启动时请求 `navigator.storage.persist()`，降低浏览器回收本机游戏库的概率；失败静默，不影响功能。

## 修改范围

- `apps/web/src/downloads.js`：`ready` 状态、持久化 `installer`、`ack/readBlob`、完成不删分块、恢复语义、重试。
- `apps/web/src/downloads.test.js`：完成/恢复/ack/installer/继续的单元测试。
- `apps/web/src/DownloadTray.jsx`：悬浮球、自动停靠、避让画布、下载中心分组与操作。
- `apps/web/src/mobile-ui.css`：新的球/面板/任务卡样式，移除旧 bar/notice。
- `apps/web/src/download-install.js` / `game-install.js`：持久化入库参数与统一安装逻辑。
- `apps/web/src/components/Stores.jsx`：商店任务传入 `installer`，安装成功后 `ack`；封面图失败不阻断入库。
- `apps/web/src/runtime/J2MEPlayer.jsx`、`MrpPlayer.jsx`、`runtime/j2me/kernel/libs/load.js`（如需）：使用后 `ack`。
- `apps/web/src/App.jsx`：监听本机库变更事件，刷新列表。
- `apps/web/src/main.jsx` 或启动模块：请求持久存储。
- `apps/web/verify-downloads.mjs`：更新完成/继续/球体/面板检查，增加 JAR 续传入库验证。
- `docs/superpowers/specs/2026-12-14-download-ball-and-safe-commit.md`、`docs/superpowers/plans/2026-12-14-download-ball-and-safe-commit.md`。

## 不可破坏的现有行为

- 暂停/继续/取消、Range 续传、ETag/If-Range、200 回退、416 完整分块复用、失败重试、串行队列、跨标签 Web Locks 串行。
- 刷新后中断任务保留字节；运行时启动资源仍走同一队列。
- 下载面板不超出旋转后的布局视口；启动/下载遮罩仍锚定虚拟屏幕。
- `host=rn` 原生商店下载保持原逻辑，不接入队列。
- 本机库、存档、备份格式不变。

## 验收标准

- 单测：完成后分块保留、`ack` 才删除；刷新后 `ready` 可读回并再次 `start` 不再请求网络；中断任务 `resume` 后完成；`installer` 跨刷新保留；过期 `ready` 不被 TTL 清理；`ready` 分块不足时按真实分块续传。
- 浏览器 `verify-downloads`：
  - 下载完成后任务为 `ready`，刷新后仍有任务；
  - 中断任务在面板点「继续」后从原 offset 续传；
  - 球在 2 秒后停靠且只露出半球，点击展开面板；
  - 球/面板在 J2ME 画布外（至少落在上下留白）；
  - 面板任务行、分组、关闭按钮可用；
  - 用真实 JAR 任务验证「继续并入库」后 `LocalJars.list()` 出现该游戏。
- `pnpm test:web`、服务端测试、`pnpm typecheck`、Web 构建通过。
- 不提交 `public/`、dist、APK、临时 profile。

## 非目标

- 不改 Android 原生下载、APK 下载。
- 不解决浏览器在极端存储压力下回收整个 origin 的问题；只降低概率并避免应用主动丢数据。
- 不做跨标签的下载中心合并展示。