# V2 升级执行计划（单 PR）

> 目标：在同一个 PR 内按 R1 蓝图推进 V2 主体功能；不发布版本。
> 设计来源：`docs/superpowers/specs/2026-12-14-v2-upgrade-blueprint.md`、`2026-12-14-v2-design-system.md`、`2026-12-14-v2-runtime-systems.md`、`2026-12-14-v2-netplay-design.md`、`2026-12-14-v2-compatibility.md`。

## 状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | V2 设计收口 126/126、Text/毛玻璃基础 | 已完成（PR #154，main `d38b6bb`） |
| P1 | 存档中心：统一包 v2、三运行时导出/导入、导入事务、自动备份、存档中心 UI | **核心已完成**：包/目录/适配器/UI/持久化快照/回滚；剩余孤儿存档、槽位时间轴 |
| P2 | UI 系统化：SurfaceCard/ListRow/Chip/Badge/StateView/Layer、继续游戏、深层页面 L1–L3 | **进行中**：5 个原语 + 首页「继续游戏」+ 存档/设置/我的/公告/下载/设备/游戏详情/备份恢复深层页 + 键盘 L1–L2；账号云备份（V2.1）待做 |
| P3 | 运行时系统：DisplayHost/InputHost/KernelRegistry + 三运行时接入 | **接入中**：三玩家绑定 RuntimeHost；InputHost 路由键盘；Flash 画面盒由 DisplayHost 控制；J2ME/MRP 舞台覆盖已在 flag 后验证 |
| P4 | 联机：J2ME `/__bt` 大厅；Flash `/__play` 共享控制 | **进行中**：J2ME 大厅完成；Flash 房主视频+音频推流、客人画面与声音、按键 DataChannel、审批/移出/断线已完成并验证；生产 TURN 需部署配置 |
| P5 | 新平台：HTML5 + 一个 libretro 核心（feature flag） | **进行中**：HTML5 独立 origin/CSP 与存档桥完成；libretro 的 Node 核心合同（FCEUmm + 自制 ROM）已验证，浏览器核心宿主仍被预构建内核运行时阻塞 |

### HTML5 独立 origin（2026-12-15）

- 主站设置 `HTML5_PORT` 后额外监听游戏 origin；`HTML5_ORIGIN` 写入 `/__html5` 的 `X-Html5-Origin`，播放器据此把 iframe 指向独立 origin。
- 游戏 origin 只服务 `/html5-games/` 与 `/html5/bridge.js`，返回 CSP（`default-src 'none'`、脚本/样式仅 self、`connect-src 'self'`、`base-uri 'none'`、`form-action 'none'`）、`nosniff`、`no-referrer`。
- 独立 origin 下 iframe 保留 `allow-same-origin` 让游戏使用自己的站点存储，但与主站跨源；同源回退仍使用无 `allow-same-origin` 的 opaque sandbox。

### 游戏详情与备份页（2026-12-15）

- `#/games/:platform/:gameKey`：按存档目录聚合一个游戏的槽位、总大小、最近时间，并链接到存档时间轴。
- `#/backup`：导出全部存档为统一包、导入预览/跳 newer / 回滚快照、最近备份时间；明确标注账号云备份为 V2.1、当前未接入，不伪造上传状态。
- 存档包平台列表补上 `html5`，HTML5 存档现在可以进入统一导出/导入包。

### Flash 共享数据面（2026-12-15）

- 房主在 Flash 游戏内点「共享」创建 `/__play` 房间；Ruffle 画布经 2D mirror 以 30fps 推流，每个获批客人一条 `RTCPeerConnection`。
- 客人收到视频后，键盘事件经 `xiaochao-keys` DataChannel 回到房主，再注入 Ruffle；房主可移出客人，断线会清理连接。
- 默认 ICE 使用公共 STUN；服务端 `/__ice` 支持 `ICE_SERVERS` JSON 或 `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL`，播放器启动共享前读取。
- 音频：在 Ruffle 创建音频图前包装 `AudioNode.connect`，把接到 destination 的节点同时接到 `MediaStreamAudioDestinationNode`，音频轨与视频轨放进同一个 MediaStream 推给客人。
- Flash 渲染改用 Ruffle canvas 后端，保证 `captureStream` 可读；`verify:flash-local-save` 仍然全 PASS。

### libretro 核心合同（2026-12-15）

- `pnpm verify:libretro-core` 用真实 FCEUmm 核心 + 自写 NES 测试卡带验证：256×224 启动、A 键写入电池 RAM、状态保存/恢复、reset 重新读取电池 RAM、卸载后带外部电池 RAM 重载继续。
- 浏览器宿主暂未启用的原因：RetroKit `cores-latest` 的 FCEUmm/Nestopia 预构建在内核 `callMain` 阶段退出并黑屏；EmulatorJS `.data` 包与适配器运行时（`window.EJS_Runtime`）不匹配。需要选定可用的浏览器内核构建，或改为服务端核心方案后再开放平台入口。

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