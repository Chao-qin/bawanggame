# 冒泡下载与运行时状态提示

> 状态：R1 实施
> 目标：冒泡游戏从公共镜像可以正常下载并启动；启动/失败提示与站点视觉一致，并且不再被下载球或装 App 提示遮挡。

## 1. 问题

1. 多款未随包的冒泡游戏下载失败，错误为 `下载内容不完整（实际/目标）`，例如 `143582/141511`。
2. 下载中心保留失败任务，进度条 100%，字节数显示为实际值大于目标值，无法继续。
3. 启动中的页面只显示一个裸的 `正在启动游戏…` 和游戏手柄；失败时是红色描边方框，和站点其它卡片不协调。
4. 强制横屏启动时，装 App 的胶囊提示跟着整页旋转，盖在启动/失败画面上。

## 2. 根因

- 未随包的 MRP 游戏从 `https://vmrp.github.io/public/mrps/` 跨域加载。GitHub Pages 对 `Accept-Encoding: gzip` 返回 `Content-Encoding: gzip`，`Content-Length` 是压缩后大小（例如 141511），而浏览器 `fetch` 已经解压，实际读出 143582 字节。
- CORS 只暴露 safelisted response headers：`Content-Length` 可见，但 `Content-Encoding`、`ETag`、`Vary`、`Content-Range` 不可见。`downloads.js` 把可见的压缩长度当成文件大小，随后按解压后的字节数校验，必然判定“不完整”。
- 同一原因导致 `Content-Range` 不可见；跨域镜像的 CORS 预检也拒绝 `Range` 请求，所以中断后按 `Range` 续传会直接请求失败。

## 3. 修复

### 3.1 下载

- 只有同源、且没有 `Content-Encoding` 的响应，才使用 `Content-Length` 作为文件大小和完整性校验；CORS 响应（`response.type === 'cors'`）不再信任这个值。
- MRP 的目录项本来就带 `size`。`resolveMrpSource()` 返回 `{ url, size }`，`MrpPlayer` 把它作为 `total` 传给下载队列；目录大小替代压缩长度，成为跨域下载的真实总量。
- `start()` 收到调用方的 `total` 时，会修正历史失败任务里由压缩长度写下的错误总量；已经完整保存在 IndexedDB 的历史任务因此可以直接完成，不必重新下载。
- 跨域部分下载先尝试 `Range`/`If-Range`：支持 CORS+Range 的镜像继续续传；预检失败（`TypeError`）或 206 的 `Content-Range` 不可见时才回退一次完整 GET，回退成功下发后才丢弃已存分块，避免离线重试丢掉可续传数据。
- 下载失败仍保留可重试状态；错误文案改为玩家可读的「下载没有完成，请检查网络后重试」，原始字节数写入日志/错误 cause。

### 3.2 运行时状态

- `RuntimeLoading`：品牌标记放在柔和底板中，下面是一行文案和细进度扫光，不再只是裸图标和文字。
- `RuntimeFailure`：改为居中卡片：柔和危险色图标、标题「游戏暂时没有启动」、说明文字、主按钮「重试」和可选「返回大厅」。不再使用红色描边整个卡片。
- 帧内运行时（MRP/MRP iframe）通过 `postMessage` 把 boot/failure 状态发给父页面，父页面加 `runtimeFrameStarting` / `runtimeFrameFailed`。启动和失败期间隐藏装 App 胶囊与下载球，避免遮挡和强制旋转下的错位。
- iframe 内点击「重试」会整页重载，旧文档的 React cleanup 不会执行；父页面在收到新的 boot 或 ready 消息时主动清除 `runtimeFrameFailed`，避免恢复后装 App 胶囊一直不出现。
- 启动/失败标记在运行时卸载或切换游戏时清理，避免父页面残留状态。

## 4. 验收

- 单测：跨域 gzip 响应不被误判；调用方 total 修正历史失败任务；同源短响应仍报不完整；跨域先尝试 Range、预检失败或隐藏 Content-Range 时回退完整 GET 且保留分块；`resolveMrpSource` 返回目录大小。
- 浏览器：雷电1944、龙狼传、婚礼花饰大揭秘均能下载并进入游戏；失败卡片在 390×844 视口居中、无下载球/装 App 遮挡；启动卡片显示品牌、文案和进度。
- 回归：`pnpm test:web`、`pnpm build`、`pnpm typecheck`、`verify:app-contract`、`verify:direct-links`。
- 未验证：真实 Android/iOS WebView、真机下载；APK 构建需要 maopao vendor checkout。
