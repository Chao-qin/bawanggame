# 界面规范：标题栏、提示、浮层与键盘页

这份规范约束大厅和游戏内共用的界面。新增页面时先复用这里的 token 和组件，不要另起一套。

## 1. Token

定义在 `apps/web/src/mobile-ui.css` 的 `:root`，随主题（夜潮 / 晴滩 / 复古掌机）一起切换。

| token | 值 | 用途 |
|---|---|---|
| `--ui-bar-height` | `52px` | 一级页标题栏高度；短屏（`max-height: 480px`）用 44px |
| `--ui-bar-title-size` | `17px` | 标题栏标题字号 |
| `--ui-control-min-height` | `44px` | 所有可点控件的最小高度 |
| `--ui-line-body` | `1.6` | 正文行高 |
| `--ui-text-on-surface` | `var(--ui-text)` | 卡片、浮层表面上的文字颜色 |
| `--ui-space-1..4` / `--ui-radius-sm/md/lg` | 4/8/12/16、8/12/16 | 间距与圆角 |

## 2. 组件

### PageBar（`components/PageBar.jsx`）

大厅一级页和游戏内子页共用的标题栏。

- 默认居中：返回图标 + 标题 + 右侧动作。
- `align="start"` + `backLabel="返回"`：返回文字与标题左对齐，用于游戏内「按键方案」子页。
- 高度、字号、控件高度全部来自 token；**不要再写第二个标题栏组件**，也不要在页面里手写 `<header>`。
- 标题栏紧邻页签时由 `.uiPageBar:has(+ .subPageTabs)` 去掉底部分割线。

### Hint（`components/Hint.jsx`）

字段说明放在 `?` 后面，点击才出现，默认不占布局高度。

- 用法：`<Hint>说明文字</Hint>`，放在字段标签后面。
- 说明文字在打开前不在 DOM 里；浮层 portal 到 `body`，不会被面板裁切。
- 长说明、默认值解释、方案覆盖提示都用它，不要再写一行常驻 `small`。

### Fold（`components/Fold.jsx`）

可折叠分区。默认收起的长列表（电脑键盘布局、方案编辑、新建模板）用它，不直接写 `<details>`。
标题、说明和展开状态在同一行垂直居中，整行都是操作目标。

### ChoiceSelect（`components/ChoiceSelect.jsx`）

多个分类共享一个值时使用。页面只显示当前值；选择浮层按分类展示选项，全部选项属于同一个单选组。

### ActionBar（`components/ActionBar.jsx`）

页面底部持续可见的操作使用此组件，由 `SubPage` 或游戏设置面板提供宿主。内容滚动区域与底栏分离，底栏间距和安全区域使用 `--ui-action-padding`、`--ui-space-*` 和 `--safe-area-*` token。

## 3. 浮层

浮层（Picker / Popup / Modal / ActionSheet / Dialog / Toast）会画在 `--ui-surface` 上，即使用户在深色游戏画面里。因此：

- 浮层根节点必须显式 `color: var(--ui-text-on-surface)`（已在 `mobile-ui.css` 统一设置）。
- 不要依赖从宿主继承文字颜色；深色宿主上的白字会让浅色浮层出现白底白字。
- 例外：`Hint` 使用 antd 的 dark popover（半透明黑底），文字固定白色，不跟随主题。
- Picker 的「取消 / 确定」固定用 `--ui-accent`，标题用 `--ui-text`。

## 4. 键盘页的信息架构

键盘设置保留两个入口：

| 页签 | 回答 | 内容 |
|---|---|---|
| 操作方案 | 游戏如何操作 | 方案列表；方案内配置屏幕键盘和实体输入 |
| 实体手柄 | 外接设备怎么样 | 连接状态与震动 |

游戏内「设置 → 操作方案」沿用同一套。屏幕按键可直接编辑发送目标及实体输入；未显示在当前布局中的实体输入仍须保留编辑入口。方案显示和样式可跟随同类型游戏默认值。

## 5. 检查清单

- 新页面没有新增标题栏 CSS，只组合 `PageBar`。
- 帮助文案默认不可见，`?` 可点开。
- 深色游戏内打开 Picker / Dialog，文字与按钮可见。
- 320 / 390 / 844×390 无横向溢出。
- 不引入 Chrome 87 不支持的 `:has()` 关键布局（装饰性可用，但必须有回退）。
