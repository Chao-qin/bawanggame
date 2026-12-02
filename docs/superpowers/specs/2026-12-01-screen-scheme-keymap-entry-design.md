# 画面方案、按键映射入口与游戏舞台安全区

## 目标行为

1. **画面方案**：玩家可以自己缩放、拖动游戏画面（J2ME、冒泡、Flash 都适用）。和按键方案一样分两级：本游戏单独设置，或者同一类游戏共用。入口在 设置 → 画面 → 画面方案，包括画面大小滑杆、「拖动调整位置和大小」（单指拖动、双指或滚轮缩放）和「还原」。
2. **Flash 画面裁切**：游戏自己把 `stage.scaleMode` 或 `align` 设成 noScale 等值时，Ruffle 会按影片原尺寸 1:1 绘制，于是「完整显示」也会裁掉画面边缘（例如炎龙传说2）。修法是播放器统一开启 `forceScale` / `forceAlign`，由站点的「画面缩放」决定画面怎么摆。
3. **按键映射入口**：顶栏去掉手柄图标，按键方案只在 设置 → 按键映射 里管理：
   - 第一页最上方是醒目的「当前按键方案」入口，下面是屏幕按键、实体键盘和手柄的设置；
   - 点入口进入第二页「按键方案」，可以切换、新建、改名、改横竖屏、删除和复制方案。
4. **舞台安全区**：不全屏时，游戏舞台四边都避开系统安全区（状态栏、刘海、系统导航栏），工具栏占的位置另外叠加。竖屏收起工具栏时，只收回工具栏那一行，安全区仍然保留。全屏时舞台铺满整个屏幕，只有按键和工具栏避开安全区。收起后的悬浮把手也不能拖进系统栏。

## 根因（舞台安全区）

| 问题 | 根因 |
|---|---|
| 竖屏收起顶栏后画面压到系统栏 | `--runtime-toolbar-row` 同时代表顶部安全区和工具栏行，收起时舞台直接 `inset: 0`，顶部安全区也被一起丢掉；运行时的 `.runtime-stage` 只让出左、右、下三边，不让出顶部 |
| 游戏里的底部安全区时有时无 | J2ME/冒泡运行时样式读的是 `env(safe-area-inset-*)`，而 App 宿主测量的安全区写在 `--safe-area-*` 里。安卓 WebView 的 `env()` 不包含 RN 测到的系统导航栏，两套来源结果不一致 |

修法：

- 舞台本身避开安全区。舞台的子元素里把 `--safe-area-*` 归零，因为舞台里面已经没有不安全的区域，运行时按键也就不会再多留一遍。
- 运行时样式统一改读 `var(--safe-area-X, env(...))`。

## 修改范围

- `apps/web/src/runtime/`：`screen-place.js`、`ScreenPlace.jsx`、`screen-place.css`、`FlashPlayer.jsx`、`flash-player-box.js`、`InputMappingPanel.jsx`、`SchemePanel.jsx`、`RuntimeSettingsSheet.jsx`、`scheme-session.js`、`runtime-keypad.css`、`runtime-sheet.css`、`loadScript.js`（RUNTIME_VERSION）
- `apps/web/src/keyboard/`：`SchemeFields.jsx`、`SchemeManager.jsx`（文案）
- `apps/web/src/App.jsx`、`apps/web/src/mobile-ui.css`
- `runtime/j2me/kernel/midp/midp.js` 与 `bld/main-all.js`（画面倍率）、`runtime/mrp/mrp-runtime.js`
- `runtime/j2me/style/main.css`、`runtime/j2me/style/feedback.css`（安全区来源）

## 不可破坏的现有行为

- 「画面缩放」（完整显示 / 宽度撑满 / 高度撑满）和方向设置照旧生效。画面方案的倍率乘在缩放结果上。
- J2ME 触屏坐标映射保持正确：缩放体现在 canvas 尺寸上，位移只用 CSS `translate`。
- 全屏时舞台铺满屏幕，按键仍然避开安全区。
- 按键方案的数据结构和存储键不变。

## 取舍与不在范围内

- **Flash 强制缩放**：`forceScale` / `forceAlign` 会覆盖游戏自己设的 `stage.scaleMode` / `align`。依赖 noScale 按舞台尺寸自适应布局的游戏，现在按影片声明的舞台尺寸缩放显示，不再自己铺开。选它的原因：站点的「画面缩放」与画面方案对所有 Flash 游戏都能生效，裁切问题也一并消失。目前只验证了炎龙传说2，其他依赖 noScale 的游戏没有逐个回归。
- **local-revival**（本地世界）是 HTML 界面，不是模拟器画面，原本就没有设置面板，不接入画面方案。

## 验收标准

- 炎龙传说2 竖屏「完整显示」时画面完整，宽 390 的屏幕上画面为 390×260。
- 设置 → 画面 → 拖动调整：拖动和缩放都生效，并写入 `xiaochao.screenPlace.v1`。J2ME 的 canvas 尺寸随倍率变化，位移体现为 `translate`。
- 设置 → 按键映射：第一页有入口，第二页能新建、删除、返回。顶栏不再有手柄图标。
- 模拟宿主安全区（上 32 / 下 48）：
  - 竖屏非全屏时，舞台范围为 90–796；收起顶栏后为 32–796；
  - 全屏时，T9 键盘底部留出 52px；
  - 横屏时，舞台左边为工具栏条加刘海宽度。
- `pnpm test:web` 全部通过。
