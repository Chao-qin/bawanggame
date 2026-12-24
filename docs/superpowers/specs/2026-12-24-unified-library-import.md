# 游戏库统一导入与内置资源

## 目标行为

- 游戏库每个平台页签都提供同一个「添加」入口，选择任意支持的本机文件即可导入，不要求先切到对应平台。
- 统一识别：`.jar` → Java 本机库（`LocalJars`），`.swf` → Flash 本机库，`.nes` / `.gb` / `.gbc` / `.gba` → 经典主机本机库；`.json` 按备份内的 `kind` 恢复到 Java、Flash 或经典主机本机库。
- 一次选择可以混合多个类型与备份文件；逐个文件校验，重复和失败不阻断其它文件，结果按类型汇总。部分失败使用内联错误条，全部成功或仅重复使用 Toast。
- 经典主机本机 ROM 支持「备份」导出与统一导入恢复（此前仅 Java、Flash 支持备份）。
- 内部记录/名称保持不变：`data-library` 仍标明当前页签，文件校验、大小上限、重复规则、存档隔离与卸载逻辑复用现有本机存储。
- 内置 Flash 游戏继续来自 `FLASH_GAMES` 与 `games/flash/`，开发与构建都会把资源和 Ruffle 字体放入 `public/flash/` 与 `public/ruffle/`。

## 内置资源说明

- `games/jar/*.jar` 被 Git 忽略，属于本地/部署资源。新建 worktree 只有 `.keep`，因此服务端 `/__jars` 为空、Java 页签显示 0 款；把 JAR 复制到该 worktree 或通过 `JARS_DIR=/path/to/games/jar` 启动服务端即可恢复，主工作树原有 JAR 不会丢失。
- `apps/web` 的 `dev` 脚本补上 `stage-flash-assets.mjs`，避免开发环境缺少 `/flash/*.swf`。

## 验收

- 单测覆盖文件类型识别、混合导入、重复/非法文件隔离、跨类型备份恢复、经典主机备份导出/恢复、汇总文案。
- 浏览器验证覆盖 Flash 内置 3 款、恢复 JAR 后服务端 Java 目录、所有页签统一 `accept`、混合导入写入三套本机库、重复导入、跨页签恢复 Flash 备份、经典主机页签展示本机 ROM 与备份入口、无浏览器错误。
