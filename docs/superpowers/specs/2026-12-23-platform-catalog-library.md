# 多平台目录与游戏库入口

## 目标行为

- 游戏库按 Java、冒泡、Flash、HTML5、NES (FC)、GB、GBC、GBA显示各自当前支持的内容。
- Java 同时显示服务端 JAR 目录与本机安装记录；相同游戏合并为一项，并保留本机卸载、备份能力。
- 冒泡、HTML5、NES (FC)、GB、GBC、GBA读取现有服务端目录；刷新和加载错误沿用目录列表的重试行为。
- 发现页继续提供已有 Java、Flash 下载商城，并为冒泡、HTML5、NES (FC)、GB、GBC、GBA提供可发现的平台目录入口。
- 游戏库与商城平铺 NES (FC)、GB、GBC、GBA。商城按平台展示来源链接。

## 范围与来源

- Java：`/__jars`（嵌入式宿主用 `jar-manifest.json`）及 `LocalJars`。
- 冒泡：当前 `MRP_CATALOG_URL`。
- HTML5：`/__html5`（嵌入式宿主用 `html5-games/manifest.json`）。
- NES (FC)、GB、GBC、GBA：`/__libretro`（嵌入式宿主用 `libretro-games/manifest.json`）。NES 由 FCEUmm 启动；GB、GBC、GBA 由 mGBA 启动。
- Java 与 Flash 是仓库中已有可下载商城。其他平台入口浏览本仓库当前的可玩目录，不声称它们提供购买或新增下载服务。
- NES (FC)、GB、GBC、GBA随包内容仅限仓库 `games/libretro/CREDITS.md` 列出的、许可可查的演示卡带；第三方开放目录按需提供外链与下载入口，不在仓库中预置或镜像其 ROM；下载内容只保存在用户本机。

## 不可破坏的现有行为

- 保留平台导航、Java/Flash 商城下载、游戏启动、存档、列表分页与错误重试。
- 本机 Java/Flash 的添加、卸载和备份仍只作用于本机记录。
- 不增加运行时不支持的平台标签，不推断外部内容的版权许可。

## 验收标准

- 所有有服务端目录的平台都由各自的列表端点读取，成功空目录与请求失败显示不同状态。
- Java 的服务端游戏可启动；同身份的本机/服务端 JAR 在游戏库内合并，已安装状态仍正确。
- 商城内切换一级页签，直接显示对应平台内容，支持滑动和键盘切换。
- 各页签只展示对应系统的游戏和历史，旧 libretro 和 fc 链接进入 NES。
- Web 构建、相关目录契约验证和实际核心覆盖验证均记录结果；无法覆盖的核心或平台明确说明。
