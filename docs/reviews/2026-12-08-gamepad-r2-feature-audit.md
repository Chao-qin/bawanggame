# Review Report

## Context

- PR: 未创建（本地 review）
- Base SHA: `a6289a4`
- Head SHA: `6eebbb1`（后续 `217ca38` 仅改 spec/提示文案）
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: 默认（未显式设置）
- Context budget: 未显式设置（≤300k）
- Review round: `R2`
- Review pass: `feature-audit`

## R1 P2 复核

### 每块单独缩放 / 恢复默认 — 已满足

`FloatingPiece` 读取 `prefs.scales?.[piece] ?? prefs.scale`；菜单 +/− 只写 `scales[piece]`；「恢复这个键盘的位置和大小」只移除本块 `offsets`/`scales`；设置页滑杆是 family 默认大小并清空逐块覆盖；`DEFAULT_PLACE` 清空所有块；`normalizeScales` 只接受合法 piece 名并夹到 0.6–1.6。浏览器 GP-0D/0E 覆盖。

### 横屏浮空大缩放裁掉开始/选择 — 已满足

`ownPlace` corner 分支用 `(heightRoom / SCALE_RANGE.max) * ratio` 限制宽度，`scaledBox` 底边贴底向上生长；160% 时顶边回到 `inset.top`。单测与 GP-14B/14C 覆盖。

## 三种样式与 4/6 区分

- `gamepad`、`gamepad-4`、`gamepad-6` 均在注册表和 phone/flash styles 中；名称、描述、`styleHint` 明确 3/5/7 键与手机动作含义。
- 原手柄布局、A/B 映射、auto→docked、竖屏不分裂保持。
- 目录、设置、方案编辑器、画廊预览均接入三款；手机图例正确。

## Findings

### [P3] spec 六键右块高度写 5.2，实现/CSS 为 5.8

已在 `217ca38` 修正 spec 为 5.8；R2 审查时仍为 5.2。

### [P3] 手机运行时新键的端到端按键映射只有单测，没有浏览器冒烟

`verify:gamepad` 只对 Flash 做触摸注入；CSS delta 只证明 J2ME 外观与图例。映射代码与 A/B 同路径，风险低，但未端到端验证。

Fix: 补 J2ME/MRP 按键冒烟，或在交付报告明确列为未验证项。

### [P3] 160% 短横屏下拖动柄可能轻微压到块顶部按键边缘

动作块顶边回到 `inset.top`，手柄被夹到 `clear.top`，可能覆盖「选择」右缘或轮盘右上数像素；键中心仍可点（GP-14C 通过）。

Fix: corner 约束预留手柄高度，或该情形把手柄放块下方。

### [P3] 移动设置页总大小滑杆会静默清除逐块缩放

符合“滑杆是默认大小”设计，但用户可能意外丢失逐块设置；已在 `217ca38` 的 hint 说明。

## Verification

- 本轮只读审计，未执行命令；对照 spec、diff、CSS delta 与当前代码。
- 调用方证据：unit 371/371、build 成功、`verify:gamepad` 26/26、`verify.mjs` PASS、J2ME 390×844 嵌入截图。

## Residual Risk

- 未验证：Android WebView、iOS Safari、真实触控采样、物理手柄、手机运行时新键端到端。
- 已接受：320px@1.6 与 390 宽单块 ≥~108% 重叠；160% 手柄轻压键缘；Flash 游戏默认键位差异。
- 旧存储 `placement:'docked'` 需手动改「自动」才会让新样式浮空。

## Decision

- `pass`

无 P0/P1/P2；R1 两条 P2 已落实，P3 记录后不阻塞。
