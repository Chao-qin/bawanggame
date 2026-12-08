# Review Report

## Context

- PR: 未创建（本轮只做本地 review）
- Base SHA: `a6289a4`
- Head SHA: `20a2667`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: 默认（未显式设置）
- Context budget: 未逐项计量；阅读 spec、diff、布局/放置/渲染代码与验证脚本
- Review round: `R1`
- Review pass: `validation`
- 验证构建: `http://127.0.0.1:8095/`（Nest 服务 `public/`，与本工作树 HEAD 一致）

## Findings

### [P3] 横屏浮空块宽度按视口宽而非「屏幕短边」计算 — apps/web/src/runtime/keypad-place.js:18

Trigger -> call path/state -> incorrect result -> affected scenario.

`style` 为 `gamepad-4`/`gamepad-6`、`placement` 为 `floating`/`auto`、横屏时，`KeypadPiece.jsx:156` 调用 `ownPlace(part, ratio, geometry.layer, geometry.inset, corner)`。Spec 写「浮空块宽度按屏幕短边的一侧比例计算……横屏约 30%」，代码使用 `layer.width * (layer.width > layer.height ? 0.3 : 0.46)`，横屏取的是宽（长边）。844×390 实测块宽 253.19px（844×0.3），若按短边应为 117px。

影响：横屏双拇指手柄比 spec 文案描述更大；功能不阻塞，实测块仍贴底角、互不重叠、按键不越界、舞台保持全宽。

Fix: 二选一——把 spec 改为「按视口宽 30%/46%」，或按短边改为 `Math.min(layer.width, layer.height)`。合并前记录即可。

## Verification

- `VERIFY_BASE_URL=http://127.0.0.1:8095/ VERIFY_SCREENSHOTS=/tmp/gamepad-r1-shots pnpm verify:gamepad` → **22/22 pass**（原 A/B 手柄、四键、六键、竖横屏分块、A/B/X/Y/start/select、轮盘、三指、滑动、嵌入）。
- 独立 CDP 几何探针（320×568、390×844、844×390、1365×768；三种手柄 × auto/docked/floating）→ 339/341 通过，0 控制台/运行时错误；2 条为探针自身阈值，属既有嵌入横屏行为。
- 极限尺寸触摸探针（320×568、1365×768）→ 26/26 通过；X 上边缘点击仍命中 X，不误触开始/选择。
- 拖动与旋转持久化探针 → 6/6 通过。
- `pnpm test:web` → **370/370 pass**。
- 截图核对：`/tmp/gamepad-r1-probe-shots/`、`/tmp/gamepad-r1-shots/`。

Device/runtime: macOS + Chrome headless（swiftshader，DPR 1），CDP 设备尺寸与触摸模拟（maxTouchPoints 5），Ruffle Flash 示例游戏。

## Residual Risk

- 未验证平台：真实 Android WebView、iOS Safari、真实手机/平板、物理手柄。
- 未验证场景：真实设备安全区、真实触摸采样与多点触控时序、真实 SWF 游戏、方案编辑器/缩放菜单逐项操作。
- 未验证边界：浮空缩放 1.6x 在矮横屏下可能超过视口高或使拖动柄压到顶部按键，本轮未执行；320×568 放大 1.6 时左右块重叠是已记录风险。
- 外部依赖：未复测 Vite 5295；未启动新服务。

## Decision

- `pass`

无 P0/P1/P2；唯一 P3 为 spec 与实现宽度表述不一致，记录后不阻塞。

未修改任何仓库文件。
