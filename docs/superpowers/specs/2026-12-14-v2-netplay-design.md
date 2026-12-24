# 小潮霸王 V2 · 联机系统设计

> 配套：[V2 升级蓝图](2026-12-14-v2-upgrade-blueprint.md) · [新功能蓝图](2026-12-14-v2-feature-blueprint.md) · [运行时系统升级](2026-12-14-v2-runtime-systems.md) · [UI 覆盖清单](2026-12-14-v2-ui-coverage.md) · [现有功能兼容性总表](2026-12-14-v2-compatibility.md)
> 相关：[Flash Netplay: Host-Streamed Shared Control](2026-12-05-flash-netplay-design.md)
> 状态：R1 新增设计稿，未实施
> 补充（2026-12-24）：经典主机（libretro）另行加入确定性帧同步模式（`/__play` `mode=frames`），见[经典主机确定性帧同步与 Flash 确定性结论](2026-12-24-classic-console-frame-sync.md)；Flash 仍保持共享控制。
> 目标：把“联机大厅”从一句入口描述变成可实现的房间服务、两种传输模式、客户端/服务端协议、安全边界与验收矩阵。

---

## 0. 先说结论

V2 的联机不是一个统一引擎，而是**一个房间大厅 + 两种完全不同的联机模式**：

| 模式 | 谁在跑游戏 | 传输 | 适合 |
|---|---|---|---|
| **BT · 蓝牙联机** | 每个玩家各自跑 J2ME 游戏，游戏通过 JSR-82 L2CAP/SPP 互传字节 | WebRTC DataChannel 网状连接；失败/受限时 TURN 或服务端 WS 中继 | 原生支持蓝牙对战的 J2ME 游戏 |
| **Stream · 共享控制** | 只有房主跑游戏；房主把画面/声音推给客人，客人只发按键 | WebRTC 媒体 + DataChannel 输入；TURN 回退 | Flash 单机/同屏游戏，2–4 人一起玩 |

因此：

- **J2ME 蓝牙联机是“数据面”**：服务器只做发现、信令、可选中继；游戏状态由各端游戏自己同步。
- **Flash 联机是“画面流 + 共享键盘”**：不要求游戏支持联机，也不做确定性同步；客人不跑 SWF。
- **MRP、HTML5、libretro 在 V2 不做通用联机**；它们的 `netplay` 能力先声明为 false，避免把“能启动”说成“能联机”。
- 现有 `/__bt` 已经实现 J2ME 蓝牙桥；现有 `2026-12-05-flash-netplay-design.md` 已给出 Flash 共享控制的详细协议。V2 要补的是**统一房间服务、Lobby、邀请/审批、安全、TURN、验收和移动端**，不是重写这两套数据面。

---

## 1. 现状盘点

### 1.1 J2ME 蓝牙 `/__bt`（已实现）

| 项 | 现状 |
|---|---|
| 入口 | 游戏内 `BtRoom` 弹层；`?room=&pass=&btname=&mode=&net=` |
| 房间 | 按 `room` 名称或 `near`（同公网 IP）分组；最多 8 个 peer |
| 信令 | `apps/server/src/realtime/websocket-runtime.ts` 的 `/__bt`：`hi / peers / inq / sdp / reg / conn / sig / p2p / close` |
| 数据 | WebSocket 二进制帧，前 4 字节 link id；WebRTC DataChannel 建立后走 P2P；失败可回 WS 中继 |
| 传输 | `runtime/j2me/bld/bt.js`：Auto（P2P+TURN 双通道测 20 次，取 P90 更低者）、P2P、TURN；TURN 依赖 `config.btIce` |
| 主机 | **没有房间级主机权威**；哪一端是游戏主机由游戏协议自己决定 |
| 缺口 | 没有大厅、房间列表、邀请链接、审批、踢人、统一 TTL、公开目录、TURN 凭据下发、移动端真机证据 |

### 1.2 Flash `/__play`（有设计，未实现）

`2026-12-05-flash-netplay-design.md` 已定义：

- 房主 Ruffle `canvas.captureStream(30)` + 音频 hook；客人 `<video>` 观看。
- 房主最多 3 个客人；客人用本地键盘布局发按键；房主用 refcount 合并成“一个键盘”。
- `/__play` 信令：`auth / hi / joinreq / approve / reject / peers / sig / kick / bye / err`。
- 6 位房间码、可选密码、房主审批、30 分钟空闲过期、公开目录可选。
- TURN 凭据由 `/__play/ice` 用 HMAC 派生；`TURN_URL`/`TURN_SECRET` 已有部署但未下发给 Web 客户端。
- 单机 Flash 行为不变；`/__bt`、MRP、J2ME 不受影响。

**V2 不重复定义媒体/共享键盘细节，直接以该 spec 为准；本文件补“统一房间服务 + Lobby + J2ME 模式 + 安全/验收”。**

### 1.3 MRP / HTML5 / libretro

- MRP 没有通用蓝牙/网络 API；V2 不做。
- HTML5 内容不可信，跨 origin 不能直接读 canvas/输入；V2 不做 netplay，只保留“单人/本机”。
- libretro 的 rollback/lockstep 是另一个项目；V2 不承诺。
- 目录用 `netplay: { mode, capable, ... }` 显式声明，UI 只在 capable 时显示入口。

---

## 2. 目标行为

1. 玩家从游戏详情/发现页看到“联机”，能创建房间、加入房间、扫码、复制邀请链接。
2. 房主能设置密码/可见性/人数，看到成员、连接方式、延迟，能审批、踢人、关闭房间。
3. J2ME 蓝牙游戏：两端进入同一房间后，游戏内的 JSR-82 发现/连接/收发照旧工作；大厅不改变游戏协议。
4. Flash 游戏：房主跑游戏并推流，客人看到画面、用自己的键盘布局发按键；房主能踢人；客人退出不影响房主继续玩。
5. 网络失败有明确恢复路径：P2P 失败重试 TURN；TURN 不可用降级直连；房主离开关闭房间；客人断线有重连窗口；任何路径都不留下卡住的按键。
6. 房间码不可枚举；密码不明文存储/回显；公开目录默认关闭；不把 IP 暴露给其他玩家或目录。
7. 所有联机行为有匿名指标与验收证据；没有真机/网络证据不能写“已完成”。

## 3. 非目标

- 不做确定性 lockstep、rollback、帧同步、服务器权威模拟。
- 不做每玩家角色/存档分离；J2ME 游戏状态由游戏自己同步；Flash 是共享控制。
- 不做语音聊天、文字聊天、好友系统、公开排行榜、付费房间。
- 不做 MRP/HTML5/libretro 通用联机。
- 不做 SFU、超过 4 人的 Flash 流、超过 8 人的 J2ME 房间。
- 不做服务器解码媒体或存储游戏输入。

---

## 4. 总体架构

```text
大厅 / 游戏详情
      │  创建、加入、邀请、审批
      ▼
┌─────────────────────────────────────────────┐
│ RoomService（控制面）                        │
│ 房间记录 / 房间码 / 密码哈希 / 成员 / TTL    │
│ 审批 / 踢人 / 目录 / 频率限制 / 指标          │
└───────────────┬─────────────────────────────┘
                │ 房间 token / 成员事件
      ┌─────────┴─────────┐
      ▼                   ▼
┌───────────────┐   ┌─────────────────────────┐
│ /__bt 数据面   │   │ /__play 数据面           │
│ J2ME 蓝牙字节  │   │ Flash 媒体 + 共享键盘    │
│ WebRTC DC/WS   │   │ WebRTC media + DC       │
└───────────────┘   └─────────────────────────┘
      │                   │
      ▼                   ▼
   TURN / STUN        TURN / STUN
```

- **RoomService 是唯一房间事实源**：房间码、可见性、密码哈希、成员、审批、TTL、指标。
- `/__bt` 与 `/__play` 只负责各自数据面的信令/转发；它们从 RoomService 取得房间与成员，不各自维护一套房间目录。
- 现有 `/__bt` 的 query 参数保留兼容：没有 RoomService token 时，按旧逻辑创建/加入房间，再登记到 RoomService（legacy adapter）。
- 新大厅统一用 `RoomService` 的 REST + WebSocket 控制面；进入游戏后，运行时通过 `roomToken` attach 到对应数据面。

### 4.1 与现有 `/__play` spec 的关系

`2026-12-05-flash-netplay-design.md` 的 `/__play` 同时包含房间控制与媒体/输入信令。V2 不复制这套媒体/输入逻辑，但**房间事实源只保留一份**：

- **推荐（V2 采用）**：`/__net` 负责房间、成员、审批、踢人、关闭；`/__play` 只负责 SDP/ICE/媒体/输入。Flash spec 里的 `joinreq/approve/reject` 改由 `/__net` 处理；`/__play` 只接受已审批的 `roomToken`。
- 过渡期（N1/N3）：`/__play` 可以保留旧的 `auth/joinreq/approve` 作为 legacy adapter，但成员与状态必须同步到 RoomService，不能形成两套房间目录。
- Flash spec 中 host capture、shared keyboard、TURN、failure handling 仍然是权威；本文只改“房间控制面”归属，不改媒体/输入协议语义。

> 结论：**一个房间事实源（RoomService），两个数据面（`/__bt`、`/__play`）**。不允许 `/__bt`、`/__play`、`/__net` 各存一份成员列表。

---

## 5. 房间模型与生命周期

### 5.1 数据模型

```js
Room {
  id, code,                 // code 6 位，去掉易混淆字符
  mode,                     // 'bt' | 'stream'
  gameId, gameName,         // 目录 ID；本机游戏用 kind:local:file
  hostId, hostName,
  visibility,               // 'invite' | 'public'
  joinPolicy,               // 'password' | 'approval'
  passHash,                 // salted hash；永不下发
  maxMembers,               // bt ≤8；stream ≤4（1 host + 3 guests）
  state,                    // 'open' | 'full' | 'playing' | 'closed'
  transportPolicy,          // 'auto' | 'p2p' | 'turn'
  createdAt, lastActiveAt, expiresAt,
  members: Member[],
}
Member {
  id, role,                 // 'host' | 'guest'
  name, deviceId, seat,     // seat 可选，J2ME 由游戏决定
  approved, connection,     // 'connecting' | 'p2p' | 'relay' | 'reconnecting'
  rttMs, joinedAt, lastSeenAt,
}
```

### 5.2 状态机

```text
create -> open --(满员)--> full --(有人离开)--> open
  │         │
  │         └--(host 开始/进入游戏)--> playing --(host 离开/关闭)--> closed
  └--(30 min 无活动)--> closed
```

- 房间 TTL：30 分钟无心跳/媒体活动关闭；`playing` 期间按成员心跳续期。
- 房主离开：立即 `closed`；客人收到 `closed`，回大厅并显示原因。
- 客人离开：释放其座位、按键、PeerConnection；房间继续。
- 重连：客人断线保留座位 30 秒；重连用同一 `memberId + roomToken`；超时移除。
- 房间码不复用；房间关闭后延迟释放。
- 修改游戏/模式 = 关闭旧房间并新建，不做原地更新。

---

## 6. 控制面协议

### 6.1 REST（大厅/目录）

```text
POST   /api/net/rooms              创建房间 {mode,gameId,visibility,maxMembers,password?,joinPolicy?}
GET    /api/net/rooms              公开目录 ?game=&mode=&page=
GET    /api/net/rooms/:code        加入前检查：open/full/closed/needsApproval/needsPassword
DELETE /api/net/rooms/:code        房主 token 关闭
```

- 创建返回 `{room, hostToken}`；`hostToken` 只给房主，存内存/原生安全存储。
- 目录只返回 `public + open`；字段：游戏、房主昵称、人数、模式、是否需要密码；**不返回密码、IP、成员 token**。
- 未登录游客也可创建/加入；账号只用于显示昵称/统计，不作为联机前提。
- 所有响应带 `Cache-Control: no-store`。

### 6.2 WebSocket 控制

```text
WS /__net/rooms/:code?role=host|guest
```

| 消息 | 方向 | 说明 |
|---|---|---|
| `auth` | client → server | 第一条：`{token?, pass?, deviceId, name}`；密码不在 URL |
| `hi` | server → client | 成员 id、角色、房间状态、ICE servers、数据面地址 |
| `joinreq` | server → host | 客人待审批：id、昵称、设备 |
| `approve` / `reject` | host → server | 审批 |
| `peers` | server → room | 成员列表、角色、连接状态、rtt |
| `ready` | guest → host | 客人已进入游戏/画面就绪 |
| `kick` | host → server | 移除成员，关闭其数据面 |
| `close` | host/server → room | 房间关闭及原因 |
| `bye` | either → server | 主动离开 |
| `err` | server → client | `join/full/closed/throttled/expired` + 可读中文 |

规则：

- 密码/房间码错误统一返回 `join`，不区分“房间不存在”和“密码错误”。
- 房主审批是最终门；公开房间也要审批（stream）；BT 可用密码直接加入，房主可关闭加入。
- 只允许房主审批/踢人/改设置/关闭；客人只能发 `ready/bye` 和自身状态。
- 消息大小、频率、连接数有上限；超限断开并记录匿名计数。
- 连接关闭必须清理成员、座位、数据面链接、TURN 会话引用。

---

## 7. BT 模式：J2ME 蓝牙联机

### 7.1 现有数据面

`/__bt` 已实现：

- `hi`：分配 12 位地址、返回房间网络模式。
- `inq`：返回房间内其他 peer（地址/名称），模拟蓝牙发现。
- `sdp`：查询对方服务记录。
- `reg/unreg`：注册/注销服务。
- `conn`：建立 link id，双方收到 `in`/`conn`。
- `sig/p2p`：WebRTC 信令与通道选择。
- 二进制帧：前 4 字节 link id + 游戏字节；P2P 成功走 DataChannel，失败走 WS 中继。
- `close`：释放 link。

### 7.2 V2 要补的

- **房间大厅**：把游戏内 `BtRoom` 弹层升级为大厅/详情入口；保留游戏内入口作为 fallback。
- **房间元数据**：mode=bt、游戏、人数、密码、可见性、transportPolicy。
- **邀请**：房间码、复制链接、二维码；链接复用 `?room=&pass=&btname=&mode=&net=`，新增 `netplay=bt` 便于大厅识别。
- **成员面板**：名称、连接方式（P2P/TURN/WS）、RTT、是否在游戏中；房主可关闭房间/移除成员。
- **TURN 凭据**：`hi` 返回 `iceServers`（从 `/__net/ice` 派生），不再依赖 `config.btIce` 手工注入；无 TURN 时 UI 明确“仅直连”。
- **网络模式**：保留 Auto/P2P/TURN；Auto 继续用现有双通道 P90 选择；TURN 不可用时降级直连并提示。
- **Near**：保留“同一网络”模式，但改成显式开关；说明“同一公网 IP 的玩家可见”，不作为默认入口，不暴露给公开目录。
- **主机语义**：房间 owner 只管理房间，不宣称是游戏主机；游戏内主机由 JSR-82 协议决定。UI 文案避免“房主开始游戏”误导。

### 7.3 兼容性

- 不修改 `runtime/j2me/src/bt` 的 JSR-82 API；只改 `bt.js`/`btroom.js` 的宿主与大厅。
- 旧 `?room=&pass=&btname=&mode=&net=` 链接继续可用。
- 旧房间（无 RoomService token）按 legacy adapter 登记；关闭时清理。
- 没有蓝牙能力的游戏不显示联机入口；目录 `netplay.capable=false`。

---

## 8. Stream 模式：Flash 共享控制

详细媒体/输入协议见 [Flash Netplay](2026-12-05-flash-netplay-design.md)。V2 集成要点：

- 房主：Ruffle canvas `captureStream(30)` + 音频 hook；1 个客人 720p30/2.5Mbps，2–3 个客人 480p30/1Mbps；自适应降码率。
- 客人：`<video>` 看画面；本地键盘布局发 `{t:'key',code,down}`；不跑 SWF。
- 输入：房主 `Map<code, Set<sourceId>>` refcount 合并；断线/踢人/隐藏页面释放所有按键；每客 60 事件/秒限流。
- 房间：6 位码、可选密码、房主审批、最多 3 客、30 分钟空闲过期。
- TURN：`/__net/ice` 下发短时凭据；`iceTransportPolicy` 支持 relay-only。
- 移动房主：Android GeckoView 先做能力探测；iOS 真机验证后再开；后台降码率/暂停。
- 不做：客人跑第二份 Ruffle、鼠标/手柄转发、语音、观战超过 4 人。

---

## 9. 传输、NAT 与 TURN

### 9.1 ICE 配置

```text
GET /__net/ice
→ { iceServers: [{urls:['stun:...']}, {urls:['turn:...'], username, credential}], ttl: 600 }
```

- `TURN_SECRET` 存在时用 coturn REST：`username="<expiry>:<random>"`，`credential=base64(HMAC-SHA1(secret, username))`，TTL 10 分钟。
- 没有 TURN：只返回 STUN；房间 UI 标记“仅直连/LAN”，不假装可穿透所有 NAT。
- `TURN_URL`、`TURN_SECRET`、`turnserver.conf` 已有部署；V2 补下发与配额，不把 secret 放前端。
- 现有 `turnserver.conf` 的 `denied-peer-ip` 防止 TURN 被用来打内网；保持。
- TURN 配额：`total-quota=100` 是全局；V2 需要按房间/账号限流、监控并发、必要时扩容或按区域部署。

### 9.2 传输策略

| 策略 | BT | Stream |
|---|---|---|
| auto | P2P/TURN 双通道测速，P90 低者；失败回 WS 中继 | P2P 优先，失败 relay-only 重试一次 |
| p2p | 只用直连；失败报错 | 只用直连；失败报错 |
| turn | relay-only | relay-only |

- UI 显示 `直连 / 中继 / 重连中`，与现有 J2ME 网络状态点一致。
- 任何路径都不把 TURN 凭据写日志；不把原始 IP 写房间目录。
- WebRTC 本身可能暴露候选地址；公开房间默认关闭，隐私敏感场景提供“仅中继”提示。

---

## 10. 目录与入口

### 10.1 游戏目录 metadata

```js
netplay: {
  capable: true,
  mode: 'bt' | 'stream',
  minPlayers: 2,
  maxPlayers: 8 | 4,
  transports: ['auto', 'p2p', 'turn'],
  joinPolicy: 'password' | 'approval',
  note: '游戏内蓝牙菜单创建/加入' // 可选
}
```

- 没有 `netplay.capable` 的游戏不显示入口。
- 一个游戏只声明一种模式；不把 Flash 游戏标成 BT，也不把 J2ME 游戏标成 stream。
- 本机游戏 `gameId` 用 `kind:local:file` 兼容键。

### 10.2 页面与入口

| 页面 | 内容 | 状态 |
|---|---|---|
| 游戏详情「联机」 | 创建/加入、房间码、最近房间 | 无能力/加载/错误 |
| 联机大厅 | 公开房间、按游戏筛选、加入 | 空/加载/满员/关闭 |
| 创建房间 | 模式、人数、密码、可见性、连接方式 | 校验/创建中/失败 |
| 加入房间 | 房间码/邀请链接/二维码、密码 | 不存在/密码错/满员/审批中 |
| 房间面板 | 成员、角色、连接方式、RTT、审批/踢人/关闭 | 等待/游戏中/重连 |
| Guest 等待 | 房主审批、连接进度、取消 | 拒绝/超时/关闭 |
| Stream 观看 | host video + 本地键盘 + 退出 | 缓冲/断流/重连 |
| BT 游戏内 | 原 BtRoom 弹层或大厅跳转 | 发现/连接/失败 |

- 邀请链接：`https://bawanggame.asia/#/play/...?...&netplay=<mode>&room=<code>`；J2ME 同时保留 `pass/btname`，但密码不写进公开分享文本，改用“房间码 + 单独密码”提示。
- 二维码只编码房间码/深链，不编码密码。
- 房间码 6 位；密码可选，默认随机 4 位；房主可清空。
- 不做公开聊天/房间名自由文本，避免 UGC 审核。

---

## 11. 安全、隐私与滥用

| 面 | 措施 |
|---|---|
| 房间枚举 | 6 位随机码、失败统一错误、按设备+IP 限流、房主审批（stream） |
| 密码 | 只存 salted hash；不下发；不进 URL/日志/二维码 |
| 公开目录 | 默认关闭；房主显式 opt-in；只列 public+open；分页 |
| 频率 | 创建/加入/列表/信令/按键各自限流；`throttled + retryAfter` |
| 数据面隔离 | 只允许已审批成员互发 SDP/ICE/按键；跨房间 target 丢弃 |
| 输入 | 只接受已知按键码；限速；断线释放；不注入任意 JS/命令 |
| 媒体 | 服务器不解码/不存储；TURN 只转发加密媒体 |
| IP | 目录/成员列表不显示 IP；公开房间提示 WebRTC 可能暴露候选地址 |
| 滥用 | 房主踢人/关闭；公开目录举报入口（可后置）；TURN 配额 |
| 未成年人 | 不做公开语音/聊天；公开目录默认关闭；隐私说明可查 |
| 账号 | 游客可联机；账号只用于昵称/统计，不强制登录 |

---

## 12. 可观测性与指标

| 指标 | 用途 |
|---|---|
| room_create / join_success / join_fail | 漏斗与错误 |
| approve_wait_ms / kick / close_reason | 房间体验 |
| connection_mode（p2p/relay/ws） | NAT 成功率 |
| rtt_p50/p95、packet_loss | 网络质量 |
| input_latency_p95（stream） | 共享键盘手感 |
| bitrate / dropped_frames（stream） | 推流质量 |
| reconnect_success / host_left | 稳定性 |
| turn_concurrent / turn_denied | 容量与滥用 |
| abuse_report / rate_limited | 安全 |

- 只上报匿名房间 id/模式/耗时/版本；不上报密码、IP、按键内容、游戏画面。
- 服务端结构化日志：create/join/approve/kick/close，带房间 id 与成员 id，不带密码/TURN secret/原始 IP。
- 告警：TURN 饱和、join 失败率、relay 比例异常、房间泄漏/枚举。

---

## 13. 失败与恢复

| 场景 | 行为 |
|---|---|
| ICE 失败 | stream 重试一次 relay-only；BT 回 WS 中继；仍失败显示“无法建立连接” |
| TURN 不可用 | 降级直连/LAN，UI 明确；不静默卡住 |
| 客人断线 | 保留座位 30s；重连复用 member/room token；释放按键 |
| 房主断线 | 房间关闭，客人回大厅并提示；stream 停止推流 |
| 页面隐藏/切后台 | 释放按键；stream 降码率/暂停；返回恢复 |
| 满员 | `full`，不踢已有成员 |
| 房间过期 | `expired`，清理成员与 PeerConnection |
| 服务端重启 | 内存房间丢失；客户端提示“房间已结束”，不假装重连 |
| 多实例 | 需要 Redis pub/sub 或 sticky session；未配置时明确单实例限制 |

---

## 14. 服务端实现

### 14.1 模块

```text
apps/server/src/netplay/
├── room-registry.ts      房间 CRUD/TTL/成员/审批/踢人/目录
├── room-code.ts          6 位码、碰撞重试
├── rate-limit.ts         设备/IP/房间桶
├── ice.ts                TURN HMAC 凭据
├── netplay.gateway.ts    /__net 控制面 WebSocket
├── bt-adapter.ts         复用/包装现有 /__bt 逻辑
└── play-adapter.ts       /__play 信令（按 Flash spec）
```

- 现有 `websocket-runtime.ts` 保留 `/__bt`、`/__proxy`；新增 `/__net`、`/__play` 路由到 netplay 模块。
- 房间默认内存态；生产多实例用 Redis（房间/成员/信令广播）或 sticky session。没有 Redis 时文档写订单实例上限。
- 房间清理定时器：过期、空房、断线超时；测试环境可注入时钟。
- 所有上限（成员、消息、速率、TURN 并发）配置化，不用魔法数散落。

### 14.2 兼容迁移

1. 先加 RoomService 与 `/api/net/rooms`，`/__bt` 不改行为，只登记 legacy 房间。
2. 再把 `BtRoom` 弹层改成调用 RoomService；保留旧 query 作为 fallback。
3. 最后接 `/__play`，Flash 单机路径不变。
4. 任何一步失败可回退到旧 `BtRoom`/单机。

---

## 15. 客户端实现

```text
apps/web/src/netplay/
├── room-client.js       REST + /__net 控制面
├── bt-session.js        J2ME 房间 token -> iframe/runtime attach
├── stream-host.js       canvas/audio capture + peer connections
├── stream-guest.js      <video> + keypad -> DataChannel
├── input-merge.js       refcount 共享键盘
├── ice.js               拉取/缓存 ICE，失败回退 STUN
└── room-store.js        房间 UI 状态（成员/审批/错误）
```

- 大厅/详情用 `room-client`；进入游戏后 RuntimeHost 把 `roomToken` 传给对应 adapter。
- J2ME adapter 不重写 `bt.js`，只负责把 `roomToken`/ICE 注入 iframe query/config。
- Flash adapter 暴露 `capture()`/`injectKey()`；Host 组件在 `FlashPlayer` 里挂载，不改 Ruffle。
- 所有 PeerConnection/MediaStream/DataChannel 在退出、踢人、房间关闭、页面隐藏时清理。
- 输入合并只允许已知 code；不允许把房间消息当 JS 执行。

---

## 16. 分阶段实施

| 阶段 | 内容 | 工期 | 依赖 |
|---|---|---|---|
| N0 | 现状审计、房间模型/协议冻结、目录 metadata、UX 稿 | 1–2 周 | P0 |
| N1 | RoomService + REST 目录 + `/__net` 控制面 + 限流/TTL | 2–3 周 | N0 |
| N2 | J2ME BT 大厅接入 + 邀请/二维码 + TURN ICE 下发 | 2–3 周 | N1、现有 `/__bt` |
| N3 | Flash `/__play` 信令 + host 推流 + guest 观看（watch） | 3–4 周 | N1、Flash spec |
| N4 | Flash 共享键盘 + 踢人/断线释放 + 自适应码率 | 2–3 周 | N3 |
| N5 | 移动端/GeckoView、TURN/多实例、安全与真机验收 | 2–3 周 | N2/N4 |

- 总计 **12–18 周**（1–2 人）；与 V2 P5 并行时按关键路径计算。
- V2.0 可先发 **N0–N2（J2ME 大厅）**，把 Flash stream 放 V2.1；不要为了“联机大厅”一次性上两种模式。
- 如果产品要求 Flash 联机先上，则 N3/N4 先于 N2；两者共用 N1。

## 17. 验证矩阵

| 场景 | 桌面 | Android GeckoView | iOS |
|---|---|---|---|
| 创建/加入/密码错/满员/过期 | 必测 | 必测 | 标注未验证 |
| 房主审批/拒绝/踢人/关闭 | 必测 | 必测 | 标注未验证 |
| J2ME 蓝牙发现/连接/收发/退出 | 必测（两个标签页） | 必测（两机/两实例） | — |
| Flash 创建 → 审批 → 推流 → 观看 | 必测（两个窗口） | 必测（真机 host） | 未验证 |
| Flash 共享键盘/双人同键/断线释放 | 必测 | 必测 | 未验证 |
| P2P / TURN / relay-only 切换 | 必测 | 必测 | — |
| 网络切换/断线重连/房主离开 | 必测 | 必测 | — |
| 公开目录不泄露密码/IP | 接口测试 | — | — |
| 房间码枚举/限流/超大消息 | 接口测试 | — | — |
| TURN 饱和/无 TURN 降级 | 模拟 | 真机 | — |
| 输入延迟 <150ms LAN / 码率 | 测量 | 测量 | — |

- 浏览器冒烟：`pnpm test:web` + 两窗口脚本；Flash 用 `games/flash/fruit-madness/FruitMadness.swf`。
- 服务端：房间生命周期、密码、审批、隔离、踢人、过期、限流、目录隐私、ICE 凭据。
- 真机：GeckoView 的 WebRTC/媒体/后台/网络切换必须单独记录；不能拿桌面结果代替。
- 无 TURN/无真机时必须标注“未验证”，不能写“联机完成”。

## 18. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| WebRTC 在 GeckoView 的行为差异 | APK 联机失败 | N5 真机矩阵；能力探测；回退 WS/TURN |
| TURN 容量/成本 | 高并发失败 | 配额、并发监控、区域部署、relay-only 提示 |
| 房间码枚举/骚扰 | 公开房间被滥用 | 默认私密、审批、限流、举报/关闭 |
| Flash 共享键盘被部分 SWF 忽略 | 客人按键无效 | Fruit Madness 冒烟；能力提示；不承诺所有游戏 |
| 房主上传/发热 | 移动端体验差 | 480p/2 客、码率自适应、后台暂停、WiFi 建议 |
| J2ME 游戏主机语义不清 | 玩家误以为房主控制游戏 | UI 文案“房间主人≠游戏主机”；游戏内说明 |
| 多实例房间状态 | 信令跨实例丢失 | Redis/sticky；单实例限制写清楚 |
| 原始 IP/候选地址暴露 | 隐私风险 | 公开目录默认关闭；仅中继选项；不记录 IP |
| 现有 `/__bt` 兼容回归 | 旧链接失效 | legacy adapter + 保留 query + 回归测试 |
| 公开目录/聊天 UGC | 审核成本 | V2 不做聊天；目录默认关闭；后置举报 |

## 19. 待拍板

| # | 决策 | 建议 |
|---|---|---|
| D17 | V2.0 联机范围 | 先 J2ME BT 大厅（N0–N2）；Flash stream 放 V2.1 |
| D18 | 公开目录 | 默认关闭，房主 opt-in；V2.0 可不做目录 |
| D19 | “附近房间” | 改名为“同一网络”，显式开关，不做地理定位 |
| D20 | 房主离开 | 直接关闭房间；不做主机迁移 |
| D21 | TURN 策略 | auto + relay-only 可选；无 TURN 明确仅直连 |
| D22 | 新平台联机 | MRP/HTML5/libretro 先 `netplay=false`，不承诺 |

## 20. 验收

1. 创建房间 → 复制邀请 → 另一设备加入 → 审批 → 进入游戏/观看，全流程可用。
2. J2ME：两个客户端在同一房间内完成蓝牙发现、连接、收发字节、退出；不改变游戏内协议。
3. Flash：房主推流，客人看到画面/听到声音；客人键盘在 150ms LAN 内生效；两个客人同按一个键，释放一个不抬键。
4. 断线：客人断线释放按键并可 30s 重连；房主离开关闭房间并通知所有人。
5. 网络：P2P 失败自动 TURN/WS；无 TURN 明确提示；relay-only 可用。
6. 安全：错误密码/不存在房间同错误；5 次失败限流；跨房间信令被丢弃；目录不含密码/IP。
7. 移动：GeckoView 真机至少完成一次 host 或 guest；没有真机则明确标注未验证。
8. 单机回归：不进入联机时 J2ME/Flash 单机、存档、退出、键盘完全不变。