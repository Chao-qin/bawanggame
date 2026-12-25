# V2 升级执行计划（单 PR）

> 目标：在同一个 PR 内按 R1 蓝图推进 V2 主体功能；不发布版本。
> 设计来源：`docs/superpowers/specs/2026-12-14-v2-upgrade-blueprint.md`、`2026-12-14-v2-design-system.md`、`2026-12-14-v2-runtime-systems.md`、`2026-12-14-v2-netplay-design.md`、`2026-12-14-v2-compatibility.md`。

## 状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | V2 设计收口 126/126、Text/毛玻璃基础 | 已完成（PR #154，main `d38b6bb`） |
| P1 | 存档中心：统一包 v2、三运行时导出/导入、导入事务、自动备份、存档中心 UI | **已完成**：包/目录/适配器/UI/持久化快照/回滚；孤儿存档标记与单游戏槽位时间轴已补齐 |
| P2 | UI 系统化：SurfaceCard/ListRow/Chip/Badge/StateView/Layer、继续游戏、深层页面 L1–L3 | **已完成**：5 个原语 + 首页「继续游戏」+ 存档/设置/我的/公告/下载/设备/游戏详情/备份恢复深层页 + 键盘 L1–L2；同步码云备份已接入 |
| P3 | 运行时系统：DisplayHost/InputHost/KernelRegistry + 三运行时接入 | **已接入**：三玩家绑定 RuntimeHost；InputHost 路由键盘；Flash 画面盒由 DisplayHost 控制；J2ME/MRP 舞台覆盖已在 flag 后验证；默认切换仍待真机矩阵 |
| P4 | 联机：J2ME `/__bt` 大厅；Flash `/__play` 共享控制 | **已完成**：J2ME 大厅；Flash 房主视频+音频推流、客人画面与声音、按键 DataChannel、审批/移出/断线、60s 保活；生产 TURN 需部署 `TURN_URL`/`TURN_SECRET` |
| P5 | 新平台：HTML5 + 一个 libretro 核心 | **已完成**：HTML5 独立 origin/CSP 与存档桥完成；libretro 用自托管 EmulatorJS + FCEUmm 运行，启动/输入/电池存档/存档中心/退出已浏览器验证 |

### HTML5 独立 origin（2026-12-15）

- 主站设置 `HTML5_PORT` 后额外监听游戏 origin；`HTML5_ORIGIN` 写入 `/__html5` 的 `X-Html5-Origin`，播放器据此把 iframe 指向独立 origin。未配置独立 origin 时，同源回退帧仍用 opaque sandbox；只有设置 `SITE_URL`/`RENDER_EXTERNAL_URL` 时才附加 CSP，绝不反射请求 Host。
- 游戏 origin 只服务 `/html5-games/` 与 `/html5/bridge.js`，返回 CSP（`default-src 'none'`、脚本/样式仅 self、`connect-src 'self'`、`base-uri 'none'`、`form-action 'none'`）、`nosniff`、`no-referrer`。
- 独立 origin 下 iframe 保留 `allow-same-origin` 让游戏使用自己的站点存储，但与主站跨源；同源回退仍使用无 `allow-same-origin` 的 opaque sandbox。

### 游戏详情与备份页（2026-12-15）

- `#/games/:platform/:gameKey`：按存档目录聚合一个游戏的槽位、总大小、最近时间，并链接到存档时间轴。
- `#/backup`：导出全部存档为统一包、导入预览/跳 newer / 回滚快照、最近备份时间；明确标注账号云备份为 V2.1、当前未接入，不伪造上传状态。
- 存档包平台列表补上 `html5`，HTML5 存档现在可以进入统一导出/导入包。

### Flash 共享数据面（2026-12-15）

- 房主在 Flash 游戏内点「共享」创建 `/__play` 房间；Ruffle 画布经 2D mirror 以 30fps 推流，每个获批客人一条 `RTCPeerConnection`。
- 客人收到视频后，键盘事件经 `xiaochao-keys` DataChannel 回到房主，再注入 Ruffle；房主可移出客人，断线会清理连接。
- 默认 ICE 使用公共 STUN；服务端 `/__ice` 支持 `ICE_SERVERS` JSON，或 `TURN_URL` + `TURN_SECRET` 按 RFC 5766 REST 生成短时 TURN 凭据（默认 10 分钟，`TURN_TTL_SECONDS` 可调），也兼容旧的 `TURN_USERNAME`/`TURN_CREDENTIAL`。TURN 简写会同时保留默认 STUN，coturn 故障时仍可走 P2P。房主每次批准客人和客人接受 offer 前都会刷新 ICE 配置。
- 音频：在 Ruffle 创建音频图前包装 `AudioNode.connect`，把接到 destination 的节点同时接到 `MediaStreamAudioDestinationNode`，音频轨与视频轨放进同一个 MediaStream 推给客人。
- Flash 渲染改用 Ruffle canvas 后端，保证 `captureStream` 可读；`verify:flash-local-save` 仍然全 PASS。

### libretro 浏览器宿主（2026-12-15）

- 浏览器宿主采用自托管 EmulatorJS 4.2.3（`@emulatorjs/emulatorjs`）+ `@emulatorjs/core-fceumm`；`scripts/stage-emulatorjs.mjs` 在 dev/build 前把前端、核心的四个变体（含 WebGL2/thread）与 `cores/reports/fceumm.json` 复制到 `apps/web/public/emulatorjs/data`，生成物不提交。首次启动不再回退 `cdn.emulatorjs.org`。
- `runtime/libretro/libretro-runner.html` 是与主站同源的跑步器；只通过 `postMessage` 暴露 `ready`/`sram`/`state` 三种消息，主站不直接读取核心内存。
- `LibretroPlayer` 持有每个 ROM 的电池存档与即时存档（localStorage），启动后回填，运行时每秒取一次电池存档；退出时再写一次。
- `#/library/libretro` 与 `#/play/libretro/:file` 已开放；直接链接刷新会重新启动并恢复存档。存档中心把 libretro 电池存档作为 `libretro` 平台纳入统一列表、导出与导入。
- 旧的 RetroKit 预构建内核仍不可用（`callMain` 退出黑屏）；本实现绕开该构建，不删除 Node 合同验证 `pnpm verify:libretro-core`。

浏览器验证（390×844 设备视口，headless Chrome）：

- 启动 1 s 内进入游戏，canvas 390×778。
- 按 A 后电池存档 `[0,0] → [1,0]`，localStorage 写入 `AQAAAAAA` 与时间戳。
- 刷新直接链接后重新启动，读回 `[1,0]`；再按 A 变为 `[2,0]`。
- 存档中心显示 `libretro · 1 槽 / 电池存档 / 2026-12-15 03:20 / 1 个文件`；退出后 iframe 卸载、存档保留。
- EmulatorJS 前端为 GPL-3.0；当前按自托管方式使用，若后续以非 GPL 方式分发站点需要重新评估宿主或核心许可。

### Android（2026-12-15，模拟器）

- `pnpm mobile:prepare-web` 把构建后的 `public/`、运行时与游戏打进 APK 资源；`verify-web-assets` 现在要求 `libretro-runner.html`、`emulatorjs/data/loader.js`、`emulatorjs/data/cores/fceumm-wasm.data`、`libretro-games/manifest.json` 与测试 ROM 存在。
- 内嵌包没有 Node 服务，`games.js` 在 `host=rn` 时从 `/libretro-games/manifest.json` 读取 libretro 目录；桌面仍走 `/__libretro`。
- 验证环境：`xiaochao-api35` AVD（Android 15，GeckoView），`app-release-unsigned.apk` 用 debug keystore 签名后 `adb install`。
- 结果：APK 安装并启动；底部出现「经典主机」；列表显示「输入与存档测试 16 KB」；启动后 GeckoView 内 EmulatorJS 渲染画面与移动按键；按 A 后画面变化；退出再进入恢复同一进度；存档中心显示 `libretro · 1 槽 / 电池存档 / 2026-12-15 03:29 / 8 KB`。
- 真机尚未验证：当前 `adb devices` 无真实设备，只有模拟器结果；GeckoView 真机的音频、全屏旋转与性能仍需补测。

## R1 findings 与修复

| 级别 | 问题 | 修复 |
|---|---|---|
| P2 | `/__play` TTL 不随活动续期，且同 code 新房可能被旧计时器关闭 | `playTouch` 清除并重排计时器；`playCloseRoom` 校验 `playRooms.get(code) === room`；`PLAY_TTL_MS` 可在测试中缩短 |
| P2 | `/__ice` 下发长期 TURN 凭据 | `TURN_SECRET` 走 HMAC-SHA1 REST 短时凭据；前端每次建 peer 前刷新；静态凭据仅作旧部署兼容 |
| P2 | EmulatorJS 只 stage 一个核心，首次启动回退 CDN，离线 APK 失败 | 复制核心包全部 `.data` 与 `cores/reports/fceumm.json`；`verify-web-assets` 逐项校验；断网首启验证通过 |
| P3 | 同源 HTML5 回退无 CSP | `/html5-games/` 与 `/html5/bridge.js` 下发显式 host/path CSP；沙箱 opaque origin 下仍可加载桥 |
| P3 | Flash 音频钩子不卸载 | `uninstallFlashAudioCapture` 恢复 `AudioNode.prototype`、停止轨道；Flash 卸载时调用；退出清空按键桥 |
| P3 | 导入回滚残留新槽 | 快照记录本次新建槽的身份；回滚先还原旧槽，再删除新建槽；仅新建槽的导入也可回滚 |
| P3 | 导入预览把替换同时算进 apply/skip | report 改为 apply + overwrite；skip 只含真正跳过的槽 |
| P3 | `/collect` 不接受 html5/libretro | 服务端 kind 白名单补齐并加测试 |
| P3 | J2ME 密码错误/重复建房静默关闭 | `/__bt` 先发 `err`（`pass`/`exists`/`full`）再关闭；前端显示具体原因 |
| P3 | 未编码多段 gameKey 的游戏详情显示全部存档 | 缺少 platform/gameKey 时显示「游戏链接不完整」，不查询目录 |
| P3 | 直接链接返回键需两次 | 复核为退出确认层：第一次返回弹出「退出当前游戏？」，确认后回到列表；未改行为，记录为设计行为 |

## R2 findings 与修复

| 级别 | 问题 | 修复 |
|---|---|---|
| P2 | `/__bt` 发 `exists/pass`，随包 `bld/bt.js` 只认 `taken/badpass`，APK 显示英文键 | 服务端改回 `taken/badpass`；Web 与 `bt.js` 同时接受新旧键；`RUNTIME_VERSION` 升级 |
| P3 | BackupPage 不记录/不回滚仅新建槽 | 抽出 `save-import.js`，两个导入入口共用 created 快照与回滚 |
| P3 | Flash 音频在渲染期安装，原位重挂后失效 | 安装移入启动 effect，与 cleanup 成对 |
| P3 | `/__play` TTL 只由信令刷新，纯数据面 30 分钟被关闭 | 房主每 60s 发送 `keepalive`，服务端按任意已认证消息续期 |
| P3 | HTML5 回退 CSP 反射 Host | 仅使用 `SITE_URL`/`RENDER_EXTERNAL_URL`；无配置时不发 CSP，保留 opaque sandbox |
| P3 | `TURN_URL` 简写丢弃默认 STUN，TURN 故障时 ICE 卡死 | 返回 `[默认 STUN, TURN]`，并补测试 |
| P3 | `/__ice` 匿名签发短时凭据 | 已降为短时凭据；限流/房间绑定登记为后续任务 |

### R3 修复

| 级别 | 问题 | 修复 |
|---|---|---|
| P2 | 备份页在全槽跳过的导入上仍可确认，`beforeApply` 收到空 plan 后创建空快照并抛错 | 确认按钮按 `plan.apply.length` 禁用；`beforeApply` 对空 plan 直接返回；实测第二次导入显示「将导入 0 个」且按钮禁用、无错误 |
| P2 | APK 内 HTML5 标签请求 `/__html5` 404 | build 时打包 `html5-games`、`html5/bridge.js` 并生成 manifest；RN host 读内嵌清单；`verify-web-assets` 校验；模拟器断网实测列表、启动与存档恢复 |

### R3 validation 证据（2026-12-15）

- Web：全部 7 个游戏/商城 tab、存档中心、备份、设置、我的、公告、下载、设备、联机、Flash 共享、游戏详情与直链均渲染；HTML5 桌面存档 3 → 退出重进 +1 次 → 4。
- APK（API 35 模拟器，非真机）：`html5-games/manifest.json`、demo、`html5/bridge.js`、四个 FCEUmm 变体、reports、libretro ROM/manifest/runner、`bld/bt.js` 新旧键均在包内；飞行模式下列表 → 启动 → 点击计数 2 → 退出重进恢复 2；经典主机离线启动、A 键计数 0→1、退出重进恢复 1；logcat 无错误。
- 网络：`/__ice` 返回默认 STUN + 600s TURN REST 凭据，credential 重算一致且不含 secret；无 TURN 时仅 STUN；`SITE_URL` 下 HTML5 回退带 CSP，无 `SITE_URL` 时无 CSP；断网列表给出明确失败提示。
- 性能：Flash 共享同机 loopback 5.04s 131 帧 ≈ 26 FPS（headless SwiftShader，不代表真机/硬件浏览器）。
- 测试：`pnpm test` 服务端 146、Web 547 全通过。
- 仍缺：真实 Android 设备、iOS、真实 coturn 中继、真机性能；桌面无 WebGL2 的 headless libretro 仍会因 SwiftShader `GLctx` 失败（环境相关，Android 正常）。

### 收尾补齐（2026-12-15）

- 备份包开始携带可移植设置（主题、材质、键位方案、画面模式、震动、上次平台），导入后立即应用主题并提示。
- `SyncStore` 增加全站总字节上限 `SYNC_TOTAL_BYTES`（默认 2 GiB），超过返回 507 `storage_full`；客户端映射可读文案。
- MRP 自动备份改为带时间戳的槽位，真正轮换保留 3 份。
- `compose.yaml` 增加 `cloud-backups` 卷；README 补充总配额变量。
- WebKit（Playwright iPhone 13）逐路由冒烟：home/discover/search/library/saves/me/settings/backup/game-detail 无 JS 异常、无横向溢出；WebKit 内创建同步码并上传成功。
- 修复 SubPage 在路由切换时 `ref.current` 为空导致的 WebKit 异常。
- Docker 内实测 16 MiB 备份上传 201。
- 验证：web 570、server 162 通过；typecheck/build 通过；`verify:app-contract` 18/18。

### 全局 V2 审查与补强（2026-12-15）

- Banner：首页/发现 3 张幻灯，6s 自动轮播、圆点/箭头、滑动、悬停与聚焦暂停、减少动效停用；封面作为幻灯主视觉。
- 主题补齐 AMOLED 与高对比（共 6 套），高对比强制纯色；导航选中态改用主题 token，修复复古主题低对比。
- 桌面 ≥1024px：190px 左侧导航栏 + 统一 1028px 内容列，移除桌面浮动底栏；搜索网格自适应 5 列。
- 游戏详情：封面 Hero、简介/存档/操作 tabs、无存档时「开始游戏」；我的：页面标题、云备份主卡、箭头行；设备/备份页去重复标题。
- 公告中心：全部/未读筛选、未读数、全部已读；铃铛图标替代喇叭。
- 游戏库：短平台 chips、移除重复标题与 emoji 栏目；设置移除不可操作的占位行。
- 主要控件命中区 44px：平台 chips、存档筛选、设置芯片、商店按钮、详情返回、轮播圆点。
- 冷启动深链返回固定父级（设置/设备/备份/公告/下载 → /me）。
- `compose.yaml` 增加可选 `turn` 服务（3478 + 49160-49200 端口、短时凭据），README 补充自托管步骤。
- 用两个 Chrome PeerConnection（`iceTransportPolicy: 'relay'`）验证真实中继：双方候选均为 relay/UDP，DataChannel 消息送达。
- 验证：web 570、server 162；typecheck/build；verify:app-contract 18/18；WebKit 0 异常；APK 重新安装。

### Review R3 修复（2026-12-15）

- 公告中心在首页/发现/我的可用（`shellPage` 判定，离开壳页关闭）；云备份无同步码时的创建/连接错误可见。
- 存档中心恢复 J2ME 槽按运行时期望写入 JSON 字符串，修复“提示成功但下次启动不生效”；新增编码回归测试。
- 存档中心 / 游戏详情向上返回改为 `replace` 或 `history.back()`，不再反复压栈导致返回死循环。
- Flash 恢复在无法推导 scope 时拒绝执行；导入时校验槽位与游戏匹配；MRP/IPA 导入过滤 `..` 路径。
- Compose 增加 `cloud-backups` 命名卷，容器重建不再清空云备份。
- 首页未导入本机游戏时显示正确来源；合并本机目录时复用封面 URL 并在卸载后移除。
- 已完成 rebase 到 `origin/main`（含 #157/#158/#159），冲突在任务 worktree 内解决。
- 验证：web 568、server 161 通过；typecheck/build 通过；`verify:app-contract` 18/18；Docker 构建成功且 400 KB 上传 201；APK 重新签名安装。

### Review R2 修复（2026-12-15）

- nginx 为 `/__sync` 单独放开 17 MiB body 与 60s body timeout；全局 256k 不再拦云备份上传。
- 云备份增加每同步码总字节配额（默认 3×16 MiB，`SYNC_ACCOUNT_BYTES`），超限返回 409 `account_full`；上传前先计算保留集合，拒绝时不留孤儿文件。
- `sweep()` 与上传/列表共享同一账号串行链，避免清理读到上传中途的索引。
- 浏览器/网页端同步码同样折叠 O→0、I/L→1；请求超时覆盖响应体读取；`createCloudAccount` 校验返回码。
- 平台 chips 补 `aria-current="page"` 与按压缩放；库/商城封面网格在桌面改为自适应多列，触屏仍两列；桌面 hover 有描边反馈。
- 手动验证脚本从旧 `.tabs/.tab` 迁到 `.bplusPlatforms button`；移除已删除的 App 下载引导与主题下拉检查；`verify:app-contract` 18/18 通过。
- 设置中的布局/密度/动效标注为自动项；首页 Hero 仅对 J2ME/冒泡显示“自动备份已开启”。
- nginx 配置私有网段 `real_ip`，避免平台代理后所有用户共用一个限流桶。
- 全量测试 553 通过，服务端 sync 13 项通过；typecheck、build 通过；APK 重新构建、签名并安装。

### Review R1 修复（2026-12-15）

- 搜索页与游戏详情页改为独立滚动容器（`height:100%` + `overflow-y:auto`），补顶部/底部安全区；搜到底、横屏详情均可滚动。
- 同步路由限流改为按 `method + 路由模板 + IP` 计数；下载/删除不同 `:id` 共用一个预算，新增创建打满与删除跨 id 测试。
- `SyncStore` 增加 `sweep()` 与每小时 unref 定时清理；90 天后无活动的账号目录会从磁盘删除，新增测试。
- 存档目录在 `list({ gameKey })` 统一二次过滤，Flash 兼容 `flash:<file>` 前缀；游戏详情不再显示同平台其他游戏的存档。
- 首页/发现/我的分别保存滚动位置，切换底栏不再继承上一页偏移。
- 安装包内隐藏云备份入口（本地静态服务没有 `/__sync`），网页版保留；云请求加 45s 超时与响应校验。
- 同步码归一化折叠 Crockford 易混字符 O→0、I/L→1；站点存储文案改为“站点存储占用”，不再把 0 MB 显示成 1 MB。
- 全量测试 553 通过；typecheck、build 通过；APK 重新签名并在模拟器安装启动。

### B+ 设计落地（2026-12-15）

- 默认导航改为 B+ 四入口：首页 / 发现 / 游戏库 / 我的；玻璃底栏、薄荷选中态，短横屏改为独立底栏行避免盖住 Hero。
- 首页：继续游戏 Hero（最近存档，无存档时回落第一款游戏）、今日一局、为你推荐 3 列封面架、最近游玩。
- 发现：本周精选 + 按平台浏览 2×2 色块 + 新上架 3 列网格；搜索：全局搜索、最近搜索、双列封面结果；游戏库：统计条 + 平台 chips + 双列封面卡。
- 游戏详情：从游戏菜单进入 `#/game/:kind/*`，全幅 Hero、平台/大小/来源、继续游戏与存档列表。
- 存档中心：本机空间环、全部/自动/手动筛选、分组卡片；我的：游客 Hero、存档/平台/已用统计与云备份入口。
- 设置：B+ 布局方案、密度、动效、主题/材质、键盘与存储分组；商城：双列封面卡 + 加入本机库。
- 顶栏收敛为搜索 + 公告两个入口，键盘/下载/主题移入「我的」与「设置」列表；「我的」保留下载手机 App 入口。
- 播放器：深色舞台 + 玻璃 HUD，游戏占满画面。
- 已在 390/430/768/1440 与 844×390 横屏验证无横向溢出；桌面首页列宽 760，底栏居中浮动。
- 用真实浏览器逐路由冒烟：home/discover/search/library/saves/me/settings/device/notices/downloads/backup/game-detail 全部渲染，0 个未捕获异常；搜索「黄金」命中黄金矿工。
- 已完成：播放器 HUD、通知/设备页 B+ 视觉、8 视口逐页对照。

### 云备份（同步码，2026-12-15）

- 后端 `apps/server/src/sync/`：`POST /__sync` 生成同步码；`GET /__sync` 列表；`POST /__sync/backups` 上传；`GET /__sync/backups/:id` 下载；`DELETE /__sync/backups/:id` 删除；`DELETE /__sync` 删除整个同步码。
- 同步码为 24 位 Crockford base32（120 bit），服务端只保存 SHA-256；`SYNC_DIR` 下每个同步码一个目录，元数据与包分开原子写。
- 限制：每个同步码保留最近 3 份，单包 16 MiB，90 天 TTL，按 IP 限流；服务端只校验包的外层结构与大小，不解析存档槽。
- 前端 `cloud-backup.js` + 备份页：生成/连接/复制同步码、上传当前存档、下载后走现有导入预览恢复、删除单份/整个同步码。
- `/__sync` 与 `/__ice` 已从 Service Worker 缓存排除，避免读到旧的云列表。

## Review 记录

| 轮次 | Pass | Reviewer | Base | Head | 结果 |
|---|---|---|---|---|---|
| R1 | diff | bailian-cli/qwen3.8-flash（low） | 7d0a0d3 | 4e51cdd | fix_required：3 P2 + 5 P3 |
| R1 | feature-audit | bailian-cli/qwen3.8-flash（medium） | 7d0a0d3 | 4e51cdd | fix_required：1 P2 + 3 P3 |
| R1 | validation | 待 R3 修复后执行（Android/WebView/网络/性能） | 7d0a0d3 | 4e51cdd | 未开始 |
| R2 | diff | bailian-cli/qwen3.8-flash（low） | 7d0a0d3 | 2a61a86 | fix_required：1 P2 + 5 P3 |
| R2 | feature-audit | bailian-cli/qwen3.8-flash（medium） | 7d0a0d3 | 2a61a86 | fix_required：1 P2 + 7 P3（含 TURN 丢 STUN） |
| R3 | diff | bailian-cli/qwen3.8-flash（low） | 7d0a0d3 | 21350e5 | 1 P2：空导入抛错；已在 ebd3862 修复 |
| R3 | feature-audit | bailian-cli/qwen3.8-flash（medium） | 7d0a0d3 | ebd3862 | 1 P2：APK 内 HTML5 标签 404；已修复 |
| R3 | validation | bailian-cli/qwen3.8-flash（medium） | 7d0a0d3 | e6b9f80 | **pass**：无 P0–P2；P3 为环境/既有问题 |

## P1 实施顺序

1. `save-package.js`：包 v2（`formatVersion`、一槽多文件、`files[].checksum`、profile/settings），旧 J2ME JSON 包兼容。
2. 运行时适配：
   - J2ME：复用 `Saves.exportText/importText`。
   - MRP：补 `export/import/copy`，自动槽 1 → 3。
   - Flash：补槽位 `export/import/copy`，host 前缀归一化。
3. `save-catalog.js`：统一行 `{platform, gameKey, gameName, slot, kind, at, bytes, format, formatVersion, files, capabilities}`；只读聚合，不复制第二事实源。
4. 导入事务：导入前快照、逐槽比较 `at`、staging、失败回滚、逐槽报告。
5. UI：存档中心列表、单游戏时间轴、导入预览、容量提示、孤儿存档。
6. 验证：三运行时“存档 → 退出 → 重进 → 读档”；导出 → 清站点数据 → 导入 → 读档；旧包不覆盖新槽。

## 不可破坏

- 现有三套存储 DB 仍是唯一事实源；不迁移、不双写。
- 旧槽、旧 J2ME 导出包、旧本地游戏备份继续可读。
- J2ME/Flash/MRP 的启动、输入、退出、自动备份行为零回归。
- 不改变现有路由；新增入口走 V2 导航。

## V2 缺口补齐（2026-12-15，issue #161–#177）

| issue | 内容 | 状态 |
|---|---|---|
| #161 | 本机昵称与头像编辑 | 完成 |
| #162 | 设备记录与同步码撤销 | 完成 |
| #163 | 关于、版本、许可、真实检查更新 | 完成 |
| #164 | 隐私说明、匿名统计开关、减少透明 | 完成 |
| #165 | 孤儿存档分组与槽位时间轴 | 完成 |
| #166 | B+ 安装引导卡 | 完成 |
| #167 | 收藏与想玩 | 完成 |
| #168 | 成就墙与一次性解锁提示 | 完成 |
| #169 | 游戏年报 | 完成 |
| #170 | 输入方案市场 | 完成 |
| #171 | 每周挑战 | 完成 |
| #172 | 游戏笔记 | 完成 |
| #174 | 合集与本地分享卡 | 完成（每日结果卡不做：产品没有每日计分结果，不伪造） |
| #175 | 潮汐值与贴纸 | 完成 |
| #178 | 每日一局：换一个、可见游玩计时、完成/连续、今日卡 | 完成 |
| #179 | 成就首批 9 项与功能蓝图对齐（含时长/夜间/平台/联机） | 完成 |
| #180 | 恢复本机游戏备份入口 | 完成 |
| #181 | 存档时光机：星标标签、分支、读档前快照、对比 | 完成 |
| #182 | 版本公告 Markdown 可读化 | 完成 |
| #183 | 真机与公网 TURN 验收脚本/手册 | 完成（公网执行仍需 #177 环境） |
| #184 | App 导航/页面布局重构，轮播接入 Embla | 完成 |
| #176 | 运行时设置逐页视觉验收 | 完成（390×844 / 844×390，四个页签） |
| #173 | 账号范围决策 | 完成：游客优先 + 同步码（见 `2026-12-15-account-scope-decision.md`） |
| #177 | 真机与公网 TURN 验证 | 阻塞：需要真实 Android/iPhone 与有公网 IP 的部署主机 |

## Flash 共享 WS 中继兜底（2026-12-16）

- `/__play` 同一 WebSocket 增加二进制媒体帧中继：房主发送 `1 字节 kind(1=JPEG) + 帧数据`，服务端只转发给已批准客人；单帧上限 256 KiB，带帧率/字节令牌桶与 guest 发送积压跳过。
- 同一 socket 增加客人按键消息 `{ t: 'key', action, code }`，服务端校验角色/字段/60 事件每秒限流后转发给房主；WebRTC DataChannel 可用时仍走 DataChannel。
- 房主在 WebRTC 失败、断线、5 秒未连接或浏览器无 `RTCPeerConnection` 时自动切换到 WS JPEG 画面 + WS 按键；WebRTC 恢复后切回并停止帧编码。WS 兜底只传画面与按键，不含声音，UI 明确提示。
- 验证：
  - `pnpm test:web`：649 pass / 0 fail。
  - `pnpm --filter @xiaochao/server test`：164 pass（24 files）。
  - `pnpm --filter @xiaochao/server typecheck`、`pnpm --filter @xiaochao/web build`：通过。
  - 无头 Chrome（390×844）双页实测：房主禁用 `RTCPeerConnection` 后创建房间、客人加入审批，客人收到 `img.flashShareVideo`（blob JPEG 390×778），客人发送 `KeyX` 后房主显示「按下 KeyX」并收到松开；房主面板显示 WS 中继提示。
  - 正常 WebRTC 路径回归：未禁用 `RTCPeerConnection` 时房主未出现 WS 中继提示，客人仍创建 `<video>` 并收到按键。
- 残余风险：WS 兜底无音频；公网 TURN、真机 iOS/Android 仍属 #177。
