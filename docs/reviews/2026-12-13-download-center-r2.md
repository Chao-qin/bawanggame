# Review Report

## Context

- PR: #135 `feat: download center with resume, and boot overlays on the virtual screen`（branch `feat/download-center`，https://github.com/Chao-qin/bawanggame/pull/135，state `open`，`mergeable_state: clean`，4 commits）
- Base SHA: `7f42972`（`origin/main`）
- Head SHA: `eddfbd7`（`fix: do not compare content-length for an encoded download body`）
- 上一轮：`docs/reviews/2026-12-13-download-center-r1.md`（R1，`fix_required`）
- 审阅对象：`origin/main...HEAD` 全部 26 个文件；重点为 fixer delta `e2b18f5..eddfbd7`（`2d5b6f0` 修复提交 + `eddfbd7` 两行加固）。`e2b18f5` 的代理 ETag 透传已由 R1 覆盖，本轮只复核其与强 ETag 的联动。
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 默认（harness 未暴露该设置）
- Context budget: < 300k tokens
- Review round: `R2`
- Review pass: `diff` + `feature-audit` + `validation`（headless Chrome 对本地 5173 + 8099；无真机、无 Android WebView）

## Verification Summary

| 检查 | 结果 |
| --- | --- |
| `git diff --check origin/main...HEAD` | exit 0 |
| `node --test apps/web/src/downloads.test.js` | 13 pass / 0 fail |
| `pnpm test:web` | 411 pass / 0 fail |
| `(cd apps/server && pnpm vitest run)` | 14 files / 91 tests pass（含 `download-range.test.ts` 强 ETag 断言） |
| `(cd apps/server && pnpm typecheck)` | exit 0 |
| `vite build --outDir <tmp>`（apps/web） | 构建成功（14.3s，仅既有 chunk-size warning） |
| `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-downloads.mjs` | 10/10 PASS（新增 DOWN-5 字节一致性、BOOT-3 turned dock 几何、DOWN-6 两个中断任务的详情入口） |
| Node 复现：两个 manager 共享同一 store 且 `clientId` 相同（Chromium「复制标签页」/`window.open` 会复制 sessionStorage） | 仍然双写：B `restore()` 把 A 的 live job 改成 `interrupted`，B `start()` 不报 `busy_elsewhere` 并发起第二个 fetch；最终 A/B 都 `下载内容不完整（20/12）`（见 P2-1） |
| 工作区 | `git status --short` 为空；无 `public/`、APK、临时 profile 等生成物；`runtime/j2me/bld/main-all.js` 及其 sourcemap 自 `a0fbb28` 后未再变动，与 `kernel/libs/load.js` 的 prefetch/bridge 段逐行一致 |

说明：`verify-downloads` 使用自建 Range 文件服务器并发起真实页面队列；不覆盖服务端代理。`verify:runtime-sheets` / `verify:runtime-saves` 仍未运行（需 Flash/J2ME 样例环境），列入残余风险。

## R1 Findings 复核

| R1 | 状态 | 依据 |
| --- | --- | --- |
| P1-1 cleanup 引用已删除的 `prefetch` | **已修复** | `J2MEPlayer.jsx:168-183` 删除 `prefetch.abort()`，保留 flush/runtime stop；`bridge` 为闭包内对象，`window.__XIAOCHAO_DOWNLOADS__ === bridge` 身份判断后删除桥（:173）。`grep prefetch` 仅剩注释与 `window.__XIAOCHAO_PREFETCH__`，无未声明标识符。 |
| P2-1 IDB 打开失败无内存降级 | **已修复** | `downloads.js:230-248` 的 `storageFailure/degrade/putJob` 覆盖 `list/put/get/size` 的 `storage_unavailable|storage_blocked`；`persistent` 改为 getter（:510），托盘面板显示降级提示（`DownloadTray.jsx:170`）。单测 11 覆盖。残余见 P3-4。 |
| P2-2 两个标签页同时 start 破坏分块 | **部分修复（仍为 P2）** | 新增 `store.get` + `busy_elsewhere`（:115-119、:525-538）在 **clientId 不同** 时生效（单测 12 覆盖）。但 Chromium「复制标签页」/`window.open` 会复制 sessionStorage，两个文档 `clientId` 相同，`restore()` 的 `mine` 判定（:291-295）把它当成自己上一文档的任务，守卫被绕过。见 P2-1。 |
| P2-3 100% 续传发 `Range: bytes=<total>-` → 416 丢字节 | **已修复** | `run` 在发请求前 `job.total && job.loaded >= job.total` 时用 `storage.blob` 校验并直接 `finish`（:389-396、:354-366）；单测 10 用「fetch 必须不被调用」证明。残余（total 未知时）见 P3-3。 |
| P2-4 无活动任务时下载中心不可达 | **已修复** | notice 增加 `详情/收起`（`DownloadTray.jsx:142`），面板不再依赖 bar；`others` 显示任务总数（:128）。verify DOWN-6 在真实页面用两个 paused 任务打开面板并断言 2 行。 |
| P2-5 面板用 `vh` 在强制旋转下被裁 | **已修复** | `mobile-ui.css:1421-1424` 改为 `min(420px, max(120px, calc(var(--viewport-height…) - 140px)))`，`--viewport-height` 由 `responsive.js:98` 设到 root。verify BOOT-3 在 `--viewport-height: 390px` 的 390px 宿主内断言 dock/head 不越界（旧 `52vh` 在 390×844 设备度量下为 439→420，会得到负的 dock top，故该检查对旧实现有效）。 |

## Findings

### [P2-1] 「复制标签页」/`window.open` 复制 sessionStorage 后 `clientId` 相同，`busy_elsewhere` 守卫失效：两个文档再次并发写同一 `[jobId, offset]` 分块，先完成者删分块，两边都以「下载内容不完整」失败 — apps/web/src/downloads.js:205-216、288-295、525-538

Trigger：同一浏览器两个文档共享同一个 sessionStorage（Chromium「复制标签页」、`window.open` 打开的同源新标签，或用户从被复制的标签继续操作），两者先后/同时 `start` 同一个游戏、直链或运行时资源。R1 P2-2 已明确列出这个触发条件，修复提交的单测只用了 `'tab-a'`/`'tab-b'` 两个不同 clientId。

Call path：`sessionClient()`（:205-216）把 clientId 存进 `sessionStorage['xiaochao-download-client']`；同源新文档读到同一字符串。B 的 `restore()` 读回 A 正在写的 job，`mine = job.client === clientId` 为 true，`stale` 为 false，但 `if (!mine && !stale) continue`（:293）不成立 → 直接把该 job 改成 `interrupted` 并 `putJob` 持久化（:294-295）。B 的 `start()` 随后在内存 `jobs` 里拿到这条 interrupted job（:520），既不进入 `storage.get` 守卫（:525-538 只在 `!job` 时执行），也不会命中 `saved.client !== clientId`，直接 `enqueue` → 第二个 `run` 与 A 并发 `append` 同一个 `[jobId, offset]` 键；任一方 `finish` 里 `storage.remove(job.id)`（:360）删除双方分块。

错误结果（真实模块 Node 复现，共享 store、相同 clientId、12 字节文件）：A 下到 4 字节时 B `restore()` 返回 `{loaded:4,status:'interrupted'}`；B `start()` 不抛 `busy_elsewhere`，发起第 2 个 fetch；交错放行后 A、B 都 reject `incomplete`，B 的 job 停在 `loaded 12/12 + error 下载内容不完整（20/12）`。内存 store 因重复 offset 求和成 20 字节；真实 IDB 按 `[jobId, offset]` 覆盖则更可能表现为一方 `remove` 后另一方 `blob()` 不足。

Impact：一次下载变成两次带宽、两个页面都报失败（失败文案指向「内容不完整」，与实际原因不符），并短暂污染共享 job 状态（A 的记录被 B 改成 interrupted）。该场景会自愈（重试时 `discardChunks` 从 0 重新下载），不会静默安装混合字节（`blob.size !== total` 会拦截），因此不是 P1；但它是 R1 P2-2 点名触发条件，且修复注释声称「Do not start a second writer against the same chunks」与实际行为不符。另一个同源触发：后台标签的 5s 心跳被 Chromium 节流（隐藏 5 分钟后 1/min），>20s 后记录被视为 stale，前台标签会「接管」并把 `client` 改成自己，同样出现双写——与上例同因。

Fix：把「所有权」从 sessionStorage 身份改为一次性/文档级凭证 + 真实互斥：
- 在 `sessionClient()` 的稳定 tabId 之外增加每文档 nonce（模块级 `Math.random()`，不进 sessionStorage），并用 `[tabId, nonce]` 判断 liveness；`restore()` 只把「同一 tabId 且上一文档已死」视为 mine。
- 或按 R1 建议用 `navigator.locks.request('download:'+id, { ifAvailable: true })` 包住 `run`，拿不到锁时抛 `busy_elsewhere`（不支持 Web Locks 时退回 `storage.get` 守卫）；这样复制标签页、后台节流、并发 start 都被同一把锁串行化。
- 若仍保留守卫，`start()` 在内存命中 `job` 时也要检查 `job.client !== clientId && fresh`（当前只在 `!job` 分支检查）。
- 补一条「两个 manager 使用相同 clientId + 共享 store」的单测（与现有 busy_elsewhere 测试并列）。

### [P3-1] `not_a_jar` 的上游错误串带 Content-Type 后缀，新增的 `DOWNLOAD_ERRORS` 映射对该分支永远不命中 — apps/web/src/components/Stores.jsx:195、apps/server/src/java/java.module.ts:100、104

Trigger：代理判定下载内容不是 ZIP（415），例如镜像返回 HTML 错误页或 `text/html`。

Call path：`java.module.ts` 返回 `{ error: 'not_a_jar (application/zip)' }`；`downloads.js:417-424` 把它放进 `error.upstream`；`JavaStore` 用 `DOWNLOAD_ERRORS[error.upstream]` 精确匹配，键是 `not_a_jar`（无后缀）→ undefined → 落到 `explain(error, ...)`，玩家看到「下载失败（HTTP 415）」。

错误结果：R1 P3-2 想要的「下载内容不是有效的游戏文件」文案不生效；`jar_too_large`/`download_not_found`/`invalid_game_id` 三个键是精确串，工作正常。

Impact：低，仅影响 415 的可诊断性。Fix：`DOWNLOAD_ERRORS` 改为按前缀匹配（`Object.keys(...).find((key) => error.upstream.startsWith(key))`），或服务端把 `error` 与 `contentType` 拆成两个字段；补一条 415 的商店单测。

### [P3-2] `eddfbd7` 只跳过了字节数比较，`job.total` 仍取自带 Content-Encoding 响应的 `content-length`（编码后长度），压缩响应会被判成「下载内容不完整」 — apps/web/src/downloads.js:433-442、468-474

Trigger：队列请求的响应带 `Content-Encoding: gzip|br`（镜像/CDN 对 jar/swf/mrp 做了压缩，或代理转发了编码头而 fetch 解压）。`eddfbd7` 的注释正是为这一场景写的。

Call path：`else { const length = Number(content-length); if (length) job.total = length }`（:433-436）先写入编码后的长度；随后 `expectedBytes` 因 `content-encoding` 被置 0（:442-443），字节比较跳过；但 `if (job.total && blob.size !== job.total)`（:472-474）用的是解压后的 `blob.size` → 必然不等 → `incomplete`。

错误结果：文件其实完整，任务失败并提示「下载内容不完整（N/M）」。当前端点（Static `COMPRESSIBLE` 不含 jar/swf/mrp；两个代理不透传 `Content-Encoding`）基本不会触发，所以是潜在回归而非现网故障；但两处判断对同一响应采取相反假设，后续给下载加压缩或代理改头就会立刻踩中。同一提交也没有对应单测。

Impact：低概率的数据完整性误报。Fix：把 `const encoded = Boolean(response.headers.get('content-encoding'))` 提到前面，`encoded` 时不从 content-length 推 `job.total`（或只在没有 `Content-Range` 的未编码响应上使用），并补一条带 `content-encoding: gzip` 的单测（构造 `Response` 时手动设置该头，body 用原始字节）。

### [P3-3] 416 分支仍无条件丢弃分块：`total` 未知（`Content-Range: bytes N-M/*`）且分块恰好完整时，续传仍会清空整个文件 — apps/web/src/downloads.js:403-411

Trigger：上游只返回开区间总长未知，页面在「最后一块已写入、job 尚未收尾」时刷新/暂停，随后重开。

Call path：`job.total` 为 null → 早完成校验 `if (job.total && ...)`（:389）跳过 → `Range: bytes=<loaded>-` 恰好等于文件长度 → 416 → `discardChunks`（:404）把 `loaded/etag` 归零。

错误结果：与 R1 P2-3 相同的浪费，只是落在 `total` 未知的窄分支；R1 建议的「416 时先重新 `store.size`，完整则 assemble」未实现。

Impact：低（J2ME/MRP/SWF 镜像通常给出总长）。Fix：416 分支先 `await storage.size(job.id)`，若 `blob()` 字节数与大小自洽且调用方校验可接受，则直接 `finish`；否则再 `discardChunks`。

### [P3-4] 下载进行中的存储失效（append/size/blob 抛 `storage_unavailable`）不会触发降级，任务以底层存储异常失败且托盘仍声称可续传 — apps/web/src/downloads.js:382-396、448-471、497-504

Trigger：下载开始后数据库被关闭/清除/版本变更（另一个标签升级、用户清站点数据），此时 `start` 的 `putJob` 已成功，后续 `append`/`size`/`blob` 抛错。

Call path：`run` 中 `storage.size(...).catch(() => job.loaded)` 吞掉错误（:384）；`storage.append` 未包 try（:448、459）；错误进入 catch，`quota`/`network` 都不匹配 → `message = cause.message`（可能是「无法打开下载存储」），`setJob(failed)`，`entry.reject(cause.code)`；`storage` 仍是 persistent store，`queue.persistent` 保持 true，面板不显示「无法保存进度」。

Impact：低概率、可重试（重试时 `size()` 归零会从 0 重新下载，已验证不会拼出坏文件）。Fix：在 `run` 的 append/size/blob 外包 `degrade`（或统一用一个 `withStore` helper），降级后把 storage 换成内存并让 `job.loaded` 由新 store 重新测量（当前 `run` 开头的 size 校正已经能做到自愈）。

### [P3-5] 测试与验证覆盖不足：新增的两个加固分支（相同 clientId 双文档、gzip content-length）无回归测试；BOOT-3 用合成 DOM 而非真实托盘；`downloads.test.js` 仍缺尾换行 — apps/web/src/downloads.test.js、apps/web/verify-downloads.mjs

Trigger：后续再改 `restore`/`start` 的所有权判定或响应头处理。

Call path / 结果：`downloads.test.js` 的 busy 测试固定 `'tab-a'`/`'tab-b'`，无法发现 sessionStorage 复制场景（本轮 P2-1 即由此漏过）；`eddfbd7` 没有新增测试；`verify-downloads.mjs` 的 BOOT-3 手工拼出 `.downloadDock/.downloadPanel` 的 HTML，只验证 CSS 几何，不经过 `DownloadTray`（notice + bar + panel 的真实组合仍未在旋转下验证）；`downloads.test.js` 文件末字节仍是 `)`（`\ No newline at end of file`），R1 P3-10 只修了 `DownloadTray.jsx`、`verify-downloads.mjs`、服务端测试。

Impact：不改变当前功能结果，但本轮 P2-1 正是测试盲区。Fix：加相同 clientId 的双 manager 单测与 gzip 响应单测；BOOT-3 尽量渲染真实 `DownloadTray`（或至少断言 notice+panel 同时存在时的高度）；补尾换行。

### [P3-6] spec 的存储键描述与实现不一致 — docs/superpowers/specs/2026-12-13-download-center.md（架构段）

Trigger：读者按 spec 实现/迁移分块存储。

Call path / 结果：spec 写 `chunks`（`[jobId, seq]`），实现是 `[jobId, offset]`（`downloads.js:68`）。R1 未提；不影响运行时。

Impact：文档误导。Fix：改成 `[jobId, offset]`，并顺带写明 chunk 键不含 clientId（正是 P2-1 的根因）。

## Notes On The Reviewed Behaviour

- **cleanup 与 J2ME 桥生命周期正确**：`prefetch` 引用已清除；桥只在身份匹配时删除，`myflushAll`、`runtime.stop()`、`cleanupRuntimeArtifacts()` 仍按序执行；`PREFETCH` 由 loader 消费后自删，卸载时序不冲突。MRP 在启动 catch 里 revoke blob 并清 `__XIAOCHAO_RUNTIME_MRP_URL`，卸载路径再兜底。
- **存储降级实现干净**：`storage` 从构造参数改名为 `initialStore` 后，所有运行期引用都走 `storage`（`grep` 仅剩注释与 `downloads()` 的本地 `store` 变量），无遗漏；`persistent` 改成 getter 后托盘在降级后能重渲染提示；`putJob` 在降级后重试一次，不存在 `degrade → put → degrade` 递归（降级后的内存 store `persistent=false`，`storageFailure` 不再成立）。`restore()` 的 TTL/done 清理现在先于 scope 过滤，跨作用域残留也能过期。
- **100% 完成路径正确**：`finish` helper 统一了「清心跳 → copy → remove chunks → 删 jobs/pending → resolve → emit」；早完成分支传 `restarted=false`，顺带解决了 R1 P3-4 的粘滞标记；416/200 重启后 `restarted` 每次 `run` 重置。`run` 开头的 `size()` 校正保证 `loaded` 与分块一致，降级后从 0 重下也不会拼坏文件。
- **start 守卫与采用**：`storage.get` 守卫覆盖了「另一个标签在前台且 clientId 不同」这一主场景；跨文档 stale 采用会改写 `client` 并从 `storage.size` 续传，逻辑自洽（除 P2-1 的 clientId 复制）。
- **通知/面板可达性**：`visible.length > 1` 时 notice 显示总数；`详情` 同时存在于 notice 与 bar；面板打开时无论 `active` 是否为空都渲染。`DOWN-6` 在真实页面验证了「两个 paused 任务 → 详情 → 2 行」。
- **旋转几何**：`max-height` 不再使用 `vh`；BOOT-3 实测 dock 250px 落在 390px 宿主内，header 可见；`min(420px, max(120px, … - 140px))` 对 bar/notice 的预留与两者互斥的渲染逻辑一致。
- **服务端**：静态 ETag 改为强校验器后 `If-Range` 语义与 304 复用都仍成立；`download-range.test.ts` 断言了 `ETag: "swf-v1"` 与 206 字节；代理的 413/404/415 错误码未变，415 的串是 P3-1 的来源。
- **改动范围**：26 个文件均属本任务；fixer delta 只碰 `downloads.js`/托盘/CSS/两个 runtime/Stores/服务端 ETag/测试/spec/R1 报告，没有生成物。`eddfbd7` 的两行加固方向正确（fetch 解压后 content-length 不可比），但需与 P3-2 的 `total` 一起收口。

## Residual Risk

- 未验证平台：Android Chrome/WebView、iOS Safari、真实设备刷新续传、IndexedDB Blob/配额、后台标签计时器节流下的心跳行为（P2-1 的第二个触发只按 Chromium 节流策略推导）。
- 强制旋转的下载中心只在合成 DOM 上量了几何（BOOT-3），真实 `DownloadTray`（notice + panel + bar）在 `#root` 旋转 + fullscreen 下的布局未做端到端验证。
- `host=rn` 与 APK 原生下载仍按设计不接入队列；`verify:runtime-sheets` / `verify:runtime-saves` 未运行。
- 52java / Flash 镜像与 MRP 公共镜像的线上 206/416/ETag/压缩行为未做端到端验证；若镜像返回带编码的 200，会命中 P3-2；若忽略 `If-Range`，仍可能拼出混合字节（既有风险）。
- 7 天 TTL、共享 job 记录的隐私/体积、`busy_elsewhere` 的文案是否需要引导（「另一个页面」）仍需产品确认。
- 生产 8080 仍运行旧代码是有意为之；新 `RUNTIME_VERSION` 在 Service Worker 下的命中未验证。

## Decision

- `fix_required`

P1-1、P2-1（IDB 降级）、P2-3、P2-4、P2-5 已用代码与新增测试/浏览器检查证实修复；无 P0、无新增 P1。P2-2 只覆盖了 clientId 不同的双标签，Chromium「复制标签页」/`window.open` 复制 sessionStorage 与后台心跳节流两条路径仍会让两个文档并发写同一分块（本轮已用真实模块复现，两个任务都以「下载内容不完整」失败），因此该 R1 P2 仍未闭环，需在 R3 前修复或由授权负责人以可追踪 artifact 记录风险接受。其余 P3 建议随本 PR 一并处理（P3-1、P3-2 成本很小）。