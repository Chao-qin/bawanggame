# Review Report

## Context

- PR: #137 `feat/download-ball-and-safe-commit`（`feat: keep finished downloads until installed and add the download ball`）
- Base SHA: `69cc2b9`（`origin/main`）
- Head SHA（任务指定）：`73958eb`（`fix: keep the live queue when the tray restores after a framed game`）
- Head SHA（review 结束时分支实际 head）：`d241a56`。审阅过程中分支前进了 3 个提交：`e365ff4`（ready TTL + 直链元数据 + verify 断言）、`32a4e30`（下载中心高度单位）、`d241a56`（旋转屏幕矩形映射）。F1/F2/F3 在 `e365ff4` 已关闭；`d241a56` 引入一条新的 P2（见 F4）。
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Reasoning: harness 未暴露该设置
- Context budget: 未暴露；本次只读取 diff、`AGENTS.md`、`docs/review-matrix.md`、`docs/review-report-template.md`、spec/plan 及调用链文件
- Review round: `R1`
- Review pass: `diff` + `feature-audit`（validation 只执行 Node 单测和最小化的浏览器事件/几何探针；未启动 dev server，未重跑 `verify-downloads` 全流程）
- 审阅对象：`origin/main...73958eb` 全部 18 个文件，以及分支前进后的 `73958eb..d241a56` delta；调用链重点为 `downloads.js`、`DownloadTray.jsx`、`download-install.js`、`game-install.js`、`Stores.jsx`、`J2MEPlayer.jsx`、`MrpPlayer.jsx`、`App.jsx`、`orientation.js`、`rotated-scroll.js`、`mobile-ui.css`、`downloads.test.js`、`verify-downloads.mjs`。

### 工作区状态

review 开始时工作区干净；中途 fixer 把修改提交为 `e365ff4` / `32a4e30` / `d241a56`，因此审阅结束时 `git status --short` 只有本报告（fixer 提交里还带上了另一份 `docs/reviews/2026-12-14-download-ball-r1.md`）。F1/F2/F3 是**在 `73958eb` 上成立、在 `e365ff4` 已修复**的问题；F4 是 `d241a56` 新引入的。本文不修改产品代码。

## Findings

### [P2] `restore()` 仍会用 7 天 TTL 静默删掉已下载完成（`ready`）的任务和分块（`73958eb`；`e365ff4` 已修复）— `apps/web/src/downloads.js:285,295`

Trigger：商店下载完成进入 `ready` 后没有入库（页面在 `LocalJars.add` 前被关闭，或玩家一直把「待入库」留在中心）；超过 `INTERRUPTED_TTL`（7 天）后再次打开应用。或更隐蔽：超过 7 天后打开任意 J2ME/MRP 游戏，iframe 的 `runtime:` 队列 `restore()` 在 `:285` 把属于 `store:` 的过期任务也删掉。

Call path：`useDownloads()` → `queue.restore()` → `downloads.js:295`（本 scope）或 `:285`（另一个 scope）→ `storage.remove(job.id)` → 还没走到 `:317` 的 `ready` 分支。

错误结果：任务记录和 IndexedDB 分块一起被删除，`jobs` 为空，下载中心没有任何行或提示。复现探针（用 `git show 73958eb:apps/web/src/downloads.js` 导入内存 store，写入一条 `updatedAt = now - 8 天` 的 `ready` 任务和 4 字节分块）：

```text
restored: []
storedBytes: 0
```

影响：正是本 PR 要修的症状（“下载完却消失”）被换成 7 天后的定时版本；spec「目标行为 1：直到调用方成功写入本机库或模拟器真正使用后调用 ack」不成立。用户没有任何恢复入口。

状态：`e365ff4` 已改为 `expired && job.status !== DOWNLOAD_STATUS.ready` 并补了单测（`a ready download is not purged by the interrupted-task TTL`），工作区/已提交版本对同一探针返回保留的任务和 4 字节。**该 finding 对 `73958eb` 有效，对当前 head 已关闭。**

### [P2] 用 backdrop 关闭下载中心时，触摸事件仍会落到下面的页面/游戏上（`73958eb`；`e365ff4` 已修复）— `apps/web/src/DownloadTray.jsx:454-455`

Trigger：移动端（本项目主场景）打开下载中心，点击面板外的空白关闭。

Call path（`73958eb`）：`downloadCenterBackdrop` 的 `onPointerDown` 执行 `preventDefault()`、`stopPropagation()`、`setOpen(false)`；React 18 在离散事件结束前同步移除 backdrop；浏览器在 `pointerup`/`click` 时重新 hit-test，命中下面的元素。用最小页面 + headless Chrome 复刻同一个 handler 后，真实的触摸序列是：

```text
doc-pointerdown:backdrop
backdrop-pointerdown
under-pointerup
doc-click:under
under-click
```

（鼠标路径下 Chrome 会吞掉 click，但 `pointerup` 仍落到 `under`；触摸是主场景，click 会完整落到下面。）

错误结果：点空白既关闭了中心，又激活了下面的控件——商店卡片的「加入库」、库里的游戏、标签页，或同文档内 Flash 游戏里被点到的按钮。它和 commit `70e016b` 的「close the center without passing taps to the game」直接矛盾。

影响：误触发下载/安装/导航或把输入送进游戏，属于用户可见的交互回归。

状态：`e365ff4` 已改为 pointerdown 只 `stopPropagation`、`onClick` 关闭。用同一触摸探针复刻新语义，事件序列为 `pointerdown:backdrop` → `click:backdrop` → 关闭，**不再出现 `under-pointerup` / `under-click`**。**该 finding 对 `73958eb` 有效，对当前 head 已关闭。**

### [P2] `d241a56` 把已经被 orientation shim 转成 layout 坐标的屏幕矩形又转了一次，旋转页上球不再避让全宽模拟器画面 — `apps/web/src/DownloadTray.jsx:344-365`

Trigger：`html[data-forced-rotation='cw']`、非 fullscreen（浏览器/宿主无法真正旋转屏幕，页面用 CSS 旋转 #root），游戏画面在旋转后的布局里接近或占满宽度，球停在左/右边缘。

Call path：`useGameScreenRect()` → `node.getBoundingClientRect()`。`orientation.js:56-73` 的 `installCoordinateShim` 已经替换了 `Element.prototype.getBoundingClientRect`：对 `#root` 内的元素（`#display` 就是）用 `toLayoutRect(box, win.innerWidth)` 把物理矩形转成 layout 矩形。`d241a56` 在 `DownloadTray.jsx:348-355` 又判断 `forcedRotation==='cw'` 并对 `screen` 应用一次同样的物理→layout 映射。

错误结果：以物理 390×844、旋转后 layout 844×390、`#display` 占满物理屏幕为例：

```text
physical:       { left: 0, top: 0, width: 390, height: 844 }
shimmed layout: { left: 0, top: 0, width: 844, height: 390 }   ← useGameScreenRect 实际拿到的
d241a56 box:    { left: 0, top: -454, width: 390, height: 844 }
right ball x=822: shimmedOverlap=true, doubledOverlap=false
```

于是 `overlapsX` 对右侧球为 false，球不会移出画面；如果左/右侧判断碰巧命中，`above/below` 也是从错误的 box 算出的。`d241a56` 的提交说明认为 rect 是物理坐标，但 shim 已经转换过；这与 `orientation.js` 的注释（“every reader of ... getBoundingClientRect ... works in the rotated layout's coordinates”）直接冲突。

影响：spec 验收「球/面板在 J2ME 画布外（至少落在上下留白）」在强制旋转页上失效，球可能压在游戏画面上；这是 `d241a56` 引入的回归，且现有 `verify-downloads` 的 BALL-4 只在未旋转页面测试，无法发现。

Fix：不要对 `screen` 再做一次映射，直接使用 shim 返回的 layout rect；如果确实需要物理 rect，应显式调用保存的原始 `getBoundingClientRect`，而不是按 `forcedRotation` 猜测。补一条强制旋转下的几何检查（合成 `#display` + `data-forced-rotation='cw'` 即可，但要让 `getBoundingClientRect` 走 shim）。

### [P3] “第二次 restore 不动当前队列”的单测没有真正执行 restore 循环 — `apps/web/src/downloads.test.js:482-506`

Trigger：删除 `downloads.js:291` 的 `if (jobs.has(job.id)) continue` 守卫，再跑该测试。

Call path：`api.restore()` → `ensureReady()`；`restored` 在第一次调用时已被赋值，第二次直接 `await` 已完成的 promise 并返回 `list()`，不会重新扫描 `storage.list()`。

证据探针：第一次 `restore()` 后往 store 再写一条任务，第二次 `restore()` 仍然只返回 1 条，且新任务仍在 store 里：

```text
first 1
second 1 stored b still there? true
```

结果：该测试在有/无 `jobs.has` 守卫时都通过；它证明的是“restore 被缓存”，而不是注释里说的“第二次 restore 不会把 live job 换成旧副本”。当前产品行为是安全的（父页面队列是单例、`restore` 只跑一次；framed game 返回大厅时不会重跑），但一旦以后改成可重复 restore，这个守卫没有回归保护。

影响：不是当前功能错误，是测试和注释给了错误的覆盖结论。P3。

Fix：要么给 restore 增加一个可注入的“重新扫描”入口并在测试中直接调用；要么删掉不可达的守卫，把“restore 每个文档只执行一次，内存中的 job 是权威”的不变式写进注释，并让测试断言这个不变式。

### [P3] 多标签下，另一个标签 `ack` 后，本标签的「入库」会持续报“文件不完整”，只能删除 — `apps/web/src/download-install.js:21-22`、`apps/web/src/downloads.js:749-758`

Trigger：两个标签都通过 `restore()` 看到同一个 `ready` 任务（spec 明确不做跨标签合并展示，但每个标签都会恢复同一 scope 的 job）；标签 A 点「入库」成功后 `ack` 删除分块；标签 B 再点「入库」。

Call path：B 的 `readBlob(job.id)`：内存里的 job 仍是 `ready`，但 `storage.blob` 只剩空 Blob → `if (!blob || !blob.size) return null` → `installDownloaded` 抛 `已下载的文件不完整，请删除后重新下载`；B 的 job 没有被 `ack`，行继续显示「入库」，再点仍然失败。

错误结果：游戏其实已经被 A 装好，B 却提示文件损坏并保留一个永远装不上的任务。

影响：跨标签场景的困扰（spec 非目标，P3）；单标签不受影响。

Fix：`readBlob` 的 `null` 分支先检查本机库是否已有该 `installer.id/sourceUrl`（或 `storage.get` 是否已不存在），已安装/已删除则在本标签 `ack`/移除该行；否则再报“需重新下载”。

### [P3] `verify-downloads` 的恢复检查语义已修正，但本轮仍没有 `73958eb` / 当前 head 的运行证据；且有两个证据缺口 — `apps/web/verify-downloads.mjs:328-352,414-417`

- `waitFor` 的修复是有效的：`(async () => Boolean(await (${expression})))()` 会真正等待 `LocalJars.list()` 的 Promise，不再把 `!!promise` 当 true。`e365ff4` 新增的 `RECOVER-1c`（入库不再请求 `/game-a.jar`）和 `RECOVER-2b`（续传从 offset>0 开始）也是正确方向。
- 但脚本还没有在修复后的 head 上跑过；`r1.md` 的 19/19 是旧脚本、`RECOVER-1/2` 假阳性的运行，**不能作为恢复路径证据**。交付前必须重跑并附输出。
- 脚本在模块顶层 `readJar('仙剑奇侠传完美版.jar')` / `readJar('都市摩天楼.jar')`，这两个 JAR 在 `games/jar` 且被 gitignore；没有这些本地文件的 clone/CI 会直接抛错，`pnpm verify:downloads` 不可复现。
- `DOWN-5` 的 `storedBytes.tail.length === 4` 只验证长度，没有比对尾部字节；`jarFiles()` 未被使用，文件无结尾换行。

影响：恢复路径的浏览器证据仍缺；验证脚本的可复现性依赖开发者本地文件。P3（证据/可复现性），交付前必须补运行结果。

Fix：提交后跑一次并附输出；在脚本/README 说明 JAR 依赖，或从 fixture 生成最小区块；补 `DOWN-5` 的字节比对；删除未使用的 `jarFiles` 和补换行。

### [P3] 刷新后从中心入库「直链添加」的 SWF 时会丢失说明和用户选的封面（`73958eb`；`e365ff4` 已修复）— `apps/web/src/components/Stores.jsx:105`、`apps/web/src/download-install.js:28`、`apps/web/src/game-install.js:26`

Trigger：直链添加时填写「游戏说明」并选了封面；SWF 下载完成进入 `ready` 后、`addFromUrl` 写 `flash-local` 前刷新页面；在下载中心点「入库」。

Call path（`73958eb`）：`Stores.jsx:105` 只持久化 `{ type:'flash', name, sourceUrl }` → `installSwf({ ..., coverUrl: undefined })` → `addFromUrl(sourceUrl, { name, description: '', artwork: await artworkOf(undefined) }, ...)`。

错误结果：恢复出来的 record 没有说明和用户选的封面，和同一商店流程正常写出的记录不一致；`game-install.js` 注释声称“exactly the record the store would have produced”并不成立。

影响：恰好在本 PR 要保护的窗口里丢用户元数据；游戏本身能装，不阻塞。

状态：`e365ff4` 已在 installer 中持久化 `description` 和 artwork 并透传，**对当前 head 已关闭**。

## Verification

- 命令：
  - `git diff --check origin/main...73958eb` → exit 0；`git diff --check 73958eb..d241a56` → exit 0。
  - `git diff --stat origin/main...HEAD` → 18 个文件（初始），无 `public/`、dist、APK、临时 profile 等生成物。
  - `node --test apps/web/src/downloads.test.js`（head `73958eb`）→ **19 pass / 0 fail**。
  - `pnpm test:web`（head 对应的 19 条 downloads 测试，总数 417）→ **417 pass / 0 fail**。
  - 工作区/已提交的 `e365ff4` 版本：`node --test apps/web/src/downloads.test.js` → **21 pass / 0 fail**（新增 TTL 和缺失分块两条）。
  - TTL 探针（`/tmp/ball-review`，导入 `git show 73958eb:apps/web/src/downloads.js` 到内存 store）→ 8 天前的 `ready` 任务恢复后 `restored: []`、`storedBytes: 0`；同一探针对 `e365ff4` 版本 → 任务保留、`storedBytes: 4`。
  - restore 缓存探针 → 第二次 `restore()` 不会读取新写入 store 的任务（见 P3）。
  - backdrop 触摸探针（独立最小页面 + headless Chrome）：`73958eb` handler → `pointerdown:backdrop`、`pointerup:under`、`click:under`、`under-click`；`e365ff4` handler → `pointerdown:backdrop`、`click:backdrop`、关闭，无下层事件。
  - 旋转几何探针（Node 复算 `orientation.js:39-41` 的 `toLayoutRect` 与 `d241a56` 的二次映射）→ 全屏的 shimmed layout rect 与右侧球相交，二次映射后的 box 与球不相交（`shimmedOverlap=true, doubledOverlap=false`）。
- Device/runtime：macOS，Node v22.22.0；headless Chrome 只用于最小事件/几何探针，不是应用验收。
- 未执行：`verify-downloads` 全流程（无 dev server，按任务要求不重复浏览器验收）、`pnpm typecheck`、服务端测试、Web 构建、Android/WebView/真机。

## Residual Risk

- 未验证平台/场景：Android WebView 的 `host=rn` 原生下载、真实设备上的 2 秒停靠/拖拽/旋转布局、framed J2ME/MRP 只显示 frame 内球的双球行为（代码阅读正确：`App.jsx:809` 隐藏大厅球，`RuntimeFramePage` 渲染 frame 内球，但无浏览器/真机证据）、`#display` 避让在真实画布上的表现（verify 只用合成 `#display`）。
- `d241a56` 的旋转映射没有回归测试，且当前 `verify-downloads` 的 BALL-4 不在强制旋转下运行；F4 只能靠代码/几何复算发现。
- `ready` 任务在 TTL 修复后没有自动清理路径（只能 `ack` 或玩家删除），长期不打开对应游戏会永久占用分块；是否需要可见过期/容量提示是产品决定（P3 风险，不阻塞）。
- 运行时 `J2MEPlayer.jsx:85,103` / `MrpPlayer.jsx:61` 在拿到 ArrayBuffer / object URL 后立即 `ack`，若随后启动失败会失去缓存并需要重新下载；相比旧的“finish 就删除”不是回归，但“下次启动直接复用”只覆盖成功启动的路径。
- 多标签不是本 PR 的目标；`ack` 不持 Web Lock，两个标签同时操作同一 `ready` 任务仍有上述 P3 的竞态。
- `restore()` 只校验 `id`，不校验 `job.status`/`installer` 的字段结构；当前只有内部写入者，storage 损坏或旧数据才会命中，未做防御。
- `readBlob` 对 `job.total` 不符返回 `null`，对 `job.total` 为空且分块偏短的记录无法区分；当前 `finish`/`restore` 都会写入或推导 `total`，属未来风险。

### P2 Risk Acceptance (required only when P2 remains after R3)

- 不适用（R1）。

## Decision

- `fix_required`

在任务指定的 `73958eb` 上，F1（7 天 TTL 删除 `ready` 下载）和 F2（backdrop 触摸点击穿透）是两个有可复现证据的 P2；F3（直链元数据）是 P3。审阅期间分支前进到 `d241a56`，其中 `e365ff4` 已关闭 F1/F2/F3，但 `d241a56` 新引入 F4：旋转页上对已由 `orientation.js` shim 转换过的屏幕矩形再次映射，导致球不再避让全宽画面。因此当前 head 仍需 fix：修 F4（直接用 shim 的 layout rect），补强制旋转下的几何检查，并补 `verify-downloads` 在修复后 head 上的运行证据；其余 P3（二次 restore 测试、多标签、verify 依赖）记录后可进入后续任务。无 P0/P1。