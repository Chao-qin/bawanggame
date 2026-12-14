# 游戏链接一键直达与桌面快捷方式

## 目标

1. 分享的游戏链接在接收方没有该游戏时，自动从链接携带的来源下载、安装，再进入游戏；不再直接显示运行时失败。
2. Web 端每次打开至少展示一次 App 下载引导，理由随机、不遮挡操作、可立即关闭。
3. App 内可为任意游戏创建桌面图标：图标为游戏封面 + 右下角小潮霸王角标，标题为游戏名；点击图标直接进入该游戏。
4. 分享链接与桌面快捷方式都复用同一条 play 路由，退出游戏后回到大厅。

## 链接格式

在现有 `/play/:kind/:file?tab=&name=&local=` 上增加来源字段：

| 字段 | 含义 |
| --- | --- |
| `src=jar` | 服务器 `games/jar` 里的 Java 游戏，直接播放 |
| `src=store&id=<id>` | 52java 商店游戏，缺失时走 `/__52java/download` 安装 |
| `src=flash&code=<code>` | Flash 商城游戏，缺失时走 `/__flash/download/<code>` 安装 |
| `src=swf&url=<https地址>` | 直链 SWF，缺失时按地址下载 |
| `src=bundled` | 随站点/安装包提供的 Flash 游戏 |
| `src=mrp` | 冒泡游戏（运行时自行下载） |
| `local=1` | 本机副本；没有来源时只校验本机是否存在 |

分享链接不带 `local=1`。普通站内跳转仍带 `local=1`；如果同时带有 `id`、`code` 或 `sourceUrl`，地址栏里的链接也可被恢复。

## 直达流程

`App.jsx` 在挂载播放器前调用 `ensureDirectGame`：

- 先查本机（Java 用 `LocalJars`，Flash 用 `flash-local` 的 `dedupeKey`）。
- 缺失时按来源下载；下载仍走统一的串行队列，进度显示在直达页，刷新后还可续传。
- 安装成功后路由切换为 `local=1`，再进入大厅 + 游戏的既有直达入口，退出可正常返回大厅。
- 无来源的本机链接、失效编号、下载失败都显示可操作的说明页（重试 / 返回大厅），不把错误交给运行时。

旧链接没有 `src` 时：服务器 JAR、内置 Flash、MRP 仍按原逻辑直接播放；本机链接若带 `id`/`sourceUrl` 会自动推断来源，否则给出解释。

## App 下载引导

`AppDownloadGuide` 只在浏览器页面出现（App、已安装 PWA 不显示）。大厅用底部卡片（在手机底部页签上方，不遮挡页签）；游戏中、直达下载页和键盘/后台等子页用顶部居中胶囊（大厅已显示过本次打开就不再出现），胶囊本身不接收触摸（只有按钮可以点），12 秒后自动收起；首次出现延迟 2.4s/7s，关闭后本次打开不再出现，刷新/重新打开会再次出现。文案从 8 条真实理由中随机选择，第一条强调“游戏链接一点就进”。

## 桌面快捷方式

Web 端在游戏菜单显示「添加到桌面」（仅 App 内、且原生模块存在时）：

1. `game-shortcut.js` 尽量用 Canvas 合成 256px 图标：游戏封面 + 右下角品牌角标；远程图片无 CORS 时把地址交给原生。
2. 原生 `XiaochaoShortcut` 用 `ShortcutManager.requestPinShortcut` 请求放置图标；桌面不支持固定时退化为长按应用图标的动态快捷方式。
3. 快捷方式 Intent 为 `xiaochao://open?route=%23/play/...`，`MainActivity` 在 `onCreate`/`onNewIntent` 中取出路由。
4. `XiaochaoLaunch` 在 React 挂载前缓存初始路由；冷启动把它放进首次 WebView 地址的 hash，运行中收到的新 Intent 通过页面事件 `xiaochao:launch` 交给 React Router，绝不直接写 `location.hash`——否则会绕过游戏退出确认与存档刷新。页面处理后再向宿主回 `launch.handled`（带 `at`），宿主未收到回执时重发。
5. 已在同一游戏内时再次点击快捷方式不重复导航；若停在直达失败页则重试，顶层或运行时 iframe 的运行失败页都会重新加载。切到另一个游戏时先关闭已打开的设置/键盘浮层，再走退出确认；确认后完成存档刷新并替换旧游戏历史，返回大厅后不会又回到已退出的游戏。冷启动路由保留到页面真正加载成功，首次加载失败重试时仍会进入目标游戏。

## App Links

Manifest 为 `https://bawanggame.asia` 增加 `autoVerify` 的 `VIEW` intent filter，并为 `xiaochao://` 自定义 scheme 增加过滤器。服务端在 `/.well-known/assetlinks.json` 返回包名与发布证书 SHA-256；证书可用 `ANDROID_CERT_SHA256` 覆盖。验证通过后，分享的 https 链接会直接打开 App。

## 不可破坏的行为

- 站内从大厅进入游戏仍走「大厅 + 游戏」历史，退出确认、保存刷新、下载球和并发下载队列不变。
- 原有不带来源的直达链接继续播放服务器 JAR / 内置 Flash / MRP。
- App 内不显示下载引导；桌面快捷方式不改变 App 原有启动页和返回键行为。
- 分享/快捷方式只使用公开的游戏名、封面和来源地址，不包含本机文件内容或用户标识。

## 验收

- `pnpm test:web`、`pnpm --filter @xiaochao/server test`、`pnpm mobile:typecheck`。
- `pnpm build` + 本地 Node 服务 + `pnpm verify:direct-links`：引导出现/关闭/再次出现，商店 JAR 链接自动下载并进入，直链 SWF 自动下载并挂载播放器，无来源链接给出说明，游戏菜单出现「复制链接」。
- Android：release APK 构建成功；`aapt2` 检查 https/custom-scheme intent filter；模拟器安装启动、快捷方式放置成功（图标含角标）、点击快捷方式日志显示直接进入 play 路由。真机与 App Links 线上校验需在证书/域名部署后单独确认。
