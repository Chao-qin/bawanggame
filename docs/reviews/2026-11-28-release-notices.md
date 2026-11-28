# 新版本弹窗与公告后台 验收

交付分支 `feat/release-notices`，实现基于 `096ef50`，提交前 rebase 到 `origin/main`（`d269434`）。设计见 [新版本弹窗与公告后台设计](../superpowers/specs/2026-11-28-release-notices-design.md)。

## 改动

- 服务端新增公告模块 `apps/server/src/notices/`：`NOTICES_DIR/notices.json` 原子写存储；公开接口 `GET /api/notices`；`/api/admin/*` 管理接口（签名 Cookie 会话、常数时间比对密码、同 IP 失败 5 次锁 1 分钟、写操作要求 JSON 且 `Origin` 与 `Host` 一致）；未设置 `ADMIN_PASSWORD` 时管理接口全部 404、不同步、公开接口返回空结果；GitHub Releases 同步（启动 30 秒后一次，之后每 10 分钟），新 tag 生成草稿，已有版本不覆盖。
- Web：公告改从本项目服务器读取（`VITE_NOTICES_URL`，规则同 `VITE_ANALYTICS_URL`）；弹窗逐个出现（先新版本，再弹窗公告），横幅公告沿用原样式；关闭记录本地保存最近 50 条；游戏中和键盘测试页不弹窗；`#/admin` 按需加载，APK 内只提示用浏览器打开。Service Worker 不再缓存同源 `/api/*`。
- APK 宿主：关闭过的公告 ID 由宿主保存在应用文件中（`dismissed-notices.json`），通过注入桥传给页面，避免每次启动端口变化导致页面存储丢失、弹窗重复出现。
- 删除 `announcements.json` 与 CI 中对它的检查；`android-release.yml` 注入 `VITE_NOTICES_URL`（仓库变量 `NOTICES_URL`，默认生产地址）；Dockerfile、compose.yaml、`.env.example`、`docs/release.md` 补充配置与发版步骤。

## 审查与修复

实现、验证、冷审与修复均由 Workflow 子 agent 完成，模型 `anthropic/claude-opus-5-5`；reviewer 只读，不继承实现上下文。每轮按 diff review、feature audit 顺序完成全部 pass 后才启动 fixer。

| 轮次 | 发现 | 裁决 |
|---|---|---|
| R1 diff | P2：并发登录请求在读取请求体前都通过了锁定检查，可绕过 5 次失败限制。P2：分支落后 `origin/main`，`App.jsx` 冲突。P3：设计文档未纳入跟踪 | 并发绕过已修复（读完请求体后、比对密码前再查一次锁，新增 12 路并发用例，去掉二次检查时用例失败）；设计文档已纳入；分支同步需先提交，留给主 Agent |
| R1 feature | P3：后台删除的同步草稿在下一次同步时重新出现；同步早于 APK 上传时下载地址停留在 Release 页面 | 记录，`docs/release.md` 写明：GitHub 最新 Release 仍是该版本时用「下线」而非「删除」；发布前确认下载地址指向 `.apk` |
| R2 diff | P1：Service Worker 缓存了 `/api/admin/*` 与 `/api/notices`，后台列表在每次修改后显示旧数据。P2：分支落后（延续 R1）。P3：发版流程注释仍写着读取 `main` 上的 `package.json` | P1 已修复：同源 `/api/` 请求不经过缓存，新增 `sw.test.js`（对 `origin/main` 的 `sw.js` 失败）；注释已更新 |
| R2 feature | P2：APK 每次启动资源服务端口变化，页面存储随之丢失，关闭过的弹窗再次出现。P3：另一处注释仍把固定文件名 APK 描述为应用内下载地址 | 已修复：宿主保存关闭记录（见上）；注释已更新 |
| R3 diff | P2：分支落后 `origin/main`，`App.jsx` 冲突（延续 R1、R2） | 由主 Agent 提交后 rebase 解决，见下 |
| R3 feature | 无 | pass |

R3 diff 唯一的 P2 是分支同步问题，按规则子 agent 不能提交或 rebase。主 Agent 提交后 rebase 到 `origin/main`，按 reviewer 给出的解决方式处理唯一冲突：保留 `<DesktopSiteNotice />` 及其导入，其后是本分支的 `{!adminPage && <UpdateNotices popups={!playing && !keyboardTest} />}`。`Dockerfile`、`mobile-ui.css` 自动合并。随后按 reviewer 指定的标准验证：`git diff origin/main --stat` 只有本任务的 35 个文件，测试、类型检查与构建全部通过（见下）。按规则 R3 后不开启第四轮，该冲突解决未经冷审复核。

## 实际验证

Rebase 后在任务 worktree 中执行（rebase 后先按锁文件 `pnpm install --frozen-lockfile`，补齐上游新增的 `wabt`，锁文件未变）：

- `pnpm build`、`pnpm typecheck`、`pnpm mobile:typecheck`：退出 0。
- `pnpm test`：服务端 12 个文件、71 项通过；Web 与运行时 233 项通过、0 失败（此前 `main` 上失败的 `keyboard/layouts.test.js`「T9 halves」在当前基线通过）。
- `pnpm --filter @xiaochao/mobile test --maxWorkers=4`：通过。
- 本地服务（端口 18735，临时 `NOTICES_DIR`）：`GET /api/notices` 200，带 `Access-Control-Allow-Origin: *` 与 `Cache-Control: no-cache`，初始为空；登录 204；新建并发布弹窗公告后接口返回该条，且只含公开字段；跨源 `Origin` 写请求 403；首页 200；`/collect` 预检 204。
- 本地 Chromium 打开首页：公告弹窗出现，正文按纯文本显示，按钮「知道了」。

Rebase 前 Workflow 的验证（基线 `096ef50`）：未设密码时管理接口全部 404 且不写数据目录；密码错误 401，同 IP 5 次失败后 429（含正确密码）、其他 IP 不受影响；Cookie 属性 `HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=43200`；`text/plain` 与表单写请求 415；重复版本 409、非法输入 400、未知 ID 404；公开接口 `release` 取数字比较的最大版本（`1.10.0` 高于 `1.2.0`），排除草稿、下线、未开始与已过期内容；GitHub 404 时同步返回无错误；浏览器中新版本弹窗（「下载 Android App」「知道了」）→ 公告弹窗（「查看详情」「知道了」）依次出现，刷新后不再出现，下线后接口不再返回该公告；Service Worker 控制页面时发布与下线立即反映到下一次请求，CacheStorage 中没有 `/api/` 条目。

## 链路检查

| 模块 | 输入 | 转换 | 输出 | 结论 |
|---|---|---|---|---|
| GitHub 同步 | `releases/latest` | 去掉 `v`，无同版本记录时建草稿，下载地址取 `xiaochao-bawang-<tag>.apk` | `notices.json` 草稿 | 单测通过；真实 tag 未验证 |
| 管理接口 | 后台表单 JSON | 校验字段、状态流转 | `notices.json` | 接口与单测通过；后台页面的写按钮未在浏览器中点击 |
| 公开接口 | `notices.json` | 已发布、有效期内；最大版本；去掉内部字段 | `/api/notices` | 通过 |
| Web 弹窗 | `/api/notices` | APK 比较构建版本；关闭记录合并本地与宿主 | 弹窗队列、横幅 | 浏览器通过；APK 路径仅单测 |
| APK 宿主 | 页面消息 `notices.dismissed` | 顺序写入应用文件 | 注入桥 `dismissedNotices` | 单测通过；真机未验证 |

## 残余风险

- 未做真机或模拟器验证：APK 内的新版本弹窗、「下载新版安装包」打开系统浏览器、关闭记录跨启动保留，只有单测覆盖。
- 后台页面的保存、发布、下线、删除、立即同步按钮未在浏览器中点击（写操作通过 curl 调用接口验证）。
- 没有真实 Release，同步只在线验证了 404 情况。
- 登录限流按连接地址计数：经 frp 转发时所有客户端可能共用一个地址，有人连续输错会让所有人 1 分钟内无法登录（已有会话不受影响）。
- 退出只清除 Cookie，复制出去的会话值在过期前仍有效（无状态会话的设计取舍）。
- 后台 Cookie 带 `Secure`，必须通过 HTTPS 或 `localhost` 访问。
- 国内从 GitHub 下载 APK 可能较慢，可在后台改成镜像地址；服务器无法访问 `api.github.com` 时需手动新建新版本公告。
- 部署顺序：先部署服务端（设置 `ADMIN_PASSWORD`、挂载 `NOTICES_DIR` 持久卷），再发布客户端。
