# Review Report

## Context

- PR: #135 `feat: download center with resume, and boot overlays on the virtual screen`（branch `feat/download-center`，https://github.com/Chao-qin/bawanggame/pull/135，state `open`，`mergeable_state: clean`，6 commits / 27 files）
- Base SHA: `7f42972`（`origin/main`）
- Head SHA: `1b3267a`（`fix: reject a copied tab while the job lock is held`）
- 上一轮：`docs/reviews/2026-12-13-download-center-r2.md`（R2，`fix_required`）
- 审阅对象：`origin/main...HEAD` 全部 27 个文件；重点为 R3 fixer delta `eddfbd7..1b3267a`（`c158c8c` Web Locks 租约 + `1b3267a` 锁查询守卫），并复核 R2 各 P3 的落地。
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 默认（harness 未暴露该设置）
- Context budget: < 300k tokens
- Review round: `R3`
- Review pass: `diff` + `feature-audit` + `validation`（headless Chrome 对本地 5173 + 8099，含真实 Web Locks 跨标签探针；无真机、无 Android WebView）

## Verification Summary

| 检查 | 结果 |
| --- | --- |
| `git diff --check origin/main...HEAD` | exit 0 |
| `node --test apps/web/src/downloads.test.js` | 15 pass / 0 fail（R2 为 13，新增 2 条锁测试） |
| `pnpm test:web` | 413 pass / 0 fail |
| `(cd apps/server && pnpm vitest run)` | 14 files / 91 tests pass（含 `download-range.test.ts` 强 ETag/206/416） |
| `(cd apps/server && pnpm typecheck)` | exit 0 |
| `npx vite build --outDir /tmp/xcdl-r3-build`（apps/web） | 构建成功 13.56s，仅既有 chunk-size warning；临时产物已删除 |
| `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-downloads.mjs` | 10/10 PASS（DOWN-1/1b/2/3/4/5/6、BOOT-1/2/3；DOWN-3 为下载中真实 reload，`resumedStart === beforeReload`） |
| 真实 Web Locks 探针（临时脚本，Chrome headless，两个真实标签 + 慢速 Range 服务器） | 11/11 PASS：跨标签 `query()` 可见持锁；复制 clientId 的 `restore()` 跳过、`start()` 抛 `busy_elsewhere`；暂停后释放；另一标签从暂停 offset 续传并完成 2MB、分块/任务清零；等待中暂停会 abort；等待中取消不残留 pending；失败/成功后立即重启都不自锁；结束后无残留锁 |
| 分支探针（真实模块 + 内存 store） | 416 `Content-Range: bytes */N` + 完整分块 → 仅 1 次请求（`Range: bytes=12-`）、组装 12 字节后完成；416 无 `Content-Range` → 清空重下并成功；`content-encoding` 200 → 不把编码后 `content-length` 当 total，任务完成 |
| 工作区 | `git status --short` 为空；无 `public/`、APK、临时 profile 等生成物；PR head 经 GitHub MCP 核对为 `1b3267a` |

说明：`verify-downloads` 使用自建 Range 服务器，不覆盖服务端代理；`verify:runtime-sheets` / `verify:runtime-saves` 仍需 Flash/J2ME 样例环境，未运行。

## R2 Findings 复核

| R2 | 状态 | 依据 |
| --- | --- | --- |
| P2-1 复制标签共享 clientId 后 `busy_elsewhere` 失效、双写分块 | **已关闭** | `c158c8c` 用 `navigator.locks.request('xiaochao-download:<id>')` 把每个任务的整个 `run` 串行化；`1b3267a` 再用 `navigator.locks.query()` 判定"谁在写"：`restore()` 对持锁任务直接跳过（不再把另一文档的 live job 改写为 interrupted），`start()` 在内存命中时也检查持锁（`downloads.js:269-298、390-398、574-577`）。真实 Chrome 探针确认复制 clientId 的第二个标签 `restore()` 看不到任务、`start()` 抛 `busy_elsewhere`；不支持 `query` 时 `request` 仍串行（单测 14），两者都无 `request` 时退回心跳/client 规则（注释与残余风险记录）。 |
| P3-1 `not_a_jar (...)` 映射永不命中 | **已修复** | `Stores.jsx:265` 取 `error.upstream` 的首个空白分隔 token 再查 `DOWNLOAD_ERRORS`；服务端串为 `not_a_jar (content-type)`，映射现在生效。无仓库内 415 单测（见 P3-3）。 |
| P3-2 编码响应仍用编码后 `content-length` 设 `job.total` | **已修复（窄残余）** | `downloads.js:462-465` 仅在无 `content-encoding` 时从 `content-length` 推 total；探针确认带 `content-encoding: gzip` 的 200 不再产生 `incomplete`。残余见 P3-5。 |
| P3-3 416 且 total 未知时清空已完成字节 | **已修复（覆盖 R2 描述触发）** | `downloads.js:422-432` 解析 416 的 `Content-Range: bytes */N` 回填 total，先 `storage.size` + `storage.blob` 校验完整后 `finish`，否则才 `discardChunks`；探针与 verify 的 416 文件服务器一致。上游 416 不带 `Content-Range` 时仍重下（RFC 该头为 SHOULD，可接受）。 |
| P3-4 下载中途存储失效不降级 | **未处理（P3 保留）** | `run` 的 `storage.size/append/blob` 仍未包 `degrade`；见本轮 P3-4。 |
| P3-5 测试覆盖与 BOOT-3 | **部分修复** | 补齐 `downloads.test.js` 尾换行，新增"相同 clientId 串行"（测试 14）与"持锁拒绝"（测试 15）；仍无 416 组装、`content-encoding`、等待中 abort 的单测；BOOT-3 仍是手拼 DOM。见 P3-3。 |
| P3-6 spec 的 chunk 键 | **已修复** | spec 改为 `chunks（[jobId, offset]）`；但 spec 仍未描述跨文档锁（见 P3-6）。 |

## Findings

### [P3-1] 持锁文档若被冻结或 fetch 长期无响应，其它页面只会得到 `busy_elsewhere` 或无限等待，没有超时/接管 — apps/web/src/downloads.js:374-386、577

Trigger：持锁的文档处于 Page Lifecycle frozen、渲染进程卡死但文档未销毁，或 fetch 停在 TCP 半开/上游停止发送的状态。Web Locks 只在文档销毁时自动释放，冻结不释放。

Call path/结果：`run` 从获取锁到 `finally` 之间一直持锁 → 另一标签 `start` 命中 `jobLockHeld === true` 立即抛 `该任务正在另一个页面下载`；若另一标签是通过 `resume()` 入队，则 `acquireJobLock` 无超时地等待。关闭/恢复旧页后任务可重试，分块与 job 记录保留，无数据破坏。

Impact：异常浏览器状态下的可恢复性下降（R2 之前 >20s stale 可接管；现在接管已被锁串行化，只能等待）。这是避免双写的正确取舍，但缺少兜底与文案区分。

Fix：给 `fetchImpl` 加 `AbortSignal.timeout`；或在 `query()` 报 held 且 job 的 `updatedAt` 已超过 stale 阈值时，提供需确认的 `steal: true` 接管，并让托盘把"等待另一个页面"与"正在下载"区分开。

### [P3-2] `jobLockHeld` 无法区分本页自己持有的锁，同一微任务链内重启同一任务理论上会自抛 `busy_elsewhere` — apps/web/src/downloads.js:390-398、574-577

Trigger：`finish()` 先 `entry.resolve(...)`（排入调用方续体），`run` 的 `finally`（`downloads.js:553-554`）随后才释放锁；若调用方在续体里立刻再次 `start` 同一 id，`query()` 可能仍报告 held。

Call path/结果：`start` 的 `own?.running` 只在 entry 仍 running 时短路，此时已 false → 查锁 → 自抛 busy。实测 Chrome 的"失败后立即重试"和"成功后立即重试"都未复现（query 的 IPC 往返已晚于释放），且当前调用方没有同 id 即时重启路径（J2ME 复用预取 Promise），属于潜伏竞态。

Fix：维护本 manager 持有的 id 集合（acquire 后加入、`finally` 删除），`jobLockHeld` 对本页持有的 id 不视为"另一个页面"。

### [P3-3] 新增加固分支仍缺仓库内回归测试；两个 fake lock 各只覆盖一半契约 — apps/web/src/downloads.test.js:214-266

Test 14 的 fake 只有 `request`、没有 `query`（覆盖"无 query"的串行兜底），Test 15 的 fake `request` 不排队也不处理 `signal`（不覆盖等待中 abort），二者都不模拟真实 LockManager 的 `request` 返回值语义。仓库内也没有：416 `bytes */N` + 完整分块组装、`content-encoding` 跳过 total、`restore()` 跳过持锁任务、错误/416/取消时释放锁的单测。本轮用临时脚本在真实 Chrome 验证了 11 项，但脚本不入库，后续回归无保护。

Fix：实现一个带 FIFO 队列、`signal`、`query()` 的 fake LockManager；补上述四条单测；条件允许时把跨标签/持锁探测并入 `verify-downloads.mjs`。

### [P3-4] 下载中途存储失效仍不降级，托盘继续声称可续传（R2 P3-4 保留） — apps/web/src/downloads.js:401-405、489

Trigger：`start` 的 `putJob` 已成功后 DB 被关闭/清除/版本变更，`storage.append/size/blob` 抛 `storage_unavailable` 之外的错误。

结果：`size` 的错误被吞掉，`append` 的异常进入 catch 后按原始 message 失败；`storage` 与 `queue.persistent` 仍是持久存储，面板不显示降级提示。重试会从 0 重下，不会拼坏文件。

Fix：用 `degrade()` 包住 append/size/blob（统一 `withStore` helper），降级后由 `run` 开头重新测量 `loaded` 自愈。

### [P3-5] 编码响应不再学习 total，但会保留上一次尝试写入的 `job.total` — apps/web/src/downloads.js:462-465、502-504

Trigger：同一 job 先在未编码响应记录 `total=N`，之后重试时上游改为返回带 `content-encoding` 的 200，且文件长度已变化。

结果：`if (job.total && blob.size !== job.total)` 用旧 total 判 `incomplete`，任务在重建 job 前会持续失败。当前端点不压缩 jar/swf/mrp（`COMPRESSIBLE` 与两个代理都不透传编码头），属未来风险；编码响应本身也不做字节完整性校验。

Fix：检测到 `content-encoding` 时清空 `job.total`（标记未知），并补一条编码响应单测。

### [P3-6] spec 仍未描述跨文档锁与 `busy_elsewhere` — docs/superpowers/specs/2026-12-13-download-center.md:15、27

R2 P3-6 的 chunk 键已改为 `[jobId, offset]`；但"行为"段仍只写"主页面与运行时 iframe 各有自己的队列/同一文档内串行"，没有说明：同一任务跨文档由 `xiaochao-download:<id>` 锁串行、复制标签共享 clientId 时由锁查询拒绝、另一页面持锁时提示"该任务正在另一个页面下载"、以及不支持 Web Locks 时的残余。读者会误以为跨文档没有协调。

Fix：在架构/行为段补一条所有权说明（含 Web Locks 回退）。

## Notes On The Reviewed Behaviour

- **锁在真实 Web Locks 上成立**：`acquireJobLock` 通过第二个 Promise 在回调内 `resolve()`，锁持有到 `finally` 的 `release()`，下载本身不被回调阻塞；实测暂停释放、416/早完成/错误/取消均在 `finally` 释放，等待中 abort 会移除 pending 请求，结束后无残留锁（LOCK-5/7/7b/9）。`locks.request` 的拒绝被 `.catch(reject)` 消费，没有 unhandled rejection。
- **R2 P2-1 的破坏路径已消除**：双写只能发生在两个 writer 同时进入 `run`；现在同一 id 的 writer 先被锁查询拒绝（有 `query`）、再被锁串行（无 `query`）、最后才退回心跳/client 规则（两者都没有），三层都不会出现两个 `append` 同时写同一 `[jobId, offset]`。接手方在 `run` 开头用 `storage.size` 校正 `loaded`；实测从暂停 offset 续传、完成 2MB 且分块清零。
- **暂停/继续/取消无回归**：单测 3/11/13 与浏览器 DOWN-1/1b/3 通过；等待锁期间的 pause 让状态从 `queued` 落到 `paused`，cancel 让任务消失且无 pending 锁；`start` 在 `own.running` 时先返回原 Promise，不会把本页正在跑的任务误判为"另一个页面"。
- **100% 完成与 416**：早完成分支仍不请求服务器；416 现在先尝试"回填 total + 组装完整分块"，实测只发 1 次 `Range` 且 `chunks` 清零；416 无 `Content-Range` 时保持 R2 的可见重下。
- **降级与 UI**：IDB 不可用的内存降级、托盘降级文案、notice 的"详情/收起"、`--viewport-height` 面板上限、DOWN-6 两个中断任务入口均保持；BOOT-3 在 390px 宿主内 dock 250px 不越界。
- **服务端 Range 未回归**：静态强 ETag、`If-Range` 不匹配回 200、suffix/开区间/越界与 416 `bytes */size`；两个代理转发 Range/If-Range、透传 206/416/ETag/Last-Modified，413/404/415 错误码保留；本轮服务端 91 测试通过。
- **改动范围**：`c158c8c` 只改 `downloads.js`/测试/Stores/spec，`1b3267a` 只改 `downloads.js`/测试；`runtime/j2me/bld` 自 `a0fbb28` 后未变，与 kernel 源一致；changeset 覆盖 web/server 两个 minor，无生成物。
- **R2 P3 处置真实性**：P3-1/2/3/6 是行为修复（探针可复现前后差异），P3-4/5 未完成并已在本轮明确保留，P3-5 的尾换行已修、BOOT-3 仍为合成 DOM。

## Residual Risk

- 未验证平台：Android Chrome/WebView、iOS Safari、真实设备的刷新续传、IndexedDB Blob/配额、后台标签冻结/丢弃时 Web Locks 的释放时机（P3-1 的触发条件只按规范推导）。
- Web Locks 基线：Chrome 69+/Firefox 96+/Safari 15.4+；更旧的 WebView 没有锁时仍可能复现 R2 的双写（自愈为"内容不完整"后重下），已由注释记录但无运行时提示。部署切换瞬间仍在跑旧 bundle 的标签也不持锁，属极窄窗口。
- 强制旋转的下载中心仍只在合成 DOM 上量了几何（BOOT-3）；真实 `DownloadTray`（notice + bar + panel）在 `#root` 旋转 + fullscreen 下未端到端验证。
- 52java / Flash 镜像与 MRP 公共镜像的线上 206/416/ETag/压缩行为未端到端验证；镜像忽略 `If-Range` 时仍可能拼出混合字节（既有风险，`blob.size` 校验会拦截大小不符）。
- `host=rn` 与 APK 原生下载仍按设计不接入队列；`verify:runtime-sheets` / `verify:runtime-saves` 未运行；生产 8080 仍运行旧代码是有意为之，新 `RUNTIME_VERSION` 在 Service Worker 下的命中未验证。
- 需人工确认：`busy_elsewhere` 的文案与"等待另一个页面"的产品预期；7 天 TTL 与共享 job 记录的隐私/体积。

### P2 Risk Acceptance (required only when P2 remains after R3)

不适用：本轮无 P0/P1/P2 遗留。

## Decision

- `pass`

R2 的唯一 P2（复制标签共享 clientId 的双写）已由 Web Locks 租约 + `query()` 守卫关闭，并在真实 Chrome 的两个标签上验证了拒绝、跳过、暂停释放、跨标签续传与等待中 abort；无新增 P0/P1/P2。其余为已记录的 P3（锁持有者的异常状态兜底、本页锁识别、分支测试覆盖、中途存储降级、编码 total 残留、spec 说明），不阻塞合并。