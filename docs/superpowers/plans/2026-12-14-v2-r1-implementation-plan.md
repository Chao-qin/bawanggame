# 小潮霸王 V2 · R1 实施计划

> 状态：R1 计划稿，未实施
> 基线：`v1.7.1`（`c6b9cd7`）
> 规格：[V2 升级蓝图](../specs/2026-12-14-v2-upgrade-blueprint.md) · [运行时系统升级](../specs/2026-12-14-v2-runtime-systems.md) · [设计系统](../specs/2026-12-14-v2-design-system.md) · [UI 覆盖清单](../specs/2026-12-14-v2-ui-coverage.md) · [联机系统设计](../specs/2026-12-14-v2-netplay-design.md) · [现有功能兼容性总表](../specs/2026-12-14-v2-compatibility.md)
> 原则：一个工作包一个 worktree/分支/PR；行为对齐 PR 与视觉 PR 分开；每个阶段有可复现证据再进下一阶段。

## 0. 任务契约

| 项 | 内容 |
|---|---|
| 目标行为 | 存档不丢、默认毛玻璃、运行时画面/键盘/内核统一、旧链接/快捷方式不失效、游客不被登录墙挡住 |
| 修改范围 | `apps/web`、`runtime/*`、`apps/server`、`apps/mobile`、文档与验证脚本；不重写引擎内部 |
| 不可破坏 | 现有 J2ME/Flash/MRP 启动/输入/存档/退出/横屏；`orientation.js`/`responsive.js`/`rotated-scroll.js`；`xiaochao.input.schemes.v2`；iframe ready/exit/cancel；旧分享链接/App Links/快捷方式 |
| 验收 | 每阶段有桌面 + GeckoView 真机 +（适用时）iOS 结论；存档导入不覆盖新槽；毛玻璃有降级；FPS/输入延迟有数字 |

## 1. 工作包

### WP0 · 基线与决策（P0，2–3 周）

- 冻结 D1–D16（见升级蓝图 §0）。
- 复核 v1.7.1：路由、存档、运行时、键盘、画面、内核、分享链接、快捷方式、原生宿主触点。
- **兼容矩阵**：按 [现有功能兼容性总表](../specs/2026-12-14-v2-compatibility.md) 覆盖所有现有功能，冻结 C0–C4 与验证方式。
- 许可盘点：现有 GPLv2/GPLv3、Ruffle、新核心候选；NOTICE/源码提供方式。
- 宿主矩阵：桌面 Chrome、Android GeckoView 146、iOS WKWebView；记录版本、能力、限制。
- ADR：存档包 v2、导入安全、账号后端、路由别名、毛玻璃材质。
- 指标定义：存档成功率、恢复成功率、启动、FPS P95、输入延迟 P95、崩溃/白屏、毛玻璃帧率。
- 产出：决策记录、基线报告、许可清单、宿主机型表、指标字典。

**退出**：D1–D16 有结论；兼容矩阵 C0–C4 全覆盖；许可与宿主矩阵有书面结论；文档已提交到 `spec/v2-blueprint-r1` PR。

### WP1 · 存档中心（P1，4–6 周）

- `save-catalog.js`：统一 `list/read/save/remove/restore/export/import/copy/flush`。
- 三运行时适配：J2ME 复用 `Saves`；Flash host 归一化；MRP 补 export/import/copy，自动槽 1→3。
- 包 v2：一槽多文件、`formatVersion`、`profile.json`、`settings.json`、checksums；旧 JSON 备份兼容。
- 导入事务：预备份、逐槽比较、staging、回滚、逐槽报告。
- UI：存档中心、单游戏时间轴、导入预览、容量提示、孤儿存档。
- 验证：8.1 全矩阵；桌面 + GeckoView 真机；清站点数据恢复。

**退出**：旧包不覆盖新槽；导入中断可回滚；三运行时读写档零回归；旧备份可导入。

### WP2 · UI 系统化 + 默认毛玻璃（P2，4–6 周）

- token：primitive → semantic → material → component；旧 token 映射与别名。
- **Text 文字基类**：默认 span，封装 size/weight/tone/truncate/lines/numeric；所有玩家可见文字走 Text；lint/CI 禁止字面量字号/字重/颜色。
- 组件：SurfaceCard/ListRow/Chip/Badge/StateView/Layer/GameCard/GlassSurface/Text。
- 毛玻璃：默认 glass、浅/深 tone、`@supports`、低端机/减少透明回退、HUD/Sheet/底栏。
- 首页：继续游戏、存档入口、平台胶囊。
- **深层页面**：统一 L1–L3 PageBar/返回栈；先迁移存档、键盘方案、游戏详情、设置、我的/设备；深链合成父级栈，旧路由保留别名。
- 不换 IA；B+ 留到 WP6。
- 验证：8 视口、6 主题、reduced motion、减少透明、200% 文字、GeckoView 帧率。

**退出**：毛玻璃不支持时布局零差异；老用户主题不被覆盖；CSS 预算与 INP/帧率达标。

### WP3 · 运行时系统（P3，8–12 周）

按 [运行时系统升级](../specs/2026-12-14-v2-runtime-systems.md) 的 RS0–RS3：

- RS0：画面/键盘/内核基线（启动、FPS、输入延迟、内存、崩溃）。
- RS1：DisplayHost + 画面设置迁移（J2ME/Flash/MRP）。
- RS2：InputHost + 键盘/方案迁移（屏幕键盘、实体、手柄、指针/IME）。
- RS3：KernelRegistry + 三运行时行为对齐 + 缓存/健康/崩溃/存档桥。
- 验证：三运行时 × 三宿主 × 画面/键盘/内核矩阵；P95 数字。

**退出**：行为与 V1 对齐；输入延迟 P95 <16ms；帧间隔 P95 <20ms；GeckoView 真机通过。

### WP4 · Adapter SDK + 传播功能（P4，6–8 周）

- `apps/web/src/platforms/<id>/manifest.js` + `adapter.js`；RuntimeHost 组合 DisplayHost/InputHost/Kernel/Save。
- 现有三运行时迁移；契约测试；`verify:runtime`。
- 游戏年报、分享卡、方案市场；本地账本接入。
- 路由别名/永久重定向；分享来源 schema 扩展；App Links/快捷方式回归。
- **退出**：行为零回归；旧链接可用；新平台可只加 manifest + adapter + fixture。

### WP5 · 首批新平台 + 联机（P5，8–12 周）

- HTML5：独立 origin sandbox + storage bridge + CSP；一个 libretro 核心（NES 或 GBA）。
- 许可、宿主、fixture、内容 provenance；feature flag。
- **联机（V2.0）**：RoomService + `/api/net/rooms` + `/__net` 控制面；J2ME `/__bt` 大厅、邀请/二维码、TURN ICE、成员/关闭。
- **联机（V2.1）**：Flash `/__play` 房主推流、客人观看、共享键盘、审批/踢人；详见 [联机系统设计](../specs/2026-12-14-v2-netplay-design.md)。
- 公开房间默认关闭；每周挑战、百科；公开房间不做聊天/UGC。
- **退出**：每平台启动/输入/存档/退出/性能有证据；联机房间/审批/断线/满员/TURN 有证据；许可通过。

### WP6 · B+ 新壳 + 玩家中心 + 账号（V2.1，8–12 周）

- B+ 导航、详情页、我的、登录/设备/统计、播放器壳；`?shell=v2` 灰度。
- **深层页面**：详情/存档/设备/条款等 L1–L3 按新壳迁移；深链、返回、刷新、旋转、Sheet 叠加逐项回归。
- 账号后端 ADR 落地：Postgres + 对象存储、会话、OTP、配额、隐私/协议/未成年人/数据导出、DR。
- 云备份只含存档/设置/玩家数据；不含游戏本体。
- **退出**：覆盖清单全部实现或明确保留；灰度无 P0/P1；回退开关可用；安全/隐私/限流通过。

## 2. 依赖与并行

```text
WP0 ─┬─ WP1 ──────────────┐
     ├─ WP2 ──────────────┤
     └─ WP3 ──────────────┴─ WP4 ─┬─ WP5
                                   └─ WP6（账号需 ADR）
```

- WP1/WP2 可并行；WP3 在 WP1/WP2 后启动；WP4 在 WP3 契约冻结后启动。
- WP6 不阻塞 V2.0；V2.0 = WP0–WP5 的 HTML5 + 旧壳 + 毛玻璃。
- 每个 WP 内再拆 1–3 个 PR；修复 PR 不混入新功能。

## 3. 验收证据

| 阶段 | 必需证据 |
|---|---|
| WP0 | 决策记录、许可清单、宿主矩阵、基线数字、兼容矩阵 |
| WP1 | 存档矩阵、导入回滚日志、真机清数据恢复、旧备份导入 |
| WP2 | 8 视口截图、6 主题、毛玻璃支持/不支持、帧率 |
| WP3 | 三运行时行为对齐表、FPS P95、输入延迟 P95、GeckoView 真机 |
| WP4 | Adapter 契约测试、旧链接/快捷方式回归、分享/恢复 |
| WP5 | 每平台验证脚本、联机房间/审批/断线/满员/TURN、许可结论、性能/崩溃 |
| WP6 | 灰度报告、账号安全/隐私审计、删除/导出、回退演练 |

## 4. 风险与回退

- 每个 WP 独立 feature flag；运行时行为对齐失败可回旧路径。
- 存档导入失败必须回滚，不能留下半套数据。
- 毛玻璃失败自动回退不透明；不阻塞功能。
- 新平台许可未过则只保留 HTML5，不引入核心。
- 账号后端未就绪则 V2.1 延后，不阻塞 V2.0。
- 没有真机/GeckoView 证据时，交付报告必须标注“未完成真机验证”，不得写成“已完全修复”。