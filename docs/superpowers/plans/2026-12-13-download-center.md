# 下载中心实现计划

1. **下载管理器**
   - 新建 `apps/web/src/downloads.js`：任务状态机、IndexedDB 存储、Range 续传、暂停/继续/取消、启动恢复。
   - 新建 `apps/web/src/downloads.test.js`：用内存存储与可控 fetch 覆盖关键路径。
2. **界面**
   - 新建 `apps/web/src/DownloadTray.jsx`，挂载到 `App.jsx` 根节点。
   - 在 `mobile-ui.css` 增加悬浮条、下载中心、中断提示样式，适配安全区与旋转。
3. **商店接入**
   - `Stores.jsx`：52java、Flash 商店、直链 SWF 在 server 模式走管理器；按钮显示百分比。
4. **运行时接入**
   - `J2MEPlayer.jsx` 注入下载桥，`classes.jar` 预取走管理器。
   - `runtime/j2me/kernel/libs/load.js` 优先使用桥，`pnpm j2me:build` 重建 `bld`。
   - `MrpPlayer.jsx` 预下载为 Blob URL。
5. **服务端 Range**
   - `apps/server/src/assets/assets.module.ts`：静态资源 Range/206/If-Range。
   - `apps/server/src/java/java.module.ts`、`flash/flash.module.ts`：转发 Range 并透传 206。
   - 服务端测试补充。
6. **加载层修复**
   - `runtime/j2me/style/main.css`：`#display` 定位与百分比宽度。
   - 检查 React 启动层与 MRP 加载层。
7. **验证**
   - `verify-downloads.mjs`：真实浏览器中的暂停/刷新/续传与浮层宽度。
   - `pnpm test:web`、服务端测试、构建、`verify:runtime-sheets`、`verify:runtime-saves`。
8. **交付**
   - changeset、文档、冷启动 review + validation、PR。