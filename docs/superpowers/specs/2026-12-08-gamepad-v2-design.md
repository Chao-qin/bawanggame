# 游戏手柄：保留原版，新增四键与六键（双拇指）设计

## 目标

屏幕键盘目录继续保留原来的「游戏手柄」（方向轮盘 + A/B），另外新增两种双手拇指手柄：

- 「游戏手柄 · 四键」：方向轮盘 + A/B/X/Y 菱形四键。
- 「游戏手柄 · 六键」：方向轮盘 + A/B/X/Y + 开始、选择六键。

新两种手柄在浮空时竖屏左右分块、贴在画面下角；横屏也贴左右下角，游戏画面恢复全宽。每块可单独拖动、缩放、恢复默认。

## 范围

- `apps/web/src/keyboard/layouts.js`：恢复原手柄布局，新增四键/六键布局。
- `apps/web/src/keyboard/system.js`：三个手柄样式、分块与手机/Flash 目标映射。
- `apps/web/src/runtime/keypad-prefs.js`：`auto` 位置只让四键/六键手柄默认浮空，原手柄保持嵌入。
- `apps/web/src/runtime/keypad-place.js`、`KeypadPiece.jsx`：角落浮空块的位置与缩放。
- `apps/web/src/runtime/ScreenKeypad.jsx`：浮空竖屏分块（仅四键/六键）。
- `apps/web/src/runtime/KeypadSettingsFields.jsx`、`KeypadGallery.jsx`、`ScreenKeysEditor.jsx`：三种手柄的设置、预览、方案编辑器。
- `apps/web/src/runtime/FlashPlayer.jsx`、`mobile-ui.css`：按手柄样式给出嵌入比例。
- 单测与浏览器验证。

## 不可破坏

- 原来的 `style: 'gamepad'`：布局、A/B 映射、竖屏一整块、横屏两侧、嵌入默认都不变。
- `xiaochao.runtimeKeypad.v1` / `xiaochao.flashKeypad.v1` 的读写；旧方案里的 `keys.gamepad` 绑定继续生效。
- 九宫格、经典键盘、方向键 + ABXY、数字键盘、电脑键盘的布局和映射。
- 轮盘的方向、斜向、中心 OK、滑动换向和按下反馈。
- 浮空键盘的拖动、缩放、透明度、左右互换、恢复默认、隐藏。
- 多指同时按、跨键滑动、失焦/切后台自动松开。
- J2ME/MRP 与 Flash 的按键事件路径。

## 布局

左块（三种通用）：

- 3.6 × 3.6 设计单位的 8 向轮盘，中心 OK（原手柄为 3.4 / 2.6，保持原尺寸）。
- 方向与中心仍是 `flash-dpad:up/down/left/right/center`，方案里原来的绑定继续可用。

四键右块（设计宽 4.7、高 4.5）：

- A（左）、X（上）、Y（右）、B（下）四个直径 1.5 的圆键。
- 键 ID：`flash-a`、`flash-b`、`gamepad-x`、`gamepad-y`。
- Flash 默认：A=Space、B=KeyX、X=KeyZ、Y=KeyC。
- 手机默认：A=确认、B=右软键、X=左软键、Y=清除。

六键右块（设计宽 4.7、高 5.8）：

- 同上的菱形四键。
- 菱形上方并排两个 1.3 × 1.2 的圆角键：开始、选择。
- 新增键 ID：`gamepad-start`、`gamepad-select`。
- Flash 默认：开始=Enter、选择=Escape。
- 手机默认：开始=返回、选择=*。

## 分块与位置

- 四键/六键 + 浮空 + 竖屏：左轮盘、右动作块分别贴左下、右下；每块有自己的拖动柄和保存位置（`portrait:nav` / `portrait:actions`）。
- 四键/六键 + 嵌入 + 竖屏：一整块手柄放在画面下方。
- 四键/六键 + 浮空 + 横屏：左右两块贴左右下角。
- 原手柄：竖屏始终一整块；横屏仍分左右两半，保持原行为。
- 浮空块宽度按视口宽计算，竖屏约 46%；横屏默认约 23%–30%，并受「最大缩放仍不超出画面高度」约束，上限 340px。缩放向上生长，保持底边贴底。每块可以单独缩放，设置里的滑杆是默认大小，拖动柄菜单只改当前块。
- `placement: 'auto'`：四键/六键解析为浮空，原手柄和其他键盘解析为嵌入；用户显式选「嵌入布局」或「浮空」时以用户为准。

## 兼容

- `style: 'gamepad'` 完全保持原样，老用户不会看到手柄变化。
- 四键/六键是新样式 ID；旧方案里没有它们时使用默认布局。
- 新增 `gamepad-x`、`gamepad-y`、`gamepad-start`、`gamepad-select`；旧方案只含 A/B 时继续可用。
- 手柄样式 ID、存储键不变。
- 旧存储里的 `placement: 'docked'` 视为玩家显式选择；想用新默认浮空时把「键盘位置」改为「自动」。

## 验收

- 目录里同时看到「游戏手柄」「游戏手柄 · 四键」「游戏手柄 · 六键」。
- 390×844 竖屏、844×390 横屏：四键/六键浮空时左右分块贴下角，轮盘圆形，四键/六键不重叠。
- 原手柄仍是原来的外观和布局，默认嵌入。
- 多指：轮盘上 + A + B 同时按住；A 滑到 B 时先松 A 再按 B；松开全部后游戏收到对应 keyup。
- 手机族 A/B/X/Y/开始/选择分别发送 ok/back/choice/clear/ret/star；Flash 分别发送 Space/KeyX/KeyZ/KeyC/Enter/Escape。
- 方案里改一个键后只改该键；恢复默认恢复原值；旧方案只含 A/B 时仍可用。
- 单测、构建、浏览器验证通过；真机、Android WebView、iOS、实体手柄不在本次验证范围。

## 残余风险

- 不同 Flash 游戏对动作键的期望不同，默认 KeyZ/KeyC/Escape 只能覆盖一部分；玩家需要按游戏改方案。
- 浮空左右块没有互斥约束：320px 宽放大到 1.6 倍时可能重叠；390px 宽下单块放大到约 108% 以上也可能重叠。默认大小不重叠，需要玩家自行缩放/拖动。
- 横屏 160% 时动作块顶边贴到安全区，拖动柄可能轻压开始/选择的边缘数像素；键中心仍可点。
- 六键的「选择」在手机族映射为 `*`，并不是所有游戏都使用。
- 真机触控采样、Android WebView、iOS 和物理手柄未验证。
