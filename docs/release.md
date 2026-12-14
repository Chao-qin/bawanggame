# 发版、版本检测与公告

## 发版流程

1. 功能 PR 添加 `.changeset/*.md`，描述变更和版本级别（`patch`、`minor` 或 `major`）。
2. PR 合并到 `main` 后，`Version packages` workflow 自动创建或更新版本 PR；它运行 `pnpm release:version`，消费 changeset、更新 workspace package 的 `package.json.version`、同步根目录版本，并更新 `pnpm-lock.yaml`。
3. 合并版本 PR 后，从包含新版本字段的 `main` 提交创建匹配的 tag，例如根目录版本为 `1.1.0` 时执行 `git tag v1.1.0 && git push origin v1.1.0`。tag 与根目录 `package.json` 版本不一致时，`Android release` workflow 会直接失败。
4. workflow 构建签名 APK，并发布 GitHub Release，附件如下：

| 文件 | 用途 |
|---|---|
| `xiaochao-bawang-v1.1.0.apk` | 带版本号的安装包 |
| `xiaochao-bawang.apk` | 同一安装包的固定文件名副本；新版本公告没有下载地址时，客户端用 `releases/latest/download/xiaochao-bawang.apk` 兜底 |
| `xiaochao-bawang-site-v1.1.0.tar.gz` | 与 APK 同一次构建的 Web 静态站包（`pnpm pack` 的 `site-deploy/`） |
| `SHA256SUMS` | 以上文件的校验值 |

PR 和 `main` 的推送由 `CI` workflow 检查：版本字段、Web 构建、服务端与 Web 测试、服务端类型检查与构建、移动端类型检查与测试。

根目录 `package.json` 的 `packageManager` 固定为 `pnpm@10.20.0`。本地先运行 `corepack enable`，所有 CI 工作流也固定使用该版本。`pnpm-lock.yaml` 是依赖锁文件，不作为产品版本来源；产品版本以各 workspace 的 `package.json.version` 为准，Android tag 以根目录版本为准。

## 仓库需要的配置

| 类型 | 名称 | 说明 |
|---|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD` | 发版签名；缺任何一项发版都会失败 |
| Variable | `ANALYTICS_URL` | APK 和同次构建的静态站包的上报地址，填完整 HTTPS 接口地址（例如 `https://<域名>/collect`）；不填时默认 `https://frp-net.com:59352/collect`，填 `off` 关闭上报 |
| Variable | `NOTICES_URL` | APK 和同次构建的静态站包读取新版本与公告的地址，填完整 HTTPS 接口地址（例如 `https://<域名>/api/notices`）；不填时默认 `https://frp-net.com:59352/api/notices`，填 `off` 关闭 |

服务端运行时的环境变量（飞书、日志目录、公告后台等）见 `.env.example`、`docs/reporting.md` 和下文「版本检测与公告」，与打包无关。

未设置 `ANALYTICS_URL` 时，每次发版的 APK 与静态站包都向生产地址上报，测试用的发版也会写入生产表格；测试 tag 应先把变量设为测试环境地址或 `off`。客户端会发送不在游戏中的心跳，旧版服务端会拒收这类批次，所以**先部署服务端，再发布客户端**。

## 版本检测与公告

新版本弹窗和公告都由本项目的服务端提供（`GET /api/notices`），在 `#/admin` 管理页编辑和发布。服务端从 GitHub Releases 同步新版本，生成草稿，不会自动发布。

### 配置

| 位置 | 名称 | 说明 |
|---|---|---|
| 服务端环境变量 | `ADMIN_PASSWORD` | 后台密码。不设置时后台关闭：管理接口全部 404、不同步 GitHub、公开接口返回空结果。通过部署平台或 `.env` 注入，不要写进前端构建；改密码后已登录的会话全部失效 |
| 服务端环境变量 | `NOTICES_DIR` | 公告数据目录，默认 `.data/notices`（`notices.json`）；Docker 镜像为 `/app/.data/notices`，`compose.yaml` 挂了持久卷 `notices`。一个目录只供一个服务实例使用 |
| 构建变量 | `VITE_NOTICES_URL` | 完整地址时请求该地址，`off` 关闭，为空或不设置时网页请求同源 `/api/notices`（APK 没有自己的服务器，不设置时不检查）。规则与 `VITE_ANALYTICS_URL` 相同 |
| GitHub 仓库变量 | `NOTICES_URL` | 发版流程传给 `VITE_NOTICES_URL`，见上文「仓库需要的配置」 |
| 构建变量 | `VITE_SHARE_URL` | 可选。短链接口地址；`off` 关闭短链并回退长链接。网页默认同源 `/api/share-links`，APK 默认请求 `https://bawanggame.asia/api/share-links` |
| GitHub 仓库变量 | `SHARE_URL` | 可选。发版流程传给 `VITE_SHARE_URL`；不设置时 APK 使用生产短链接口 |
| 服务端环境变量 | `SHARE_DIR` | 短链映射目录，默认 `.data/share-links`（Docker 镜像为 `/app/.data/share-links`，Compose 挂了持久卷 `share-links`） |
| 服务端环境变量 | `SHORT_URL_ORIGIN` | 可选。新短链使用的站点源；留空时使用请求自身的源，生产 `bawanggame.asia` 自动映射到 `https://www.bawanggame.asia`。Android App Links 认领裸域，`/s/<code>` 留在浏览器后由服务端 302 进入游戏 |

后台的会话 Cookie 带 `Secure`，浏览器只在 HTTPS 或本机 `localhost` 上保存它，所以 `#/admin` 必须通过 HTTPS 或在服务器本机打开；用普通 HTTP 访问时能登录但会话保存不下来，页面会提示。同一 IP 1 分钟内输错 5 次密码会被锁 1 分钟；服务在反向代理后面时所有人可能共用一个 IP，输错过多会让所有人暂时无法登录（已登录的不受影响）。

**先部署服务端，再发布客户端**：新客户端读取 `/api/notices`，旧服务端没有这个接口，客户端会静默跳过。

### 发版到弹窗

1. 按上文「发版流程」改版本号、打 tag，workflow 发布 GitHub Release。
2. 服务端设置了 `ADMIN_PASSWORD` 时，启动 30 秒后同步一次，之后每 10 分钟一次；也可以在后台点「立即同步 GitHub」。新 tag 会生成一条「新版本」草稿：标题 `v<版本> 已发布`，正文为 Release 说明，下载地址为该 Release 的 `xiaochao-bawang-v<版本>.apk`。已有同版本记录时不会覆盖，后台的修改不会被冲掉。
3. 在后台编辑草稿：改发布说明（纯文本，按原样换行）；国内下载 GitHub 慢时可把下载地址改成镜像（仅 https）。发布前确认下载地址指向 `.apk` 文件：同步发生在 Release 上传安装包之前时，下载地址会是 Release 页面，之后的同步不会自动改正。
4. 点「发布」。客户端下次检查时弹窗；不想再推送时点「下线」。GitHub 上的最新 Release 仍是该版本时不要「删除」这条记录，否则下次同步会重新生成同一份草稿。

服务器访问不了 `api.github.com` 时，同步失败会显示在后台，可在后台手动「新建新版本公告」填写版本号。普通公告在后台新建，可选弹窗或顶部横幅、详情链接（仅 https）和有效期，同样要发布后才会出现。

### 客户端显示

客户端启动时检查一次，页面在前台时每 30 分钟一次，8 秒超时；失败时静默跳过，沿用本地保存的上次结果。

| 场景 | 显示 |
|---|---|
| APK，已发布的最新版本比安装包新 | 弹窗：发布说明、「下载新版安装包」（系统浏览器打开）、「知道了」 |
| APK，已是最新 | 不提示新版本 |
| 浏览器 | 弹窗：最新版本的发布说明、「下载 Android App」、「知道了」 |
| 弹窗公告 | 弹窗：标题、正文，有链接时显示按钮（默认「查看详情」，后台可改文案） |
| 横幅公告 | 顶部横幅，可关闭 |

同一时刻只弹一个：先新版本，再按发布时间从新到旧弹公告，关闭一个后再弹下一个；游戏中不弹，退出游戏后继续。关闭或点「知道了」后不再出现（本机只记最近 50 条；App 的页面存储每次启动都会换新，所以由 App 保存在自己的文件里，清除应用数据后会重新弹出）。公开接口只返回已发布、在有效期内的内容，最多 10 条公告；版本号按纯数字比较，不支持 `1.0.0-rc.1` 这类预发布后缀。

## 系统 WebView 内核

App 使用系统 WebView。页面的现代包按 ES2020 输出（至少需要 Chrome 80），polyfill 只覆盖最近两版浏览器，较旧内核可能缺少页面用到的 API，因此取 Chrome 87 作为保守门槛：内核低于 87 时，App 顶部提示用户去应用市场更新「Android System WebView」。用户点「知道了」后，本次运行内不再提示。
