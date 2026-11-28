# Flash 播放器：升级 Ruffle 0.8.0 与画面修复

## 1. 任务约定

| 项 | 内容 |
|---|---|
| 目标行为 | Flash 播放器使用 Ruffle 最新稳定版 0.8.0；SWF 按自己的舞台背景色显示；使用设备字体（`_sans`、`_serif`、宋体等未嵌入字体）的中文文本能显示 |
| 修改范围 | `@ruffle-rs/ruffle` 版本；Ruffle 资源的复制、打包、移动端资源校验和服务端长缓存规则；`FlashPlayer.jsx` 的 Ruffle 配置；新增中文字体资源 `runtime/flash/fonts/` |
| 不可破坏 | Flash 库、商城、本机 SWF 的启动与退出；键盘 / 手柄 / 屏幕按键输入；画面缩放；退出时停止声音和释放播放器；J2ME / MRP 运行时 |
| 验收 | 见第 5 节 |

## 2. 调试发现

在 worktree 构建后用浏览器实测内置游戏、Flash 保存计划商城游戏和两个自制测试 SWF：

| 编号 | 现象 | 原因 | 处理 |
|---|---|---|---|
| 1 | 白底动画（如「北京的梦想」）上的黑色文字看不见 | `FlashPlayer.jsx` 给 Ruffle 传了 `backgroundColor: '#05070a'`，覆盖了 SWF 的 SetBackgroundColor | 不再传 `backgroundColor`；舞台外的留白仍由播放器元素的深色背景填充 |
| 2 | 设备字体文本中的中文整段不显示，`_sans` 字段只剩拉丁字母 | Ruffle 自带的默认设备字体是只有拉丁字形的 Noto Sans；0.8.0 和当前 master 都未解决 | 附带 Noto Sans SC 子集，通过 `fontSources` 注册，并把 6 个默认字体槽都指向它（见第 3 节） |
| 3 | Screen Video 内嵌视频逐帧报 `Missing reference frame` | Ruffle 0.7.1 的视频帧预加载问题 | 升级到 0.8.0 后不再报错，画面正常 |
| 4 | 升级前后的资源布局不同 | 0.8.0 的自托管包改为 esbuild 构建，只有 `ruffle.js` 和 2 个 `ruffle_web*.<hash>.wasm`，没有 `core.ruffle.*.js` | 复制脚本、`pack-site.sh`、移动端资源校验和服务端 `HASHED_RUFFLE` 按新布局更新；`RUNTIME_VERSION` 升到 `20261128-3` |

MP3、ADPCM 音频在 0.7.1 和 0.8.0 中都能正常解码输出（测量 AudioBuffer 的 RMS 非零）。

## 3. 中文设备字体

- Ruffle 解析 `_sans` 等默认字体名时只取 `defaultFonts` 中第一个能找到的字体，不会按字形逐个回退，所以需要一份覆盖中文的字体放在首位。
- 未嵌入且未知的字体名（宋体、微软雅黑等）找不到时，Ruffle 回退到 `_sans`，因此同样使用这份字体。
- 没有改用 `deviceFontRenderer: 'canvas'`：该模式能用系统字体画出宋体等具名字体，但 Ruffle 在该模式下跳过 `setup_fonts`，`defaultFonts` 和 `fontSources` 都不生效，`_sans` 仍是只有拉丁字形的 Noto Sans。
- 字体为 Noto Sans SC Regular 的子集（GB2312 全部汉字、Big5 常用字、ASCII、Latin-1、常用标点和全角字符），2.1 MB，OFL 1.1。生成方法见 `runtime/flash/fonts/README.md`。
- 地址带 `?v=RUNTIME_VERSION`，服务端按长缓存返回，只在首次启动 Flash 时下载。

## 4. 未处理的上游限制

| 限制 | 影响 | 说明 |
|---|---|---|
| canvas 渲染器不支持 `BitmapData.draw` | 没有 WebGL / WebGPU 的设备上，使用该 API 的游戏（如「原子对称」）画面错误 | Ruffle 0.8.0 仍未实现；有 WebGL 的设备不受影响 |
| 软件渲染时 Ruffle 弹出「硬件加速已禁用」提示 | 渲染适配器为 CPU 时，第一次悬停 / 点击会弹出提示并被提示吃掉 | 0.7.1 已存在；上游行为，未屏蔽 |
| MochiAds 域名被 Ruffle 默认拦截 | 内嵌 MochiAds 的游戏跳过广告加载 | 上游默认行为，游戏可继续 |

## 5. 验证

| 项 | 方法 | 结果 |
|---|---|---|
| 背景色 | 「北京的梦想」（SWF 背景 `#FFFFFF`）截图 | 修复前舞台为 `#05070a`、黑字不可见；修复后白底，「我们共… 更快 更高 更强」可见 |
| 中文设备字体 | 自制 SWF：`_sans`、`宋体`、`_serif` 三个动态文本框 | 0.8.0 默认配置：`_sans`/`_serif` 只剩拉丁字母、宋体整行缺失；修复后三行中文完整 |
| 音频解码 | 自制 SWF 内嵌 MP3 + ADPCM，`StartSound` 播放，统计 AudioBuffer RMS | 0.7.1 / 0.8.0 均非零（最大 0.22） |
| 视频解码 | 自制 SWF 内嵌 60 帧 Screen Video | 0.7.1 逐帧报错；0.8.0 无报错，帧间画面变化 |
| 退出清理 | 运行中退出、加载中退出，统计退出后 AudioBufferSourceNode 启动次数 | 退出后不再增加，AudioContext 为 `closed`，页面无残留 `ruffle-player` |
| 回归 | Fruit Madness、Star Catcher 与 4 个商城游戏启动截图；Fruit Madness 点击 START、方向键移动 | 全部正常渲染；输入正常 |
| 启动耗时 | 有 / 无字体请求各 2 轮（冷 / 热缓存）测量到 `loadedmetadata` 的时间 | 差异在噪声范围内 |
| 资源与缓存 | `curl -I` wasm 与字体 | `application/wasm` / `font/otf`，均为 `immutable` 长缓存 |

测试环境：开发机 Chrome 148，无 GPU；WebGL 结果来自 SwiftShader（`--use-angle=swiftshader`），canvas 渲染器结果来自无 WebGL 的 Chrome。未做 Android 真机与 APK 验证。

## 6. Review 记录

审查模型：`anthropic/claude-opus-5-5`（冷启动子 agent，只读，默认 reasoning，上下文 < 300k）。

### R1

| Pass | 级别 | Finding | 处理 |
|---|---|---|---|
| diff | P3 | `.otf` 不在 gzip 列表，字体按原始 2.1 MB 发送（gzip 仅省约 14%） | 记录，未改：只在首次启动下载一次，之后长缓存 |
| feature audit | P1 | Docker 构建上下文不含 `runtime/flash/fonts`（`.dockerignore` 白名单、Dockerfile build 阶段都没有），`pnpm build` 的复制脚本找不到字体而失败 | 已修：`.dockerignore` 放行 `runtime/flash/fonts/**`，build 阶段复制该目录；Docker 冒烟检查两个 wasm（MIME、长缓存）和字体（MIME、OTTO 头） |
| feature audit | P3 | Docker 冒烟只检查 `ruffle.js` | 同上，已补 |
| feature audit | P3 | `pack-site.sh` 会把字体复制两次（`public/` 已含） | 记录，未改：与现有 Ruffle 文件的复制方式一致，无副作用 |
| validation | P2 | 字体在 `build()` 前串行下载，首次启动只在本机测过 | Chrome CDP 模拟 Fast 4G（9 Mbps、60 ms）、清空 HTTP 缓存与 Cache Storage，Fruit Madness 冷启动到 `loadedmetadata` 各 3 次：带字体 3802/3450/3254 ms，不带 3525/2789/3666 ms，中位数差约 −75 ms，未见可测差异。模拟环境与真实弱网可能不同，列为残余风险 |
| validation | P2 | Android APK 未验证 | 开发机无 Android SDK / adb，无法执行；列为未验证项 |

R1 的 validation 尚未返回时，已按用户要求并行修复已确认的 P1。

Docker 冒烟（`node scripts/verify-web-docker.mjs`）：镜像构建成功，新增的 wasm 与字体检查通过；脚本随后在 `/maopao/hall/manifest.json` 断言失败（期望 `[]`，镜像返回 565 个 MRP 游戏）。该断言与 Dockerfile 的 MRP 目录打包都来自 main（`39bac83` 起），与本次改动无关，未在本 PR 处理。

## 7. 残余风险

- 未做 Android APK 安装启动、真机、iOS 验证；Android WebView 中 2.1 MB 字体解析的内存与低端机 FPS 未测量。
- 只测了 CPU 渲染适配器（SwiftShader、canvas），没有硬件 GPU 的 WebGL / WebGPU 结果。
- 部署时仍开着的旧页面会继续请求旧版 `ruffle.js`，刷新后恢复。
- 字体子集外的字符（韩文、生僻字）仍不显示；第 4 节的上游限制不变。
