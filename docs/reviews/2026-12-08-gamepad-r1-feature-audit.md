# Review Report

## Context

- PR: 未创建（本轮只做本地 review）
- Base SHA: `a6289a4`
- Head SHA: `20a2667`
- Reviewer model: `deepseek-v4.1-flash`
- Reasoning: 默认（未显式设置）
- Context budget: 未设置显式上限；远低于 300k
- Review round: `R1`
- Review pass: `feature-audit`
- 审查范围: 需求与 spec 对照、用户流程、存储与方案编辑；diff/validation 不在本 pass

## Findings

### [P2] 四键/六键手柄无法“每块单独缩放、单独恢复默认” — apps/web/src/runtime/KeypadPiece.jsx:140-157, apps/web/src/runtime/keypad-prefs.js:103

Trigger -> call path/state -> incorrect result -> affected scenario.

四键/六键手柄浮空（默认 auto）时，玩家在其中一个块的拖动柄菜单里点「放大 / 缩小」或「恢复默认位置和大小」。`FloatingPiece` 使用全局 `prefs.scale` 计算 `scaledBox`，`KeypadMenu` 的 `update({ scale })` 与 `update(DEFAULT_PLACE)` 作用于整个 family；只有 `offsets` 按 piece 区分。

错误结果：改变一个块的大小会同时改变轮盘块和动作块；在一个块上「恢复默认」会同时清空两块的位置偏移并重置两块的缩放。

影响：spec 要求“每块可单独拖动、缩放、恢复默认”；390 宽竖屏两块拇指间距只有约 15px，玩家常需要单独放大/缩小其中一块。验收标准未满足。

Fix: 将 scale 按 piece 存储（如 `scales: { 'portrait:nav': 1.2, … }`），`FloatingPiece`/`keypad-place.js` 读取本块 scale，菜单只更新本块；`DEFAULT_PLACE` 清空所有块。若产品确认共享缩放是最终设计，应同步修改 spec 并记录取舍。

### [P3] 手机族「键盘」页预览显示 Flash 副标签，与同卡片的手机提示冲突 — apps/web/src/keyboard/KeypadGallery.jsx:8-16, apps/web/src/runtime/KeypadSettingsFields.jsx:30-42

手机族 →「键盘」页查看四键/六键卡片时，`KeypadPreview` 直接使用原始 `flashFour` / `flashSix`（副标签 Space/X/Z/C/Enter/Esc），未调用 `familyLayout`；同卡片 `styleHint('phone', id)` 却描述手机动作用途。

Fix: `KeypadPreview` 接收 `family`，渲染 `familyLayout(family, id, keypadLayout(id, 'portrait'))`。

### [P3] 老用户已持久化的 `placement: 'docked'` 会让新四键/六键手柄不按新默认浮空 — apps/web/src/runtime/keypad-prefs.js:81-98, 110-114

旧版 `writeKeypadPrefs` 会把默认 `placement:'docked'` 写入存储；升级后选择新样式时仍保留 docked，`effectivePlacement` 不会解析为 floating，竖屏显示为一整块嵌入布局。

Fix: 一次性迁移旧默认 docked 到 auto（需可区分旧存储），或在 spec 明确“旧存储的 docked 视为用户显式选择”。

### [P3] 手机运行时“嵌入布局”竖屏仍套用 T9 的 7.4/7.95 高盒，新四键/六键被上下大量留白 — apps/web/src/runtime/runtime-keypad.css:50-58

`ScreenKeypad` 给整块键盘套 `t9KeypadFull`，CSS 对所有非 classic 样式写死 `aspect-ratio: 7.4 / 7.95`；四键/六键实际为 8.6/4.5、8.6/5.2，产生约 200px 垂直空档，游戏画面被不必要压缩。Flash 端已按样式修正，手机端漏了规则。

Fix: 在 `runtime-keypad.css` 增加 `body[data-keypad-style="gamepad-4"] .t9KeypadFull { aspect-ratio: 8.6 / 4.5 }`、`gamepad-6 { aspect-ratio: 8.6 / 5.2 }`。

### [P3] 「横屏左右互换」也会交换竖屏浮空的两块，但文案仍只写横屏 — apps/web/src/runtime/KeypadSettingsFields.jsx:115-122, apps/web/src/keyboard/system.js:60-67

四键/六键浮空竖屏时打开该开关，`keypadPieces` 的 `splitPortrait` 分支也会交换 `portrait:nav` / `portrait:actions`，并清空竖屏偏移；但开关名称与提示只描述横屏。

Fix: 对 `splitPortrait` 样式把文案改为“左右互换（横屏与浮空竖屏）”。

## 已核对且通过

- 目录三款齐全：`gamepad`、`gamepad-4`、`gamepad-6`，手机族与 Flash 族 styles 都包含。
- 原手柄未改：原布局、A/B 映射、auto→docked、竖屏不分裂均有测试。
- 四键/六键数量、ID、位置、标签、副标签正确；Flash/手机映射符合 spec。
- 竖屏分块、横屏下角、全宽舞台、auto 规则正确。
- 方案编辑器与键位可编辑；Start/Select 可编辑。
- 手机运行时图例通过 `familyLayout` 正确；交换偏移清理与存储规范化正确。
- `pnpm test:web` 370/370；构建成功。

## Verification

- Commands: `pnpm test:web` → 370/370；`pnpm build` → success。
- Device/runtime: macOS 桌面 Node 单测与构建；未独立复跑浏览器。
- Result: 单测与构建与交付声明一致；`verify:gamepad` 22/22、`verify.mjs` PASS 由调用方提供，本 pass 未独立复跑。

## Residual Risk

- 未验证：真实浏览器视觉/触控（依赖调用方证据）、Android WebView、iOS、真实触控采样、物理手柄、J2ME/MRP 手机运行时实际渲染。
- 仍需人工确认：每块单独缩放是否为必须（本报告按 spec 视为必须）；旧存储 docked 的迁移策略。
- 默认 scale=1、390 宽竖屏下开始/选择约 34×21px，低于常见 44px 触控建议；1.6 倍时两块可能重叠。

## Decision

- `fix_required`

存在 1 条 P2（每块单独缩放/恢复默认未实现）。P3 可随本次修复一并处理；若 P2 经产品确认改为共享缩放，需先修订 spec 再进入 R2。
