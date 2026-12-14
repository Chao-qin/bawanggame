# 站内下载中心

## 目标

站内所有由页面发起的下载都可见、可控制，并且刷新后不静默丢失进度：

- 商店「加入库」：52java jar、Flash 商店 SWF、直链 SWF。
- 游戏启动资源：J2ME 的 `java/classes.jar` 与游戏 jar、MRP 文件、远程 SWF。

APK 下载是浏览器原生下载，页面无法读取进度或续传，保持现状并明确不在范围内。Android 宿主（`host=rn`）的商店下载由原生层完成，本期保留现有「下载中…」行为，不伪造进度。

## 行为

- 启动下载后出现底部悬浮条：名称、百分比、已下载/总量、速度、暂停/取消；可展开为下载中心。
- 支持暂停、继续、取消、失败重试；同一文档内任务串行执行，避免多个大文件互相抢带宽（主页面与运行时 iframe 各有自己的队列）。
- 下载中刷新/关闭页面：已接收分块保存在 IndexedDB；下次打开时任务标记为「已中断」，下载浮层提示上次进度。商店入库回到商城重新点击该游戏即可续传（下载完成还要写进本机库，只有原页面知道入库参数）；再次启动同一个游戏时，启动资源随着这次启动自动从断点续传（玩家的启动操作就是确认）。下载浮层只对当前页面仍在等待的任务提供「继续」，避免续传到一半却没有调用方接手。
- 服务端不支持 `Range`、返回 `200` 或 ETag 变化时，清空分块重新下载，并在界面明确说明「该来源不支持续传，已重新开始」。
- IndexedDB 存在但无法打开/被阻塞时降级到内存：进度仍可见，但不能续传，并在界面明确提示；已经开始的下载遇到配额不足时任务明确失败，可取消或重试。
- 下载完成后把 Blob 交给调用方（本地库、模拟器、MRP/Flash 播放器），调用方确认入库/使用后删除分块。1.4.0 起改为 `ready` + `ack`，详见 `2026-12-14-download-ball-and-safe-commit.md`。

## 架构

### 客户端 `apps/web/src/downloads.js`

- `createDownloads({ store, fetch, now })`：可注入依赖，便于单测。
- 状态机：`queued → downloading → paused | interrupted | failed | done`。
- IndexedDB：`jobs`（元数据）+ `chunks`（`[jobId, offset]`，Blob），数据库 `xiaochao-downloads` v1。
- 续传：`Range: bytes=<loaded>-`，有 ETag 时带 `If-Range`；校验 `Content-Range` 起点。
- 启动时 `restore()`：`downloading → interrupted`，用分块总大小校正 `loaded`，清理过期中断任务。
- 事件订阅 `subscribe(listener)`；同一任务的重复 `start` 复用进行中的 Promise。

### 界面 `apps/web/src/DownloadTray.jsx`

- 挂载在应用根节点（主页面与模拟器 iframe 都会渲染）。
- 无下载时不渲染；有活动任务显示悬浮条，可展开任务列表；只有中断/暂停任务时，提示条本身也提供「详情」入口。
- 中断任务显示提示条（继续 / 取消）。
- 样式跟随 `mobile-ui.css` 的安全区和旋转约定；不依赖视口单位。

### 接入

- 商店：server 模式下统一走下载管理器；host 模式保持原逻辑。
- J2ME：`J2MEPlayer` 注入 `window.__XIAOCHAO_DOWNLOADS__` 桥；`runtime/j2me/kernel/libs/load.js` 的 `requestFile` 优先走桥，失败回退 XHR；`classes.jar` 预取也走管理器。
- MRP：`MrpPlayer` 先下载为 Blob，再以对象 URL 交给 vmrp。
- Flash：商店与直链通过管理器拿到 Blob 后交给现有 `validateSwf` / `addFromUrl`。

### 服务端 Range

- `AssetsService`：静态文件支持 `Range`、`206`、`Content-Range`、`Accept-Ranges`、`If-Range`（ETag）。
- `__52java/download`、`__flash/download`：透传 `Range`，接受并透传 `206` 与 `Content-Range`；上游不支持时按 `200` 返回，客户端重置。
- 保持现有大小上限、超时、来源白名单与错误码。

### 加载层统一修复

- `#display { position: relative; }`，启动/下载浮层锚定虚拟屏幕而不是舞台。
- `.splash-progress-container`、`.download-progress-container`、`#mrp-progress` 使用容器百分比：`width: min(60%, 260px); max-width: calc(100% - 24px)`。
- 标题限制宽度并允许换行，避免窄屏/旋转页面溢出。

## 验收

- 单测：续传、暂停/继续/取消、刷新恢复、`200` 回退、ETag 变化、配额错误、任务串行。
- 服务端测试：静态与两个代理的 `Range` 转发、`206` 头、非法 Range。
- 浏览器脚本 `verify-downloads.mjs`：
  - 大文件下载可暂停、刷新后提示、继续完成，字节数一致。
  - 竖屏与强制旋转下，启动/下载浮层的进度条不超出画布。
- 回归：`pnpm test:web`、服务端测试、Web 构建、`verify:runtime-sheets`、`verify:runtime-saves`。
- 真机/模拟器：至少在 Android Chrome 验证一次刷新续传；无法完成的平台列入残余风险。

## 非目标

- 关闭页面后的后台下载。
- APK 原生下载的进度与续传。
- Android 宿主原生下载进度（需要宿主侧事件，本期不做）。