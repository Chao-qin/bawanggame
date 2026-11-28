# J2ME 内核升级 Review 记录

- 分支：`feat/j2me-kernel-upgrade`，base `origin/main`（bff97c9）
- Reviewer：`anthropic/claude-opus-5-5`，默认 reasoning，冷启动只读子 agent，上下文不超过 300k tokens（当前会话无 OpenCode 模型可用）
- diff review 按领域拆成 3 个 reviewer 并行：内核与构建（diff-core）、Java 兼容类（diff-java）、存档 / 变速 / MIDI（diff-ux）

| 轮次 | Pass | Head | 结论 | Findings |
|---|---|---|---|---|
| R1 | diff-core | 4a8bd1a | pass | P3：JIT 缓存只按 `RUNTIME_VERSION` 失效 |
| R1 | diff-java | 4a8bd1a | pass | P3：Siemens `mirrorImageHorizontally` 的翻转方向与 JL-Mod 相反 |
| R1 | diff-ux | 4a8bd1a | fix_required | P2：PicoAudio 模式下 MIDIControl 抛 `synth.send is not a function`；P2：恢复存档会删除追踪开始前写下的存储卡存档；P3：同名存档被静默覆盖 |
| R1 | feature audit | 4a8bd1a | fix_required | P2：恢复存档会删除文件管理器上传到存储卡的文件；P3：IndexedDB 不可用时存档页一直显示「读取中…」 |
| R1 | validation | 4a8bd1a | pass | P3：源码化带入的行尾空格使 `git diff --check` 失败；P3：Android 资源检查未要求 PicoAudio 脚本 |
| R2 | diff-core | 42996cc | pass | P3：emoji 死循环缺少回归测试；P3：小屏默认字体过小（128×160 为 10px），横屏 320×240 也被缩小 |
| R2 | diff-java | 42996cc | pass | P3：SAX 解析器丢弃处理指令 |
| R2 | diff-ux | 42996cc | fix_required | P2：恢复存档自身写入的存储卡文件被记为「游戏新建」，之后恢复更早的存档会删除它；P3：游戏以「先删后建」方式改写的存档被记为新建 |
| R2 | feature audit | 42996cc | fix_required | P2：与 diff-ux 的 P2 相同（浏览器复现） |
| R2 | validation | 42996cc | pass | P3：一次 6 轮测量中《凡人修仙传2》冷启动慢 4.5%，其他各轮无差异，未确认 |
| R3 | diff（R2 修复增量） | 3c17317 | pass | P3：导入存档恢复后再用自动备份撤销，导入带来的存储卡文件会残留；P3：小屏 SMALL 字号仍为 9–10px |
| R3 | feature audit | 3c17317 | pass | P3：游戏把已有文件改名后，新名字被记为游戏新建，恢复更早的存档会删除它 |
| R3 | validation | 3c17317 | pass | P3：《星辰变》偶发读取已关闭 MIDI 播放器的进度，抛 JS TypeError（main 上同样的代码） |

## R1 修复

| Finding | 修复 | 提交 |
|---|---|---|
| P2 MIDIControl 在 PicoAudio 模式下抛错 | `PicoSynth.send` 把短消息转给该播放器自己的 TinySynth | ec7041c |
| P2 恢复删除追踪前的存储卡存档 | 游戏打开过的文件也纳入追踪；恢复只删除游戏新建、而存档槽里没有的文件 | 42c6509 |
| P2 恢复删除文件管理器上传的文件 | 文件管理器的操作在 `Saves.untracked` 中执行，不计入游戏的追踪 | 42c6509 |
| P3 同名存档覆盖 | 名称重复时加编号 | 42c6509 |
| P3 存储不可用时卡在「读取中…」 | 显示「浏览器存储不可用，无法使用存档槽」，禁用保存和导入 | 42c6509 |
| P3 JIT 缓存失效条件 | 构建时写入 `J2ME.buildHash`，作为缓存版本的一部分 | 2b5e157 |
| P3 Siemens 镜像方向 | 与 JL-Mod 一致：水平镜像左右翻转 | 2f4b008 |
| P3 行尾空格 | 去除 `kernel/` 中 30 个文件的行尾空格，重建产物与之前词法级一致 | 937125f |
| P3 资源检查遗漏 | `verify-web-assets.mjs` 增加两个 PicoAudio 脚本 | 42996cc |

修复后用 R1 reviewer 的复现脚本回归：MIDIControl 在 PicoAudio 模式下正常；上传文件在恢复存档后仍在；IndexedDB 抛错时存档页显示提示、游戏正常运行。

## R2 修复

| Finding | 修复 | 提交 |
|---|---|---|
| P2 恢复写入的文件被记为游戏新建 | 恢复操作本身不计入追踪，写回的文件只记为「用过」 | 2699d43 |
| P3 先删后建被记为新建 | 只有游戏第一次接触就是新建的文件才算新建；删除已有存储卡文件时先记为「用过」 | 2699d43 |
| P3 SAX 丢弃处理指令 | 除 `<?xml ...?>` 外的处理指令都通过 `processingInstruction` 上报 | dff68ca |
| P3 emoji 死循环无回归测试 | `gfx-natives.test.mjs` 增加用例；换回修复前的 `drawString` 时该用例失败 | 3c17317 |
| P3 小屏字体 | 按屏幕长边缩放，下限 12px；长边 320px 及以上（含横屏 320×240）保持 19px | 3c17317 |
| P3 冷启动 +4.5%（未确认） | 不改代码，记录为残余风险：本人 3 轮、R1 的 3 轮均无差异，测量波动约 ±300ms，R2 中热启动与长任务反而略好 | — |

## R3 修复（R3 之后追加，未再经冷启动复审）

R3 没有 P0/P1/P2。按负责人要求，R3 报出的 P3 直接修复并追加到本 PR；规定不开第四轮，以下修复由单测（修复前失败、修复后通过）、全量测试和浏览器抽测验证，请 PR 审阅人重点查看。

| Finding | 修复 | 提交 |
|---|---|---|
| P3 撤销导入的恢复后文件残留 | 恢复时写出、此前不存在的存储卡文件记为新建（内容在存档槽里） | 17d7dbe |
| P3 改名文件被记为新建 | 只有原文件是游戏新建、且目标位置原本没有文件时，改名后的文件才算新建 | 17d7dbe |
| P3 小屏 SMALL 字号 | SMALL 也套用 12px 下限；320px 屏幕不变（15/19/23） | 94afe55 |
| P3 读取已关闭播放器的进度 | `ndoGetMediaTime` / `ndoGetDuration` / `ndoSetMediaTime` 在播放器已关闭时返回 -1（`TIME_UNKNOWN`） | 93ce64b |

追加修复后：`pnpm test` 服务端 49/49，web 与运行时 212/213（仅原有的「T9 halves」失败）；`git diff --check` 通过；《魔塔》《星辰变》《轩辕剑》《凡人修仙传2》浏览器抽测均正常运行、无卡死、无新的 JS 错误。

## 同步主分支

交付前 rebase 到 `origin/main`（096ef50，含 #84 键盘系统重做和 #85 埋点修复），无冲突。main 已使用 `RUNTIME_VERSION = 20261128-1`，本分支升到 `20261128-2`，否则访问过 main 版本的浏览器不会重新拉取运行时文件。rebase 后：`pnpm test:web` 224/224；服务端 54/54（首次全量运行时 `report-store.test.ts` 一个用例在高负载下超过 5s 超时，本分支未改动服务端，单独重跑两次均通过）；#84 新的设置面板「模拟器」页签中存档槽、游戏速度、MIDI 音源可用；视口 8 种尺寸与桌面版网站提示结果不变；《轩辕剑》《魔塔》正常运行。

## 流程说明

- R1 按 diff review → feature audit → validation 的顺序执行，全部完成并汇总后才开始修复。
- R2 应用户要求加速：feature audit 和 validation 与 diff review 同时进行（偏离 `docs/review-matrix.md` 的固定顺序）；仍在三个 pass 全部完成并汇总后才修复。
- R2 的修复在 feature audit 和 validation 运行期间先在独立 worktree 中准备，三个 pass 全部汇总后才合入任务分支。
- R3 三个 pass 并行执行，diff review 只审 R2 修复的增量。
- 本 PR 后半段并入了手机视口修复（应用户要求在同一个 PR 交付），从 R2 起纳入 review 范围。

## 验证摘要

- 单测：rebase 前 `pnpm test` 服务端 49/49，web 与运行时只有原有的「T9 halves」失败；rebase 后见上节。
- 性能（基线 / 本分支交替，4 倍降速，15s）：R1 3 轮，《凡人修仙传2》冷启动 4444 / 4434ms，热启动 2176 / 2199ms，《仙剑奇侠传》冷启动 4449 / 4417ms，热启动 2248 / 2208ms；R3 6 轮，《凡人修仙传2》冷启动 4807 / 4724ms，热启动 2350 / 2316ms。fps 与帧间隔 P95 两边一致。R2 一次测得的冷启动 +4.5% 在 R3 未复现。
- 兼容矩阵：30 款游戏改动前 29 款出画面，改动后 30 款（R3 复跑），截图对比无退化。

## 残余风险

- 未在 Android 真机或模拟器上验证（APK、WebView 的 WebAssembly SIMD、IndexedDB 配额）。
- 性能数据均来自开发机无头浏览器。
- Nokia Sound / OTT、MultipointTouch、Siemens 图片、GBK / SAX、Mascot Capsule 没有样本游戏覆盖，只有单测和测试 MIDlet。
- 存档槽只复制游戏已经接触过的存储卡文件；游戏在接触前就直接删除的已有文件无法由更早的存档恢复（设计限制）。
- 小屏字号（128×160、320×240）只按公式和单测验证，样本中没有对应游戏。
- 许可证待负责人确认：pluotsorbet 仓库顶层 LICENSE 为 GPL-2.0（phoneME 部分），`classes.jar` 含 FreeJ2ME 的类；均为本 PR 之前已存在。
