# 通用名称、二级页顶栏、键盘页、页签保活与商城统一 验收

交付分支 `feat/subpage-nav-neutral-names`。设计见 [设计文档](../superpowers/specs/2026-11-29-subpage-nav-neutral-names-design.md)。

## 审查与修复

reviewer 只读、不继承实现上下文，模型 `anthropic/claude-opus-5-5`。每轮 pass 到齐后才修。

| 轮次 | 基线 | 结论 | 处理 |
|---|---|---|---|
| R1 diff、feature audit、validation | `40599ef` | 去重后约 14 个 P2、12 个 P3 | 全部修复 |
| R2 diff、feature audit、validation | `22fa8ed` | 去重后 6 个 P2，其余 P3 | 全部修复，两条 P3 除外（见残余风险） |
| R3 diff | `000b745` | 5 个 P3，`pass` | 全部修复 |
| R3 feature audit、validation | `000b745` | 1 个 P2、5 个 P3，`blocked`（要求修复 P2） | 全部修复 |

三轮都没有 P0/P1。规则不允许第四轮：R3 的修复（含那个 P2）没有再经冷审，由主 Agent 用单测和浏览器逐条验证，放行由合并者决定。

与流程不同的地方：R2 的 feature audit 与 validation、R3 的三个 pass 同时进行，没有先后；R3 的 feature audit 与 validation 由同一个 reviewer 完成。

值得记住的三条：

- **名称不止在界面组件里**。第一版只普查了 `apps/web/src`，R1 在模拟器设置、播放器自带的出错页、加载和下载错误、App 横幅里又找到。`names.test.js` 现在按语法树扫描网页、服务端、宿主、模拟器面板和内核。
- **焦点在隐藏时才丢**。页面被隐藏的那一刻 `document.activeElement` 还是旧按钮，不能用「焦点在 body」判断要不要接管。
- **修复会带出问题**。R3 的 P2（长度头偏大但能玩的 SWF 被拒收）来自 R2 修「坏文件没有提示」；现在只拒收确实截断的文件，有单测。

## 验证

- 构建、服务端与移动端类型检查通过。
- 单测：网页与运行时 323、移动端 63 通过；服务端 73 通过，其中 `report-store.test.ts` 一个用例在机器负载 35 时超过 5 秒超时两次，单独运行两次和 2 个 worker 全量均通过，本分支没有改它和它测的代码。
- 浏览器（无头 Chromium）：193 项，覆盖五项功能、三轮的主要发现、五种视口。
- `verify.mjs`：带手机游戏与社区游戏两个真实文件，通过。`verify-local-flash.mjs` 在 `main` 上已失效，重写后连续 5 次通过。

## 残余风险

- 真机、App WebView 的下拉与回弹、iOS、真实手柄没有测；APK 没有编译。
- 手机游戏自身的类启动失败时，模拟器内核弹英文提示（编在 `classes.jar` 里，不含品牌名）。
- 公告编辑中用浏览器后退不会先询问（`/admin` 只能靠地址进入，路由拦不住），草稿会保留，回到公告页自动恢复；刷新页面则丢失。
- `compat.html`（界面没有入口）仍有少量浏览器能力的技术名。
- 已发布的公告和版本说明里可能有旧名称，需在后台修改。
