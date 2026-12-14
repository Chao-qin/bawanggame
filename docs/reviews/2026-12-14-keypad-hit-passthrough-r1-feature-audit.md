# Review Report

## Context

- PR: not opened at review time (branch `fix/keypad-hit-passthrough`)
- Base SHA: `728c1f1` (origin/main)
- Head SHA: `f7972b9`
- Reviewer model: `deepseek/deepseek-v4.1-flash` (provider not surfaced by the runtime)
- Reasoning: default
- Context budget: under 300k tokens
- Review round: `R1`
- Review pass: `feature-audit`

## Findings

### [P2] 方案编辑页"在键上滑动即滚动页面"被新 touch-action 破坏 — apps/web/src/keyboard/keyboard-canvas.css:21, apps/web/src/keyboard/key-picker.css:62/67

Trigger → 触屏打开独立方案页（`SchemePage.jsx:139` → `ScreenKeysEditor.jsx:68-71`），手指落在键图形上纵向滑动想滚动 `.subPageBody`；宽键盘样式下横向拖动想滚动 `.screenKeysConsole[data-wide]`。

Call path → 有效 touch-action 取触摸目标与祖先链的交集；目标是 SVG 键形状，其祖先 `<svg class="keyboardHit">` 声明 `touch-action: none`，覆盖 host 上刻意声明的 `pan-y`（key-picker.css:62）和 `pan-x pan-y`（:67）。`handleDown` 随后拿到 pointerdown 并捕获指针，把这次手势当作按键/滑键处理。

Incorrect result → 在键上滑动不再滚动页面，而是按下并在键间滑动；宽键盘的横向滚动区只能从键缝拖动。`key-picker.css:61` 注释 "A finger that swipes over the keys scrolls the page" 与 `ScreenKeysEditor.jsx:46` 的 "A click, so that a finger that scrolls the keyboard opens nothing" 正是被破坏的设计意图。

Affected → 独立方案编辑页（触屏与打包 WebView）。运行时设置面板不受影响（`mobile-ui.css:877` 的 `body.runtime-active .runtimeSheet * { touch-action: pan-y !important }` 压过 SVG）。本次改动引入。

Fix → 去掉 `.keyboardHit` 上的 `touch-action: none`；所有运行时键盘已有 none 祖先，不依赖它。补一条浏览器检查：在独立方案页从键上起手纵向滑动应滚动 `.subPageBody`。

### [P3] 键盘测试页空白处拖动由"被吞掉"变为"滚动页面" — keyboard-canvas.css:7-9, KeyboardCanvas.jsx:414, keyboard-test.css:75-80

Trigger → `#/test/keyboard` 上手指落在键间空白并拖动。Incorrect result → 页面会滚动，但不按键、不影响按键功能。Affected → 键盘测试页（触屏）。本次改动引入，但符合"空白不属于键盘"的新语义，判定为可接受；如需测试页继续吞手势，需给 `.keyboardCanvasSection` 单独声明并记录理由。

### [P3] 全局拦截 dragstart 会取消桌面端链接/HTML5 拖拽 — selection-guard.js:47

Trigger → 桌面浏览器拖动链接或其它非可编辑的可拖拽元素。Incorrect result → 链接拖到标签页/书签等合法 HTML5 DnD 被 `preventDefault` 取消。已验证不受影响的合法拖拽：浮动键盘拖动柄、滑杆/sheet、图片。Affected → 仅桌面宿主，移动端无影响。本次改动引入。Fix → 参照 `blockContextMenu` 只拦触摸来源，或跳过 `a[href]` / `[draggable="true"]`，并补单测。

### Checked and passed

- 浮空空白穿透链路完整：`.keypadFloat`、`.keypadFloatKeys`、`.keyboardCanvas[data-hit]`、`.keyboardHit` 均不成为目标，只有键形状 `all`；空白事件落到下方游戏（Flash `ruffle-player` / J2ME stage）。
- 按键/滑键/拖出键盘：native 监听在 host 上，形状事件冒泡可达；pointer capture 保证离开键后仍送达；`pointer-state.js` 释放正确。
- 轮盘：SVG circle 与 `wheelGeometry` 同圆心/半径；`WHEEL_KEEP` 漂移靠 capture 仍成立；hub 落地语义未变。
- 多点触控：每 pointer 独立状态，同一 host 可被多个 pointer capture。
- 取消/失焦：pointercancel、lostpointercapture、visibilitychange、window blur、卸载 cleanup 均走 releaseAll。
- 旋转/强制旋转：`orientation.js` 重写 `getBoundingClientRect` 并重映射坐标；SVG 命中由浏览器按变换后几何完成，与 `layoutPoint` 一致（未真机复核）。
- docked T9：`RuntimeKeypad` 是 `#keypad` 的兄弟节点，键仍可由形状命中。
- 菜单/拖动柄：handle 是 `.keypadLayer` 内 sibling，`pointer-events:auto`、z-index 更高，未被 dragstart 影响。
- 选择加固：输入控件元素级 `user-select:text` 覆盖；Ruffle shadow input 结果不变。
- 几何一致性：`key-shapes.test.js` 对全部布局做网格比对。
- 无障碍：host 仍 `role="img"` + `aria-label`，SVG `aria-hidden`/`focusable=false`。
- 仅 changeset、verify 脚本及对应 script，无无关/生成物。

## Verification

- Commands:
  - `git diff origin/main...HEAD`, `git diff --check`, `git rev-parse`
  - `node --test apps/web/src/keyboard/{key-shapes,selection-guard,hit-test,pointer-state,layouts}.test.js apps/web/src/runtime/keypad-place.test.js` → 42/42 pass
  - `pnpm test:web` → 427/427 pass
- Device/runtime: macOS Node tests and static reading only; build and browser validation owned by the validation pass.
- Result: 1 P2 confirmed by CSS cascade; needs browser/WebView re-check.

## Residual Risk

- Unverified platforms: Android WebView/APK, iOS Safari/PWA, Quark/UC, real devices; fullscreen + forced rotation not re-run.
- Key mechanism risk: host `setPointerCapture` under `pointer-events:none` is only proven in Chromium; if capture fails on another kernel, a finger leaving a key may stick.
- `pointer-events: all` on `fill="none" stroke="none"` SVG shapes unverified outside Chromium.
- New browser script covers only the portrait floating six-key Flash gamepad; docked, T9, wide keyboards, multi-touch, wheel drift, menu, rotation, test page and editor are not covered there.
- Ruffle shadow-DOM text input with the new explicit `user-select:none` is unverified.
- Pre-existing: key hit regions remain slightly larger than the drawn face (0.08/0.06 inset); docked blank areas are still swallowed by the transparent wrapper on some runtimes.

## Decision

- `fix_required`
