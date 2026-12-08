# Review Report

## Context

- PR: 未创建（本轮只做本地 review）
- Base SHA: `a6289a4`
- Head SHA: `20a2667`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: 调用方未提供具体设置
- Context budget: 未提供限制；本次为只读冷启动 diff review
- Review round: `R1`
- Review pass: `diff`

## Findings

### [P2] 横屏浮空 + 大缩放时，六键手柄的开始/选择被裁出视口 — apps/web/src/runtime/keypad-place.js:13-28、36-43；apps/web/src/runtime/KeypadPiece.jsx:154-157

Trigger -> call path/state -> incorrect result -> affected scenario.

手机或 Flash 选择「游戏手柄 · 六键」，位置「自动」（默认浮空），横屏约 844×390，把浮空大小调到 150%–160%。

`ScreenKeypad` → `keypadPieces('gamepad-6','landscape')`（`corner:true`）→ `FloatingPiece` → `ownPlace(part, ratio, layer, inset, corner)` 得到动作块约 253×280、top≈102；`scaledBox(box, 1.6, part, true)` 得到 height≈448、top≈-66。`.keypadLayer` 为 `overflow:hidden`，动作块顶部被裁掉约 66px；开始/选择位于动作布局顶部，完全不可见；150% 时只剩约 7px。`clampMove` 只保证 72px 可及区，不会把顶边拉回安全区。

影响：六键手柄在横屏浮空并放大到 150%–160% 时，开始/选择不可用；J2ME/MRP 与 Flash 都受影响。

Fix: 在 `ownPlace` 的 `corner` 分支用 `heightRoom / SCALE_RANGE.max` 约束宽度，使最大缩放时顶边仍在 `inset.top`；补充单测覆盖横屏动作块。

### [P3] `auto` 浮空白名单与 `corner` 标记是两份事实来源 — apps/web/src/runtime/keypad-prefs.js:105-106、apps/web/src/keyboard/system.js:22-23

`effectivePlacement` 使用硬编码 `FLOATING_PAD_STYLES`；以后新增/修改 `corner` 手柄时容易漂移。

Fix: 从 `SCREEN_KEYPADS.filter((k) => k.corner)` 派生。

### [P3] `ownPlace` 注释与读取的 inset 字段不一致 — apps/web/src/runtime/keypad-place.js:10-12,16

注释只写 `{ left, right, bottom }`，代码还读取 `inset.top`。

Fix: 注释改为 `{ left, right, top, bottom }`，或调用处补齐 `top: 0`。

### [P3] 新浮空布局缺少横屏角落与样式注册的测试 — apps/web/src/keyboard/system.test.js、layouts.test.js、keypad-place.test.js

缺少 `keypadPieces('gamepad-4'/'gamepad-6','landscape')` 的 `part`/`corner` 断言、四键竖屏 `part`/`corner` 断言，以及注册表/样式列表包含新样式的断言。

Fix: 补齐上述断言和最大缩放约束单测。

### [P3] 浏览器验证脚本的触摸点固定用六键布局 — apps/web/verify-gamepad.mjs:23-24

`pieceLayout` 始终返回 `flash-six-*`；当前只在六键状态下 tap，扩展性差。

Fix: 按当前 `prefs.style` 取布局，或从 DOM 推导。

### [P3] 手机族映射只有单测，浏览器验证仅覆盖 Flash — apps/web/verify-gamepad.mjs、apps/web/src/keyboard/system.test.js

手机 A/B/X/Y/开始/选择 → ok/back/choice/clear/ret/star 只有 `phoneActionOf` 单测，没有 J2ME/MRP 浏览器 smoke。

Fix: 增加一次手机运行时冒烟，或在交付报告明确列为未验证项。

## Verification

- Commands: 本次受限只读 review，未执行命令。
- 已有证据（调用方提供，未复跑）：unit 370/370、build 成功、`verify:gamepad` 22/22、`verify.mjs` RESULT PASS、validation probe 339/341 + 26/26 taps。
- Device/runtime: 仅桌面 headless Chrome 逻辑；无真机/Android WebView/iOS 结果。

## Residual Risk

- 未验证平台/场景：真机触控采样、Android WebView、iOS、实体手柄、手机族浏览器端到端映射。
- 外部依赖：Flash 游戏对默认键位（KeyZ/KeyC/Enter/Escape）的期望不同。
- 仍需人工确认：横屏大缩放裁切修复后的实际视觉与可点性；小屏 320px 下 1.6 倍两拇指块重叠是已接受风险。

## Decision

- `fix_required`

P0/P1 无；P2 一条（横屏浮空大缩放时六键开始/选择不可用），进入 fixer；其余 P3 记录。
