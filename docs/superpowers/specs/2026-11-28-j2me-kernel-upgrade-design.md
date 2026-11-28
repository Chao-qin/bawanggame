# J2ME 内核升级：源码化、性能与兼容性

## 1. 目标

| 项 | 内容 |
|---|---|
| 目标行为 | J2ME 内核从「直接改构建产物」变为「改源码、脚本构建、带 source map」；启动和运行更快；补齐中文游戏和厂商 API 的常见缺口；增加存档槽、变速和 MIDI 播放器选择 |
| 修改范围 | `runtime/j2me/kernel/`（新增，内核源码与构建脚本）、`runtime/j2me/bld/`（改为构建产物）、`runtime/j2me/src/`（新增 Java 兼容类源码）、`runtime/j2me/java/classes.jar`（由脚本重打）、运行时外壳的设置面板与存档相关脚本、`apps/web/src/runtime/loadScript.js` 的 `RUNTIME_VERSION` |
| 不可破坏 | 现有游戏能启动、画面和按键正常；蓝牙房间、WebSocket 网络代理、M3G、micro3d、文件管理、键位映射、触控布局、循环抢占修复、系统属性、机型键码都照常工作；Android APK 的 WebView 能加载新运行时；`pnpm test` 全部通过 |
| 验收 | 见第 6 节，每一项都有可复跑的命令或测量数据 |

参考对象：java.52emu.cn 的在线模拟器（`/shiwan2/`）。它与本项目同为 pluotsorbet 派生，线上只有压缩产物，没有公开源码和许可声明，因此**只参考它具备哪些能力，不复制它的任何代码**。所有实现来自本项目自写代码或许可兼容的上游：pluotsorbet 的源文件以 Apache-2.0 发布（其仓库顶层 LICENSE 为 GPL-2.0，源于 phoneME 类库，这一点在本次改动前已存在）；J2ME-Loader / JL-Mod 为 Apache-2.0；PicoAudio.js 为 MIT。

## 2. 现状

| 产物 | 来源 | 问题 |
|---|---|---|
| `bld/j2me.js`（13462 行） | pluotsorbet TS（上游 `46ee3e7`，2017-01）用 tsc 编译后再手改 | 无源码、无 source map。与 tsc 1.8.10 编译上游所得结果相比有 186 处差异（删 342 行、增 672 行），即本项目历次补丁 |
| `bld/main-all.js`（14335 行） | 上游 `MAIN_JS_SRCS` 约 46 个 JS 文件拼接后再手改 | 同上 |
| `bld/native.js` | Emscripten 编译的 C++（Boehm GC、relooper、long 运算） | 本机无 emcc，本次不重建，保留为预编译产物 |
| `java/classes.jar` | phoneME 类库加厂商桩，叠加 `src/m3g`、`src/bt` 等脚本写入的类 | 基础部分无源码，新类按现有 `src/*/build.sh` 模式从源码编入 |

## 3. 设计

### 3.1 源码化（S0，其余各项的前提）

- `runtime/j2me/kernel/` 放入上游 `46ee3e7` 的 TS 源码（`vm/`、`jit/`、根目录 `*.ts`、`bindings.ts`、`config.ts`），再把现有 `bld/j2me.js` 相对上游的 145 处差异回迁到 TS 源码。上游 `LICENSE` 一并保留。
- `bld/main-all.js` 的 JS 源码按上游文件切分成段（`kernel/midp/*.js`、`kernel/libs/*.js` 等，另有 `kernel/project/` 下两个本项目独有的段）。上游当年用 Closure Compiler 重排过格式，原始上游文件无法无损还原成现有产物，所以源码以现有产物的分段为准，并补回上游版权头。
- `kernel/build.mjs`：用固定版本 `typescript@1.5.3`（上游 CI 使用的版本，也是现有产物的编译器；1.8 的输出格式不同）编译出 `bld/j2me.js` 和 `bld/j2me.js.map`；按固定顺序拼接 JS 源码，生成 `bld/main-all.js` 和 `bld/main-all.js.map`；把 `kernel/wasm/*.wat` 用 wabt 汇编成 `bld/*.wasm`。source map 不内嵌源码，开发服务按相对路径读取 `kernel/`。
- **无损判据**：在 S0 完成、尚未叠加其他改动时，重建出的 `bld/j2me.js` 和 `bld/main-all.js` 与改造前的文件相比，只允许有空白或注释差异（`kernel/verify-lossless.mjs` 做词法级比较）。仅放行两处已确认等价的差异：`ClassInfo.prototype.buildVTable` 中手写的 `let`/`const`（tsc 以 ES5 输出为 `var`，该函数无闭包、无先读后声明），以及 `Context.prototype.wait` 中依赖自动分号插入的两个语句。只有满足这一条才进入后续各项。
- 以后修 bug 只改 `kernel/` 源码，再运行构建脚本；`bld/` 下的产物与源码一起提交，部署流程（`pack-site.sh`、Vite 的 `/runtime/j2me` 路径、Android 资源打包）保持不变。

### 3.2 性能

| 编号 | 内容 | 设计要点 |
|---|---|---|
| F1 | JIT 结果持久化 | 启用上游自带的 `libs/compiled-method-cache.js`：编译后的方法存进 IndexedDB，键里包含 jar 标识和 `RUNTIME_VERSION`，版本变了整体失效；IndexedDB 不可用时退回现状 |
| F2 | long 运算走 wasm | 手写 WAT 实现 64 位乘、除、取余（以及测量后确认有收益的其他 long 运算），由 `wabt` 汇编出 `bld/long.wasm`，替换 `ASM._lMul/_lDiv/_lRem` 的调用目标；除零仍按 Java 语义抛 `ArithmeticException`；WebAssembly 不可用时退回 asm.js 版本 |
| F3 | 像素转换走 wasm | 先测量 `midp/gfx.js` 中像素格式转换的热点（`getRGB`、`drawRGB`、`createRGBImage`、`ImageData` 转换），把耗时最多的循环改成 wasm（`bld/pixels.wasm`）；结果与 JS 版本逐像素一致；不可用时退回 JS |
| F4 | 产物压缩 | 构建脚本可选输出压缩版（terser，保留 source map）。是否在部署中启用由第 6 节的实测决定：压缩只缩小下载体积，不加快执行 |

### 3.3 兼容性

| 编号 | 内容 | 设计要点 |
|---|---|---|
| C1 | GBK / GB2312 编解码 | 在 `com/sun/cldc/i18n/j2me` 下补 `GBK_Reader/Writer`、`GB2312_Reader/Writer`，供 `new String(bytes, "GBK")`、`getBytes("GB2312")`、`InputStreamReader` 使用；码表复用运行时已有的 `encoding.js`（经 native 桥），不在 Java 里内嵌大码表 |
| C2 | Nokia Sound 与 OTT 铃声 | 实现 `com.nokia.mid.sound.Sound`（`init`、`play`、`stop`、`setGain`、状态监听）和 OTT/智能消息铃声解析，转成 MIDI 后交给现有 MIDI 播放链路 |
| C3 | Nokia MultipointTouch | 实现 `com.nokia.mid.ui.multipointtouch`，把浏览器多点触控事件映射过去；单点行为不变 |
| C4 | Siemens lcdui | 补 `com.siemens.mp.lcdui` 下游戏常用的类（`Image` 扩展等以实测为准），与现有 `com.siemens.mp.game` 一致 |
| C5 | XML 解析（JSR-172） | 补 `javax.xml.parsers` 和 `org.xml.sax` 的 SAX 解析器，实现自写或取许可兼容的来源 |
| C6 | micro3d 更新 | 用 JL-Mod（Apache-2.0）较新的 Mascot Capsule v3 实现更新 `src/micro3d`，沿用现有构建方式 |
| C8 | 文字缺失 | 基线对比发现：《凡人修仙传2》存档界面中「存档 / 空 / 确定 / 返回」等文字在 52emu 正常显示，本项目不显示（`debug-native.js` 注释中的「浅青大面板」场景）。先用 `?nativelog=1` 确认游戏是否发起绘制、坐标和裁剪是否正确，再修复根因 |
| C9 | 整页卡死（《轩辕剑-天之痕》） | `drawString` 按共享的 emoji 正则逐段拆分字符串，循环体里的 `calcStringWidth` 对同一正则调用 `replace`，把 `lastIndex` 重置为 0；居中或右对齐绘制含 `©` 等字符的字符串时，在一次 native 调用里无限循环，Java 抢占无法介入。`drawString` 改用自己的正则副本 |
| C10 | 画面不全（《魔塔》） | 分辨率识别不读 `MIDlet-1` 主类名，且机型正则不接受 `N7610` 这种写法，176×208 的游戏回退到 240×320。识别补上这两点；默认字体在 320px 以下的屏幕按比例缩小（下限 10px），320px 及以上不变 |
| C7 | KEmulator 版 M3G（条件项） | 先核对 KEmulator nnmod 的许可证，再用 3D 游戏对比现有 J2ME-Loader M3G。只有许可兼容且对比显示现有实现有缺陷时才引入，作为可选后端；否则在交付报告里写明结论和数据 |

### 3.4 体验

| 编号 | 内容 | 设计要点 |
|---|---|---|
| E1 | 存档槽 | 按游戏把 RMS（RecordStore）和虚拟存储卡的存档备份成多个命名槽，支持恢复、删除、导出和导入；恢复前先自动备份当前存档 |
| E2 | 变速 | 设置里提供 0.5×、1×、2×、3×、4× 游戏速度，作用于游戏看到的时间（`System.currentTimeMillis`、`Thread.sleep`、`Object.wait`、定时器）；按游戏记忆 |
| E3 | MIDI 播放器选择 | 在现有 webaudio-tinysynth 之外再接一个许可兼容的播放器，设置里按游戏选择；切换后从当前曲目重新播放 |

## 4. 实施顺序

1. **基线**：用改造前的代码测量 52emu 与本项目在同一游戏上的表现，并建兼容矩阵（第 5 节）。
2. **S0 源码化**：串行完成，通过无损判据后提交。
3. **并行实现**：F1–F3、C1–C7、E1–E3 按可写文件互不重叠分组，在各自的临时 worktree 中实现，各组只提交源码和测试，不提交 `bld/` 产物和 `classes.jar`。
4. **集成**：在任务 worktree 中合并各组源码，统一重建 `bld/` 和 `classes.jar`，升级 `RUNTIME_VERSION`，跑全量测试，复测基准和兼容矩阵。
5. **Review**：按 `docs/review-matrix.md` 执行 diff review、feature audit、validation review，最多到 R3。

## 5. 测量方法

- 环境：开发机无头 Chromium，CDP 4 倍 CPU 降速模拟中端手机，393×851 移动视口；非真机。
- 指标：启动到首个非空画面的时间（冷启动、热启动分别测），每轮 15s 内的页面帧间隔均值与 P95、长任务数和总时长、超过 50ms 的帧数。
- 对比：同一 jar（主样本《凡人修仙传2-乱星海》）在 52emu 页面和本项目页面上用同一套脚本采集，每侧 3 轮。
- 兼容矩阵：从 52emu 目录选取常见游戏，逐个记录能否启动、首屏是否正常、20s 内是否卡死、控制台是否有未实现 API 报错。测试 jar 只放在本地，不入库。

## 6. 验收

| 项 | 判据 |
|---|---|
| S0 | `node runtime/j2me/kernel/verify-lossless.mjs` 通过；`pnpm test` 通过；主样本游戏能启动并操作 |
| F1 | 热启动比冷启动快，给出实测数据；修改 `RUNTIME_VERSION` 后缓存失效；IndexedDB 被禁用时仍能启动 |
| F2 / F3 | 单测：wasm 与 JS 版本对随机输入和边界值（`Long.MIN_VALUE / -1`、除零、负数取余）结果一致；基准中对应热点耗时下降 |
| C1–C5 | 每项至少一个最小 MIDlet 或单测验证 API 行为；兼容矩阵中相关游戏结果不变差 |
| C8 | 《凡人修仙传2》存档界面文字与 52emu 一致（截图对比）；兼容矩阵其他游戏截图无新增缺字 |
| C6 / C7 | 3D 游戏对比截图和帧率数据；C7 附许可证核对结论（结论：KEmulator nnmod 无许可证、源自反编译的闭源模拟器，不引入） |
| C9 / C10 | 《轩辕剑-天之痕》不再卡死并进入游戏；《魔塔》按 176×208 铺满画面、文字不截断 |
| E1–E3 | 浏览器中完成「保存 → 修改 → 恢复」「切换速度后计时变化」「切换 MIDI 播放器后音乐继续」三条流程 |
| 整体 | 兼容矩阵通过数不少于基线；主样本各项指标不差于基线；Android APK 资源检查通过 |

## 7. 残余风险

- `bld/native.js` 仍是预编译产物，其中 Boehm GC 和 relooper 的问题本次无法从源码修复。
- `classes.jar` 中 phoneME 基础类仍无源码。
- 所有测量都在开发机无头浏览器上完成，没有真机数据。
