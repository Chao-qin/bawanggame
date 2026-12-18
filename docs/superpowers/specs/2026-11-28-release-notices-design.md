# 新版本弹窗与公告后台设计

## 1. 目标

| 项 | 内容 |
|---|---|
| 目标行为 | 打 tag 发版后，服务端从 GitHub Releases 同步出一条「新版本」草稿；管理员在后台编辑发布说明后发布，用户打开网页或 App 时弹窗显示版本说明和下载链接。普通公告也在后台增删改、发布和下线，可选弹窗或顶部横幅。 |
| 修改范围 | 服务端新增公告模块（存储、公开接口、管理接口、GitHub 同步）；Web 端改为从本项目服务器读取公告，新增弹窗与 `#/admin` 管理页；发版流程、部署配置与文档。 |
| 不可破坏 | 现有 tag 发版产物（APK、站点包、SHA256SUMS）；上报 `/collect`；WebView 内核提示；页面在无网络或公告接口失败时正常使用。 |
| 验收标准 | 见第 8 节。 |

此前版本号与公告从 GitHub `main` 分支的 `package.json`、`announcements.json` 读取，只在 APK 内提示新版本，且没有后台。项目尚未发过版，没有需要兼容的已安装客户端，因此直接替换，删除 `announcements.json` 及 CI 中对它的检查。

## 2. 架构

```
GitHub Releases ◄── ReleaseSync（启用后台时：启动 30 秒后一次，之后每 10 分钟；后台「立即同步」）
                        │ 新 tag → 新建 kind=release 的草稿
                        ▼
                    NoticeStore（NOTICES_DIR/notices.json，原子写，无数据库）
                        ▲                         │
管理员 ── #/admin ── /api/admin/*（Cookie 会话） │
                                                  ▼
浏览器 / APK ─────────────────────────────── GET /api/notices（公开）
```

服务端为单实例（与上报模块相同），一个 `NOTICES_DIR` 只供一个实例使用。

## 3. 数据模型

`notices.json` 为数组，每项：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 服务端生成的随机 ID |
| `kind` | `release` \| `announcement` | 新版本或普通公告 |
| `title` | string | 1–80 字 |
| `body` | string | 纯文本，0–4000 字，客户端按原样换行显示，不解析 HTML/Markdown |
| `url` | string? | 仅 `announcement`，仅 `https://` |
| `version` | string? | 仅 `release`，去掉前缀 `v` 的数字版本（如 `1.1.0`），同一版本只有一条 |
| `download_url` | string? | 仅 `release`，仅 `https://`；默认取该 Release 的 `xiaochao-bawang-v<版本>.apk` 资源地址，后台可改成镜像 |
| `display` | `popup` \| `banner` | `release` 固定 `popup` |
| `status` | `draft` \| `published` \| `archived` | 草稿 / 已发布 / 已下线 |
| `start` / `end` | string? | 可选 ISO 时间，有效期 |
| `created_at` / `updated_at` / `published_at` | string | ISO 时间（UTC） |

## 4. 接口

### 4.1 公开接口

`GET /api/notices`，响应头 `Access-Control-Allow-Origin: *`、`Cache-Control: no-cache`：

```json
{
  "v": 1,
  "release": { "id": "…", "version": "1.1.0", "title": "v1.1.0 已发布", "body": "…", "download_url": "https://…", "published_at": "…" },
  "notices": [ { "id": "…", "title": "…", "body": "…", "url": "https://…", "display": "popup", "published_at": "…" } ]
}
```

- `release`：已发布的 `release` 中版本号最大的一条，没有时为 `null`。
- `notices`：已发布、在有效期内的 `announcement`，按发布时间新到旧，最多 10 条。
- 不返回草稿、已下线和内部字段。

### 4.2 管理接口

全部位于 `/api/admin/`。未设置 `ADMIN_PASSWORD` 时一律 404，且不启动同步。

| 方法与路径 | 说明 |
|---|---|
| `POST login` `{ "password" }` | 正确返回 204 并设置会话 Cookie；错误 401；同一 IP 1 分钟内失败 5 次后 429，持续 1 分钟 |
| `POST logout` | 204，清除 Cookie |
| `GET session` | 已登录 204，否则 401 |
| `GET notices` | `{ notices: [全部状态], sync: { last_sync_at, last_error } }` |
| `POST notices` | 新建（`kind` 必填；`release` 须带 `version`，且同版本不能已存在，否则 409），状态为 `draft`，返回该条 |
| `PUT notices/:id` | 修改可编辑字段（`title` `body` `url` `download_url` `display` `start` `end`），返回该条 |
| `POST notices/:id/publish` | 发布，写入 `published_at` |
| `POST notices/:id/archive` | 下线 |
| `DELETE notices/:id` | 删除 |
| `POST releases/sync` | 立即同步，返回 `{ created: [版本…], last_error }` |

- 会话 Cookie `xiaochao_admin`：`HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=43200`，内容为过期时间加 HMAC-SHA256 签名，密钥由 `ADMIN_PASSWORD` 派生（改密码即全部失效，重启不失效）。浏览器只在 HTTPS 或 `localhost` 上接受 Secure Cookie，所以后台需要通过 HTTPS 或本机访问。
- 密码按常数时间比较。
- 防 CSRF：写操作要求 `Content-Type: application/json`；带 `Origin` 时必须与请求 `Host` 一致。
- 输入校验失败返回 400，不存在的 ID 返回 404。

## 5. GitHub 同步

- 请求 `https://api.github.com/repos/Chao-qin/bawanggame/releases/latest`（`Accept: application/vnd.github+json`，通用 `User-Agent`，不需要 token），10 秒超时。404 表示尚无 Release，不算错误。
- 返回的 `tag_name` 去掉 `v` 后，若没有同版本的 `release` 记录，则新建草稿：标题 `v<版本> 已发布`，正文为 Release 正文（截断到 4000 字），下载地址为名为 `xiaochao-bawang-<tag>.apk` 的资源地址，缺失时用 Release 页面地址。
- 已有同版本记录（无论状态）时不覆盖，管理员的编辑不会被冲掉。
- 失败记入 `last_error`，下一周期重试；不影响公开接口。

## 6. 客户端

### 6.1 地址

`VITE_NOTICES_URL`（构建时）：完整地址时请求该地址；`off` 关闭；为空或未设置时请求同源 `/api/notices`。与 `VITE_ANALYTICS_URL` 的规则一致。APK 发版流程用仓库变量 `NOTICES_URL`，未设置时默认 `https://frp-net.com:59352/api/notices`（域名迁移后已改为 `https://bawanggame.asia/api/notices`，见 `docs/release.md`）。

### 6.2 检查时机

启动时请求一次，页面在前台时每 30 分钟一次；8 秒超时，失败静默跳过并沿用本地缓存的上次结果。

### 6.3 显示规则

| 场景 | 行为 |
|---|---|
| APK，`release.version` 大于构建时写入的版本 | 弹窗：标题、发布说明、「下载新版安装包」（`download_url`，系统浏览器打开）、「知道了」 |
| APK，已是最新 | 不弹新版本 |
| 浏览器 | 弹窗：`release` 的标题与发布说明，按钮「下载 Android App」与「知道了」 |
| `display=popup` 的公告 | 弹窗：标题、正文，有 `url` 时显示按钮（默认「查看详情」，后台可配 `link_text`） |
| `display=banner` 的公告 | 顶部横幅（现有样式），可关闭 |

- 同一时刻只弹一个：先新版本，再按顺序弹公告；关闭一个后再弹下一个。
- 「知道了」或关闭后按 ID 记在本地，不再出现；只记最近 50 条。
- 正文按纯文本显示，保留换行。
- 关闭时仍是第 6.2 节的检查节奏，不因关闭立即重新请求。

### 6.4 管理页

`#/admin`，按需加载（不进首屏包）；在 APK 内不显示入口，访问时提示在浏览器中使用。功能：登录 / 退出、公告列表（按状态分组，显示类型、版本、状态、时间）、新建 / 编辑表单（第 4.2 节的可编辑字段）、发布 / 下线 / 删除（删除需二次确认）、「立即同步 GitHub」及上次同步结果。

## 7. 配置与部署

| 位置 | 名称 | 说明 |
|---|---|---|
| 服务端环境变量 | `ADMIN_PASSWORD` | 后台密码；不设置则后台关闭。通过部署平台或 `.env` 注入，不进前端构建 |
| 服务端环境变量 | `NOTICES_DIR` | 公告数据目录，默认 `.data/notices`；Docker 为 `/app/.data/notices`，需持久卷 |
| 构建变量 | `VITE_NOTICES_URL` | 见第 6.1 节 |
| GitHub 仓库变量 | `NOTICES_URL` | APK 读取公告的完整地址 |

部署顺序：先部署服务端，再发布客户端。发版流程不变：改 `package.json` 版本号并合并，再在该提交上打 tag。

## 8. 验收标准

1. 未设置 `ADMIN_PASSWORD` 时，管理接口全部 404，不发起 GitHub 请求，公开接口返回空结果。
2. 登录：密码错误 401；连续失败触发 429；登录后 Cookie 属性符合第 4.2 节；未登录访问管理接口 401；跨源写请求被拒绝。
3. 同步：模拟 GitHub 返回新 tag 时生成一条草稿，下载地址为带版本号的 APK；重复同步不新增、不覆盖已编辑的内容；404 不报错。
4. 公开接口只返回已发布且在有效期内的内容，`release` 为最大版本，不含内部字段。
5. 客户端：APK 版本较旧时弹出新版本弹窗，已最新时不弹；浏览器弹出发布说明与「下载 Android App」；弹窗依次出现；关闭后不再出现；接口失败不影响页面。
6. 管理页在浏览器中完成：登录 → 新建公告 → 发布 → 首页弹窗出现 → 关闭后刷新不再出现 → 下线后接口不再返回。
7. 原有发版产物、上报与 WebView 提示不变；`pnpm test`、服务端类型检查、Web 构建通过（与本任务无关、在 `main` 上已失败的用例除外，须注明）。

## 9. 已知限制

- 从 GitHub 下载 APK 在国内可能很慢或失败，可在后台把下载地址改为镜像。
- 同步要求服务器能访问 `api.github.com`；不能访问时可在后台手动新建新版本公告。
- 单管理员、单实例；没有操作日志。
- 版本号按纯数字比较，不支持预发布后缀。
