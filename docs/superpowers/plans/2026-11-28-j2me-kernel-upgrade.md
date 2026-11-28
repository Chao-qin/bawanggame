# J2ME 内核升级实施计划

Spec：`docs/superpowers/specs/2026-11-28-j2me-kernel-upgrade-design.md`。任务分支 `feat/j2me-kernel-upgrade`。

## 1. 已完成

| 步骤 | 结果 |
|---|---|
| 基线 | 52emu 与本项目 A/B（《凡人修仙传2》，4 倍降速，各 3 轮）和 30 款游戏兼容矩阵，数据与截图留在本地，结论写入 review 记录 |
| S0 | `runtime/j2me/kernel/` 源码化，`pnpm j2me:build` + `verify-lossless.mjs` 通过 |
| 冻结入口 | `kernel/build.mjs` 汇编 `kernel/wasm/*.wat` 到 `bld/*.wasm` |

## 2. 并行分组

每组在自己的临时 worktree（`/home/project/wt-j2me-<组>`，分支 `agent/j2me-<组>-2611281800`）中实现，只提交源码和测试。可写范围互不重叠；下表之外的文件需要改动时，报告给集成方，不自行修改。

| 组 | 内容 | 独占可写范围（相对 `runtime/j2me/`） |
|---|---|---|
| vm | F1 JIT 结果持久化、F2 long 运算走 wasm | `kernel/vm/**`、`kernel/jit/**`、`kernel/*.ts`、`kernel/main.js`、`kernel/libs/compiled-method-cache.js`（新增）、`kernel/wasm/long.wat`、`vm-*.test.mjs` |
| gfx | F3 像素转换走 wasm、C8 文字缺失 | `kernel/midp/gfx.js`、`kernel/midp/text_editor.js`、`kernel/wasm/pixels.wat`、`debug-native.js`、`debug-graphics.js`、`gfx-*.test.mjs` |
| i18n | C1 GBK/GB2312、C5 SAX 解析 | `src/i18n/**`、`src/jaxp/**`（新增）、`compat-i18n.js`（新增 natives）、`i18n-*.test.mjs` |
| vendor | C2 Nokia Sound / OTT、C3 MultipointTouch、C4 Siemens lcdui | `src/nokia/**`、`src/siemens/**`（新增）、`compat-vendor.js`（新增 natives）、`screen.js`、`kernel/midp/midp.js`、`vendor-*.test.mjs` |
| m3d | C6 micro3d 更新、C7 KEmulator M3G 评估 | `src/micro3d/**`、`bld/micro3d.js`、`src/m3g-kemulator/**`（仅在条件满足时新增）、`m3d-*.test.mjs` |
| ux | E1 存档槽、E2 变速、E3 MIDI 播放器选择 | `kernel/native.js`、`kernel/timer.js`、`kernel/project/vm-timer.js`、`kernel/midp/media.js`、`panel.js`、`files.js`、`config/settings.js`、`config/i18n.js`、`saves.js`（新增）、`libs/` 下新增的播放器库、`ux-*.test.mjs` |

只由集成方修改：`kernel/build.mjs`（拼接顺序）、`apps/web/src/runtime/J2MEPlayer.jsx`（脚本列表）、`apps/web/src/runtime/loadScript.js`（`RUNTIME_VERSION`）、`java/classes.jar`、`bld/` 下除 `micro3d.js` 外的产物、`package.json` 与锁文件、`pack-site.sh`、文档。

Java 兼容类沿用 `src/bt/build.sh` 的模式：`javac -source 8 -target 8 -bootclasspath java/classes.jar` 编译后写入 `classes.jar`，natives 放在独立脚本中按 `"类名.方法.描述符"` 注册。各组在本地运行自己的 `build.sh` 做验证，但不提交 `classes.jar`。

## 3. 每组的完成标准

1. 只改动了可写范围内的文件，`git diff --check` 干净。
2. 新增单测覆盖本组逻辑（`node --test`），已有 `runtime/j2me/*.test.mjs` 仍通过。
3. 本地 `pnpm j2me:build`（以及本组的 `build.sh`）后，在浏览器里用本组相关的游戏或最小 MIDlet 验证，记录命令、结果和截图路径。
4. 提交前丢弃本地构建产物（`git checkout -- runtime/j2me/bld runtime/j2me/java/classes.jar`；m3d 组保留 `bld/micro3d.js`）。
5. 报告中列出需要集成方处理的事项（新脚本的加载位置、拼接顺序、`build.sh` 的执行顺序）。

## 4. 集成与验收

1. 按依赖顺序合并：vm → gfx → i18n → vendor → m3d → ux；每合一组运行 `pnpm j2me:build` 和 `runtime/j2me` 单测。
2. 依次执行各 `src/*/build.sh` 重打 `classes.jar`（`src/m3g/build.sh` 需要 emcc，本次不重跑），加载新增脚本，升级 `RUNTIME_VERSION`。
3. F4：评估压缩产物，按实测结果决定是否在部署中启用。
4. `pnpm test`、`pnpm build`、Android 资源检查（`pnpm mobile:verify-web`）。
5. 复测 A/B 和兼容矩阵，与基线对比。
6. 按 `docs/review-matrix.md` 执行 R1–R3 review，记录到 `docs/reviews/2026-11-28-j2me-kernel-upgrade.md`。
