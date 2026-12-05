# 键盘页可用性整理 验收

交付分支 `feat/keyboard-page-ux`。设计见 [设计文档](../superpowers/specs/2026-12-05-keyboard-page-ux-design.md)。

## 审查与修复

- 三轮审查都由独立的冷启动 reviewer 执行，不继承实现上下文；模型 `minimax/minimax-M3`（reviewer 环境报告为 `minimax-m3`），低 reasoning，上下文远低于 300k。
- 基线 `origin/main` = `16b9f01`。
- 每轮先完成 diff review 和 feature audit，再启动修复；审查只读，修复都在任务 worktree 中完成。
- R2 第一个 reviewer 运行 43 分钟没有产出，被终止且没有 findings；随后重新启动有工具调用和时限约束的冷启动复审。该次无产出的运行不计入 findings。
- 没有单独的 validation reviewer：改动不涉及 Android、WebView 原生侧、网络接口或性能指标；Web 侧验证由主 Agent 在无头 Chrome 和真实大宋2 游戏里完成，reviewer 使用这些证据做静态判断。

| 轮次 | Head | 发现 | 处理 |
|---|---|---|---|
| R1 diff + feature audit | `09396a3` | 2 个 P2、5 个 P3 | 全部修复（`f06246b`） |
| R2 diff + feature audit | `f06246b` | 4 个 P3 | 3 条修复（`15df67e`）；预览框 box-sizing 一条有证据驳回，并补了显式 `box-sizing` |
| R3 diff + feature audit | `9734074` | 4 个 P3 | 全部在 R3 后处理（`d85564c`），主 Agent 在浏览器里逐条验证 |

R3 的 4 条 P3：

| 发现 | 处理 |
|---|---|
| `SchemeListPage` 返回按钮的 `autoFocus` 不会被 antd-mobile `Button` 转发，实际无效 | 删除无效属性。焦点继续留在设置面板 `section`（现有设计）；没有改成聚焦返回按钮，因为返回时按钮卸载会把焦点丢到 `body`，需要另一套返回焦点管理，超出本次范围 |
| 大厅「屏幕键盘」的浮空键盘大小滑杆仍显示 antd 三条竖线 | 在大厅键盘页补同款 10×3px 强调色手柄 |
| 顶栏键盘按钮的 `aria-label` 还写着「按键方案」 | 改为「键盘：按键映射、屏幕键盘与手柄」 |
| 折叠区标题脱离了所在分区的标题字号（游戏内 13px 强调色、大厅 15px） | `.schemeFold > summary h3` 按所在分区补字号和颜色 |

R3 之后的修复没有再经过冷启动 review：规则不允许第四轮。修复内容都是属性/文案/CSS，主 Agent 用 `pnpm test:web`、构建和浏览器 computed style 验证并记录在此。

## 实际验证

无头 Chrome，390×844，针对最终代码：

- `pnpm test:web`：361 项通过，0 失败。`pnpm --filter @xiaochao/web build` 通过，只有原有的 chunk 体积警告。`git diff --check` 无输出。
- 大厅「键盘」390×844：方案列表 `scrollHeight = clientHeight = 731`，一屏放下；方案页 2525 → 1046px，设备折叠 82px；屏幕键盘页 2203 → 1943px，样式卡 296–332 → 229px，显示设置排在样式之前。
- 新建方案：模板「常规」→ 标题「常规方案」，状态行说明尚未被使用；游戏专用方案创建后调用 `selectScheme`，只有真正启用才提示「已启用」。
- 多尺寸：320×568、390×844、844×390、1024×768，`documentElement.scrollWidth === clientWidth`，无横向溢出。
- 游戏内设置（真实大宋2，5181）：页签「屏幕键盘 / 按键映射 / 画面 / 模拟器」；映射页有方案状态、折叠「实体键盘和手柄 21 个动作」和「完成」；屏幕键盘页签按三组排列；抓键 HUD 可开可取消；「完成」关闭面板。映射页内容高 1736 → 820px。
- 按键方案独立页：进入后设置标题 `display:none`、页签头 `display:none`，只剩「返回 / 按键方案」；返回后恢复 `flex/block`，设置面板保持打开。方案页打开时切到「屏幕键盘」页签，页头立即恢复；切回「按键映射」回到第一页，不会把上一页的双层页头带回来。
- 画面大小滑杆：`.adm-slider-thumb-icon` 为 `display:none`，thumb 为 `flex`，`::after` 10×3px 强调色。
- 列表滚动：Java 商城内搜索/翻页后 `scrollTop` 从 1600 平滑到 138（约 500ms）；`prefers-reduced-motion` 时改为即时；键盘页筛选进入 `scrollKey`，筛选变化回到顶部。
- R3 后四条 P3 的浏览器核对：顶栏按钮 `aria-label="键盘：按键映射、屏幕键盘与手柄"`；大厅方案页折叠标题 15px、`font-weight:700`；游戏内折叠标题 13px、`rgb(11,111,100)`；大厅浮空键盘滑杆 icon `none`、thumb `flex`、手柄 10×3px `rgb(11,111,100)`；删除 `autoFocus` 后进入方案页焦点仍在 `role=dialog` 的设置面板上。
- `apps/web/verify.mjs` 在当前开发环境失败于 “only .main should scroll at 390x844”；`origin/main` 的 5180 基线同样失败，属于既有环境失败，未作为本 diff 的回归。本 diff 只把 `verify.mjs` 里两个页签文案从「键盘」改为「屏幕键盘」。

## 交付后补充

PR 建立后，用户视觉验收发现三处问题，都已追加到同一分支和 PR：

1. 方案页向下滚动时，「返回 / 按键方案」上方会露出当前方案卡片的残影。
2. 第一次修法把 12px 留白放进 header，导致 header 变高（56px），滚动时还会向上跳 12px。
3. 页面里的原生 `<select>` 和 `<details>` 没有使用现有的移动端组件。

修复：

- **Header**：高度改为 48px，和一级设置页的标题栏一致；从设置面板顶部开始（`top=9`），底部用全宽 1px 分割线（跨过滚动容器的左右 16px 内边距）。方案页显示时把 `.adm-tabs-content` 的上内边距归零，`schemeSubHead` 用 `position: sticky; top: 0` 贴住面板顶部；列表从它下面滚过，没有可漏出的 12px 带子。滚动前后 header 的 `top` 都是 9px、高度 48px，内容不位移。
- **分割线**：去掉方案页分区自己的 `border-top` 和上内边距，只保留 header 底部的这一条全宽线，避免 header 下面再叠一条。
- **折叠**：新增共享 `components/Fold.jsx`，基于 antd-mobile `Collapse`；大厅方案页、游戏内映射页、方向键/功能键/数字键分组三处都改用它。标题是可聚焦的原生 `button`，带 `aria-expanded`，空格和 Enter 都能开合。
- **下拉**：新增共享 `components/PickerSelect.jsx`，基于 antd-mobile `Picker`；游戏和「按名称选一个键」改用它，键盘样式改用 `Selector`。键盘/映射相关页面不再有原生 `<select>` 或 `<details>`。项目使用的是 antd-mobile 5.43，不是 Vant；这里统一到项目现有的 antd-mobile 组件。

验证（425×446、DPR 2，真实大宋2；390×844 大厅）：

- 方案页滚动前后：header `top` 9、`height` 48，底部 1px 全宽分割线；一级设置的标题栏同为 48px；`elementFromPoint(200,10)` 命中 header；第一个分区 `border-top: 0`、`padding-top: 0`。
- 映射页折叠：关闭内容高 0，展开 701.5px；标题按钮 `aria-expanded` 从 false 变 true；空格/Enter 都能切换。
- 大厅方案页折叠展开 964.5px；游戏 Picker 标题「游戏」、选项可见；按键 Picker 标题「按名称选一个键」、选项可见。
- 游戏内容屏内的按键 Picker 渲染在设置面板之上。
- `pnpm test:web` 361 项通过；`pnpm --filter @xiaochao/web build` 通过。
- 这些仍发生在 R3 之后，没有冷启动复审。

## 残余风险

- 没有 Android APK / WebView / 真机验证；真实旋转、原生返回键、刘海和手势导航栏仍需设备确认。
- 只实测了大宋2 一个 J2ME 游戏；其它 J2ME / 冒泡 / Flash 游戏的游戏内设置面板、真实实体手柄和震动没有逐个回归。
- 大厅顶部页签切换仍保留各页签的滚动位置（现有设计）；如果希望切页签也回顶，需要单独决定。
- 居中弹窗、确认框等 antd 弹层的 footer 样式与本任务无关，未改动。
- R3 后的 4 条 P3 修复没有冷启动复审；它们不改变数据流，但如需继续收紧，应在下一任务中按新的 review 轮次覆盖。

## Decision

- `pass`

R1、R2 的 P0/P1/P2 均已关闭；R3 没有 P0/P1/P2；4 条 P3 已处理并在浏览器核对。R3 是最后一轮，不启动 R4。
