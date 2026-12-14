# 小潮霸王 V2 · 现有功能兼容性总表

> 配套：[V2 升级蓝图](2026-12-14-v2-upgrade-blueprint.md) · [运行时系统升级](2026-12-14-v2-runtime-systems.md) · [联机系统设计](2026-12-14-v2-netplay-design.md) · [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)
> 状态：R1 新增，未实施
> 目标：V2 的每一次改动都必须回答“现有功能是否仍然可用”。**默认原则：新增可以，破坏不行；不能为了新壳/新平台牺牲旧入口、旧链接、旧数据和旧宿主。**

---

## 0. 总规则

1. **加法优先**：V2 先加新层，不原地重写旧路径；旧壳、旧路由、旧数据保留到新路径验证通过。
2. **旧链接永久可用**：分享链接、二维码、桌面快捷方式、Android App Links、旧房间链接、旧 `?src=`/`?local=` 参数不得失效。
3. **旧数据只读兼容**：三套存档 DB、旧备份 JSON、旧输入方案、旧设置键、旧主题值必须能读；需要迁移时先备份、可回滚。
4. **Feature flag 关闭 = V1 行为**：`?shell=v1`/无启动时，页面、键盘、播放器、返回键、存档、下载、通知的行为与 V1 对齐。
5. **默认毛玻璃不覆盖老用户**：新用户默认 Glass；已有 `xiaochao.theme.v1` 的选择保持原样。
6. **宿主不假设**：浏览器/PWA、Android GeckoView APK、iOS WKWebView 分别验证；桌面通过不能代替 APK。
7. **没有证据不算兼容**：每行必须有测试、脚本或真机记录；不能只写“看起来没变”。
8. **新功能先登记**：新增页面/浮层/路由/参数/存储键，先更新本表与 [UI 覆盖清单](2026-12-14-v2-ui-coverage.md)，否则 CI 失败。

---

## 1. 兼容级别

| 级别 | 含义 | 处理 |
|---|---|---|
| C0 | 完全保留：入口、路由、数据、行为不变 | 必须自动化回归 |
| C1 | 视觉/组件重做，行为与数据不变 | 截图 + 行为回归 |
| C2 | 入口位置变化，旧入口/链接仍可用 | 别名/重定向 + 回归 |
| C3 | 需要数据迁移，旧格式必须可读 | 预备份 + 迁移测试 + 回滚 |
| C4 | 明确延后/替代，登记负责人和日期 | 风险接受，不得静默删除 |

---

## 2. 功能兼容矩阵

### 2.1 大厅、导航与入口

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-01 | 5 个大厅页签（Java/冒泡/Flash/两个商城） | 可能重绘/加横向胶囊 | C1 | 5 个入口仍可达；页签 ID/路由不变 | `verify.mjs` 8 视口 |
| CMP-02 | 页签保活、滚动位置记忆、点当前页回顶 | 新壳可能改导航 | C0 | 切页/返回/刷新位置与 V1 一致 | `app-contract.test.js` + 浏览器 |
| CMP-03 | 游戏直链 `/play/:kind/*` + `?src/id/url/code/local` | 新详情/播放路由 | C2 | 旧链接仍能播放/安装；新路由重定向 | `verify:direct-links` |
| CMP-04 | 桌面快捷方式、App Links、`xiaochao://` | B+ 新路由 | C2 | 旧 Intent/短链仍进入正确游戏 | 真机 + `verify:direct-links` |
| CMP-05 | `/admin` 公告管理 | 可能换 UI | C0 | 登录、列表、发布、删除不变 | 服务端测试 + 手工 |
| CMP-06 | `?host=rn` 打包宿主隐藏浏览器入口 | 新壳 | C0 | 不显示安装/桌面站提示 | `verify-app-contract` |
| CMP-07 | 未知路由回退/路由失败页 | 新路由 | C0 | 失败可重试/返回，不白屏 | `verify.mjs` |
| CMP-08 | 深层页面/返回栈（方案详情、设置、存档、后台等） | L1–L3 统一导航 | C0 | 旧深层入口/返回/刷新仍可用；深链不落空白 | 深层页面矩阵 |

### 2.2 J2ME 运行时

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-10 | J2ME 启动、分辨率检测、手机皮肤 | DisplayHost 迁移 | C0 | 启动/画面/皮肤不回归 | `verify.mjs` + fixture |
| CMP-11 | 屏幕键盘、实体键映射、每游戏方案 | InputHost 迁移 | C0 | 按键、长按、组合键、旋转坐标 | `verify-keypad-passthrough` + 真机 |
| CMP-12 | JSR-82 蓝牙联机 `/__bt` | 新大厅包装 | C0 | 发现/连接/收发/退出不变 | 两窗口 + 真机 |
| CMP-13 | J2ME 存档槽、自动备份、存储卡文件 | 存档中心接入 | C3 | 旧槽可读/可读档；自动备份仍生效 | `verify:runtime-saves` |
| CMP-14 | 本机 JAR 安装、去重、卸载、备份 | 新平台目录 | C0 | 本机游戏仍可安装/启动/备份 | `verify:local-flash`/`test:web` |
| CMP-15 | 输入方案 v1/v2 迁移 | 方案市场 | C3 | 旧方案不重置、不丢自定义 | `schemes.test.js` |

### 2.3 Flash 运行时

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-20 | 内置/商城/本机 SWF、Ruffle 0.8 | 新播放器壳 | C0 | 启动、画面、音频、退出不变 | `verify.mjs` + Flash fixture |
| CMP-21 | Flash 存档 SharedObject + 槽位 | 存档中心 | C3 | 目录游戏槽位可读；本机 SWF 限制说明不清空 | `verify-flash-local-save` |
| CMP-22 | Flash 键盘/鼠标、全屏、横屏 | InputHost/DisplayHost | C0 | 输入、缩放、旋转不回归 | `verify-gamepad`/真机 |
| CMP-23 | Flash 商城直链/直链 SWF 安装 | 直链来源扩展 | C2 | `src=flash/swf` 仍可下载/播放 | `verify:direct-links` |
| CMP-24 | Flash 共享控制（规划中的 `/__play`） | 新增联机 | C4 | V2.1 前不改变单机；不假装已实现 | 联机 spec 验收 |

### 2.4 MRP / 冒泡运行时

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-30 | MRP 目录、658 封面、bundled 标识 | 列表重绘 | C1 | 目录加载、封面回退、搜索 | `verify.mjs` + 目录 |
| CMP-31 | vmrp 运行、虚拟 FS、分辨率 | 新播放器壳 | C0 | 启动/画面/音频/退出 | fixture + 真机 |
| CMP-32 | MRP 存档/自动备份/32 MiB 上限 | 存档中心 | C3 | 旧槽可读；自动槽 1→3 后旧槽不丢 | `verify:runtime-saves` |
| CMP-33 | MRP 键盘/触控/横屏 | InputHost/DisplayHost | C0 | 输入与旋转不回归 | `verify-keypad-passthrough` |
| CMP-34 | MRP 直链 `src=mrp` | 新路由 | C2 | 旧链接仍可进入 | `verify:direct-links` |

### 2.5 local-revival 与其他 kind

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-40 | `local-revival` 服务端 HTML 游戏 | 只套壳 | C1 | 入口/画面/退出不变 | 回归清单 |
| CMP-41 | `kind` 白名单/路由分发 | Registry 迁移 | C0 | 4 个旧 kind 全部可用 | `report-record` + 路由测试 |

### 2.6 键盘、输入与手柄

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-50 | 屏幕键盘停靠/浮动/拖拽/缩放/透明度 | InputHost | C1 | 两布局、拖拽、缩放、穿透 | 浏览器 + 真机 |
| CMP-51 | 键盘系统主页/方案列表/详情/新建/编辑 | 重绘 | C1 | 入口、编辑、保存、删除不变 | `verify.mjs` |
| CMP-52 | 按键捕获、冲突提示、测试页 | 重绘 | C0 | 捕获/冲突/测试仍可用 | 手工 + `verify` |
| CMP-53 | 实体键盘、Gamepad、震动 | InputHost | C0 | 连接/断连/死区/震动 | `verify-gamepad` + 真机 |
| CMP-54 | 每游戏方案、全局方案、v2 格式 | 方案市场 | C3 | 旧方案自动升级、不覆盖 | `schemes.test.js` |
| CMP-55 | 键盘帮助、Hint、横屏键盘 | 新设计系统 | C1 | 可读、可点、44px | 8 视口 |

### 2.7 画面、旋转、全屏

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-60 | 90° 旋转、横屏舞台、安全区 | DisplayHost | C0 | 旋转/全屏/安全区/返回 | `verify.mjs` + 真机 |
| CMP-61 | 屏幕调整器/缩放/触摸坐标 | DisplayHost | C0 | 缩放、拖拽、命中不偏移 | 触摸/真机 |
| CMP-62 | 全屏、退出全屏、滚动位置 | 新壳 | C0 | 退出恢复、返回层正确 | 浏览器/真机 |
| CMP-63 | 8 视口无横向溢出 | UI 改版 | C0 | 320/365/390/430/844×390/667×375/1024/1365 | `verify.mjs` |
| CMP-64 | 折叠/分屏/多窗口 | 新壳 | C2 | resize 不重建运行时 | 手工 |

### 2.8 存档与数据

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-70 | 三套存档 DB（`xiaochao.saves/flash-saves/mrp-saves`） | 聚合层 | C3 | 旧 DB 名/版本/记录可读；不双写 | `verify:runtime-saves` |
| CMP-71 | J2ME 自动备份 3 份、MRP 1 份→3 份 | 存档中心 | C3 | 旧槽保留；新策略不删旧槽 | 存档矩阵 |
| CMP-72 | J2ME 存档导出/导入格式 | 包 v2 | C3 | 旧 `xiaochao-j2me-saves` 可导入 | 单元 + 手工 |
| CMP-73 | 本机游戏备份 `xiaochao.local-games` v1 | ZIP 包 | C3 | 旧 JSON 仍可导入 | `local-backup.test.js` |
| CMP-74 | 主题/输入/画面/键位/标签页/通知等 localStorage | 统一 profile | C3 | 旧键可读；迁移前备份；不重置 | 迁移测试 |
| CMP-75 | 游玩历史 `xiaochao-play-history` | 本地账本 | C3 | 旧次数可迁移，不伪造时长 | 单元 |
| CMP-76 | 分析队列/device id | 新事件 | C0 | 旧队列可发送；不重复计 | `analytics.test.js` |
| CMP-77 | 新 `xiaochao.profile` v1 | 新增 | C4 | 与旧 localStorage 并存；导出包含 | profile 测试 |

### 2.9 下载、更新与公告

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-80 | 下载中心、暂停/续传、并发队列 | 新 UI | C0 | 任务/续传/失败/配额 | `verify:downloads` |
| CMP-81 | 下载悬浮球、拖拽吸附、状态图标 | 毛玻璃 HUD | C1 | 位置/吸附/暂停/不遮操作 | 浏览器/真机 |
| CMP-82 | 公告 feed/更新提示/已读 | 通知中心 | C0 | 已读、弹窗/横幅、版本检查 | `verify.mjs` |
| CMP-83 | App 下载引导/桌面站提示 | 新设计系统 | C1 | 浏览器显示、App 隐藏、12s 收起 | `verify-app-contract` |
| CMP-84 | 安装到桌面/快捷方式 | 新壳 | C0 | 入口/图标/Intent 不变 | 真机 |

### 2.10 主题、动效、无障碍

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-90 | 夜潮/晴滩/复古/跟随系统；V2 默认毛玻璃材质 | 默认材质 + 6 主题 | C1 | 老用户保存值不覆盖；玻璃可关闭；主题可切 | `theme.test.js` + 截图 |
| CMP-91 | 颜色对比度自动测试 | 新 token | C0 | 每种主题 AA | `theme.test.js` |
| CMP-92 | reduced motion 单一开关 | 新动画 | C0 | 全部动画即时/循环停止 | `motion.test.js` |
| CMP-93 | 44px 触控、hover/press 分离、无选字/缩放 | 新组件 | C0 | 触控/焦点/无障碍 | `app-contract.test.js` |
| CMP-94 | 文档不滚动、页面自滚动、横屏滚动 | 新壳 | C0 | 滚动边界/返回层不变 | 8 视口 + 真机 |
| CMP-95 | 毛玻璃能力回退 | 新增 | C4 | 不支持/低端机布局零差异 | 能力探测 + 截图 |
| CMP-96 | 文字排版散落在页面 | Text 基类全量迁移 | C0 | 字号/字重/行高/颜色/截断统一；不改变现有文案与语义 | `verify:text` + 截图 |

### 2.11 PWA / APK / 宿主

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-100 | PWA manifest/SW 缓存/离线 | 新资源 | C0 | 安装、离线、更新不白屏 | `sw.test.js` + 浏览器 |
| CMP-101 | APK 固定回环端口、GeckoView 桥 | 新路由/资源 | C0 | origin 不变、桥能力可用 | APK 真机 |
| CMP-102 | 原生返回键/横竖屏/文件分享/快捷方式 | 新壳 | C0 | 返回层、方向、SAF/分享 | 真机 |
| CMP-103 | iOS WKWebView 宿主 | 新壳 | C0 | 启动/返回/安全区/限制提示 | iOS 真机（未验证则标注） |
| CMP-104 | 旧 APK 访问新服务端 | API/路由变更 | C0 | 旧版本至少只读可用，不白屏 | 兼容测试 |

### 2.12 服务端、构建与内容

| ID | 现有功能 | V2 变化 | 级别 | 必须保持 | 验证 |
|---|---|---|---|---|---|
| CMP-110 | 静态资源、JAR/52java/Flash/冒泡代理 | 平台目录 | C0 | 路径/缓存/下载不变 | 服务端测试 |
| CMP-111 | `/__bt`、`/__proxy`、TURN | 联机房间服务 | C0 | 旧协议/端口/中继不变 | 联机回归 |
| CMP-112 | 公告/后台/SEO/sitemap/robots | 新页面 | C0 | 路由/权限/收录不变 | 服务端测试 |
| CMP-113 | `/collect` 遥测/错误上报 | 新事件 | C0 | 旧事件可解析；不丢队列 | 服务端 + 客户端测试 |
| CMP-114 | 旧域名迁移提示 | 新域名/API | C0 | 提示/倒计时/query/hash 保留 | `verify` + 手工 |
| CMP-115 | Vite/legacy/pack-site/Docker/nginx | 平台清单 | C0 | 构建产物/路径/缓存不变 | `pnpm build` + Docker |
| CMP-116 | mobile prepare-web/verify assets | 新平台资源 | C0 | 只复制声明资源；APK 可启动 | `mobile:verify-web` + APK |
| CMP-117 | 目录 schema/封面/商城 code/bundled 游戏 | 新字段 | C0 | 旧目录可解析；缺字段回退 | 目录测试 |
| CMP-118 | 本机游戏身份/去重/hash | 新平台 | C0 | 旧记录仍识别，不重复安装 | `test:web` |

---

## 3. 路由、参数与深链兼容

### 3.1 旧路由必须永久可用

| 旧路由 | V2 处理 |
|---|---|
| `#/library/:tab?` | 可重定向到新 IA，但旧地址仍进入对应游戏库 |
| `#/play/:kind/:file?...` | 保留；新 `/play/:id` 只做别名 |
| `#/keyboard`、`#/keyboard/scheme/:scheme` | 保留 |
| `#/test/keyboard` | 保留（开发者工具） |
| `#/admin` | 保留 |
| 未知路由 | 仍回退到游戏库，不白屏 |

### 3.2 旧 query 参数不得丢

`tab`、`name`、`local`、`src`、`id`、`url`、`code`、`room`、`pass`、`btname`、`mode`、`net`、`host=rn`、`shell`、`features`、`play`、`netplay`。

- `src=jar/store/flash/swf/bundled/mrp` 继续可用；新平台加 `src=rom/html5/catalog`，不替换旧值。
- `?room=&pass=&btname=&mode=&net=` 旧联机链接继续可用；新大厅只加 `netplay` 标记，不改旧参数。
- `?host=rn` 仍隐藏浏览器入口；`?shell=v2` 只控制新壳，不改变数据。

### 3.3 App Links / 快捷方式

- `https://bawanggame.asia/...`、`xiaochao://open?route=...`、桌面快捷方式 Intent 必须继续解析。
- 新 `/game/:id` 上线前先支持旧 `/play/:kind/*` 的入口映射。
- 旧分享链接/二维码不因新 ID 体系失效；需要 ID 别名表。

---

## 4. 数据兼容

### 4.1 存储键清单（不得静默改名）

必须保留可读/可迁移的键组：

```text
xiaochao-tab
xiaochao.theme.v1
xiaochao.glass.v1
xiaochao.input.v1.* / xiaochao.input.schemes.v1 / xiaochao.input.schemes.v2
xiaochao.saves / xiaochao.flash-saves / xiaochao.mrp-saves
xiaochao-play-history
xiaochao-device-id
xiaochao-analytics-queue
xiaochao.local-games
xiaochao.downloads / xiaochao-download-client / xiaochao-download-ball
xiaochao-notices-feed / xiaochao-dismissed-notices / xiaochao-read-notices
xiaochao-desktop-site-notice
xiaochao.runtimeKeypad.v1 / xiaochao.screenPlace.v1
xiaochao.flashKeypad.v1 / xiaochao.flashKeys.v1 / xiaochao.rumble.v1
xiaochao.list.* / xiaochao.bawang
btname
```

- 新 `xiaochao.profile` v1 与旧键并存；读取时先 profile，再旧键，再默认。
- 改名必须提供双向迁移 + 备份 + 回滚；不能直接 `removeItem`。
- IndexedDB 名称/版本：`asyncStorage` v4、`xiaochao.saves` v1、`xiaochao.flash-saves` v1、`xiaochao.mrp-saves` v1、`flash-local` v1；升级必须先写 `onupgradeneeded` 且保留旧 store。
- 旧格式：`xiaochao-j2me-saves`、Flash host 前缀键、MRP files 快照、`xiaochao.local-games` JSON 都必须能导入。

### 4.2 迁移规则

1. 读取旧数据前先做一次内存备份；迁移失败回退旧值。
2. 不删除旧键，直到新路径连续两个版本验证通过。
3. 迁移日志只记计数/版本，不记密码/存档内容。
4. 导入旧包不覆盖新槽；导入失败回滚。
5. 卸载/清站点数据仍会清空本机数据；V2 不假装能阻止，继续提供导出/云备份。

---

## 5. 宿主兼容

| 宿主 | 必须保持 | V2 验证 |
|---|---|---|
| 桌面 Chrome | 5 页签、直链、键盘、8 视口、下载 | 浏览器冒烟 + `verify.mjs` |
| Android PWA | PWA 安装、离线、下载 | 浏览器/PWA |
| Android APK (GeckoView) | 固定 origin、桥、返回键、横竖屏、SAF/分享、快捷方式 | APK 真机 |
| iOS WKWebView | 启动、返回、安全区、键盘 | 真机；未验证标注 |
| 旧 APK | 旧路由/API 至少只读 | 兼容测试 |

**规则**：桌面通过不等于 APK 通过；模拟器不等于真机；没有真机就写“未完成真机验证”。

---

## 6. 兼容性闸门

| 闸门 | 条件 | 不通过 |
|---|---|---|
| G-COMP-0 | 本表覆盖所有现有路由/页面/组件/存储键/宿主 | 不得进 P1 |
| G-COMP-1 | 旧路由/参数/深链/快捷方式别名测试全绿 | 不得发 V2.0 |
| G-COMP-2 | 旧存档/旧备份/旧方案/旧设置可读；迁移可回滚 | 不得发 V2.0 |
| G-COMP-3 | `?shell` 关闭时行为与 V1 对齐 | 不得默认新壳 |
| G-COMP-4 | 现有 `verify:*`/`test:web`/server tests 全绿 | 不得合并 |
| G-COMP-5 | APK/GeckoView 真机通过（或明确标注未验证） | 不得宣称 APK 兼容 |
| G-COMP-6 | 新用户默认毛玻璃、老用户主题不覆盖 | 不得发默认皮肤 |
| G-COMP-7 | 代码评审按 `AGENTS.md` 完成，兼容矩阵有证据 | 不得交付 |

---

## 7. 自动化与证据

新增/复用脚本：

```bash
pnpm test:web
pnpm --filter @xiaochao/server test
pnpm --filter @xiaochao/server typecheck
pnpm build
pnpm verify
pnpm verify:app-contract
pnpm verify:runtime-sheets
pnpm verify:runtime-saves
pnpm verify:flash-local-save
pnpm verify:dropdowns
pnpm verify:gamepad
pnpm verify:keypad-passthrough
pnpm verify:downloads
pnpm verify:direct-links
pnpm mobile:typecheck
pnpm mobile:verify-web
```

新增建议：

- `verify:routes`：旧/新路由别名表，逐条断言目标。
- `verify:storage`：旧存储键/旧 DB fixture 可读、迁移回滚。
- `verify:compat-links`：分享链接/二维码/快捷方式/App Links 参数。
- `verify:compat-ui`：`?shell` 关闭时关键页面截图/行为。
- `verify:compat-host`：APK/GeckoView 启动、返回、键盘、存档、下载。

---

## 8. 新功能接入规则

1. 新页面/浮层/路由/参数/存储键先在本表登记 ID 与级别。
2. 新功能不能删除旧入口；只能加别名/重定向。
3. 新主题/材质不能覆盖老用户保存值；默认只对无保存值生效。
4. 新存档格式必须能导入旧格式；旧版本至少能读新包中的兼容槽（或明确拒绝并说明）。
5. 新服务端 API 必须带版本前缀/协商；旧 APK 至少保留只读。
6. 新平台接入必须复用现有目录/输入/存档/下载/返回键契约，不能另起一套。
7. 任何“延后/替代”必须写负责人、原因、到期日；不能静默删除。

---

## 9. 已知兼容风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 新壳 `/game/:id` 与旧 `/play/:kind/*` 冲突 | 旧链接/快捷方式失效 | 永久重定向 + ID 别名 + 回归 |
| 默认毛玻璃覆盖老主题 | 用户观感突变 | 仅无保存值时默认；保留旧值 |
| 统一 profile DB 迁移旧键 | 设置/收藏丢失 | 双读 + 预备份 + 回滚 |
| 存档包 v2 与旧 JSON 不兼容 | 旧备份导不进来 | 保留旧导入器 + 测试 |
| 键盘/画面 Host 迁移改变触摸坐标 | 游戏操作错位 | DisplayHost/InputHost 坐标契约测试 |
| 联机房间服务重构 `/__bt` | 旧房间链接失效 | legacy adapter + 保留 query |
| GeckoView 与 Chrome 差异 | APK 回归 | 双宿主矩阵 + 真机 |
| 主题/z-index/token 迁移 | 浮层被压/白底白字 | 桥接表 + 截图 + 对比度测试 |

---

## 10. 验收

- 本表所有 C0/C1 行有自动化或手工证据；C2 有旧/新入口回归；C3 有迁移/回滚；C4 有负责人和日期。
- `?shell` 关闭时，V1 主流程（5 页签、启动游戏、键盘、存档、下载、返回、通知）与当前版本一致。
- 旧分享链接、二维码、快捷方式、App Links、联机链接全部可用。
- 旧存档、旧备份、旧输入方案、旧设置可读；迁移失败不丢数据。
- 新用户默认毛玻璃；老用户主题不变。
- APK/GeckoView 真机至少完成一次主流程；没有真机则明确标注。