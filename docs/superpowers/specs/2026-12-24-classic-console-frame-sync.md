# 经典主机确定性帧同步与 Flash 确定性结论

> 配套：[联机大厅一级 tab、房间匹配与经典主机键盘](2026-12-24-netplay-lobby-and-console-keypads.md) · [联机系统设计](2026-12-14-v2-netplay-design.md)
> 状态：本轮实施并验证

## 目标

- 经典主机（libretro：NES / GB / GBC / GBA）新增确定性帧同步联机：各端本地运行同一核心与 ROM，只交换按键输入帧和周期状态哈希，不推视频流、不改 ROM。
- 联机大厅仍只列出共享控制（`stream`）房间；经典主机帧同步先进入独立房间页（`/frame-room`）：房主选择游戏创建房间、朋友用六位房间号申请加入、房主审批并在成员到齐后点「开始游戏」，所有人的设备一起进入同款游戏并接入同步会话。复用 `/__play` 房间与房主审批协议，游戏内「联机」面板保留为兼容入口。
- 明确 Flash（Ruffle）在本版本的确定性边界：不做帧同步，继续使用共享控制；给出实际探测证据与后续条件。

## 经典主机帧同步

### 内容一致性

- 房间以 `sync.content` 记录内容签名：`schema|system|core|runtime|coreBuild|romSha256`（小写，`|` 分隔）。
  - `runtime` 取 `/emulatorjs/data/version.json`，`coreBuild` 取 `/emulatorjs/data/cores/reports/<core>.json` 的 `buildStart`，`romSha256` 为 ROM 字节 SHA-256（本机 ROM 使用导入记录哈希）。
  - 房主建房与客人加入必须携带完全一致的签名；不一致返回 `err: mismatch` 并断开；帧同步房间缺少签名按不匹配处理。
  - 独立房间页加入时还不知道游戏内容，客人收到 `wait` 里的房间游戏信息后先在本地生成签名并通过 `check` 提交：房间页阶段即可发现本机缺少同款 ROM 或核心/内容版本不一致，服务端返回 `err: mismatch` 并把待审批申请以 `joinreq(cancel: true)` 从房主列表移除；进入游戏后的 `ready` 仍再次校验签名。
- 服务端 `/__play` 房间增加 `mode: 'frames' | 'stream'` 与 `game` 元数据（`file/name/local/system/tab/sha256`），大厅目录只广播 `stream` 房间。

### 逐帧锁步与输入

- staging 阶段向 EmulatorJS `emulator.js` 注入 `Module.__xiaochao = { pause, resume, step }`：持有原始 `MainLoop.runIter`，同步模式下暂停默认主循环并屏蔽内部 `requestAnimationFrame` 回调，由帧同步循环逐帧调用 `step()`。
- runner `?sync=1` 设置 `window.__XIAOCHAO_MANUAL_LOOP__ = true`；staging 阶段在核心 JS 中让 `safeSetTimeout`（Asyncify sleep / 残留主循环定时器）于同步模式下直接跳过，防止回调进入已暂停的运行时导致 WASM OOB，同时保留 EmulatorJS 自身定时器（启动检查、音频、UI）正常工作。同步模式跳过进入时的自动电池/即时存档恢复与周期性轮询；会话稳定推进至少 30 帧后才允许落盘电池与即时存档（tick0、重放中或分叉旧核心的 pagehide 不会写入，避免覆盖原单机存档）；重同步重载前关闭旧核心落盘，正常结束/失败且已稳定推进时 flush 当前进度。
- 帧同步核心必须从空白卡带 RAM 启动：`sync=1` 时 staging 过的 `GameManager.mountFileSystems()` 跳过 `/data/saves` 的 IDBFS 挂载与旧存档加载，避免双方本机旧电池存档污染确定性状态。
- 输入延迟 `INPUT_DELAY_FRAMES = 4`，输入以 RetroPad 12 键位掩码表示；房主与所有客人的按键按位或合并后统一作用于 port 1（所有机种一致，队友和房主共同控制游戏中的同一角色，单人 ROM 里队友按键也生效），port 2 保持空闲。
- 客户端以约 60Hz 步进；每个 tick 只有在本端排程与所有 peer 的输入都到齐后才推进（`createSyncBuffer.masksAt`）。
- 协议：房间页阶段 `launch`（房主开始后让所有成员进入游戏，服务端关闭新加入）与 `check`（客人内容预校验）；进入游戏后 `ready / sync-ready`、房主 `start / sync-start`、`input`、`hash`、`desync`、房主 `resync`、`sync-abort`；消息携带 `round`，旧轮次输入、哈希与 `desync` 会被忽略；只有本地哈希分歧会广播 `desync`，收到对端 `desync` 不再回传，避免高延迟下旧 `desync` 在重同步完成后再次触发循环。仅房主可 `start / resync`；客人尝试会被丢弃。已开始后新加入返回 `err: started`；把共享控制 `stream` 房间号输入帧同步入口返回 `err: notframes`；把帧同步房间号输入共享控制 `/flash-room` 加入页返回 `err: isframes` 并提示回到游戏内「联机」面板。服务端对帧同步消息做令牌桶限流，客户端拒绝超前当前 tick 超过 900 帧的输入/哈希，避免待处理缓存无界增长。

### 状态哈希与分叉恢复

- 每 30 帧采集一次核心状态摘要（对 `gameManager.getState()` 字节做双 FNV 哈希）并广播 `hash`；双方 tick 的哈希或长度不一致即判定分叉。
- 不使用 `loadState` 快照恢复（实测 `content_load_state` 在手动步进下不生效或行为异常）。恢复流程为：
  1. 房主在最近一次双方哈希一致的 tick 上递增 `round` 广播 `resync(tick, round)`；
  2. 所有端把 iframe 以新 `epoch` 重载为全新同步核心，并准备该轮输入窗口；
  3. runner 就绪后按已记录的历史输入从 tick 0 同步重放到 `resumeTick`，随后回到实时锁步；
  4. 新轮次中旧 `round` 的输入/哈希/`desync` 被丢弃，旧请求被取消；哈希请求失败或被取消时不会误触发失败；重同步有 20 秒总超时，超时或会话失败会清理房间/成员/在途请求并保留错误提示。
- 客人断开/被踢：服务端清理就绪列表并广播 `sync-ready`、`sync-abort` 与 `peers`，客户端暂停并提示成员已离开；房主面板提供「移出」按钮。开始前未就绪客人离开时，客户端在 `sync-ready` 与 `peers` 任一到达后都会按最新成员/就绪列表重新判断房主是否发 `start`。

### 界面

- `FrameRoomPage`（`/frame-room`）是开局前的独立房间页：房主从联机大厅经典主机游戏详情/创建房间进入，计算内容签名并创建房间；客人从大厅输入房间号或邀请链接进入，填写名字后申请加入、等待审批、在房间页本地校验同款 ROM/核心；双方显示游戏、房间号、成员列表（最多 4 人）与加入申请，房主可同意/拒绝/移出，成员到齐后点「开始游戏」，服务端向所有成员广播 `launch`，房间页把仍打开的 `/__play` WebSocket 移交给游戏页（`saveFrameRoomSession` / `takeFrameRoomSession`），游戏页直接以 `sync=1` 启动并进入锁步；离开游戏回到联机大厅而不是重新建房。
- 联机大厅「输入房间号」弹层只有一个「加入房间」动作（可填可选密码）：后端通过 `sync.probe` 返回房间类型后，自动进入对应的加入页并直接提交加入，不再让用户选择同步类型；邀请链接也复用同一加入页。界面文案统一为「联机 / 房间 / 创建房间 / 加入房间」，不展示「帧同步、共享控制、WebRTC、状态校验」等技术用语。
- `FrameSyncPanel` 复用共享控制面板外壳：创建房间、输入六位房间号加入、审批/拒绝、成员就绪状态、进度与重同步提示、结束返回单机。由房间页移交进入游戏时面板自动收成顶部小条，避免遮住画面，玩家可展开；游戏内直接建房/加入时仍展开完整面板。
- 同步期间物理键盘与屏幕手柄输入经既有输入引擎汇总为 `heldMask`，不再直接写入核心。
- PC / Pad 的置底弹层（共享 `Sheet`、`RuntimeSheet`、主题/键盘 ActionSheet、Picker、安装提示）改为浮空水平居中：`@media (min-width: 768px) and (pointer: fine), (min-width: 768px) and (pointer: coarse) and (min-height: 600px)` 下 `top: 50%; bottom: auto; translate: 0 -50%`，四边圆角 22px、边框与阴影，组件宽度上限保持 520/560/420/520px；手机竖屏仍为底部弹出，粗指针且高度不足 600px 的手机横屏也保持底部弹出。

## Flash 确定性结论

使用仓库内 `apps/web/public/ruffle/ruffle.js`（`@ruffle-rs/ruffle` 0.8.0）与 `games/flash/sample-game.swf` 做了实际浏览器探测：

- 公开 `player.ruffle()` API 仅有 `load / reload / suspend / resume / isPlaying / metadata / volume / traceObserver` 等控制，**没有逐帧步进、固定时间戳或状态快照/恢复接口**；`tick_for_background` 只存在于内部编译产物。
- Ruffle 配置与公开 API 没有随机数种子或时钟注入项；`sample-game.swf` 的 `Main.as` 在 `placeTarget()` 中直接使用 `Math.random()`。
- 同一页面同时创建两个 Ruffle 播放器加载同一 SWF，加载完成并等待 300ms 后 canvas 像素哈希分别为 `ca8caf3561a4dcf1` 与 `16b42654be2078d8`（**不一致**）；调用 `suspend()` 后两者 `isPlaying=false`、画面哈希各自保持稳定，但只能冻结，不能对齐到同一逻辑帧。
- 结论：当前 Ruffle 0.8.0 不能提供经典主机帧同步所需的确定性逐帧推进与状态校验，Flash 联机保持既有共享控制（房主运行并推画面/音频，客人发键盘与鼠标/触摸指针事件）。Ruffle 的事件监听器位于其 shadow root 的 `<canvas>` 上，主机注入指针事件必须派发到该 canvas（派发到 `<ruffle-player>` 宿主不会进入 shadow tree，游戏收不到点击）；WebRTC DataChannel 与 WebSocket 兜底都承载指针坐标（相对画面归一化到 0–1）并在主机映射回 canvas 坐标。若后续要支持 Flash 帧同步，需要引入可固定种子/时钟且提供逐帧步进与状态快照的播放器，或维护 Ruffle 定制补丁，并另行验证。

## 验证

- Web 单测：`netplay-frames.test.js` 覆盖输入位掩码、所有机种统一合并 port 1（含 NES 单人 ROM 场景）、内容签名、锁步等待与哈希分歧；`flash-share.test.js` 覆盖指针输入消息与“主机指针注入目标是 shadow root 内的 canvas”；`libretro.test.js` 覆盖 `sync=1` URL 与 `sync` 消息；`bplus-layout.test.js` 覆盖搜索样式约束。
- 服务端测试：`apps/server/test/play.test.ts` 覆盖内容不匹配拒绝、已开始拒绝加入、`ready/sync-ready`、`start`、输入/哈希中继、`resync` round 中继、仅房主可 start/resync、客人离开广播 `sync-abort`，以及独立房间页流程（`launch`、`check` 预校验/取消申请、`started` 关闭新加入）。
- 浏览器验证（独立房间页）：双 Chrome 在 1280×900 通过 `/frame-room` 完成建房 → 客人输入房间号申请 → 房主审批 → 双端显示 2 名成员 → 房主点开始 → 双端一起进入同一 `/play/libretro/...` 并锁步推进（tick 一致、无重复重同步）；本地 ROM 场景验证缺少同款 ROM 的客人被提示安装且房主申请自动取消，安装同一 ROM 后双端可进入锁步；退出游戏回到联机大厅且客人看到「房间已关闭」；大厅入口验证游戏详情/创建弹层进入房间页、房间号弹层可进入经典主机加入页。旧游戏内建房/加入流程的双 Chrome 分叉重同步/存档验证仍全部通过。
- 模态布局验证：1280×900 与 820×1180 下 `optionSheet`（520×250）和 `runtimeSheet`（560×358）水平/垂直居中、四角 22px 圆角、四边边框与阴影、无横向溢出；390×844 仍贴底、仅上圆角；`modal-layout.test.js` 覆盖断点与规则。
- 双 Chrome 浏览器验证（1280×820，`input-save-demo.nes`）：建房/加入/审批 → 双端载入 `sync=1` → 锁定推进与首轮哈希一致 → 人为让客人额外步进 1 帧 → 检测分叉、重载并重放 90 帧 → 持续锁定推进至 400+ 帧无重复重同步、无 WASM OOB、无未捕获错误；宿主真实按下/松开 A 键时，两端核心都在同一 tick 收到 `simulateInput(0, 8, 1/0)` 且哈希继续保持一致；双方单机先写入不同的 2048 字节电池存档后进入帧同步，同步核心 `/data/saves` 中不存在旧存档、首轮哈希仍一致且无重同步。客人真实按下/松开 A 键以及客人屏幕键盘通过输入控制器按下 A 键时，宿主屏幕上的单人 ROM 画面与客人屏幕同步发生变化，证明队友操作确实作用到主机游戏；房间页移交（`/frame-room` → 自动进入游戏 → 隐藏面板小条）下同样验证通过。
- Flash 共享控制真实游戏验证（1280×900，`sample-game.swf` / Star Catcher）：客人真实点击屏幕上的星星后，主机 Ruffle 画面中的星星位置改变、分数增加；WebRTC DataChannel 与强制关闭 `RTCPeerConnection` 的 WebSocket 图片兜底两条链路均通过。Fruit Madness 中客人/主机发送的键盘事件与主机本机按键一样能让飞船移动，确认键盘注入路径有效。
- 搜索样式浏览器验证：`/search` 查询 `mario`（6 个商城组，含 3 个空结果组）在 1280×900 为 3 列网格、390×844 为单列，无横向溢出；空结果行弱化、数量徽标、药丸「去商城 ›」、清除按钮 34×34 视觉尺寸（伪元素扩展到 44px 命中区）距右 13px。
- 残余风险：本次只验证 NES 测试 ROM 的双端帧同步与桌面无头 Chrome；GB/GBC/GBA（mGBA）核心、真实移动端 WebView/iOS、跨设备网络抖动与长时间对局未做真机/长时验证。Flash 确定性结论仅针对 Ruffle 0.8.0。
