# Review Report

## Context

- PR: #135 `feat: add a resumable download center and keep boot overlays on the virtual screen`（branch `feat/download-center`，https://github.com/Chao-qin/bawanggame/pull/135）
- Base SHA: `7f42972`（`origin/main`）
- Head SHA: `e2b18f5`（`fix: pass mirror ETags through the download proxies`；review 期间从 `a0fbb28` 前进，本次按 `e2b18f5` 审阅）
- 审阅对象：仅 `origin/main...HEAD` 的提交内容。review 期间该 worktree 出现了未提交的 `apps/web/src/components/Stores.jsx`、`apps/web/verify-downloads.mjs` 改动（不属于 `e2b18f5`，未纳入本次 findings；其中 Stores 的 `cancelled` 提前返回部分对应 P3-6 的商店侧）。
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: 默认（harness 未暴露该设置）
- Context budget: < 300k tokens
- Review round: `R1`
- Review pass: `diff` + `feature-audit` + partial `validation`（headless Chrome 对已运行的 5173；无真机、无 Android WebView）

范围：`git diff origin/main...HEAD` 全部 25 个文件（下载管理器、托盘、商店/运行时接入、服务端 Range、加载层 CSS、测试、changeset、spec/plan）。

## Verification Summary

| 检查 | 结果 |
| --- | --- |
| `git diff --check origin/main...HEAD` | exit 0 |
| `node --test apps/web/src/downloads.test.js` | 9 pass / 0 fail |
| `pnpm test:web` | 407 pass / 0 fail |
| `(cd apps/server && pnpm vitest run)` | 14 files / 91 tests pass（含 `download-range.test.ts` 5 pass，ETag 断言通过） |
| `(cd apps/server && pnpm typecheck)` | exit 0 |
| `vite build --outDir <tmp>` | 构建成功（17.3s，仅既有 chunk-size warning） |
| `VERIFY_BASE_URL=http://127.0.0.1:5173/ node apps/web/verify-downloads.mjs` | DOWN-1/1b/2/3/4、BOOT-1/2 全 PASS（暂停、刷新后中断提示、Range 断点续传、分块清理、合成画布的浮层几何） |
| 真实模块 Node 复现（两个 manager 共享按 offset 键控的 store） | 复现 P2-2：同 id 并发下载，B 完成后删除分块，A 报 `8/12`，重试永久 `8/12` |
| 真实模块 Node 复现（restore 到 loaded==total） | 复现 P2-3：`Range: bytes=10-` → 416 → 清空 10 字节 → 从 0 重下 |

说明：`verify-downloads` 用自己的 Range 文件服务器，不覆盖服务端代理；`verify:runtime-sheets` / `verify:runtime-saves` 未运行（前者需 Flash 样例、后者需 `VERIFY_J2ME_FILE` 等环境），列入残余风险。

## Findings

### [P1-1] `J2MEPlayer` 清理函数引用已被删除的 `prefetch`，卸载时抛 ReferenceError，跳过后面的存档 flush 与运行时清理 — apps/web/src/runtime/J2MEPlayer.jsx:170

Trigger：任何由 React 执行的 `J2MEPlayer` 卸载，包括 effect 重新运行（HMR、未来改成同文档内换游戏）、路由错误边界卸载子树、或测试/预览里原地卸载。注意：产品当前“离开游戏”是父页面直接移除 iframe，子文档不执行 React cleanup，所以现有 verify 脚本和普通退出路径不会暴露它。

Call path：`useEffect` cleanup（:169-185）→ `alive = false; session.invalidate()` → `prefetch.abort()`（:170）。本次 diff 删除了 `const prefetch = new AbortController()`（改为 `queue.fetchArrayBuffer({ id: classesId, ... })`，:100），但 cleanup 未同步修改；`prefetch` 在文件内没有任何声明。

错误结果：cleanup 同步抛 `ReferenceError: prefetch is not defined`，其后的 `delete window.__XIAOCHAO_PREFETCH__`、`window.myflushAll()`（内存卡/记录落盘）、`runtime.stop()`、`remove('runtime-active')`、`cleanupRuntimeArtifacts()` 全部不执行；在 `RouteFailure` 路径上还会用这个新错误覆盖原始启动错误。

Impact：运行时资源与 DOM 状态无法清理，最坏情况是存档未 flush；这是一个必然触发的 teardown 崩溃，且修复只需一行。

Fix：删除 `prefetch.abort()`，并明确运行时任务的去留：若希望离开游戏即取消 classes.j2me 预取，用 `downloads().cancel(classesId).catch(() => {})`（会丢掉已存分块，需产品确认）；若希望保留断点，只删除该行并把注释里的“prefetch 可中止”改为实际策略。补一个卸载 smoke（例如测试里 render/unmount，或至少用 `grep` 防止未声明标识符）。

### [P2-1] IndexedDB 打开失败/被阻塞时没有降级到内存 store：所有下载直接失败，且 UI 仍声称可续传 — apps/web/src/downloads.js:46-89、553-567、448-461

Trigger：`indexedDB` 存在但 `open` 失败——存储被禁用/被清理策略拒绝（Safari/WebView 的“阻止所有 Cookie”、部分隐私模式）、数据库损坏、`onblocked`（另一文档持有不同版本），或首次 `store.put` 触发配额/安全错误。`downloads()` 只判断 `typeof indexedDB !== 'undefined'`，`createIndexedDbStore()` 本身不探测打开结果，`persistent` 恒为 `true`。

Call path：`downloads()`（:553-565）→ `createDownloads({ store: createIndexedDbStore() })` → `start()`（:448-461）`await store.put(job)` 无 try/catch → 拒绝 → 商店 `fetchBlob`、J2ME `bridge.load`、MRP `fetchBlob` 全部失败。`restore()`（:247）吞掉 `list()` 错误后继续运行，所以调用方只看到后续 `put` 抛出的原始 DOMException；`DownloadTray` 因 `queue.persistent === true` 不显示“无法保存进度”提示（DownloadTray.jsx:163）。

错误结果：在本机存储不可用的浏览器里，本次改动把原本可用的 `fetch` 下载（商店入库、J2ME/MRP 启动）变成全部失败，且错误文案是底层存储异常；没有 spec 要求的“进度可见、不能续传”降级。

Impact：主流程在受限 WebView/隐私模式/存储损坏时整体不可用；与 spec「浏览器不支持 IndexedDB 或配额不足时降级」不符。

Fix：在 `downloads()` 里先探测（`await database()` 成功才用 IDB），失败时回退 `createMemoryStore()`；或在 `start`/`resume`/`restore` 捕获 `storage_unavailable`/`storage_blocked` 后切换到内存 store 并 `persistent=false`，让托盘显示降级提示。配额导致的 `append` 失败可以保留当前“任务失败并提示存储不足”的行为，但应说明这与 spec 的“进度仍可见但不能续传”不同，需产品确认。

### [P2-2] 两个标签页同时 `start` 同一任务：无租约/锁，两个下载并发写同一 `[jobId, offset]` 分块；先完成者删分块，后者永久卡在 `已下载/总量` 不匹配 — apps/web/src/downloads.js:244-268、448-489、400-413

Trigger：同一浏览器两个标签页（或“复制标签页”，sessionStorage 被复制后 `clientId` 相同）先后点击同一个游戏/同一个直链 URL，或刷新后的新文档在旧标签仍下载时点击同一任务。

Call path：A 标签 `start` 写入 `status=downloading` 并心跳；B 标签 `restore()` 读到该 job，因 `client !== clientId` 且 `updatedAt` 在 20s 内而 `continue`（:254-260），**jobs 里没有它**；随后用户点击同一游戏 → B 的 `start()` 只查内存 `jobs`（:452），查不到 → 新建同 id job、`loaded=0`、发无 Range 请求（:458-461、:483-487）→ 两个 `run` 同时向同一个 `chunks` 复合键写数据。完成时 `store.remove(job.id)` 删除**双方**的分块（:409-413），另一个文档继续 append 缺失前段的分块；`store.blob` 只拿到后半段。

错误结果（真实模块 + 按 offset 键控 store 复现，12 字节）：A 下到 4 字节时 B `restore()` 返回 0；B 从 0 下完并删分块；A 继续写 offset 4/8，最终 `store.blob` 8 字节 → `下载内容不完整（8/12）`。A 的任务重试时 `Range: bytes=8-` 只补后 4 字节，仍得到 8/12，**同一 job id 永久无法完成**（只能取消或等 7 天 TTL）；若两份内容在两次下载之间变化，还可能安装混合字节。

Impact：多标签/复制标签（同一 URL 常见）下一次下载永久失败、双倍带宽；残留分块只能等 TTL 清理。这也违反“同一任务复用进行中 Promise”的意图——只是该复用仅限单文档。

Fix：把“谁在写”变成显式所有权。最小方案：`start()` 在内存没有 job 时先读 `store` 的该 id 记录，若 `client !== clientId` 且未过期，则不新建，改为拒绝并提示“该任务正在另一个页面下载”，或等待其结束（监听 storage/IDB 不可行时用 `navigator.locks.request('download:'+id)` 包住 `run`，拿不到锁时静默等待）；同时让 `run` 的 chunk 键带 `clientId`（`[jobId, clientId, offset]`）并在 `blob/size/clear` 只读自己的分块，完成时只清理自己的键。补一个两 manager 共享 store 的单测。

### [P2-3] 刷新/暂停发生在“最后一个分块已写入、任务尚未收尾”时，续传发送 `Range: bytes=<total>-` → 416 → 丢弃全部已完成字节并重下 — apps/web/src/downloads.js:338-351、400-403

Trigger：分块已全部写入 `store`，但 job 记录尚未删除时页面刷新/崩溃；或进度已到 100% 时用户点暂停（`reader.read()` 在最后一块后仍可能以 AbortError 结束）。

Call path：`restore()` 用 `store.size()` 得到 `loaded === total`（:253）→ 用户重新打开游戏/商城 → `start()` → `run` 因 `job.loaded > 0` 发 `Range: bytes=<loaded>-`（:338-340）→ 服务端返回 `416`（起点等于文件长度）→ `discardChunks` 把 `loaded/etag` 归零并清空全部分块（:312-316、:343-350）→ 置 `error='来源文件已变化，重新下载'` 后重新排队，从 0 下载。

错误结果（真实模块复现）：`restore` 得到 `10/10`；请求依次为 `Range: bytes=10-`、无 Range；10 字节全部重下。界面提示“来源文件已变化”，但文件其实没变。

Impact：完成前刷新/暂停会浪费掉整个文件（J2ME jar/classes 2–20MB），与“刷新保留进度”的核心承诺相反；错误原因也会误导玩家/维护者。

Fix：在 `run` 发请求前，若 `job.total && job.loaded >= job.total`，不请求 Range，直接 `store.blob` + 校验 + 完成；416 分支先重新 `store.size`，若仍为完整长度则走 assemble，只有确认分块缺失/文件变化才 `discardChunks`。补一条“loaded==total 的 restore→start”单测。

### [P2-4] 没有活动任务时下载中心无法展开：刷新后若有多个中断任务，只能看到第一条，其余任务没有任何入口 — apps/web/src/DownloadTray.jsx:110-140

Trigger：刷新后存在 ≥2 个 `interrupted`（或 `paused`/`failed`）任务且没有 `queued`/`downloading`；例如串行队列里排了两个任务后刷新。也发生在多个已暂停任务时。

Call path：`visible` 非空 → `active` 为空（:110-112）→ 不渲染 `.downloadBar`（:140 的 `active.length > 0 && !notice`）→ 只渲染 `.downloadNotice`，它只描述 `current = resumable[0]`，按钮只有该任务的 `继续`（live 时）和 `取消`（:132-139）。`open` 只能由 bar 里的 `downloadBarMain`/`详情` 切换（:141、:155），没有其他入口；`.downloadPanel` 因此永远不出现。

错误结果：第二条及以后的中断/暂停任务既不能 `继续` 也不能 `取消`，只能靠重新打开对应游戏/商城触发 `start`（或等 7 天 TTL 清掉）；用户也看不到“共 N 个任务”。

Impact：下载中心作为本功能主界面在最需要它的恢复场景下不可达；隐藏任务占用 IndexedDB，无法主动清理。

Fix：notice 里加“详情/列表”按钮，或在 `visible.length > 1` 时始终渲染 bar 的展开入口（即使 `active` 为空），并让 notice 描述“还有 N 个任务”。补一条“两个 interrupted 任务时能打开面板并分别取消”的浏览器检查。

### [P2-5] 展开的下载面板用 `vh` 定高，在强制旋转的竖屏手机上高于虚拟屏幕，标题与“收起”被裁到屏幕外 — apps/web/src/mobile-ui.css:1421-1422

Trigger：竖屏设备（如 390×844）玩横屏游戏，`orientation.js` 设置 `forcedRotation='cw'`，`--viewport-height` 被 `responsive.js` 交换为 390，而 CSS `vh` 仍是物理高度 844；打开“详情”。

Call path：`.downloadDock` 固定在旋转后的 `#root`（其高度 = `--viewport-height` = 390）底部（:1305-1315）→ `.downloadPanel { max-height: min(52vh, 420px) }` 取 `min(439,420)=420`（:1422）→ dock 高度 ≈ 420 + bar/notice + 间距 > 390，顶部越出 `#root` 并被 `#root` 的 `overflow:hidden` 裁掉；面板位于 dock 最后一项，其 header/“收起”恰在顶部。

错误结果：面板顶部（标题、收起按钮）不可见且无法通过滚动面板把它移回屏幕，bar 与“详情”也可能被裁；玩家只能退出游戏，无法关闭下载中心。

Impact：spec 的验收项“强制旋转下启动/下载浮层不超出画布”对下载中心不成立；而本 PR 同时把“never vw/vh，使用虚拟屏幕容器百分比”写进了 `docs/ui-development-standards.md`，实现与文档自相矛盾。

Fix：不要用视口单位：用 `max-height: min(420px, calc(var(--viewport-height, 100dvh) - var(--safe-area-top, 0px) - var(--safe-area-bottom, 0px) - 96px))`（或给 dock 一个高度上限、让面板 `flex:1; min-height:0`）；并在 `verify-downloads.mjs` 增加强制旋转（`Emulation.setDeviceMetricsOverride` + `forcedRotation` 或直接设 `--viewport-height`）下的 dock 几何断言。

### [P3-1] 服务端用弱 ETag 做 `If-Range` 校验，客户端也原样回传弱 ETag — apps/server/src/assets/assets.module.ts:90、103-104；apps/web/src/downloads.js:340

Trigger：刷新后续传静态资源（classes.jar、游戏 jar）。`etag = W/"<size>-<mtime>"` 是弱校验器；RFC 9110 要求接收方 MUST ignore 弱校验器的 `If-Range`，但这里用字符串相等直接放行。客户端把 `W/...` 原样放进 `If-Range`。

错误结果：当前实现内部自洽，功能上可用；但它依赖非标准行为，任何标准代理/CDN/后续重构（把 If-Range 交回框架处理）都会退化成 200 或 206+新内容混合，而弱校验器本身不保证字节一致。

Impact：低；属于协议正确性与未来兼容风险。

Fix：给可续传文件发强 ETag（去掉 `W/`；size+ms mtime 实际足够强），或服务端同时支持 `If-Range` 的 `Last-Modified` 日期并在客户端优先使用；客户端对 `W/` 开头的 ETag 可以仍发送，但服务端不要把它当作强校验器。

### [P3-2] 商店错误映射退化：只有 404 被翻译，413/502 等 `jar_too_large` / `download_not_found` 等 JSON 错误码丢失 — apps/web/src/components/Stores.jsx:262-267

Trigger：服务端代理返回 `413 {error:'jar_too_large'}`、`502 {error:'download_not_found'}`、`415 not_a_jar` 等。

Call path：`downloads().fetchBlob` → `downloads.js:357-361` 抛 `http_error`（message 只有 `下载失败（HTTP 413）`，仅带 `status`）→ JavaStore catch 只特判 `status===404`，其余走 `explain(...)`。

错误结果：玩家看到“HTTP 413/502”，而不是原来的“游戏文件太大/没有可用下载”；`DOWNLOAD_ERRORS` 映射现在只服务于 404。

Impact：可诊断性下降，属于行为回归（旧 server 模式会解析 JSON `error`）。

Fix：在 `downloads.js` 的 `!response.ok` 分支尝试 `response.json()` 读取 `{error}` 并挂到 `error.code`/`error.upstream`（注意 5xx 可能不是 JSON），或让商店用独立的 `fetchBlob` 包装读取错误体；补一个 413 的商店单测。

### [P3-3] “已重新开始”只在展开面板的行内显示；Collapsed bar 只看到进度归零 — apps/web/src/downloads.js:352-356；apps/web/src/DownloadTray.jsx:98、140-151

Trigger：服务端忽略 Range 返回 200，或 416/文件变化触发重下。

Call path：`run` 把 `error='该来源不支持断点续传，已重新开始'` 写进 job，但 bar 只渲染 `STATUS_TEXT`/百分比/速度；`job.error` 只在 `JobRow`（面板内）显示。

错误结果：不展开面板的玩家只看到进度从 60% 掉到 0，没有任何解释，容易认为下载坏了；spec 要求“在界面明确说明”。

Impact：低（数据不丢），但削弱了该分支的可用性。

Fix：在 bar 的副标题/notice 里显示 `restarted`/`error` 一次（或短暂 toast），完成后清除；同时把 `restarted` 改成每次 `run` 重新计算（见下条）。

### [P3-4] `job.restarted` 跨重试粘滞：上一次尝试的重启标记会带到下一次，UI/返回值可能误报“重新开始” — apps/web/src/downloads.js:330、375、408

Trigger：一次 200/416 重启后任务失败，用户重试且这次是正常续传/首次下载。

Call path：`let restarted = Boolean(job.restarted)` 从持久化 job 继承；只有真正走到 200/416 分支才更新 `job.restarted`，成功路径把继承值写进 `finished.restarted`。

错误结果：重试成功后 `job.restarted` 仍为 true，`finished` 也带 true；当前 UI 未使用该字段，但一旦按上条把重启提示接到 bar 就会误报。

Impact：低，潜在 UI 错误。

Fix：每次 `run` 开始 `const restarted = false`，只在本次响应为 200-覆盖/416 时置 true；`Object.assign(job, { restarted })` 每次写回。

### [P3-5] 直链 SWF 的恢复提示文案错误：`store:swf:` 也被当成“回商城重新点击该游戏” — apps/web/src/DownloadTray.jsx:123

Trigger：刷新中断一个“直链添加”的 SWF 下载。

Call path：`retryHint = current.id.startsWith('store:') ? '回到商城重新点击该游戏' : '重新打开游戏'`；直链 id 为 `store:swf:<url>`。

错误结果：商城没有该条目，玩家无法按提示续传，只能重新打开“直链添加”并重新输入 URL。

Impact：低，误导。

Fix：按 id 前缀细分（`store:j2me:`/`store:flash:` → 回商城；`store:swf:` → 在直链添加里重新填同一地址；`runtime:` → 重新打开游戏），或把来源 URL 展示在提示里。

### [P3-6] 用户主动取消下载会被 MRP/J2ME 启动流程当成运行时错误上报并显示“模拟器无法启动” — apps/web/src/runtime/MrpPlayer.jsx:65-75；apps/web/src/runtime/J2MEPlayer.jsx:157-168

Trigger：在下载托盘点“取消”一个正在启动的 MRP/游戏资源/classes 下载。

Call path：`queue.fetchBlob` reject `code='cancelled'` → MRP `catch` 调 `reportError(e, {context:'maopao:startup'})`、`session.invalidate()`、`setError('模拟器无法启动，请重新加载。')`；J2ME 同样进入 boot catch。

错误结果：一次有意的取消被记为运行时错误（进入错误上报），并展示为启动失败。

Impact：低（行为可理解），但污染错误统计、文案不准确。

Fix：在两个 catch 里先判断 `e?.code === 'cancelled'`：不上报、显示“下载已取消”，或回到上一级；运行时清理仍要执行。

### [P3-7] 206 的 `Content-Range` 只校验起点；`total='*'` 时截断响应会被当成完成 — apps/web/src/downloads.js:362-372、400-403

Trigger：上游返回 `Content-Range: bytes N-M/*`（没有总长），且连接提前结束/上游截断。

Call path：`parseContentRange` 得 `total=null` → 不设 `job.total` → 最终 `if (job.total && blob.size !== job.total)` 跳过校验 → `blob` 交给调用方（`validateSwf` 能拦 SWF，`LocalJars.add` 对错 jar 不一定拦）。

错误结果：截断文件可能被安装/启动，之后才以别的错误暴露。

Impact：低概率、依赖异常上游；属数据完整性风险。

Fix：若响应有 `Content-Range`，校验 `range.end - range.start + 1` 与已读字节一致、`end` 与 `total` 自洽；`total=null` 时至少校验流正常结束（`done`）并记录未知长度，必要时拒绝安装。

### [P3-8] `restore()` 静默丢弃 0 字节的排队任务、不持久化中断状态；其他作用域的行也永远不参与 TTL 清理 — apps/web/src/downloads.js:244-268

Trigger：任务 A 下载、任务 B 排队（0 字节）时刷新；或另一个作用域的残留行；或同一任务被两个文档看到。

Call path：`restore` 把 `queued→interrupted` 后执行 `if (!job.loaded) store.remove(job.id)`（:264），B 被清掉且无提示；状态改动只在内存，不 `store.put`；`if (scope && !id.startsWith(scope)) continue` 在 TTL 判断之前。

错误结果：刷新的排队任务无声消失（用户以为还在队列）；另一个文档看到的状态仍是 `downloading` 直到它自己 restore；跨作用域残留行不会过期清理。

Impact：低（无数据破坏，0 字节本无可续传），但行为与“刷新不静默丢失”表述有落差，存储清理不完整。

Fix：对 0 字节的 queued 任务保留并标记 interrupted 至少一个提示 TTL，或在 restore 里持久化状态；把 TTL 清理放在 scope 过滤之前（只删过期行，不再展示）。

### [P3-9] 暂停/继续/取消的竞态窗口：pause 后立刻用 `start()` 重新点击，可能不重新入队且返回的 Promise 要等下一次操作才 settle — apps/web/src/downloads.js:471-481、505-517

Trigger：`pause()` 已 `abort` 但 `run` 的 catch 还没执行（同一 tick 内），此时商店再次点击同一游戏（`start`）。

Call path：`pause` 设 `entry.paused=true`、controller.abort（:509-511）→ `start` 见 `entry && !entry.running` 为 false → 直接 `return entry.promise`（:481），没有 `enqueue`；随后 catch 走 paused 分支（:420-423），run 的 finally `pump()` 时队列为空 → job 停在 paused，调用方悬挂到用户下次 `resume`/`start`。

错误结果：玩家的“重新开始”动作被吞掉，界面停在“已暂停”；Promise 不 resolve/reject（设计上 paused 不 settlement，但这次 start 并没有真正排队）。

Impact：低概率（窗口是微任务级），但属于可复现的 promise-settlement/幂等缺陷。

Fix：`pause` 同步把 `entry.running=false`（或 `start` 在 `entry.paused` 时延后到该 run settle 后再 `enqueue`）；`start` 只有真正 `enqueue` 后才返回 pending promise；`resume` 的路径当前安全（总会 enqueue），可复用同一 helper。

### [P3-10] 测试强度不足：IndexedDB store 路径无单测；416/完整续传/跨标签/字节一致性/旋转几何未覆盖；测试文件缺尾换行 — apps/web/src/downloads.test.js；apps/web/verify-downloads.mjs；apps/server/test/download-range.test.ts

Trigger：后续重构 `createIndexedDbStore`（`remove/clear` 的游标、复合键、`size/blob` 排序）或改动续传分支。

Call path：单测只用 `createMemoryStore()`（数组、非键控），`chunks` 复合键、游标删除、真实 Blob 读写全部未覆盖；`verify-downloads.mjs` 只断言请求 offset 和非空分块清理，未断言最终文件字节等于 2MB payload；BOOT-1/2 只测竖屏合成 stage，没有强制旋转；服务端测试缺 suffix range、multi-range（返回 200）、代理的 `If-Range` 转发与 maxBytes；`apps/server/test/download-range.test.ts` 末尾无换行（`\ No newline at end of file`）。

错误结果：本轮 P2-2（键控 store 的完成清理）+ P2-3（416）都没有仓库内测试保护；旋转验收也没有自动化。

Impact：回归保护不足，不改变当前功能结果。

Fix：加 `fake-indexeddb`（或手写键控 store）覆盖 remove/clear/size/blob 与两个文档并发；加 416、`loaded==total`、`Range` 起点不符、ETag 变化四条单测；`verify-downloads` 用 `fetch` 读回最终 blob 比较哈希/长度，并加 `forcedRotation` 下的 dock 几何；服务端补 suffix/multi-range/If-Range 转发；文件补尾换行。

### [P3-11] 主页面与运行时 iframe 各有一个独立队列，跨文档下载并不串行 — apps/web/src/downloads.js:216-222、550-568

Trigger：商店下载进行中，同时在 iframe 启动 J2ME/MRP（或反之）。

Call path：`downloads()` 是模块级单例，但主文档与 iframe 是两个 JS 上下文，`pending/queue/active` 各自独立；spec 只实现了文档内 `maxConcurrent=1`。

错误结果：两个大文件同时下载、互相抢带宽；两个托盘各自显示自己的任务。

Impact：低（设计上托盘确实分两处），但与 spec“任务串行执行，避免多个大文件互相抢带宽”的字面目标不一致。

Fix：若需要全局串行，用 `navigator.locks`/BroadcastChannel 做一个跨文档的队列令牌；否则在 spec/注释里明确“串行仅限单个文档”。

### [P3-12] MRP 下载成功后若启动脚本失败，blob URL 要等卸载才释放；J2ME 桥也未在 cleanup 删除 — apps/web/src/runtime/MrpPlayer.jsx:52-75、84-86；apps/web/src/runtime/J2MEPlayer.jsx:169-185

Trigger：MRP blob 已创建后 `loadStyle/loadClassicInOrder` 抛错（错误界面停留到玩家离开）；J2ME 卸载（见 P1，cleanup 提前抛错时更明显）。

Call path：`mrpObjectUrl = URL.createObjectURL(blob)` → catch 只 `setError`，不 revoke；cleanup 才 revoke。`window.__XIAOCHAO_DOWNLOADS__` 在 J2ME cleanup 中未删除。

错误结果：错误界面期间保留一份 MRP blob（数 MB）；J2ME 文档残留桥引用（若同文档重启，旧桥仍指向同一单例，label 过期）。

Impact：低，内存与状态卫生。

Fix：MRP catch 里 `if (mrpObjectUrl) { URL.revokeObjectURL(mrpObjectUrl); mrpObjectUrl = '' }`；J2ME cleanup 删除 `__XIAOCHAO_DOWNLOADS__`（在修复 P1 后）。

## Notes On The Reviewed Behaviour

- **续传主链路正确**：`restore` 用 `store.size` 校正 loaded、`Range` + `If-Range`、`Content-Range` 起点校验、200 清空并可见地重下、失败/取消清理，单测与浏览器脚本都通过；DOWN-3 的 `resumedStart === beforeReload` 证明刷新后确实只取缺失字节。
- **单文档幂等**：`start` 复用 `pending` Promise、串行 pump、pause→catch→paused、cancel→reject+删 IDB 都符合预期；`cancel` 后不重试（`load.js` 对 `code==='cancelled'` 直接 rethrow）也正确。
- **IDB 事务/游标**：`remove/clear` 在 readwrite 事务里用 `openKeyCursor` + `delete(primaryKey)` + `continue`，`run` 等 `tx.oncomplete` 后才返回，写法正确；`chunks` 的 `[jobId, offset]` 复合键与 `blob()` 的 offset 排序正确（问题在跨文档并发，不在单文档语义）。
- **服务端 Range**：`parseRange` 对 suffix/开区间/超界/`start>end`/`size=0` 的处理合理；206 绕过 gzip（jar/swf/mrp 本来也不在 `COMPRESSIBLE`），`If-Range` 不匹配回 200、416 带 `bytes */size`、`Accept-Ranges` 均正确；两个代理透传 Range/206/416，`e2b18f5` 补的 ETag/Last-Modified 透传让客户端可以真正使用 `If-Range`，方向正确。
- **CORS**：Java/Flash 的 OPTIONS 都允许 `Range, If-Range` 并暴露 `Content-Range, Content-Length, Accept-Ranges, ETag`；客户端用 `credentials:'omit'`，与 `Access-Control-Allow-Origin: *` 匹配。
- **商店/运行时接入**：host 模式保持原生行为；server 模式统一走 `fetchBlob`；MRP 先落 Blob 再交 vmrp、`mrpObjectUrl` 仅在存活时创建；`RUNTIME_VERSION` 已 bump，`loadStyle` 也带版本，`#display` 的浮层修复有浏览器几何证据。
- **改动范围**：25 个文件均为本任务相关，无 `public/`、APK、临时 profile 等生成物；changeset/spec/plan/UI 规范齐全。

## Residual Risk

- 未验证平台：Android Chrome/WebView、iOS Safari、真实设备的刷新续传与 IndexedDB Blob/配额行为；未做 APK/宿主（`host=rn`）验证（本期明确不伪造原生进度）。
- 未验证场景：强制旋转下的下载中心几何与 P2-5 的实际裁切（仅按 CSS/`responsive.js` 推导，`verify-downloads` 只跑竖屏合成 stage）；真实 fullscreen 下的 dock 位置；`verify:runtime-sheets`/`verify:runtime-saves` 未运行（需 Flash/J2ME 样例环境）。
- 外部依赖：52java 与 Flash 镜像的线上 206/416/ETag 行为、MRP 公共镜像的 Range/CORS 未做端到端验证（服务端测试为 mock；vendor 目录在验证后被移除）；镜像若忽略 `If-Range`，仍可能在文件变更后返回 206 造成混合字节（ETag 透传降低了概率，未消除）。
- 仍需人工确认：`host=rn` 直链添加现在也走页面队列，存储不可用时无降级（见 P2-1）；`persisted live/client` 字段的隐私与体积；7 天 TTL 是否符合产品预期。
- 生产 8080 仍运行旧代码是有意为之；生产构建与 Service Worker 对新 `RUNTIME_VERSION` 的实际命中未在本轮验证。

## Decision

- `fix_required`

P1-1 是本次 diff 引入的必然 teardown 崩溃（虽常规 iframe 销毁路径不执行该 cleanup，但 `myflushAll`/运行时清理会被跳过）；P2-1/2/3/4 分别对应存储不可用无降级、跨标签并发破坏分块并可永久卡死、100% 续传丢弃完成字节、以及恢复场景下下载中心不可达；P2-5 与新增的 UI 规范冲突。其余 P3 建议随本 PR 一并处理（多数成本很小）。无 P0；无 Android 平台验证阻塞（但 Android 真机/WebView 结果列为残余风险）。
