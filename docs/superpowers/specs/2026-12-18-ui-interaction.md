# 交互与按压反馈规范

2026-12-18 · 适用 `apps/web`（V2 壳层、设置、存档、游戏圈、运行时工具栏）

## 1. 原则

1. **每个可点控件都要有按压反馈**，包括纯文字按钮、行尾箭头、分段控件和导航项，而不只是主按钮。
2. **hover 只在能 hover 的指针上出现**（`@media (hover: hover) and (pointer: fine)`），触屏不做悬停态。
3. **动效只有一个主人**：时长/缓动全部取 `motion.css` 的 token；`prefers-reduced-motion` 只允许出现在 `motion.css` / `motion.js`。
4. **减少动态时不取消反馈**：用静态着色替代扩散波纹（见 §4）。
5. **禁用态必须看起来不可点**：降低对比、去掉滤镜和阴影，不能是一块发白的主题色。

## 1.1 点击不能缩放

轮播 banner 上点一下、滑一下都不能把页面放大。三道闸门同时保留，缺一不可：

- `<meta viewport>` 的 `maximum-scale=1, user-scalable=no`（Android / iOS 基础）——但**不能只靠它**，Chrome 桌面（触控板）和 iOS 都会忽略；
- `touch-action: manipulation`：写在 html/body，也写在 `button` / `[role=button]` / `a[href]` 上，并单独覆盖 `.bplusCarouselViewport`（它原本是 `pan-y`，会把双击缩放交还给浏览器）；
- `index.html` 的内联脚本：`gesturestart/change/end` 拦 iOS 双指捏合；`ctrl + wheel` 拦桌面触控板的捏合；非输入控件的 `dblclick` 一律 `preventDefault`。
- 轮播和卡片里的 `<img>` 带 `draggable="false"`，拖动 banner 不会拖出浏览器自带的图片残影。

## 2. Token

| Token | 值 | 用途 |
| --- | --- | --- |
| `--ui-motion-fast` | 120ms | 按压位移、颜色切换 |
| `--ui-motion-base` | 160ms | 常规过渡 |
| `--ui-motion-slow` | 200ms | 较大入场 |
| `--ui-ease-standard` | `cubic-bezier(.2,0,0,1)` | 所有过渡/动画 |
| `--ui-press-scale` | `.97` | 按下的缩放 |
| `--ui-ripple-alpha` | `.22` | 波纹起始不透明度 |
| `--ui-ripple-duration` | `calc(--ui-motion-slow * 2.5)` | 波纹时长（500ms） |

颜色一律取语义 token（`--ui-text`、`--ui-muted`、`--ui-accent`、`--ui-accent-soft`、`--ui-border`、`--ui-raised`、`--ui-surface`、`--ui-danger`），不在组件里写死品牌色。

## 3. 组件规则

| 组件 | 按下 | 悬停（fine pointer） | 焦点 | 禁用 |
| --- | --- | --- | --- | --- |
| `.adm-button-primary` | `scale(.97)` + 波纹 | `brightness(1.05)` | 2px 焦点环 | 中性底 + muted 文字 |
| `.adm-button`（outline/default） | `scale(.97)` + 波纹 | `brightness(1.05)` | 2px 焦点环 | `opacity .5; saturate(.55)` |
| 文字按钮（`.circleAction`、`.saveCenterAction`、`.backupTextLink`） | 背景 `--ui-raised` / `opacity .7` | 文字色提升 | 2px 焦点环 | `opacity .45` |
| 图标按钮（行尾箭头、工具栏） | 波纹 + `--ui-raised` 底 | 同上 | 2px 焦点环 | 不显示 |
| 分段控件 `.settingsChoice` | `scale(.97)`；选中项 `--ui-accent` 实心 | 边框 `--ui-accent` | 2px 焦点环 | `opacity .45`，整组说明原因 |
| 导航项 `.bplusNavItem` | 波纹 + 文字/图标变实 | 背景 `--ui-raised` | 2px 焦点环 | — |
| 卡片（`.bplusCover` 等） | 封面 `translateY(-4px)` | 同左 + 阴影 | 2px 焦点环 | — |
| 槽位操作组 `.saveCenterActions` | 分段底色变深 | 分段底色 `--ui-raised`；删除转红 | 分段焦点环 | 分段禁用 |

原则：**同类控件只有一种形态**。例如槽位操作是一个描边组，组内分段用底色区分，而不是四个独立胶囊。

## 4. 波纹（`ui/ripple.js`）

- 在 `main.jsx` 安装一次：`installRipple(window)`，使用事件委托，组件不需要各自实现。
- 命中目标：`button`、`[role="button"]`、`.adm-button`、`a[data-ripple]`；`disabled` 与 `aria-disabled="true"` 直接跳过。
- 波纹只在控件自己的盒子里：宿主在动画期间加 `data-ripple-host`（`overflow: hidden`），超出盒子的部分一律裁掉。用属性而不是 class，因为 React 拥有 `className`：切 tab 时它会重写 class，把裁剪一起抹掉，波纹就会在页面原点画出来。控件的**视觉形状由子元素承担**时（游戏卡、封面），宿主自己必须声明同样的 `border-radius`（卡片用 `--art-radius`），否则波纹会在圆角外的透明角里留一块方形的色。
- 底栏两端格子要把圆角对齐栏面的 20px，否则波纹会填进栏面圆角切掉的那块角。
- 内容故意长在盒子外的控件（凸出的游戏库按钮）不进波纹：它用 `data-ripple="off"` 换成自身的缩放反馈。
- 全屏遮罩/蒙层不是控件：antd-mobile 的 `.adm-mask-aria-button` 直接跳过；覆盖（近）整个视口的宿主也按背景处理，避免点击蒙层时在壳层外的留白里画出巨大波纹。
- 按下时给宿主加 `data-ripple-host`（`position: relative; overflow: hidden`），插入一个从指针位置扩散的 `.uiRipple`，动画结束或 620ms 兜底后移除，宿主属性一并移除，避免长期裁剪绝对定位子元素。
- 波纹必须始终 `position: absolute`。组件常用的 `> *` 规则（如 banner 的 `.bplusHero > *`）会给子元素设 `relative`，同等优先级下后加载的 `bplus.css` 会覆盖波纹；因此规则写成 `[data-ripple-host] > .uiRipple`，否则波纹会变成 grid/flex item，把卡片内容顶开。
- **减少动态**（系统设置或设置页「减少」）：插入 `.uiRippleStatic` 整块着色 150ms，不做扩散动画。
- 几何与命中规则可测：`rippleGeometry(rect, x, y)`、`rippleHostOf(target)`。

## 5. 新增控件的检查清单

1. 是 `button` 或 `[role="button"]` 吗（波纹自动生效）？
2. 按下时除了波纹，还有颜色/位移变化吗？
3. hover 规则是否包在 `@media (hover: hover) and (pointer: fine)` 内？
4. 焦点环是不是 2px + 2px offset，并且没有被 `overflow: hidden` 裁掉？
5. 禁用态是否中性、可辨？
6. 时长/缓动是否全部来自 motion token（`pnpm test:web` 会检查）？
7. 手机 44px、桌面 32–36px 的命中区是否满足？
8. 控件自己或祖先有没有声明 `touch-action`（轮播、胶囊栏）？有的话必须在控件上保留 `manipulation`，否则双击缩放会从容器找回。

## 6. 头像（`components/PlayerAvatar.jsx`）

- 8 个默认头像：像素勇者、小恐龙、街机摇杆、吃豆、章鱼船长、太空猫、乌龟、小幽灵；全部为内联 SVG，任意尺寸清晰。
- 旧资料里的颜色 id（`teal`/`coral`/…）仍然有效，映射到对应头像，不丢用户资料。
- 头像用于：顶栏、左栏用户卡、我的页面、编辑资料、游戏圈动态与评论；不再用姓名首字代替。
- 16 个：经典 8 个 + 可爱 8 个（小魔女、小狐狸、兔兔、花精灵、星星、人鱼、小鹿、小天使）；图片本身是圆形，容器一律 `border-radius: 50%`。

## 7. 手机底栏

- 图标制（2026-12-17 定稿）：手机底栏没有文字，五个目的地只由图形承担；按钮保留 `aria-label`，平板/桌面左栏仍显示文字。
- 图形统一为自绘 24 格线稿：1.9 描边、圆头圆角，绘制尺寸 25px；首页、发现（指南针）、游戏库（手柄）、游戏圈（对话气泡）、我的（人像）同一套笔画。
- 当前位置：图标变 accent；非中心项在图标下方加 4px accent 圆点，去掉文字后仍能看出在哪一页。
- 「游戏库」是唯一凸出栏面的入口，用**真凹槽**（参照 Material BottomAppBar 的 cradle 与 Flutter `notch_bottom_navigation`），不是叠一块圆片：
  - 栏面由 `BPlusNav` 里的一条 SVG 轮廓画出，顶部边缘在按钮处连续地下凹；肩部以水平切线离开顶边、以竖直切线接到凹槽圆弧，两处都相切，没有硬拐角。
  - 几何：栏高 64；按钮直径 52（r=26），圆心在栏顶下 12px；凹槽半径 33（与按钮留 7px 缝）；肩部起于 `±(33+14)`。宽度由 `ResizeObserver` 实测后生成路径（`components/nav-shape.js`），窄窗和宽窗都不会把凹槽拉变形。
  - 凹槽是轮廓上的洞，后面的列表会透出来，所以轮廓里先铺一块页面底色的「湾」（`.bplusNavBay`），再画栏面：缝里看到的是页面底色，不是滚过去的卡片文字。湾用 `--ui-background`，和栏面 `--ui-surface` 明确分开，读起来才是“挖穿的洞”。
  - 缝里不能有重投影：按钮的阴影只留 `0 2px 6px / .12`，栏面的投影只留 `0 -1px 3px / .08`，否则 7px 的缝会被灰色填满，看起来像脏了一块。
  - 1px 描边跟随整条曲线；投影用 `drop-shadow` 落在轮廓上，凹槽内沿也有一层浅浅的暗部。
  - 手机 `≤767px` 才画轮廓；平板/桌面仍是左栏。
- 按钮在盒子之外，波纹宿主会把按钮裁成盒子大小，按下去会切掉圆盘上半截：这个按钮带 `data-ripple="off"` 退出波纹，按下反馈改为 0.94 缩放；其余四个仍是波纹。
