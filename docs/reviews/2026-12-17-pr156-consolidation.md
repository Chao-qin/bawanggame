# PR #156 集中修复审查与验收

## Context

- PR [#156](https://github.com/Chao-qin/bawanggame/pull/156)，基线 `3b00bad`。
- 审查轮次 R1，初始审查代码 `3ff543a`，浏览器最终候选 `64b087b`。
- 审查模型 Codex `gpt-6-luna`，low。审查材料总上限 300k tokens，模型未逐文件覆盖完整 V2 diff。OpenCode `opencode/mimo-v2.6-flash-free` 尝试超时，未将其记为通过。
- 任务范围见 [V2 页面与模拟器交互规范](../superpowers/specs/2026-12-17-v2-interaction-polish.md)。

## Findings

Diff review 和 feature audit 在独立会话中按顺序执行。审阅范围包含账号刷新、纯静态 APK 的服务地址、Java 房间交接、商城分页以及 Flash 房间身份和 WebRTC 协商。已审阅范围没有可证实的 P0–P2。浏览器回归另外发现稀疏库没有可用的测试滚动范围，以及小尺寸封面缺少阴影 token 的回退值。最终候选补齐这两项并重跑应用交互契约。

| GitHub 范围 | 处理 |
| --- | --- |
| #144、#187 | 在同一分支吸收旧域名修复和触底加载。保留短链接发布默认值、HTML5 CSP 以及主分支 #160 的冒泡行为。分页增加可聚焦入口和追加页串行保护。 |
| #186、#188 | 搜索只在原历史位置恢复、未答结果显示未知、修正筛选语义。账号错误关联字段，桌面栏显示会话状态。 |
| #177 | 保留为开放的外部验收项。 |
| 25 个已关闭 Issue、155 个已合并 PR | 查询了历史状态和标题，按主分支或现有 V2 代码处理，重跑交互契约及相关回归。此盘点未逐个复审历史实现。 |
| #155、#77 | 历史上关闭未合并的两个 PR。文字和玻璃材质已进入 V2。开发服务器端口仍由现有 `PORT` 配置，未改变默认端口。 |

## Verification

| 命令或环境 | 实际结果 |
| --- | --- |
| `pnpm test` | 服务端 184 项、Web 686 项通过。 |
| `pnpm typecheck`、`pnpm --filter @xiaochao/mobile typecheck` | 两项通过。 |
| `pnpm build` | 完成。保留 Vite 大 chunk 提示。 |
| `pnpm verify:app-contract`、`pnpm verify:direct-links` | 分别 18/18、9/9 通过。 |
| `pnpm verify:runtime-sheets`，竖屏及软件旋转横屏 | 两种布局全部通过，包括真实 CDP 触摸拖动、重定向触摸与纯指针兜底。 |
| Chromium 与 WebKit | 320、390、900、1440px 拖动轮播时高度稳定。搜索和商城失败重试、注册登录退出及旧账号字段、运行时焦点和取消退出通过。WebKit 25 个入口未发现横向溢出或未捕获异常。 |
| 经典主机 | Chromium 中 NES、GB、GBC、GBA 测试卡带均启动并创建画布。 |
| Java 与 Flash 房间 | 本机 Node 上使用两个独立浏览器会话验证 Java 建房、加入、带房间信息选游戏、离开，以及 Flash 游戏内建房、链接加入、审批和关闭房间。未连接实际 Java 游戏的蓝牙数据通道。 |
| Docker、账号和 ICE HTTP | 构建并运行旧域名迁移镜像。`nginx -t` 通过。旧域名主页和异常端口返回 no-store，公告 API 可读，未知路径 404，现域名应用返回 200。Node 账号预检返回 204，ICE 返回 200 并允许 WebView 跨源请求。 |
| `pnpm verify:turn`，本地 coturn 4.6.2 | 双端 relay，UDP，收到 `relay-ok`。当前公网域名的 `/__ice` 返回 404，公网中继未通过验收。 |
| `pnpm mobile:build-android`、`pnpm mobile:verify-web` | 构建和资源校验通过。API 35 模拟器成功安装 APK 并冷启动，APK 含 mGBA 资源、待验卡带和 Java 核心文件。 |

## Residual Risk

- #177 的 Android 真机、iPhone/iPad Safari 和公网 TURN 依然待验。模拟器、WebKit 和局域网 TURN 仅覆盖各自环境。
- WebView 到生产账号与联机服务的端到端验证依赖目标站点部署该版本。
- 未对已合并的 155 个历史 PR 逐个重新冷启动审查，未通过仓库的所有外部运行时逐游戏验收。
- Node 云部署、弱网下的帧率分布以及 Android 真机长时音频未验证。

## Decision

已审阅的变更和可执行验证通过。正式合并验收仍需独立验证审查和 #177 外部场景的单独结论。
