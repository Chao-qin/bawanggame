# Review Report

## Context

- PR: 未创建（本地 review）
- Base SHA: `a6289a4`
- Head SHA: `6eebbb1`（CSS 增量 `6eebbb1` 已纳入；后续 `217ca38` 仅改 spec/提示文案）
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: 默认（未显式设置）
- Context budget: 未显式设置（≤300k）
- Review round: `R2`
- Review pass: `diff`

## R1 Findings 复核

- **[P2] 横屏浮空 150%–160% 裁掉开始/选择**：已修复。`ownPlace` 的 `corner` 分支用 `heightRoom / SCALE_RANGE.max * ratio` 约束宽度，`scaledBox` 以底边为锚点向上生长；最大缩放顶边 ≥ `inset.top`。单测覆盖 5 种屏幕 × 3 种比例 × 左右块；浏览器 GP-14B/14C 实测 top=0、Escape 可触发。通过。
- **[P2] 每块单独缩放/恢复默认缺失**：已实现。`scales` 按 piece 持久化并归一化；`FloatingPiece` 读取 `prefs.scales?.[piece] ?? prefs.scale`；菜单只更新/清除当前块；设置页滑杆清空 `scales` 作为默认大小。GP-0D/0E 实测 nav 233 / actions 179，清除后均 179。通过。
- R1 P3：注册表重复已由 `SCREEN_KEYPADS.filter(k => k.corner)` 派生；inset 注释补 `top`；四键/横屏/分块/最大缩放单测补齐；手机画廊预览改用 `familyLayout`；互换开关对 `splitPortrait` 改为「左右互换」并清理竖屏 offsets；开始/选择放大到 1.3×1.2。通过。
- 手机嵌入比例：`e5f596e` 被通用规则覆盖，`6eebbb1` 移到通用规则之后并用 `height:auto/min-height:0/align-self` 生效（J2ME 390×844 下 263px、7 键可见）。修复真实，但特异性方式脆弱（P3）。

## Findings

### [P3] 单块放大到约 108% 以上时两拇指块重叠 — apps/web/src/runtime/KeypadPiece.jsx:155-159、ScreenKeypad.jsx:20-31

390×844 竖屏、gamepad-4/6 浮空，单块调到 ≥~1.1 时两块向内侧生长且无互斥约束；390 可用宽约 374px，两块基准各约 179.4px，超过约 108% 即重叠。默认 1.0 不重叠，属玩家主动缩放；spec 只记录了 320px@1.6 的风险。

Fix: 在 spec 补充 390 宽下的重叠阈值，或给单块放大上限/另一块避让。

### [P3] 手机嵌入比例修复依赖选择器特异性堆叠 — apps/web/src/runtime/runtime-keypad.css:169-188

`6eebbb1` 通过重复 `[data-keypad-style]`、额外 `:not(...)` 和源码顺序覆盖通用非 T9 规则；当前正确，但新增样式或调整顺序易回归。超大竖屏下 `max-height: min(54vh,490px)` 与 `width:100%` 冲突时可能破坏比例（不阻塞）。

Fix: 后续把三类手柄竖屏高度收敛为同一组规则或 CSS 变量。

### [P3] `keypad-prefs.js` 注释与实现漂移 — apps/web/src/runtime/keypad-prefs.js:17-20,114-115

头部字段说明未列 `scales`；`swap` 仍写“横屏分块互换”，但浮空竖屏也互换；`DEFAULT_PLACE` 注释仍像“每个恢复默认”，实际拖动柄菜单按块重置。

Fix: 更新注释。

### [P3] `verify:gamepad` 仍把布局写死为六键 — apps/web/verify-gamepad.mjs:23-24,33-36

`PORTRAIT/LANDSCAPE` 固定 `flash-six-*`；当前只在六键状态取点，后续几何变化时脚本不会给出有效回归信号（R1 遗留）。

Fix: 按当前 `prefs.style` 或 DOM 推导布局。

## Verification

- 本轮受限只读 diff review，未执行命令；审阅 `/tmp/gamepad-r2-diff.patch` 与 `/tmp/gamepad-r2-css-delta.txt`，以及 KeypadPiece/keypad-place/keypad-prefs/ScreenKeypad/KeypadSettingsFields/KeypadGallery/system/layouts/runtime-keypad.css/mobile-ui.css/FlashPlayer/FlashKeypad 调用链。
- 调用方证据（未复跑）：unit 371/371、build 成功、`verify:gamepad` 26/26、`verify.mjs` RESULT PASS、J2ME 嵌入截图 263px/7 键。

## Residual Risk

- 未验证：真实 Android WebView、iOS Safari、MRP 实际渲染、真实多点触控、实体手柄；手机族映射仍只有单测。
- 已接受：单块放大 ≥~108% 重叠；320px@1.6 重叠；开始/选择 1.0 倍约 49×46px。
- 旧存储 `placement:'docked'` 按 spec 视为显式选择。
- 不同 Flash 游戏对 KeyZ/KeyC/Enter/Escape 的期望不同。

## Decision

- `pass`

R1 两条 P2 均真实验证修复；新增 4 条 P3 不阻塞。
