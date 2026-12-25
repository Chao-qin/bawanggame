# 经典主机与 Flash 确定性帧同步

> 配套：[联机大厅一级 tab、房间匹配与经典主机键盘](2026-12-24-netplay-lobby-and-console-keypads.md) · [联机系统设计](2026-12-14-v2-netplay-design.md)
> 状态：本轮实施并验证

## 目标

- 经典主机（libretro：NES / GB / GBC / GBA）使用确定性帧同步联机：各端本地运行同一核心与 ROM，只交换按键输入帧和周期状态哈希，不推视频流、不改 ROM。真实双端口主机（NES / FDS / UNF）保留多手柄语义（房主 1 号手柄、客人 2 号手柄）；单控制器机种（GB / GBC / GBA）所有玩家合并到 1 号手柄。
- Flash（Ruffle）联机升级为确定性帧同步：各端本地运行同一 SWF（定制 Ruffle 构建，固定时钟/随机种子、逐帧步进），只交换输入事件，不再推视频流；Flash 允许所有成员共享同一套键鼠/触摸操作（与经典主机的多手柄语义不同）。
- 两种模式复用 `/__play` 的 `frames` 房间、房主审批与房间页流程：经典主机先进入独立房间页（`/frame-room`）由房主点「开始游戏」；Flash 房主在游戏内「联机」面板创建房间，客人从大厅房间号/邀请链接进入房间页校验并安装同款 SWF，审批通过后自动进入游戏与房主锁步。

## 经典主机帧同步

### 内容一致性

- 房间以 `sync.content` 记录内容签名：`schema|system|core|runtime|coreBuild|romSha256`（小写，`|` 分隔）。
  - `runtime` 取 `/emulatorjs/data/version.json`，`coreBuild` 取 `/emulatorjs/data/cores/reports/<core>.json` 的 `buildStart`，`romSha256` 为 ROM 字节 SHA-256（本机 ROM 使用导入记录哈希）。
  - 房主建房与客人加入必须携带完全一致的签名；不一致返回 `err: mismatch` 并断开；帧同步房间缺少签名按不匹配处理。
  - 独立房间页加入时还不知道游戏内容，客人收到 `wait` 里的房间游戏信息后先在本地生成签名并通过 `check` 提交：房间页阶段即可发现本机缺少同款 ROM 或核心/内容版本不一致，服务端返回 `err: mismatch` 并把待审批申请以 `joinreq(cancel: true)` 从房主列表移除；进入游戏后的 `ready` 仍再次校验签名。
- 服务端 `/__play` 房间增加 `mode: 'frames' | 'stream'` 与 `game` 元数据（经典主机：`kind/libretro/file/name/local/system/tab/sha256`；Flash：`kind/flash/file/name/local/storeCode/sha256`）。大厅目录广播旧 `stream` 房间和 Flash 的公开 `frames` 房间；经典主机房间保持仅通过房间号加入。

### 逐帧锁步与输入

- staging 阶段向 EmulatorJS `emulator.js` 注入 `Module.__xiaochao = { pause, resume, step }`：持有原始 `MainLoop.runIter`，同步模式下暂停默认主循环并屏蔽内部 `requestAnimationFrame` 回调，由帧同步循环逐帧调用 `step()`。
- runner `?sync=1` 设置 `window.__XIAOCHAO_MANUAL_LOOP__ = true`；staging 阶段在核心 JS 中让 `safeSetTimeout`（Asyncify sleep / 残留主循环定时器）于同步模式下直接跳过，防止回调进入已暂停的运行时导致 WASM OOB，同时保留 EmulatorJS 自身定时器（启动检查、音频、UI）正常工作。同步模式跳过进入时的自动电池/即时存档恢复与周期性轮询；会话稳定推进至少 30 帧后才允许落盘电池与即时存档（tick0、重放中或分叉旧核心的 pagehide 不会写入，避免覆盖原单机存档）；重同步重载前关闭旧核心落盘，正常结束/失败且已稳定推进时 flush 当前进度。
- 帧同步核心必须从空白卡带 RAM 启动：`sync=1` 时 staging 过的 `GameManager.mountFileSystems()` 跳过 `/data/saves` 的 IDBFS 挂载与旧存档加载，避免双方本机旧电池存档污染确定性状态。
- 输入延迟 `INPUT_DELAY_FRAMES = 4`，输入以 RetroPad 12 键位掩码表示；真实双端口主机（NES / FDS / UNF）保留多手柄语义：房主控制 port 1，所有客人按位或合并到 port 2，不把队友操作强行塞进 1 号手柄；单控制器机种（GB / GBC / GBA）没有第二手柄，所有玩家按位或合并到 port 1。
- 客户端以约 60Hz 步进；每个 tick 只有在本端排程与所有 peer 的输入都到齐后才推进（`createSyncBuffer.masksAt`）。
- 协议：房间页阶段 `launch`（房主开始后让所有成员进入游戏，服务端关闭新加入）与 `check`（客人内容预校验）；进入游戏后 `ready / sync-ready`、房主 `start / sync-start`、`input`、`hash`、`desync`、房主 `resync`、`sync-abort`；消息携带 `round`，旧轮次输入、哈希与 `desync` 会被忽略；只有本地哈希分歧会广播 `desync`，收到对端 `desync` 不再回传，避免高延迟下旧 `desync` 在重同步完成后再次触发循环。仅房主可 `start / resync`；客人尝试会被丢弃。已开始后新加入返回 `err: started`；把共享控制 `stream` 房间号输入帧同步入口返回 `err: notframes`；把帧同步房间号输入共享控制 `/flash-room` 加入页返回 `err: isframes` 并提示回到游戏内「联机」面板。服务端对帧同步消息做令牌桶限流，客户端拒绝超前当前 tick 超过 900 帧的输入/哈希，避免待处理缓存无界增长。

### Flash 确定性帧同步与定制 Ruffle

- 上游 Ruffle 0.8.0 原版没有逐帧步进、固定随机种子或确定性时钟（实测同一 SWF 两个实例随机数不同）；本仓库在 `apps/web/vendor/ruffle/` 维护由 `ruffle-rs/ruffle v0.8.0` 打补丁构建的版本（补丁见 `apps/web/vendor/ruffle/ruffle-sync.patch`、构建说明见 `README-SYNC.md`），`apps/web/scripts/stage-flash-assets.mjs` 优先分发该构建。
- 定制 Ruffle 增加 `xiaochaoSync` 加载选项：关闭自动 `requestAnimationFrame` 播放与 DOM 输入监听，启用固定纪元（2000-01-01 UTC）的步进时钟和确定性随机种子；AVM1/AVM2 `getTimer`、`Date`/locale、`Timer`/`setInterval` 定时器、双击判定（`MouseEvent.detail`/`clickCount`）、脚本执行超时预算（由墙钟改为固定指令预算）与可编辑文本光标闪烁都读取确定性帧时钟/规则，避免墙钟差异导致分叉。
- 同步模式下声音位置与播放完成改由帧时钟推算（`Sound`/`SoundChannel.position`、AVM1 `onSoundComplete`、时间轴音频流），不再读取 WebAudio/AudioContext 实际播放位置；`flash.crypto.generateRandomBytes` 使用玩家持有的确定性 SplitMix64 流而非 `SysRng` 系统熵。
- 暴露 `xiaochaoStep(frames)`（一次推进固定数量 SWF 帧并渲染）、`xiaochaoKey(code, key, down)`、`xiaochaoPointer(action, x, y, button)` 与 `xiaochaoHash()`，输入直接交给核心，绕过 DOM 焦点和 shadow root 监听器。
- 同步循环在 `useFlashSync` 中按电影帧率（`metadata.frameRate`，常见 24/30/60）锁步：所有成员的键盘边缘事件与归一化到 SWF 舞台坐标的鼠标/触摸事件按帧收集，延迟 `FLASH_SYNC_DELAY = 4` 帧广播（`input` 消息携带 `events`，服务端校验数量/键码/坐标/指针 id 并限流中继）；每个 tick 按成员 id 稳定排序合并所有人事件后调用 `xiaochaoStep(1)`，因此房主和客人的键鼠/触摸都能控制同一款游戏。
- Flash 房间内容签名复用 `schema|flash|ruffle|0.8.0|xiaochao-ruffle-0.8.0-sync-3|<swfSha256>`；房间页 `resolveFlashRoomGame` 先用本机 SHA-256 匹配，内置游戏直接用 `/flash/<file>`，商店游戏按 `storeCode` 通过既有 direct-play 下载安装，再校验签名；不一致在房间页阶段即失败。
- Flash 房主在游戏内「联机」面板创建房间时立刻把本机 Ruffle 重载为同步模式并停在 tick 0 等待；客人经房间页审批后自动跳到同一 `/play/flash/...` 路由并接管仍打开的 `/__play` WebSocket，两端都 `ready` 后房主发 `start` 进入锁步。旧的视频流共享控制页面不再由应用路由使用（服务端 `stream` 模式保留兼容与旧测试）。
- Flash 与经典主机共用 `hash / desync / resync` 协议：每 30 帧调用 `xiaochaoHash()`（覆盖帧时钟、帧率、AVM 随机数状态、crypto 随机状态、定时器、确定性声音位置，以及按渲染顺序遍历的整个显示树：类型/深度/矩阵/颜色变换/可见性/名称/当前帧/文本），双方同 tick 哈希不一致即触发分叉恢复。房主在最近一致的 tick 递增 `round` 广播 `resync`，双方以新 `epoch` 重新挂载一份全新的同步 Ruffle 实例，按历史事件记录从 tick 0 重放到 `resumeTick`（每 60 帧让出事件循环），然后重新铺排 `FLASH_SYNC_DELAY` 输入窗口回到实时锁步；旧 `round` 的输入/哈希/`desync` 被丢弃，重同步 12 秒超时。

### 状态哈希与分叉恢复（经典主机）

- 每 30 帧采集一次核心状态摘要（对 `gameManager.getState()` 字节做双 FNV 哈希）并广播 `hash`；双方 tick 的哈希或长度不一致即判定分叉。
- 不使用 `loadState` 快照恢复（实测 `content_load_state` 在手动步进下不生效或行为异常）。恢复流程为：
  1. 房主在最近一次双方哈希一致的 tick 上递增 `round` 广播 `resync(tick, round)`；
  2. 所有端把 iframe 以新 `epoch` 重载为全新同步核心，并准备该轮输入窗口；
  3. runner 就绪后按已记录的历史输入从 tick 0 同步重放到 `resumeTick`，随后回到实时锁步；
  4. 新轮次中旧 `round` 的输入/哈希/`desync` 被丢弃，旧请求被取消；哈希请求失败或被取消时不会误触发失败；重同步有 20 秒总超时，超时或会话失败会清理房间/成员/在途请求并保留错误提示。
- 客人断开/被踢：服务端清理就绪列表并广播 `sync-ready`、`sync-abort` 与 `peers`，客户端暂停并提示成员已离开；房主面板提供「移出」按钮。开始前未就绪客人离开时，客户端在 `sync-ready` 与 `peers` 任一到达后都会按最新成员/就绪列表重新判断房主是否发 `start`。

### 界面

- `FrameRoomPage`（`/frame-room`，同时承接 `/flash-room` 路由）是开局前的独立房间页：经典主机房主从联机大厅游戏详情/创建房间进入，计算内容签名并创建房间；客人从大厅输入房间号或邀请链接进入，填写名字后申请加入、等待审批、在房间页本地校验同款 ROM/核心；双方显示游戏、房间号、成员列表（最多 4 人）与加入申请，房主可同意/拒绝/移出，成员到齐后点「开始游戏」，服务端向所有成员广播 `launch`，房间页把仍打开的 `/__play` WebSocket 移交给游戏页（`saveFrameRoomSession` / `takeFrameRoomSession`），游戏页直接以 `sync=1` 启动并进入锁步。Flash 客人使用同一房间页校验/安装同款 SWF，房主在游戏内面板审批；审批通过后客人自动进入同一 Flash 游戏并接管会话，房主在双方就绪后自动开始锁步。离开游戏回到联机大厅而不是重新建房。
- 联机大厅「输入房间号」弹层只有一个「加入房间」动作（可填可选密码）：后端通过 `sync.probe` 返回房间类型后，自动进入对应的加入页并直接提交加入，不再让用户选择同步类型；邀请链接也复用同一加入页。界面文案统一为「联机 / 房间 / 创建房间 / 加入房间」，不展示「帧同步、共享控制、WebRTC、状态校验」等技术用语。
- `FrameSyncPanel` 复用共享控制面板外壳：创建房间、输入六位房间号加入、审批/拒绝、成员就绪状态、进度与重同步提示、结束返回单机。由房间页移交进入游戏时面板自动收成顶部小条，避免遮住画面，玩家可展开；游戏内直接建房/加入时仍展开完整面板。
- 同步期间物理键盘与屏幕手柄输入经既有输入引擎汇总为 `heldMask`，不再直接写入核心。
- PC / Pad 的置底弹层（共享 `Sheet`、`RuntimeSheet`、主题/键盘 ActionSheet、Picker、安装提示）改为浮空水平居中：`@media (min-width: 768px) and (pointer: fine), (min-width: 768px) and (pointer: coarse) and (min-height: 600px)` 下 `top: 50%; bottom: auto; translate: 0 -50%`，四边圆角 22px、边框与阴影，组件宽度上限保持 520/560/420/520px；手机竖屏仍为底部弹出，粗指针且高度不足 600px 的手机横屏也保持底部弹出。

## Flash 确定性结论

- 上游 Ruffle 0.8.0 原版实测：公开 API 没有逐帧步进与确定性时钟/随机种子，同一 SWF 两个实例加载后画面随机位置不同，无法直接做帧同步。
- 本仓库通过定制 Ruffle 0.8.0 构建解决该问题（`apps/web/vendor/ruffle/`，补丁与构建说明随包提交）：同步模式下固定纪元时钟、确定性随机种子、手动逐帧步进、直接输入 API 与状态摘要 API，DOM 输入在同步模式被关闭以避免绕过锁步；原先的墙钟入口（音频位置/播放完成、双击计时、脚本超时、光标闪烁、`flash.crypto` 系统熵）均已替换为确定性来源，并接入周期状态哈希与重放重同步。
- 旧视频流共享控制（WebRTC/WS JPEG 画面 + 主机注入）不再用于新 Flash 房间；源码中仍保留旧 `stream` 协议与兼容测试，便于旧客户端/服务端测试回退。
- Ruffle 的输入监听器位于 shadow root 的 `<canvas>` 上（若未来恢复流式注入，指针事件必须派发到该 canvas，不能派发到 `<ruffle-player>` 宿主）。

## 验证

- Web 单测：`netplay-frames.test.js` 覆盖输入位掩码、双端口主机保留 port 2 客人手柄与单控制器机种合并 port 1、内容签名、锁步等待与哈希分歧；`flash-sync.test.js` 覆盖 Flash 房间游戏描述、输入事件校验、共享事件锁步缓冲、定制 Ruffle 接线与房间页 Flash 解析；`flash-share.test.js` 覆盖旧流式指针消息与 canvas 注入回归；`libretro.test.js` 覆盖 `sync=1` URL 与 `sync` 消息；`bplus-layout.test.js` 覆盖搜索样式约束。
- 服务端测试：`apps/server/test/play.test.ts` 覆盖内容不匹配拒绝、已开始拒绝加入、`ready/sync-ready`、`start`、输入/哈希中继、`resync` round 中继、仅房主可 start/resync、客人离开广播 `sync-abort`，独立房间页流程（`launch`、`check` 预校验/取消申请、`started` 关闭新加入），以及 Flash `frames` 房间的 `game.kind=flash/storeCode` 描述与 `input.events` 键盘/指针校验中继。
- 浏览器验证（独立房间页）：双 Chrome 在 1280×900 通过 `/frame-room` 完成建房 → 客人输入房间号申请 → 房主审批 → 双端显示 2 名成员 → 房主点开始 → 双端一起进入同一 `/play/libretro/...` 并锁步推进（tick 一致、无重复重同步）；本地 ROM 场景验证缺少同款 ROM 的客人被提示安装且房主申请自动取消，安装同一 ROM 后双端可进入锁步；退出游戏回到联机大厅且客人看到「房间已关闭」；大厅入口验证游戏详情/创建弹层进入房间页、房间号弹层可进入经典主机加入页。旧游戏内建房/加入流程的双 Chrome 分叉重同步/存档验证仍全部通过。
- 模态布局验证：1280×900 与 820×1180 下 `optionSheet`（520×250）和 `runtimeSheet`（560×358）水平/垂直居中、四角 22px 圆角、四边边框与阴影、无横向溢出；390×844 仍贴底、仅上圆角；`modal-layout.test.js` 覆盖断点与规则。
- 双 Chrome 浏览器验证（1280×820，`input-save-demo.nes`）：建房/加入/审批 → 双端载入 `sync=1` → 锁定推进与首轮哈希一致 → 人为让客人额外步进 1 帧 → 检测分叉、重载并重放 90 帧 → 持续锁定推进至 400+ 帧无重复重同步、无 WASM OOB、无未捕获错误；宿主真实按下/松开 A 键时，两端核心都在同一 tick 收到 `simulateInput(0, 8, 1/0)` 且哈希继续保持一致；双方单机先写入不同的 2048 字节电池存档后进入帧同步，同步核心 `/data/saves` 中不存在旧存档、首轮哈希仍一致且无重同步。客人真实按下/松开 A 键时，宿主核心在同一 tick 收到 `simulateInput(1, 8, 1/0)`（客人作为 2 号手柄），两端画面与锁步哈希保持一致；客人屏幕键盘通过输入控制器按下 A 键时同样作为 2 号手柄送入宿主核心；房间页移交（`/frame-room` → 自动进入游戏 → 隐藏面板小条）下同样验证通过。单人 ROM 不读取 2 号手柄属于主机游戏本身的行为，联机界面按真实多手柄语义映射。
- Flash 确定性帧同步验证：定制 Ruffle API 隔离测试中两个同步实例加载 `sample-game.swf` 后同一帧像素哈希一致（固定随机种子生效）、连续步进保持像素一致、同一指针点击让两实例同步改分；双 Chrome 1280×900 跑通「房主游戏内建房 → 大厅房间号加入 → 房间页校验/审批 → 客人自动进入同一 `/play/flash/...` 路由 → 双端本地 `ruffle-player` 运行（无 video 流）」，双端首帧像素/星星位置一致，客人点击星星后双方星星位置与得分完全一致；Fruit Madness 中客人点击开始并按住右方向键让主机画面飞船右移、房主按左方向键让飞船左移，双方保持「联机中」且无未捕获错误。
- 搜索样式浏览器验证：`/search` 查询 `mario`（6 个商城组，含 3 个空结果组）在 1280×900 为 3 列网格、390×844 为单列，无横向溢出；空结果行弱化、数量徽标、药丸「去商城 ›」、清除按钮 34×34 视觉尺寸（伪元素扩展到 44px 命中区）距右 13px。
- Flash 状态哈希与重同步验证：定制 Ruffle 隔离测试中两个同步实例加载 `sample-game.swf` 后初始状态哈希、连续步进后的状态哈希、指针点击后的状态哈希均完全一致；双 Chrome 1280×900 在锁步中人为让客人核心额外步进 1 帧制造真实状态分叉，双方通过 `hash` 发现后用新 `epoch` 重载同款 SWF 并从历史事件重放到一致哈希 tick（约 1 秒），随后持续超过一个哈希周期无再次重载，第二次分叉同样自动恢复；正常游戏输入、画面与「联机中」状态保持一致且无未捕获错误。
- 残余风险：Flash 确定性覆盖所有已知墙钟/系统熵入口与显示树、随机数、定时器、音频位置等状态，但状态摘要不是完整 VM 堆快照（纯脚本内部且不影响画面/音频/定时器的隐藏变量不在摘要内，若之后影响可见状态会在下一次哈希被发现并重放）；使用外部网络加载、摄像头/麦克风、NetStream 直播或依赖设备字体/系统能力差异的 Flash 内容仍可能跨设备不一致。经典主机验证以 NES 测试 ROM 为主；GB/GBC/GBA（mGBA）核心、真实移动端 WebView/iOS、跨设备网络抖动与长时间对局未做真机/长时验证。定制 Ruffle 基于 0.8.0，仅以桌面无头 Chrome 验证。
