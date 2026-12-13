# Validation Report

## Context

- PR: #135 `feat: download center with resume, and boot overlays on the virtual screen`（branch `feat/download-center`）
- Base: `origin/main` `7f42972`
- Head: `9384263`（`docs: record the R3 review of the download center`；相对 `1b3267a` 只新增 R3 报告，无产品改动）
- Prior rounds: `docs/reviews/2026-12-13-download-center-r1.md`、`-r2.md`、`-r3.md`；R3 为 `pass`，无 P0/P1/P2
- Reviewer model: `bailian-cli/deepseek-v4.1-flash`
- Pass: `validation`（实际行为验证，含真实服务端、真实浏览器、真实 IndexedDB/Web Locks 路径）
- Environment: macOS，Chrome headless（`--headless=new`），Vite dev `5173`，最终服务端 `http://127.0.0.1:8099`（cwd 为本 worktree，`tsx src/main.ts`）
- Scope note: 只读源码；仅写本报告。`git status --short` 除本报告外为空，验证产物（`/tmp` 构建、临时 worktree、临时 Chrome profile）已清理。

## Verification Summary

| 检查 | 结果 |
| --- | --- |
| `git diff --check origin/main...HEAD` | exit 0 |
| `node --test apps/web/src/downloads.test.js` | **15 pass / 0 fail** |
| `pnpm test:web` | **413 pass / 0 fail** |
| `(cd apps/server && pnpm vitest run)` | **14 files / 91 tests pass** |
| `(cd apps/server && pnpm typecheck)` | exit 0 |
| `npx vite build --outDir /tmp/xcdl-validation-build`（apps/web） | 构建成功 22.49s，仅既有 chunk-size warning；临时产物已删除 |
| `VERIFY_BASE_URL=http://127.0.0.1:5173/ VERIFY_CDP_PORT=9366 node apps/web/verify-downloads.mjs` | **10/10 PASS** |
| `VERIFY_BASE_URL=http://127.0.0.1:8099/ VERIFY_CDP_PORT=9397 LAYOUT=landscape node apps/web/verify-runtime-sheets.mjs` | 12/13 PASS；`SHEET-6` FAIL（见 P3-1，已证明为既有 production-build 问题，非本 PR 回归） |
| `VERIFY_BASE_URL=http://127.0.0.1:8099/ VERIFY_CDP_PORT=9398 LAYOUT=portrait node apps/web/verify-runtime-sheets.mjs` | **8/8 PASS** |
| 服务端静态 Range / If-Range / 416（8099） | 全部符合预期 |
| 两个代理 Range / ETag / OPTIONS（8099，上游可达） | 全部符合预期 |

自动测试数量与 R3 完全一致（15 / 413 / 91），无 mismatch。

## 1. 服务端 Range（最终运行中的 8099）

静态 `GET /java/classes.jar`：

| 请求 | 结果 |
| --- | --- |
| `Range: bytes=0-3` | `206`，4 字节（`PK\x03\x04`），`Content-Range: bytes 0-3/2388732`，`Accept-Ranges: bytes`，强 ETag `"2472fc-1a26fbeda23"` |
| 同 ETag 作为 `If-Range` + `bytes=0-3` | `206`，4 字节，同一 ETag |
| 不匹配 `If-Range: "bogus-etag"` + `bytes=0-3` | `200`，完整 2388732 字节 |
| `Range: bytes=999999999-1000000000` | `416`，`Content-Range: bytes */2388732`，0 字节 |
| 无 Range | `200`，`Accept-Ranges: bytes`，完整长度 |

第一次 match 探测返回过 `400`；原因是取证脚本从 `curl -sSI` 提取 ETag 时带入了 `\r`（非法 header），去掉 `\r` 后稳定 `206`。非产品问题。

代理（上游均可达，未使用伪造数据）：

| 请求 | 结果 |
| --- | --- |
| `GET /__52java/download?id=10388` + `Range: bytes=100-199` | `206`，100 字节，`Content-Range: bytes 100-199/301807`，`ETag: "6af06e2e-49aef"` 透传 |
| `GET /__flash/download/0005-C3S4-AVA3` + `Range: bytes=0-99` | `206`，100 字节，`Content-Range: bytes 0-99/4156002`，`ETag: "8a5c7c965c77e88c040d3eac32ff5cc7"` 透传 |
| `OPTIONS /__52java/...`（Origin 5173，请求 `range,if-range`） | `204`，`Access-Control-Allow-Methods: GET, OPTIONS`，`Access-Control-Allow-Headers: Content-Type, Range, If-Range`，`Expose-Headers` 含 `Content-Range, Content-Length, Accept-Ranges, ETag` |
| `OPTIONS /__flash/...` | 同上 |

## 2. 浏览器 `verify-downloads`

10/10 PASS，关键证据：

- `DOWN-1`：暂停时 `loaded=131072`，状态 `paused`。
- `DOWN-1b`：真实页面文案「下载已暂停：验证下载（6%）继续详情取消」。
- `DOWN-2`：真实 reload 后文案「上次下载已中断：验证下载（9%）。回到商城重新点击该游戏即可续传详情取消」。
- `DOWN-3`：reload 前 `180224`，reopen 后 `resumedStart=180224`，该次续传 **1 个 Range 请求**。
- `DOWN-4`：完成后 IndexedDB `jobs=0, chunks=0`。
- `DOWN-5`：续传结果 `2097152` 字节，头部 `0,1,2,3`，字节一致。
- `BOOT-1/2`：overlay 与虚拟画布同宽（95–295），进度条在画布内（135–255）。
- `BOOT-3`：390px 布局视口内，dock `top=128/bottom=378`、panel `height=250`、head `141–173`，均不越界。
- `DOWN-6`：两个中断任务可打开下载中心并显示 2 行。

## 3. `verify-runtime-sheets`（对 8099）

- Portrait：**8/8 PASS**（`turned:false`，stage `0,66,390,778`，`SHEET-4 100→305`）。
- Landscape：**12/13 PASS**；`SHEET-6` 得到 `blindRetarget:100`（未滚动），其余含 `SHEET-5 160`、`SHEET-7 100`、`SHEET-8 160` 均 PASS。

`SHEET-6` 调查（P3-1）：

- 对 Vite dev `5173` 同一 HEAD 代码：`SHEET-6 blindRetarget:160` PASS。
- 对 8099 production build：稳定 FAIL（两次不同 CDP 端口复现）。
- 用 `origin/main` 构建一份独立 production build（临时 worktree `/tmp/xcdl-base`，托管于 8100，API/静态代理回 8099）运行同一脚本：**同样 FAIL**，`blindRetarget:100`。该 base build 不含 `downloadDock`，因此失败与下载中心改动无关。
- 直接 DOM 诊断：8099 页面在设置弹层下方还残留一个 `display:block`、0×0 的 `.adm-popup.sheetPopup.gameMenu`；`openPopupScroller()` 从最后一个可见 popup 开始找，遇到这个无滚动容器的 popup 即 `return null`，不再回退到真正含 `.adm-tabs-content` 的 popup。5173 dev 下该节点不存在，故 PASS。
- 结论：这是既有测试/生产构建时序造成的 `SHEET-6` 脆弱性，不是 PR #135 引入的行为回归；不影响下载中心验收。记录为 P3。

## 4. 功能审计（用户可见需求 → 证据）

| 需求 | 证据 | 结论 |
| --- | --- | --- |
| 商店/运行时下载统一入队（52java、Flash、直链、J2ME、MRP、远程 SWF） | `Stores.jsx`/`J2MEPlayer`/`MrpPlayer`/`downloads.js` 代码路径；**未做真实 J2ME/MRP/Flash 端到端** | 部分验证 |
| 底部悬浮条：名称、百分比、已下载/总量、速度、暂停/取消 | `DOWN-1`/`DOWN-1b`/`DOWN-6` 验证名称、百分比、暂停/取消；**速度只存在于 `useSpeed` 代码，无自动检查** | 基本验证，速度缺证据（P3） |
| 暂停 / 继续 / 取消 | 单测 pause/resume/cancel；`DOWN-1`、`DOWN-3`；取消单测删除分块 | 已验证 |
| 失败重试 | 失败态保留 `failed` job，调用方再次 `start` 可从已存分块继续；UI 无「重试」按钮，靠「回到商城/重新打开游戏」文案 | 代码路径存在，无直接 UI/测试证据（P3） |
| 同一文档串行 / 避免抢带宽 | 单测 14；但绕过锁后该测试仍 PASS（见第 5 节） | 证据偏弱（P3） |
| 刷新保留字节 + 提示 | `DOWN-2` 真实 reload，IndexedDB 分块仍在；文案含进度与续传入口 | 已验证 |
| 重新打开后按 Range 续传 | `DOWN-3` `resumedStart === beforeReload` 且仅 1 次请求；服务端静态与两个代理 206 | 已验证 |
| 服务端不支持 Range / 200 / ETag 变化 → 清空重下并提示 | 单测 12（200 回退、`该来源不支持断点续传，已重新开始`）；服务端 `If-Range` 不匹配回 200；ETag 变化复用 200 分支 | 已验证（ETag 变化无独立单测） |
| IndexedDB 不可用/阻塞降级内存并提示 | 单测 11 覆盖 `storage_unavailable`；`DownloadTray` 显示降级文案；`storage_blocked` 仅代码路径 | 部分验证 |
| 配额不足明确失败、可取消/重试 | 单测 15 断言「本机存储空间不足」并保留 failed job | 已验证 |
| 完成后交付 Blob、删除分块 | `DOWN-4`（jobs=0/chunks=0）、`DOWN-5`（字节一致）、单测 1 | 已验证 |
| 浮层挂载在主页面与运行时 iframe | `App.jsx` 根节点与 `RuntimeFramePage` 均挂 `DownloadTray`；**未在 iframe 内浏览器验证** | 部分验证 |
| 启动/下载浮层锚定虚拟画布；强制旋转下不越界 | `BOOT-1/2` 真实几何；`BOOT-3` 在 390px 布局视口内 dock/panel/head 均不越界 | 已验证，但 BOOT-3 为合成 DOM（P3） |
| 服务端 Range：静态 + 两个代理 + OPTIONS | 8099 实测 + `download-range.test.ts` 5 条；OPTIONS 实测 | 已验证 |

无证据或证据不足的需求：**速度显示**、**失败重试的 UI 入口**、**iframe 内托盘**、**J2ME/MRP/Flash 真正经队列下载**。均不改变核心验收结论。

## 5. 测试强度

在 `/tmp` 复制 HEAD 的 `downloads.js`/`downloads.test.js` 做变体（未改 worktree）：

| 变体 | 预期 | 实测 |
| --- | --- | --- |
| `jobLockHeld()` 恒返回 `null`（去掉 `query()` 守卫） | 测试 15 失败 | **FAIL**，符合预期 |
| `acquireJobLock()` 直接返回 no-op（完全绕过 Web Locks） | 测试 14 失败 | **PASS**，不符合预期 |

因此：

- 测试 15（相同 clientId + 持锁拒绝）确实能守住 `query()` 守卫。
- 测试 14 **不能**证明锁串行化：去掉锁获取后仍通过，原因是两个 manager 共享同一 `gatedFetch` 的 `release`，测试中的释放时序把两次写入偶然串行化了。R3 对该测试的描述偏强（P3-2）。
- `DOWN-2`/`DOWN-3` 依赖真实浏览器 IndexedDB 与真实 reload，不是内存/合成持久化；删除持久化后这两个检查会失去分块而失败，强度合格。
- `BOOT-3` 仍是手工拼 `.downloadDock/.downloadPanel` 的 DOM，只验证 CSS 几何，不经过真实 `DownloadTray`（notice + bar + panel）。旧 `52vh` 的失败依据沿用 R2 实测（390×844 度量下 52vh≈439 > 390），本轮未重复构造旧 CSS。
- 仍缺仓库内回归：416 `bytes */N` + 分块组装、`content-encoding` 跳过 total、等待锁期间 abort、完整 LockManager（FIFO + signal + query + 返回值语义）、真实 IndexedDB 降级/配额路径、真实强制旋转下的 `DownloadTray`。

## 6. Findings

### [P3-1] `SHEET-6` 在 production build 上稳定失败，dev 通过；已确认 base 同样失败，非本 PR 回归 — `apps/web/verify-runtime-sheets.mjs:275`、`apps/web/src/rotated-scroll.js:57-73`

Trigger：对 8099（production build）运行 landscape `verify:runtime-sheets`；此时页面残留一个 0×0 的 `.adm-popup.sheetPopup.gameMenu`。
Call path：`SHEET-6` 把 `document.elementFromPoint` 指向 `#root` → `scrollerAt` 回退 `openPopupScroller` → 从最后一个可见 popup（gameMenu，无滚动容器）开始并 `return null`，不再尝试下层设置弹层。
Result：`blindRetarget` 保持 100，检查失败；下载中心本身无影响。
Evidence：HEAD@8099 FAIL、HEAD@5173 PASS、`origin/main` production build@8100 FAIL。
Fix：`openPopupScroller` 跳过 `getBoundingClientRect()` 为 0 或没有可滚动后代的 popup 并继续向前找，或只选择包含目标 sheet 的 popup；同时让 `SHEET-6` 先断言设置 sheet 是唯一顶层 popup。

### [P3-2] 测试 14 在完全绕过 Web Locks 后仍通过，不能防止锁回归 — `apps/web/src/downloads.test.js:214-245`

Trigger：删除 `acquireJobLock` 的实际锁获取（或未来改坏锁路径）。
Result：两个 manager 仍能完成同一 job，测试全绿；共享 `gatedFetch.release` 的调用时序掩盖了并发写。
Fix：为每个 response 使用独立的 gate/queue，或在测试中显式等待第二个 `fetch` 真正同时打开，再断言两个 writer 不会同时进入 `append`；更直接的是给 store 加写入序号断言。

### [P3-3] 速度显示与失败重试缺少自动证据 — `apps/web/src/DownloadTray.jsx:36-69、115-135`、`apps/web/verify-downloads.mjs`

Trigger：改动速度采样或失败态操作。
Result：`verify-downloads` 未断言「xx KB/s」出现；失败 job 的行只有「取消」，重试依赖「回到商城/重新打开游戏」文案，没有可直接点击的重试或对应测试。功能可按设计工作，但后续回归无保护。
Fix：在 DOWN-1 下载中采样并断言速度文本；为 failed job 增加显式「重试」按钮（调用 `start`/`resume`）并补一条浏览器检查，或明确把「重试 = 重新打开来源」写进 spec。

### [P3-4] R3 已记录的覆盖缺口仍然存在（不阻塞） — `apps/web/src/downloads.js:438-455`、`downloads.test.js`

- 416 `Content-Range: bytes */N` + 完整分块组装：只有临时探针，无仓库单测。
- `content-encoding` 响应不学习 `total`：无单测。
- 等待锁期间 pause/abort：仅 R3 临时探针。
- 完整 LockManager 契约（FIFO/`signal`/`query` 返回值）：测试 fake 各覆盖一半。
- 下载中途存储失效不降级（R3 P3-4 保留）：`append/size/blob` 仍未包 `degrade`。
- 强制旋转的下载中心仍只有合成 DOM 几何（R3 P3 保留）。

### [P3-5] J2ME / MRP / Flash 的端到端下载链路未验证 — integration

本轮只验证了队列模块、真实服务端 Range 和 Web 商店页面的下载托盘；未启动真实 J2ME/MRP 游戏或直链 SWF 走完「入队 → 暂停 → 刷新 → 续传 → 交给播放器」。`games/jar` 在本 worktree 为空（仅有 `.keep`），任务允许的 jar/vendor 冒烟未执行，避免留下临时资源。列为残余风险，不作为阻塞项。

无 P0、P1、P2。

## 7. 残余风险 / 未验证

- 无真实 Android / iOS 设备或 WebView；未做真机刷新续传。未验证 Android Chrome 的后台标签节流、Page Lifecycle frozen 下 Web Locks 释放时机。
- `host=rn` 原生商店下载仍只有「下载中…」，无进度；APK 原生下载不在范围。
- Web Locks 不可用时的回退只有心跳/client 规则；复制标签仍可能双写（会以「内容不完整」自愈重下），无运行时提示。
- 下载中途 IndexedDB 失效不降级（R3 P3-4）。
- 刷新后第一次下载必须在商城/游戏重新打开原条目才能安装/接续；下载托盘不会替调用方完成入库。
- `SHEET-6` 在 production build 上既有失败（P3-1）。
- 生产 `8080` 未触碰，仍运行旧代码；Service Worker 下新 `RUNTIME_VERSION` 的命中未验证。
- 52java / Flash 镜像的 416/压缩行为未逐一构造；本轮实测其 206/ETag 正常。
- 下载托盘在真实 iframe、真实强制旋转 + fullscreen 下的 notice/bar/panel 组合未端到端验证。

## Decision

- `pass`

自动测试、服务端静态与两个代理的真实 Range、真实浏览器刷新续传、下载托盘几何均通过。`SHEET-6` 的 landscape 失败经 dev / production / base-production 三方对照确认为既有 production-build 测试脆弱性，与本 PR 无关。剩余问题均为 P3（测试强度、速度/重试证据、J2ME/MRP/Flash 端到端、已知覆盖缺口），不阻塞合并。