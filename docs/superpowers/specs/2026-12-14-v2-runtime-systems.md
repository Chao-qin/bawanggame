# 小潮霸王 V2 · 模拟器运行时系统升级

> 配套：[V2 升级蓝图](2026-12-14-v2-upgrade-blueprint.md) · [V2 设计系统](2026-12-14-v2-design-system.md) · [UI 覆盖清单](2026-12-14-v2-ui-coverage.md) · [新功能蓝图](2026-12-14-v2-feature-blueprint.md) · [现有功能兼容性总表](2026-12-14-v2-compatibility.md)
> 状态：R1 新增范围稿，未实施
> 目标：V2 不只换大厅和存档，模拟器内部的**画面系统、键盘/输入系统、内核系统**也要同步升级，并统一到 `RuntimeHost` 的契约里；不重写引擎，只重做宿主与交互层。
> 基线：`v1.7.1`（`c6b9cd7`）

---

## 0. 为什么必须一起升级

现有 V2 文档把运行时当成“Adapter 黑盒”，只定义了 `mount / pause / destroy`，但玩家每天真正接触的是：

1. **画面**：缩放、比例、旋转、全屏、安全区、像素清晰度、滤镜、帧率、截图。
2. **键盘/输入**：屏幕键盘、实体键盘、手柄、鼠标、触控坐标、按键方案、震动、延迟。
3. **内核**：J2ME/Flash/MRP 的加载、版本、缓存、音频、内存、崩溃恢复、存档桥、许可。

如果这三套系统不一起升级，会出现：

- 新大厅 + 新存档 + 旧播放器，玩家仍然觉得“游戏里还是旧东西”；
- Adapter SDK 只换了外壳，每个平台仍要特判画面和键盘；
- 新平台接入时重复实现缩放、按键、音频、存档；
- 画面/键盘的性能与可访问性问题被 UI 改版放大。

**结论：运行时系统升级是 V2 的独立工作流，与存档中心、Adapter SDK 并行，但不能晚于 P4。**

---

## 1. 现状盘点

### 1.1 画面系统

| 运行时 | 现有实现 | 主要问题 |
|---|---|---|
| J2ME | `orientation.js`、`ScreenPlace.jsx`、`PhoneMarkup.jsx`、`responsive.js`、`mobile-ui.css` 的舞台/键盘布局 | 旋转、全屏、缩放、安全区各自处理；缺少统一缩放模式、整数倍/像素对齐、滤镜、帧率预算、截图 |
| Flash | `FlashPlayer.jsx`、`flash-player-box.js`、`orientation.js` | 舞台比例与容器尺寸耦合；横屏露边、缩放与键位坐标变换分散 |
| MRP | `MrpPlayer.jsx`、`PhoneMarkup.jsx` | 分辨率检测与舞台尺寸分散；旋转/全屏与 J2ME 不完全一致 |
| local-revival | `LocalRevivalPlayer.jsx` | 独立内联样式，绕过 token；V2 只套壳，但画面契约仍需接入 |
| 新平台 | 无 | 每个平台都要重新实现缩放、比例、旋转、全屏、截图 |

现有正确契约（必须保留）：单一 `responsive.js` owner、`orientation.js` 旋转、`rotated-scroll.js` 横屏滚动、安全区、8 视口矩阵、44px 触控。

### 1.2 键盘/输入系统

| 能力 | 现有实现 | 主要问题 |
|---|---|---|
| 屏幕键盘 | `RuntimeKeypad.jsx`、`KeypadPiece.jsx`、`FlashKeypad.jsx`、`ScreenKeypad.jsx` | 运行时各自实现；布局、拖拽、缩放、透明度、停靠/浮动不一致 |
| 实体键盘 | `keyboard/system.js`、`keyboard/native-keys.js`、`SchemePanel` | 映射层与屏幕键盘耦合；重复键、冲突、IME、组合键处理不统一 |
| 手柄 | `GamepadPanel.jsx`、`rumble.js`、`keyboard` 页 | 连接状态、断连、震动、死区、重映射分散 |
| 方案 | `xiaochao.input.schemes.v2`、`scheme-upgrade.js`、`SchemeManager` | 方案格式与市场/导入导出未统一版本；跨平台方案校验不足 |
| 触控/指针 | `touch-layout.js`、`touchpad.js`、`hit-test.js`、`rotated-scroll.js` | 触摸坐标、旋转坐标、Flash 鼠标、DOS 指针没有统一变换层 |
| 反馈 | `haptics.js`、`ui-feedback.js` | 震动强度/开关/降级不统一；低端机可能反而增加延迟 |

现有正确契约（必须保留）：`xiaochao.input.schemes.v2` 向后兼容、每游戏方案、44px 触控、横屏键盘、不阻塞游戏画面、实体手柄页。

### 1.3 内核系统

| 运行时 | 内核 | 现状 | 主要问题 |
|---|---|---|---|
| J2ME | pluotsorbet 系 | `runtime/j2me/kernel`、iframe 运行 | GPLv2；加载/版本/健康/缓存/崩溃恢复没有统一注册表 |
| Flash | Ruffle 0.8 | `public/ruffle`、in-page | 版本固定；SharedObject 跨源/本机 SWF 键不稳定；核心更新与缓存策略未统一 |
| MRP | vmrp | `runtime/mrp/vmrp` | GPLv3；虚拟 FS 快照/自动备份只有 1 份；内存/32 MiB 上限 |
| local-revival | 服务端 HTML | `LocalRevivalPlayer` | 无存档能力；安全模型与 HTML5 平台不同 |
| 新平台 | libretro / js-dos | 无 | 许可、WASM 线程、缓存、性能、输入、存档、崩溃恢复都要从零接 |

现有正确契约（必须保留）：J2ME iframe ready/exit/cancel、Ruffle 重挂载、MRP preRun/pending、运行时失败页、退出 flush、直接链接恢复。

---

## 2. 目标行为

1. **一套画面契约**：所有运行时通过 `DisplayHost` 设置缩放、比例、旋转、全屏、安全区、滤镜、截图；玩家在设置里看到的选项一致。
2. **一套输入契约**：所有运行时通过 `InputHost` 接收触摸、实体键盘、手柄、鼠标/指针、IME；按键方案可导入导出、跨平台校验、冲突提示。
3. **一套内核契约**：所有内核通过 `KernelRegistry` 注册版本、能力、资源、许可、宿主支持；加载、缓存、健康、崩溃、回退一致。
4. **行为不回归**：J2ME/Flash/MRP 的启动、输入、存档、退出、横屏与 V1 逐项对齐；旧方案、旧存档、旧直链不失效。
5. **可度量**：每个运行时记录启动时间、首帧、FPS P95、输入延迟、内存、崩溃/白屏；没有证据不算完成。
6. **可降级**：低端机、GeckoView、iOS、无 WebGL/无 blur 时有明确回退，不改变布局与操作。

## 3. 非目标

- 不重写 J2ME VM、Ruffle、vmrp 的内部渲染或字节码执行。
- 不做游戏内金手指、作弊、即时回放、录像编辑。
- 不做云游戏/串流。
- 不在 V2 内承诺所有 libretro 核心在 iOS 可用。
- 不引入需要原生安装的模拟器内核。

---

## 4. 画面系统升级（DisplayHost）

### 4.1 契约

```js
interface DisplayHost {
  mount(container, { game, runtime, initial })
  setScaleMode(mode)        // integer | aspect | fit | fill | custom
  setAspect(ratio)          // 1:1 / 4:3 / 16:9 / original
  setFilter(filter)         // nearest | linear | crt | off
  setRotation(deg)          // 0 | 90 | 180 | 270
  setFullscreen(on)
  setSafeArea(insets)
  setFrameBudget({ fps, maxFrameMs })
  capture(): Promise<Blob>  // 截图/分享卡
  resize()
  destroy()
}
```

- `DisplayHost` 只负责“舞台 + 画面 + 坐标变换”；游戏引擎仍由各运行时自己的 canvas/iframe 提供。
- `RuntimeHost` 把 `DisplayHost`、`InputHost`、`KernelHandle`、`SaveAdapter` 组合起来；页面不直接操作 canvas 尺寸。
- 旋转后的触摸坐标由 `DisplayHost` 统一变换；`rotated-scroll.js` 继续负责浮层滚动，不重复实现。

### 4.2 缩放与比例

| 模式 | 规则 | 默认 |
|---|---|---|
| integer | 整数倍缩放，像素对齐；四周留黑边 | 像素游戏默认 |
| aspect | 保持原始比例，fit 到可用区域 | J2ME/MRP 默认 |
| fit | 拉伸到舞台，可能变形 | 用户可选 |
| fill | 裁切填满，可能丢边 | 用户可选 |
| custom | 用户拖拽/缩放/位移，保存到每游戏设置 | 高级 |

- 默认值按运行时：J2ME/Flash/MRP = `aspect`；libretro 像素核心 = `integer`；HTML5 = `fit`（由内容声明）。
- 每游戏记忆缩放模式、比例、旋转、滤镜、全屏；换设备后随设置包导入。
- 窗口尺寸变化只重算一次，不在滚动/resize 循环里反复写 canvas 尺寸。

### 4.3 滤镜与渲染

- 默认 `nearest` 用于像素游戏，`linear` 用于视频/3D；`crt` 是可选装饰，必须有性能开关。
- CRT/扫描线/色彩校正只在 canvas/WebGL 层做，不覆盖操作层；低端机自动关闭。
- 帧率预算：默认 60fps，P95 帧间隔 < 20ms；低于阈值时提示“降低滤镜/关闭模糊”，不静默降级。
- 截图：从游戏 canvas 抓取，输出分享卡尺寸；失败回退到封面/首字母。
- 画面设置变更不能重置游戏；需要重启的（如内核分辨率）明确提示。

### 4.4 旋转、全屏与安全区

- 保留 `orientation.js` 的 90° 旋转契约；横屏舞台只保留安全区，工具栏浮在舞台上。
- 全屏使用现有 fullscreen API 回退；退出全屏恢复原滚动位置。
- 刘海/手势条/圆角屏：`--safe-area-*` 统一；游戏画面不被主行动遮挡。
- 折叠屏/多窗口：resize 后重算舞台，不重建运行时；测试 1024×768、1365×768、分屏。

### 4.5 性能与可访问性

- 不在游戏舞台上使用 `backdrop-filter`；毛玻璃只用于 HUD/工具栏/浮层。
- 画面缩放不改变控件字号；200% 文字缩放不裁切主行动。
- 高对比/AMOLED 主题下，游戏画面保持原色，HUD 使用语义色。
- `prefers-reduced-motion` 不影响游戏帧率，只关闭 UI 动画。

---

## 5. 键盘/输入系统升级（InputHost）

### 5.1 契约

```js
interface InputHost {
  attach(target, { runtime, game, scheme })
  setScheme(scheme)                   // 屏幕键盘 + 实体映射
  setDeviceFamily(family)             // touch | keyboard | gamepad | pointer | ime
  setLayout(layout)                   // docked | floating | hidden | split
  setOpacity(value)
  setHaptics(on)
  captureKey(callback)                // 编辑方案时捕获
  flush()                             // 退出前释放按键/指针
  destroy()
}
```

- 输入层只产生“语义按键/轴/指针”，由 `InputHost` 映射到运行时；运行时不再各自读 DOM 键盘。
- 屏幕键盘、实体键盘、手柄共用同一份 `InputScheme`；每个设备族可有覆盖层。
- 多指触控、鼠标、指针、IME 都走同一坐标变换；旋转/缩放由 `DisplayHost` 提供。

### 5.2 屏幕键盘

- 统一两种布局：停靠（docked）与浮动（floating）；支持拖拽、缩放、透明度、左右手、自动隐藏。
- 默认布局按平台：J2ME 电话键盘、Flash 方向键+动作键、MRP 电话键盘、libretro 手柄、DOS 键盘+鼠标。
- 每个按键 44×44 触控区；视觉可以小，命中区不能小；相邻按键间距 ≥ 8。
- 按键标签支持中文/英文/俄文；长按/连发/组合键有明确反馈。
- 键盘不遮挡主行动；横屏时保留现有舞台布局，不把竖屏页面拉宽。
- 方案编辑支持拖拽、缩放、对齐、撤销、重置、导入/导出、预览；离开未保存时提示。

### 5.3 实体键盘、手柄与指针

- 实体键盘：`keydown/keyup`、重复键、组合键、IME、浏览器快捷键冲突；提供“捕获按键”浮层与冲突提示。
- 手柄：Gamepad API 连接/断连、死区、轴映射、震动、低电量提示；不支持时显示说明。
- 鼠标/指针：Flash 鼠标、DOS 指针、触控板模式；指针锁定只在用户手势后请求。
- 输入延迟：从触摸/按键到游戏收到语义事件的目标 P95 < 16ms；用 `performance.now()` 采样，记录设备与运行时。
- 触摸滚动/缩放与游戏输入冲突时，优先保证游戏操作；浮层滚动只在浮层内接管。

### 5.4 方案格式与市场

- 继续使用 `xiaochao.input.schemes.v2`，新增 `formatVersion`、`platform`、`deviceFamily`、`checksum`；旧方案自动升级，不重置。
- 方案码 = base64url(JSON + version + checksum)，限制长度；导入前校验平台、按键冲突、非法值。
- F08 方案市场只做官方内置 + 方案码/二维码，不做公开上传榜单；官方方案随包内置。
- 每游戏方案、全局方案、平台默认方案三层优先级明确；套用前显示差异摘要，可撤销。

### 5.5 可访问性

- 所有图标按钮有可访问名称；按键状态不只靠颜色。
- 支持左手/右手布局、透明度、按键大小；200% 文字缩放不裁切。
- 震动可关闭；不使用持续震动作为唯一反馈。
- 键盘导航可达；焦点可见；Esc/返回按层关闭。

---

## 6. 内核系统升级（KernelRegistry）

### 6.1 注册表

```js
KernelManifest {
  id, label, engine, version,
  license: { name, url, sourceOffer? },
  assets: [{ type, url, sha256, bytes, version }],
  hosts: { browser, gecko, ios },     // supported | probe | unsupported
  capabilities: { saveRam, saveState, audio, threads, gpu, netplay },
  limits: { maxContentBytes, memoryHintMB, bootBudgetMs },
  health: { lastBootMs, lastError, crashCount },
}
```

- 内核资源按内容哈希 URL 提供；`sw.js` 按版本缓存；更新可回滚。
- 内核版本与 app 版本解耦；服务端可发布“推荐版本/最低版本”，客户端不强制升级到不兼容版本。
- 注册表只描述能力，不把引擎代码打进大厅首包。

### 6.2 生命周期

```text
resolve manifest -> ensure assets (cache/verify) -> instantiate (worker/main)
-> ready -> running -> pause/resume -> flush -> destroy
                         -> crash -> report -> fallback/reload
```

- 启动预算：缓存后 < 3s；超时显示错误页与重试，不白屏。
- 音频必须用户手势后解锁；后台暂停；恢复时重新对齐音频时钟。
- 内存：记录 `performance.memory`（可用时）与运行时自报；低端机降级分辨率/滤镜。
- 崩溃：捕获 error/unhandledrejection/worker crash；上报匿名事件；保留存档；提供“重新启动/返回大厅”。

### 6.3 存档桥

- 内核提供 `saveRam()`、`loadRam()`、`saveState()`、`loadState()`、`flush()`；不支持的能力在 manifest 中声明。
- 退出/后台前 flush；读档重启后应用；与 6.1 的 SaveAdapter 对接。
- 本机 Flash SWF 没有稳定 SharedObject 键时，明确 `save=false`，不承诺导出。

### 6.4 许可与合规

- 现有 J2ME GPLv2、vmrp GPLv3、Ruffle MIT/Apache 全部登记到 NOTICE；Web/APK 分发提供源码获取方式。
- 新核心先过许可评估；GPLv2-only 与 GPLv3 的兼容性单独判断；非商用核心不进入默认分发。
- ROM/内容只允许用户自带或明确可再分发；目录带 `license/provenance`。

### 6.5 可观测性

| 指标 | 用途 |
|---|---|
| boot_ms、first_frame_ms | 启动预算 |
| fps_avg、frame_p95、long_tasks | 性能回归 |
| input_latency_p95 | 输入体验 |
| memory_mb、wasm_pages | 低端机降级 |
| crash_count、white_screen_count | 稳定性 |
| save_write_success、save_restore_success | 存档可靠性 |

- 只上报匿名计数/耗时/内核版本；不上传游戏名、存档内容、账号信息。
- 现有 `/collect` 需要扩展事件类型与 kind 白名单；否则新平台数据被拒绝。

---

## 7. 集成关系

```text
RuntimeHost
├── DisplayHost     画面/缩放/旋转/全屏/截图
├── InputHost       触摸/键盘/手柄/指针/IME
├── KernelHandle    内核加载/运行/暂停/崩溃/资源
└── SaveAdapter     存档/读档/导出/导入/分支
```

- `App.jsx` 只选 Adapter 与路由，不写平台画面/键盘分支。
- Adapter manifest 声明 `isolation / host / capabilities / controls / limits`；RuntimeHost 负责编排。
- 现有 iframe ready/exit/cancel、Ruffle 重挂载、MRP preRun/pending 都保留；迁移只替换宿主层。
- 大厅/详情/播放器 UI 只消费 RuntimeHost 暴露的状态与动作。

---

## 8. 分阶段实施

| 阶段 | 内容 | 工期 | 依赖 |
|---|---|---|---|
| RS0 | 盘点现有画面/键盘/内核触点，建立基线（设备、FPS、输入延迟、启动） | 1–2 周 | P0 |
| RS1 | DisplayHost + 画面设置迁移（J2ME/Flash/MRP） | 3–4 周 | RS0 |
| RS2 | InputHost + 键盘/方案迁移（屏幕键盘、实体、手柄） | 4–5 周 | RS1 |
| RS3 | KernelRegistry + 三运行时行为对齐 + 健康/崩溃/缓存 | 4–6 周 | RS2 |
| RS4 | 新平台接入（HTML5 + 一个核心）走同一契约 | 4–6 周 | RS3、许可 |

- RS1/RS2 可与存档中心并行；RS3 必须在 Adapter SDK 迁移前完成契约冻结。
- 每个阶段独立 worktree/PR；行为对齐 PR 与视觉 PR 分开，便于回滚。
- 总工期 16–23 周（1–2 人）；与 V2 其他工作流并行时按关键路径计算。

## 9. 验收矩阵

| 维度 | 必测 |
|---|---|
| 运行时 | J2ME / Flash / MRP / local-revival / HTML5 / 一个 libretro 核心 |
| 宿主 | 桌面 Chrome、Android GeckoView 真机、iOS WKWebView（标注未验证） |
| 画面 | 320/390/430/844×390/1024×768/1365×768；旋转、全屏、安全区、折叠/分屏 |
| 缩放 | integer/aspect/fit/fill/custom；每游戏记忆；换设备导入 |
| 滤镜 | nearest/linear/off/CRT；低端机降级 |
| 键盘 | 停靠/浮动、拖拽/缩放、透明度、左右手、实体键盘、手柄、指针、IME |
| 方案 | 旧方案升级、导出/导入、跨平台拒绝、冲突提示、撤销 |
| 内核 | 首次/重复启动、缓存、更新、回滚、崩溃、白屏、后台恢复 |
| 存档 | RAM/state、flush、读档重启、导出/导入、本地 SWF 限制 |
| 性能 | 启动 <3s、FPS P95、帧间隔 P95 <20ms、输入延迟 P95 <16ms、内存 |
| 可访问性 | 200% 文字、焦点、44px、颜色独立、reduced motion |

## 10. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 三套运行时行为差异大 | 统一契约变成大量特判 | 先做 capability 矩阵与回归 fixture；允许平台声明差异 |
| 输入延迟回退 | 玩家感知“更卡” | 独立性能基线；每次迁移对比 P95；不允许用 React 重渲染驱动按键 |
| 画面缩放/旋转回归 | 黑边、错位、触摸偏移 | 统一坐标变换测试；8 视口 + 真机；保留旧路径 feature flag |
| 内核缓存/更新失败 | 白屏/旧核心 | 内容哈希 URL、版本化 SW、回滚、完整性校验 |
| 许可 | 无法分发 | 现有 GPL 盘点 + 新核心评估 + NOTICE/源码提供 |
| GeckoView 差异 | APK 通过不了 | 每个阶段 GeckoView 真机验证，不只跑桌面 Chrome |
| 毛玻璃/HUD 性能 | 掉帧 | 游戏舞台禁用 blur；HUD 限制层数；低端机降级 |

## 11. 待拍板

| # | 决策 | 建议 |
|---|---|---|
| D13 | 默认缩放模式 | J2ME/Flash/MRP `aspect`；libretro 像素核心 `integer` |
| D14 | 默认键盘布局 | 按平台预设，用户可改；不强行统一成一套键位 |
| D15 | 内核更新策略 | 服务端推荐版本 + 客户端回滚；不自动强更 |
| D16 | 首批核心 | HTML5 必做；libretro 先 NES 或 GBA，先过许可与 GeckoView |