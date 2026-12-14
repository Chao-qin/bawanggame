# 计划：下载悬浮球与安全提交

1. `downloads.js`
   - 增加 `ready` 状态；`ready` 豁免中断 TTL，直到 `ack` 或玩家删除。
   - `finish()` 保留分块并持久化任务；新增 `ack(id)`、`readBlob(id)`。
   - `restore()` 保留 `ready`，旧 `done` 迁移为 `ready`。
   - `start()` 对 `ready` 任务直接读回 Blob、不请求网络；支持持久化 `installer`。
   - 单测覆盖。
2. 入库层
   - `game-install.js`：JAR/SWF 安装，封面失败不阻断。
   - `download-install.js`：按任务 `installer` 安装、成功 `ack`、广播本机库变更。
3. 商店接入
   - 三个入口传 `installer`，安装成功/已安装后 `ack`；失败保留任务。
4. 运行时接入
   - J2ME/MRP 使用 Blob 后 `ack`，下次启动可复用 `ready` 缓存。
5. 悬浮球与下载中心
   - 重写 `DownloadTray.jsx`：球体、2 秒自动停靠、拖拽、画布避让、分组面板、任务操作、消息提示。
   - 重写对应 CSS；删除旧 bar/notice 样式。
6. 存储保护与库刷新
   - 启动请求持久存储；`xiaochao:local-change` 事件驱动 `localVersion`。
7. 验证
   - 单测、浏览器脚本、构建、审查。
8. 版本与发布
   - changeset、PR、合并、tag、Docker 重建、公告。