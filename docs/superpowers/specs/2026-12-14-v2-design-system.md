# 小潮霸王 V2 · 设计系统规格

> 配套：[Design Book](assets/2026-12-14-v2-design-book.html) · [毛玻璃预览](assets/2026-12-14-v2-design-book.html#glass) · [升级蓝图](2026-12-14-v2-upgrade-blueprint.md) · [UI 覆盖清单](2026-12-14-v2-ui-coverage.md) · [运行时系统升级](2026-12-14-v2-runtime-systems.md) · [现有功能兼容性总表](2026-12-14-v2-compatibility.md)
> 目标：让 A / B / B+ 三个布局方案、6 套主题、毛玻璃/纯色两种材质、2 种密度、2 种媒体比例共用一套 token 与组件，而不是复制页面。
> 状态：R1，默认毛玻璃；旧 token 迁移见 §13。

## 0. 架构

```text
Primitive tokens      原始值：色板、字号、间距、圆角、阴影、z-index、动效曲线
        ↓
Semantic tokens       语义值：--ui-background / surface / text / muted / accent / border / danger ...
        ↓
Material tokens       材质值：--ui-glass-* / --ui-opaque / 透明度、模糊、边框、高光
        ↓
Component tokens      组件值：--card-pad / --sheet-radius / --toolbar-height ...
        ↓
Page templates        8 类模板：列表 / 详情 / 播放器 / 设置 / 商城 / 状态 / 账号 / 中心
        ↓
Layout schemes        A 经典页签 / B 数字掌机 / B+ 现代媒体库
```

规则：

- 页面只能消费 semantic / material / component token，不能写一次性 hex、字号、圆角、阴影或 z-index。
- 主题包只覆盖颜色 token；材质只覆盖表面 token；布局只声明导航、密度、卡片变体。
- **默认组合：毛玻璃材质 + 跟随系统明暗 + A 布局（V2.0）/ B+ 布局（V2.1）**。
- 新 token 必须同时补 `theme.test.js`（对比度）与 `motion.test.js`（动效）覆盖；毛玻璃另加能力探测/降级测试。
- 现有 `docs/design-system.md` 与 `docs/ui-development-standards.md` 在本规格合入后标记为“旧规范”；V2 以本文件为准，避免三套 token 并存。

## 1. 颜色

### 1.1 语义角色

| Token | 用途 | 约束 |
|---|---|---|
| `--ui-background` | 应用底色 | 不用于正文 |
| `--ui-surface` | 卡片、面板 | 与文字对比 ≥ 4.5:1 |
| `--ui-raised` | 凸起控件、输入 | 与 surface 可区分 |
| `--ui-border` | 分割线、卡片边 | 不依赖它传达唯一状态 |
| `--ui-text` | 正文、标题 | AA |
| `--ui-muted` | 次要信息 | 仍要 AA；小字不低于 4.5:1 |
| `--ui-accent` | 主行动、选中 | 与 accent-ink 组合 AA |
| `--ui-accent-ink` | accent 上的文字 | 固定对比 |
| `--ui-accent-soft` | 选中底、标签底 | 不用于正文 |
| `--ui-danger` / `warning` / `success` | 状态 | 不能只靠颜色，配文字/图标 |
| `--ui-focus` | 焦点环 | 与相邻底色对比 ≥ 3:1 |

### 1.2 主题包

| 主题 | 底 | 面 | 强调 | 用途 |
|---|---|---|---|---|
| **毛玻璃 glass（默认）** | 跟随系统明暗 | 半透明 `color-mix` + blur | `#2fe0c2` / `#0b6f64` | **新用户默认**；V2.0/V2.1 全局骨架 |
| 夜潮 dark | `#0b1220` | `#131c2e` | `#2fe0c2` | 游戏、夜间、老用户 |
| 晴滩 light | `#f6f1e6` | `#fffcf5` | `#0b6f64` | 白天、纯色备选 |
| 复古掌机 retro | `#1a120d` | `#261a12` | `#ff8a5c` | 复古、CRT 氛围 |
| AMOLED | `#000` | `#090909` | `#2fe0c2` | 纯黑省电、OLED |
| 高对比 | `#000` | `#0b0b0b` | `#ffe600` | 无障碍、强光 |

要求：

- 正文/次要文字在每种底色上 ≥ 4.5:1；大字号/图标 ≥ 3:1。毛玻璃必须把文字放在足够不透明的 content scrim 上，按最差背景测对比度。
- 危险/成功/警告在 6 套主题里都要能区分，不能只靠色相。
- 动态取色只用于装饰层（进度、选中、光晕），正文颜色固定。
- 新增主题/材质必须过 `theme.test.js` 与玻璃降级测试；不允许页面自己 `data-theme` 覆盖。
- 老用户已保存的 `xiaochao.theme.v1` 值（`system/dark/light/retro`）继续有效；**只有首次启动/无保存值时默认 glass**。`system` 作为“跟随系统”的毛玻璃色调策略保留，不删除。

### 1.3 玩心色

- 珊瑚 `#ff5a3c`：只用于 A 键、贴纸、庆祝，不用于正文。
- 阳光黄 `#ffd166`：贴纸、连续天数、成就。
- 薄荷 `#2fe0c2`：潮汐值、成功、每日完成。
- 彩纸颜色只能出现在庆祝层，不能进入常规卡片。

### 1.4 毛玻璃默认皮肤（Glass）

> 视觉预览：[毛玻璃默认皮肤](assets/2026-12-14-v2-design-book.html#glass)。这是概念稿，像素细节在 P2 用真实组件替换。

**材质定义**

| Token | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--ui-glass-tint` | `rgb(255 252 245 / 0.72)` | `rgb(19 28 46 / 0.68)` | 玻璃表面底色 |
| `--ui-glass-tint-strong` | `rgb(255 252 245 / 0.88)` | `rgb(19 28 46 / 0.84)` | 文字承载层/Sheet |
| `--ui-glass-blur` | `18px` | `18px` | `backdrop-filter: blur()` |
| `--ui-glass-saturate` | `140%` | `130%` | 背景色彩透出 |
| `--ui-glass-border` | `rgb(255 255 255 / 0.55)` | `rgb(255 255 255 / 0.16)` | 1px 高光边 |
| `--ui-glass-highlight` | `linear-gradient(180deg, rgb(255 255 255 / .55), transparent 40%)` | 同左低透明度 | 顶部高光 |
| `--ui-glass-shadow` | `0 18px 40px rgb(62 48 20 / .16)` | `0 18px 40px rgb(0 0 0 / .45)` | 浮层阴影 |
| `--ui-glass-scrim` | `rgb(255 252 245 / 0.94)` | `rgb(19 28 46 / 0.92)` | 正文/长文本底 |

**使用范围**

- 用于应用骨架：头部、底部导航、Sheet、下载球、播放器 HUD/工具栏、Hint、通知/同步徽标。
- **不用于**：游戏舞台本身、长列表卡正文、表格、代码块、需要精确对比的正文。内容卡使用 `--ui-surface` 不透明面，玻璃只做外层容器/边缘。
- 同一屏幕最多 **2 个主要 blur 层**（例如头部 + 底栏，或 Sheet + 下载球）；不嵌套 blur；弹层打开时底栏 blur 关闭。
- 玻璃表面上的文字必须有 `--ui-glass-scrim` 或足够的 tint 不透明度；禁止白字直接压在浅色玻璃上。

**能力探测与降级**

```css
.glass {
  background: var(--ui-surface);
  border: 1px solid var(--ui-border);
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass {
    background: var(--ui-glass-tint);
    -webkit-backdrop-filter: blur(var(--ui-glass-blur)) saturate(var(--ui-glass-saturate));
    backdrop-filter: blur(var(--ui-glass-blur)) saturate(var(--ui-glass-saturate));
    border-color: var(--ui-glass-border);
  }
}
```

- 不支持 `backdrop-filter`：回退到不透明 `--ui-surface`，不改布局、不改尺寸。
- 低端机/GeckoView 低帧率：自动或手动关闭 blur（`data-glass="off"`），保留 tint 与边框。
- `prefers-reduced-transparency: reduce` 支持时关闭；不支持时提供设置项“减少透明效果”。
- `prefers-reduced-motion` 不影响玻璃静态外观，只关闭进入动画。

**性能预算**

- 只对 fixed/sticky 骨架层使用 blur；滚动列表卡不用。
- 每个 blur 层加 `contain: paint`；避免对全屏/游戏 canvas 使用。
- 中端 Android 滚动 P95 ≥ 50fps；低于阈值自动关闭 blur 并提示“已减少透明效果”。
- 毛玻璃 CSS gzip 计入应用 chrome 预算；不能因此突破 30 KB 目标。

**可访问性**

- 毛玻璃上的正文对比度按最差背景测：正文字号 ≥ 4.5:1，大字号 ≥ 3:1；不满足就加 scrim。
- 高对比主题强制关闭玻璃，使用纯黑/纯色表面。
- 200% 文字缩放不裁切；玻璃层不能成为焦点陷阱。
- 颜色不是唯一状态：选中/同步/错误仍配文字/图标。

**默认与迁移**

- 毛玻璃是独立材质维度（`data-glass="on|off"` + `xiaochao.glass.v1`），不是颜色主题；颜色主题仍是 跟随系统/夜潮/晴滩/复古。
- 首次启动、以及没有 `xiaochao.glass.v1` 的已有用户：默认 `data-glass="on"`（毛玻璃），颜色主题保持原选择；两者互不覆盖。
- 用户可在「主题与材质」里关闭毛玻璃：`data-glass="off"` 保留 tint 与边框，只关闭 blur；选择跨标签页与运行时帧同步。
- `prefers-reduced-transparency: reduce`、`data-glass="off"` 或浏览器不支持 `backdrop-filter`：回退到不透明表面或保留 tint，布局与尺寸不变。
- 后续设置项：主题、减少透明效果（显式开关）、密度、布局方案；高对比主题强制关闭玻璃。

## 2. 字体

| 角色 | 字号/行高 | 字重 | 用途 |
|---|---|---|---|
| Display | 28 / 34 | 800–900 | 页面主标题、Hero |
| Title | 20 / 26 | 800 | 页面标题、游戏名 |
| Heading | 17 / 24 | 700 | 分区标题、卡片标题 |
| Body | 13 / 21 | 500–600 | 正文、说明 |
| Meta | 11 / 17 | 500 | 时间、厂商、次要信息 |
| Label | 9 / 14 | 700，字距 .08em | 平台、状态、AUTO |

规则：

- 字体栈沿用 `--ui-display-font`；不引入 WebFont，避免首屏阻塞。
- 字号不随视口缩放；用间距与列数适配。
- 中文与拉丁词之间保留空格；平台名用统一缩写（JAVA / FLASH / 冒泡 / GBA / NES / DOS）。
- 长标题最多 2 行，超出省略时保留完整 `title`/aria 描述。
- 不使用 10px 以下正文；Label 最小 9px，仅用于辅助信息。

## 3. 间距、圆角、阴影、层级

### 3.1 间距（4pt）

`2 / 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40`

- 卡片内边距：12（紧凑）/ 16（舒适）/ 20（Hero）。
- 页面左右边距：18（手机）/ 24（平板）/ 32（桌面）。
- 分区间距：24–32；列表行间距：8–10。
- 底部导航与安全区：`--safe-area-bottom` + 8。

### 3.2 圆角

| Token | 值 | 用途 |
|---|---|---|
| `--radius-xs` | 6 | 标签、键帽 |
| `--radius-sm` | 10 | 输入、按钮 |
| `--radius-md` | 14 | 卡片、弹层内块 |
| `--radius-lg` | 18 | 大卡片、面板 |
| `--radius-xl` | 24 | Hero、Sheet |
| `--radius-2xl` | 28 | B+ Hero、分享卡 |
| `--radius-pill` | 999 | 胶囊、贴纸 |

### 3.3 阴影

| Token | 用途 |
|---|---|
| e0 | 平面：分割、无阴影 |
| e1 | 卡片：`0 6px 16px rgba(20,15,5,.08)` |
| e2 | 浮层：`0 14px 30px rgba(20,15,5,.12)` |
| e3 | 模态/Hero：`0 24px 50px rgba(20,15,5,.16)` |

低端机降级：阴影层级降到 e0/e1，模糊降到 0；不改变布局。

### 3.4 z-index

| 层 | 逻辑值 | 现有桥接值（示例） |
|---|---|---|
| 内容 | 0 | 0/1 |
| 头部 | 10 | 10/20 |
| 底栏 | 20 | 20/30 |
| 浮件（下载球/工具栏/徽标） | 30 | 90–240 |
| Sheet | 40 | 700–1010 |
| Modal | 50 | 1000–1006 |
| Toast/通知 | 60 | 1006–1010 |

规则：

- 页面不写新的 z-index；所有浮层从 `Layer` 家族派生。
- **不能直接把现有 90–1010 改成 0–60**：antd-mobile 弹层、Ruffle、下载球、工具栏已有自己的层级。V2 在 `mobile-ui.css` 维护 `--z-layer-*` 到现有值的映射，逐层替换；替换完成后才允许收敛到逻辑值。
- 毛玻璃层不改变层级；弹层打开时底栏/浮件让位，不能靠提高 z-index 抢焦点。
- Sheet/Modal 的焦点陷阱、返回顺序、滚动所有权按 6.1 规范执行。

## 4. 动效

| Token | 值 | 用途 |
|---|---|---|
| `--ui-motion-fast` | 120ms | 按下、状态 |
| `--ui-motion-base` | 160ms | 组件过渡 |
| `--ui-motion-slow` | 200ms | 页面/卡片进入 |
| `--ui-motion-sheet` | 240ms | Sheet 进出 |
| `--ui-ease-standard` | `cubic-bezier(.2,0,0,1)` | 默认 |
| `--ui-ease-in-out` | `ease-in-out` | 对称过渡 |

配方：

- 按下：`transform: scale(.98)` + 背景 state layer，120ms；不移动布局。
- 页面进入：淡入 + 8px 上移，200ms；不改变滚动位置。
- Sheet：从底部进入 240ms；背景遮罩淡入 160ms。
- Toast：淡入 + 4px 上移 160ms；3–5s 自动消失。
- 庆祝：彩纸 1.2–1.8s，只播放一次；不循环。
- reduced motion：所有动画/过渡 0.01ms，循环停止，滚动即时。

## 5. 图标

- 24×24 viewBox，1.8 描边，圆角端点。
- 尺寸：16（行内）/ 20（导航）/ 24（工具）/ 28（空状态）。
- 颜色：`currentColor`，不硬编码。
- 每个图标必须有可访问名称；纯装饰 `aria-hidden`。
- 统一图标库；不再混用 antd 图标、手绘 SVG 和 emoji 作同一层级。
- 平台徽标用文字 + 颜色，不依赖品牌 logo。

## 6. 组件规格

### 6.1 浮层家族

| 组件 | 尺寸 | 行为 | 无障碍 |
|---|---|---|---|
| Modal | 最大宽 400，居中 | 背景遮罩、焦点陷阱、危险操作默认焦点在取消 | `role="dialog"`、`aria-modal`、Esc/返回关闭 |
| Sheet 半屏 | 最大高 80% | 抓手、内容滚动、背景可点关闭 | 焦点陷阱、返回关闭 |
| Sheet 全屏 | 100% | 固定 PageBar、内容独立滚动 | 返回先关层 |
| ActionSheet | 底部，行高 44 | 危险行分隔、取消固定 | 键盘可达 |
| Toast | 顶部/底部浮层 | 最多 3 条、自动消失、可带操作 | `role="status"`，不抢焦点 |
| GlassSurface | 头部/底栏/Sheet/浮件的统一玻璃容器 | 2 个主要 blur 层上限；不支持时回退不透明；文字加 scrim | 对比度按最差背景测 |

### 6.2 浮件

| 组件 | 行为 | 约束 |
|---|---|---|
| DownloadBall | 环形进度、暂停/取消、可拖拽吸附 | 同一角不与工具栏重叠；不遮挡主行动 |
| RuntimeToolbar | 折叠/展开、拖拽换边、自动隐藏 | 安全区内；游戏画面优先 |
| NoticeBadge | 未读数、红点、已读 | 不堆叠多个红点 |
| SyncBadge | 本机/同步中/已同步/冲突 | 只出现在我的/存档中心 |
| Hint | 点击 `?` 出现，浮层不占布局 | 深色 popover、文字固定白 |
| StateView | 空/错/离线/加载/骨架 | 每个列表页必须定义四种状态 |

### 6.3 表单与控件

| 组件 | 规则 |
|---|---|
| Button | 主/次/危险/文字；高度 40–44；按下 8% state layer |
| Segmented | 2–4 项；选中用 accent-soft；键盘左右切换 |
| Switch | 44×24 触控区；开/关有文字状态 |
| Slider | 轨道 6px；拇指 20px；显示当前值 |
| Stepper | 减/加 44px；边界禁用 |
| Picker | 统一 Sheet + Radio；不使用原生 select |
| OtpInput | 4–6 位；自动前进/后退；粘贴填充；错误抖动 |
| SearchField | 清空按钮；最近搜索；键盘搜索键 |
| GameCard | 媒体位、标题、元数据、状态、动作；列表/网格/Hero/书架四种变体 |
| PlayerAvatar | 预设/上传；圆形；加载失败回退首字 |
| StatTile | 数值 + 标签；空数据显示 `—` |

### 6.4 状态表达

- 空：潮仔/图标 + 一句解释 + 一个主行动。
- 错：原因 + 重试 + 返回；不显示堆栈。
- 离线：说明哪些功能可用（本机游戏、存档、导出）。
- 加载：骨架不超过 3 行；超过 300ms 才显示。
- 禁用：38% 透明度 + 原因 tooltip。
- 选中：accent-soft 底 + 2px 边/勾。
- 同步中/冲突：文字 + 图标，不只颜色。

### 6.5 Text 文字基类（R1 新增）

> 目标：所有玩家可见文字都从 `Text` 走，最终落到一个 `<span>`。页面/组件不再直接写字号、字重、行高、颜色或截断规则。这样以后改字号阶、行高、字重、灰度或长文策略，只改 `Text` 与 token。

**组件 API**

```jsx
<Text
  as="span"          // 默认 span；语义标题用 h1–h3，链接用 a，按钮内仍用 span
  size="body"        // display | title | heading | body | meta | label | mono
  weight="500"       // 400 | 500 | 600 | 700 | 800
  tone="default"     // default | muted | accent | danger | success | warning | inverse
  align="start"      // start | center | end
  truncate           // 单行省略；需同时给 title 或 aria-label
  lines={2}          // 最多 2 行；0/不传为不限制
  numeric            // tabular-nums，时间/大小/计数
  nowrap             // 不换行；仅用于短标签
  selectable         // 允许选择；默认不选字
  {...rest}          // id/className/aria-*/data-* 透传
>
  文字
</Text>
```

**尺寸与语气**

| size | 用途 | token |
|---|---|---|
| display | Hero/页面主标题 | 28/34 · 800–900 |
| title | 页面标题/游戏名 | 20/26 · 800 |
| heading | 分区/卡片标题 | 17/24 · 700 |
| body | 正文/说明 | 13/21 · 500–600 |
| meta | 时间/厂商/次要信息 | 11/17 · 500 |
| label | 平台/状态/AUTO | 9/14 · 700 · 字距 .08em |
| mono | 版本/码/技术值 | 等宽字体 |

- `tone` 只映射 semantic token：`default`→`--ui-text`、`muted`→`--ui-muted`、`accent`→`--ui-accent`、`danger/success/warning`→对应语义色、`inverse`→`--ui-text-on-surface`。
- 不允许页面直接写 `font-size`、`font-weight`、`line-height`、`color`；需要新样式先加 `size/tone` 变体。
- `truncate`/`lines` 必须保留完整值：`title` 或 `aria-label`；长标题最多 2 行。
- `numeric` 用于所有时间/大小/计数，避免数字跳动。
- `selectable` 只给需要复制的文本（邀请码、版本、错误详情），默认遵守应用“不选字”契约。

**使用规则**

1. **所有玩家可见文字必须经过 `Text`**：标题、正文、按钮文案、标签、空状态、Toast、Sheet、设置行、错误提示、存储/下载/联机状态。
2. 语义元素通过 `as` 指定：`h1/h2/h3`、`p`、`a`、`button` 内部仍用 `span`；不要为了语义另写一套排版类。
3. 按钮/链接：`<Button><Text size="body" weight="700">开始</Text></Button>`；图标按钮的无障碍名称用 `aria-label`，不属于可见文字。
4. 表单的 `placeholder`、`value`、`aria-label` 是属性，不套组件；通过统一表单 token/CSS 控制，不在页面写字号。
5. 不把每个词都包一层 `Text`；一段连续文字用一个 `Text`，内部需要强调时用嵌套 `Text` 或 `strong` 变体。
6. 游戏 canvas、Ruffle/vmrp/iframe 内部 DOM、第三方运行时渲染文字不在范围内；HUD/工具栏/键帽标签在范围内。
7. 禁止用 `Text` 画图标或拼布局；图标用 `Icon`，布局用 `Stack/Row`。
8. 代码块/技术日志可用 `Text as="code" size="mono"`，但仍走组件。

**迁移与治理**

- 新增 `apps/web/src/components/Text.js` 与 `mobile-ui.css` 的 token 类，默认 `span`，不引入运行时依赖。
- 先做组件与 token，再按页面批次迁移：PageBar/按钮/列表 → 详情/设置 → 运行时 HUD/键帽 → 空/错/离线。
- 增加 lint/CI：禁止在 `apps/web/src` 组件里写 `font-size`/`font-weight`/`line-height`/`color` 字面量；JSX 文本节点必须包在 `Text`（`verify:text` 或自定义 ESLint 规则），白名单仅限 `<title>`、属性、第三方运行时。
- 迁移期允许旧页面暂时保留，但新增/重绘页面必须用 `Text`；不一次性批量替换造成回归。
- 文字变更只改 `Text`/token，不允许逐页搜索替换。

**验收**

- 320/390/844×390 下 display/title/body/meta/label 不溢出；长标题 2 行省略有 `title`。
- 200% 文字缩放不裁切主行动；`nowrap` 不造成横向滚动。
- 中文/英文/俄文/emoji 混合不破版；数字使用 `numeric` 不跳动。
- 浅色/深色/毛玻璃/高对比下 `tone` 全部满足 AA。
- 代码中不再新增字面量字号/字重/颜色；新增页面 100% 使用 `Text`。

## 7. 页面模板

| 模板 | 结构 | 变体 |
|---|---|---|
| 列表 | AppBar + 搜索/筛选 + 列表/网格 + 空/错/离线 + 底栏 | 列表/网格/书架；分页/加载更多 |
| 详情 | Hero + 标题/标签 + 主动作 + 页签 + 内容 + 相关 | 全幅/紧凑；有/无截图 |
| 播放器 | 游戏舞台 + DisplayHost HUD + InputHost 键盘/手柄 + 工具栏 + 设置 Sheet | 竖屏/横屏/全屏；integer/aspect/fit/fill；停靠/浮动键盘 |
| 设置 | PageBar + 分组 + 行 + 控件 | 主题/密度/动效/账号 |
| 商城 | 搜索/分类 + 卡片 + 分页 + 下载/安装 | Java/Flash/直链 |
| 状态 | 插画/图标 + 标题 + 说明 + 动作 | 空/错/离线/404/权限 |
| 账号 | 资料头 + 统计 + 同步 + 菜单 | 游客/登录/设备 |
| 中心 | 全屏 Sheet + 列表 + 批量操作 | 存档/下载/通知 |

规则：新页面先选模板，再选变体；不能从零写布局。

## 8. 布局方案

| 方案 | 导航 | 密度 | 媒体 | 材质 | 适用 |
|---|---|---|---|---|---|
| A 经典页签 | 顶部平台页签 | 舒适 | 方形 | 毛玻璃默认 | 现有用户、V2.0 低风险 |
| B 数字掌机 | 底部四栏，深色 | 舒适 | 竖版 3:4 | 毛玻璃/纯色 | 夜间、游戏优先 |
| B+ 现代媒体库 | 底部四栏/侧栏，浅色 | 舒适/紧凑 | 竖版 3:4 | 毛玻璃默认 | 默认推荐、内容感、V2.1 |

适配：

- 默认组合：毛玻璃 + 跟随系统明暗 + A（V2.0）/ B+（V2.1）；老用户保存的主题/布局不被覆盖。
- 手机：底部导航；平板竖屏：84px 图标 rail + 3 列内容；桌面：整块版心最大 1400px（232px 玻璃 rail + 40px 间距 + ≤1032px 内容列，5 列），居中，宽屏不再拉伸；细则见 `2026-12-16-app-navigation-and-layout.md` §3.3。
- 横屏：保留现有舞台/键盘布局，不把竖屏页面拉宽；游戏舞台禁用 blur。
- 安全区：`--safe-area-*`；刘海/手势条不遮挡主行动。
- 毛玻璃不影响命中区、焦点顺序和滚动边界；降级只换表面，不改布局。

### 8.1 深层页面与嵌套导航（R1 新增）

> “深层页面”不是把一个页面做长，而是从一级页进入二级/三级页面、再叠加 Sheet/Modal 的完整栈。V2 必须把它当成一套导航契约，而不是逐页补样式。

**层级模型**

| 层级 | 示例 | 导航 | 底栏 |
|---|---|---|---|
| L0 根 | 首页/发现/游戏库/我的；A 布局的 5 个页签 | 顶部页签/底部导航 | 显示 |
| L1 详情 | 游戏详情、平台专题、商城分类、设置根 | PageBar + 返回 | 隐藏（手机） |
| L2 子页 | 单游戏存档、设备详情、方案详情、公告详情、下载任务 | PageBar + 返回 | 隐藏 |
| L3 编辑/确认 | 编辑方案、编辑资料、导入预览、删除确认 | PageBar + 返回；短确认用 Modal | 隐藏 |
| Layer | Sheet / Modal / ActionSheet / Toast | 返回先关层，再退页 | 保持 |

- **最大深度 3 级页面 + 1 层 Sheet/Modal**；超过 3 级必须改成全屏 Sheet/中心页，不允许无限下钻。
- 深层页面不显示底部导航；回到 L0 再显示。平板/桌面可用左侧栏，但深层页仍保留 PageBar 返回。
- 页面内不再套页面；多步骤用“步骤条 + 单页”或全屏 Sheet，不用页面套页面。

**导航契约**

| 规则 | 说明 |
|---|---|
| 返回顺序 | Toast → ActionSheet → Sheet → Modal → 页面 → 上一级 → 根 → 退出；由 `native-back.js` / 路由统一处理 |
| URL | 每个深层页有可分享路由：`/game/:id/saves/:slot`、`/keyboard/schemes/:id/edit`、`/me/devices/:id`；query 保留来源 |
| 深链冷启动 | 直接打开深层 URL 时，先合成父级栈（如游戏详情→存档→槽位），返回能逐级退出，不落到空白页 |
| 刷新 | 刷新后恢复同一深层页、列表筛选、滚动位置；不回到根 |
| 切换根页签 | 根页签之间保留各自栈；从“我的”切到“游戏库”再切回，仍回到原子页 |
| 关闭游戏 | 从播放器退出回到来源深层页/根页，不强制回首页 |
| 滚动 | 每个页面自己的滚动容器；文档不滚动；返回恢复进入前位置 |
| 转场 | push/pop 200ms；reduced motion 即时；tab 切换不做页面转场 |
| 焦点 | 进入深层页焦点到 PageBar 标题/主行动；返回焦点回触发元素 |
| 关闭/取消 | 未保存编辑先确认；确认框是 L3 Modal，不压页面栈 |
| 安全区 | PageBar/底部操作条/键盘避让安全区；横屏沿用舞台/键盘布局 |

**现有深层页面清单（必须逐项升级并回归）**

| 路径 | 现有实现 | V2 处理 |
|---|---|---|
| 游戏详情 → 存档 → 单槽/时光机 | 新增 B+ 详情 + 现有 `EmulatorSavesPanel` | L1 详情 → L2 存档中心 → L3 槽位/分支；导入预览用 L3 |
| 键盘系统 → 方案详情 → 编辑/捕获 | `KeyboardSystemPage`、`SchemePage`、`SchemePanel` | L1 方案列表 → L2 详情 → L3 编辑；按键捕获是 Sheet |
| 设置 → 主题/画面/操作/模拟器 tab | `RuntimeSettingsSheet`、`Settings` | 页面根 + tab；子面板不新开页面；旋转时保持 |
| 我的 → 设备与同步 → 设备详情 | 新增 | L1 我的 → L2 设备列表 → L3 设备详情/移除确认 |
| 我的 → 云备份 → 备份详情/恢复 | 新增 | L2 列表 → L3 恢复确认；恢复进度用 Sheet |
| 发现 → 平台专题 → 游戏详情 | 新增 | L1 专题 → L2 详情；深链合成父级 |
| 商城 → 分类/搜索 → 游戏详情 | `Stores.jsx` | L1 商城 → L2 分类/详情；分页/筛选进 URL |
| 公告 → 公告详情/通知中心 | `UpdateNotices` | L1 通知中心（全屏 Sheet）→ L2 公告详情 |
| 下载中心 → 任务详情 | `DownloadTray` | L1 中心（全屏 Sheet）→ L2 任务；暂停/续传 |
| 运行时设置 → 存档 | `RuntimeSettingsSheet` | Sheet tab；读档后重启，不把页面栈压掉 |
| 后台 → 公告编辑/预览 | `AdminPage` | L1 列表 → L2 编辑；非玩家主导航 |
| 关于/隐私 → 条款章节 | 新增 | L1 关于 → L2 条款；长文独立滚动 |

**深层页面模板**

- 列表 → 详情 → 编辑：统一 `PageBar` + `SubPage` + `ActionBar`；每级都有标题、返回、主行动。
- 中心页（存档/下载/通知）：全屏 Sheet + 固定 PageBar + 独立滚动；关闭回来源页。
- 设置类：根页分组 + 子页行；子页不再复制标题栏。
- 状态类：深层页也要有空/错/离线/加载/禁用；不能只在根页做。
- 深层页必须有 `title`、可访问名称、返回标签；长标题最多 2 行。

**迁移顺序**

1. N0 盘点所有深层路由/Sheet/Modal，登记深度与父级。
2. 先做统一 `PageBar/SubPage/ActionBar` 与返回栈，不改内容。
3. 迁移高频深层页：存档、键盘方案、游戏详情、设置、我的/设备。
4. 再接 B+ 新壳；旧路由保留别名/重定向。
5. 每个深层页做冷启动深链、返回、刷新、旋转、Sheet 叠加、8 视口截图。

**验收**

- 任意 L1–L3 页面：进入、返回、刷新、深链冷启动、横竖屏、200% 文字、Sheet 叠加都不丢栈。
- 最多 3 级页面；没有“页面套页面”或重复 PageBar。
- 深层页隐藏底栏；返回逐级退出；Android 返回键与 Esc 一致。
- 旧深层路由/链接仍可用；新路由有别名与父级合成。
- 空/错/离线/加载/禁用五态在深层页同样成立。

## 9. 玩心层

- 潮仔：品牌吉祥物，用于空状态、每日一局、成就、分享卡；不进入正文主行动。
- 贴纸：旋转 -4°~3°，白/珊瑚/阳光/薄荷四色；只用于庆祝、连续、限定。
- 彩纸：成就/每日完成/年报；一次播放，reduced motion 关闭。
- 文案：可以好笑，但不嘲讽玩家；不玩低俗梗；错误文案先说人话再说技术。
- 不做：付费通行证、抽卡、连续登录惩罚、公开排行榜。

## 10. 无障碍

- 正文/次要文字 AA；焦点环 ≥ 3:1。
- 触控目标 ≥ 44×44；相邻目标间距 ≥ 8。
- 焦点可见；不依赖 hover；Modal/Sheet 焦点陷阱与恢复。
- 图标按钮有 `aria-label`；状态不只靠颜色。
- 200% 文字缩放不裁切主行动；长标题可换行。
- reduced motion 一次关闭全部动画；不出现自动播放的循环动画。
- 毛玻璃正文按最差背景测对比；高对比主题关闭玻璃；`prefers-reduced-transparency` 或设置项可关闭。
- 画面/键盘控件：触控目标 ≥44×44；焦点可见；图标按钮有 `aria-label`；状态不只靠颜色。

## 11. 性能预算

- 首屏 JS gzip ≤ 当前 349 KB + 10%；新增 UI 不引入大型运行时依赖。
- 应用 chrome CSS gzip ≤ 30 KB；组件 CSS 按路由/平台拆分。V2.0/V2.1 双壳并存期间单独列预算，不能假装只发一套 CSS。
- 封面/截图 `decoding="async"`、`loading="lazy"`、固定宽高比；列表 >100 项虚拟化或分页。
- 页面切换 200ms 内完成；INP P75 < 200ms；滚动帧间隔 P95 < 20ms（中端 Android）。
- 毛玻璃：最多 2 个主要 blur 层；游戏舞台禁用；低端机自动关闭；中端 Android 滚动 P95 ≥ 50fps。
- 运行时：启动 <3s（缓存后）、游戏帧间隔 P95 <20ms、输入延迟 P95 <16ms；见运行时系统规格。
- 低端机降级：阴影/模糊降级，动画保持即时反馈，不改变布局。

## 12. 治理

- 新页面/浮层先在 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md) 登记 ID；R1 新增单元也要登记。
- 新 token 先加 primitive → semantic → material → component，再改页面。
- 新组件必须有默认/按下/选中/禁用/加载/错误六态与 320/390/844×390 截图；玻璃组件另加支持/不支持 blur、低端机、降透明度截图。
- 每次改动跑 `pnpm test:web`、8 视口脚本、主题对比度、reduced motion 与玻璃降级检查。
- 不允许页面自己写 Portal、z-index、阴影、字号或圆角；发现一次修一次。
- **唯一规范源**：本文件 + `docs/app-interaction-contract.md`；`docs/design-system.md` 与 `docs/ui-development-standards.md` 标记为旧规范，迁移期只用于查旧 token 映射。
- 新增/修改 token 必须过 stylelint 规则（禁止字面量颜色/圆角/阴影/z-index）与视觉回归；没有 CI 规则不算治理。

## 13. 旧 token 迁移映射

| 旧 token/值 | V2 token/值 | 迁移说明 |
|---|---|---|
| `--ui-radius-sm` 8 | `--radius-sm` 10 | 输入/按钮；逐组件替换，不批量改全局变量 |
| `--ui-radius-md` 12 | `--radius-md` 14 | 卡片/弹层内块 |
| `--ui-radius-lg` 16 | `--radius-lg` 18 | 大卡片/面板 |
| `--ui-space-1..4` 4/8/12/16 | `--ui-space-1..8` 2/4/8/12/16/20/24/32 | 保留旧别名到迁移完成 |
| 现有 `--ui-shadow` | `--shadow-e1/e2/e3` | 主题内保留旧别名，组件逐步替换 |
| 现有 z-index 90–1010 | `--z-layer-*` + 桥接表 | 不直接降值；替换 antd/旧层后再收敛 |
| `data-app-theme="dark/light/retro"` | 保留 | 新增 `glass`；老用户值不迁移 |
| `system` | `glass` 的 tone 策略 | 首次启动默认 glass；`system` 仍可跟随系统 |
| 现有 5 主题 | 6 主题 + 材质维度 | 毛玻璃默认，高对比强制纯色 |

迁移顺序：

1. 先加新 token 与旧别名，不改视觉。
2. 组件逐个替换，每批跑 8 视口与主题对比。
3. 移除旧字面量；最后删旧别名。
4. 毛玻璃只替换骨架层，不一次性改所有卡片；低端机与不支持 blur 的设备必须截图对照。
