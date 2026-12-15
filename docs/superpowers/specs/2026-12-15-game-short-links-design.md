# 游戏分享短链

> 状态：R1 实施
> 关联兼容项：CMP-03、CMP-04（旧分享链接/App Links 必须继续可用）
> 目标：游戏库「复制链接」生成可分享的短链，而不是把带 `name/src/id/url/code` 的长路由整段发给对方。

## 1. 问题

当前分享链接由 `shareRoute()` 生成，`Library.jsx` 直接把绝对地址写进剪贴板：

```text
https://bawanggame.asia/#/play/j2me/%E4%BB%99%E5%89%91.jar?tab=j2me&name=%E4%BB%99%E5%89%91&src=store&id=12
```

名字越长、来源参数越多，链接越长，社交平台和二维码场景不友好；但短链不能破坏现有的自愈能力（接收方没有游戏时按 `src` 下载安装）。

## 2. 方案

采用站点自身的短链路径 + 服务端映射表：

```text
https://bawanggame.asia/s/7Kd2Qm
        │ 302
        ▼
https://bawanggame.asia/#/play/j2me/...?tab=j2me&name=...&src=store&id=12
```

- 短码与完整路由的映射保存在服务端 JSON 文件中，服务重启后仍可解析。
- 同一个完整路由重复分享返回同一个短码（幂等），避免同一游戏生成大量不同短链。
- 客户端短链接口失败、超时或被禁用时，继续复制原来的长链接；分享功能不因短链服务不可用而失败。
- 旧长链接、桌面快捷方式、Android App Links、`xiaochao://` 不受影响。

### 2.1 为什么不用无状态编码

把整段路由压缩进短码确实不需要存储，但 SWF 直链、中文游戏名仍会明显变长，且无法做统一的失效/审计控制。映射表只存公开的游戏路由，不涉及用户数据，容量和风险都可控。

## 3. 服务端

### 3.1 路由校验

新增纯函数 `normalizeShareRoute(input)`：

- 只接受 `/play/<kind>/<file>`，`kind` 限定 `j2me|flash|maopao|local-revival`。
- 查询参数只保留 `tab/name/src/id/url/code`；出现 `local` 或其他参数直接拒绝。
- `src` 限定 `jar|store|flash|swf|bundled|mrp`，短链必须带可恢复来源。
- `id` 为 1–8 位数字；`code` 为 1–64 位字母数字/连字符；`url` 必须是 http(s)；`name` 最多 120 个字符；整条路由最多 2048 个字符。
- 重新序列化为规范顺序，保证同一路由的短码稳定，也杜绝开放重定向（服务端只跳转到自己拼出的 hash 路由）。

### 3.2 存储

`ShareLinkStore`：

- 文件 `SHARE_DIR/share-links.json`，数组 `{ code, route, created_at }`。
- 原子写入，串行化修改；损坏文件保持原样并报错，不静默清空。
- 最多保留 10000 条，超出时淘汰最早创建的记录。
- 短码使用 7 位 Crockford Base32（去掉 `I/L/O/U`），冲突时重试。

### 3.3 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/api/share-links` | JSON `{ "route": "/play/..." }`，返回 `{ code, route, url }` |
| `GET/HEAD` | `/s/:code` | 302 到 `<站点源>/#<route>`；未知短码返回可读的 404 页面 |

- 写接口只接受 `application/json`；校验 `Origin` 与请求 Host 一致，或来自本机 `localhost/127.0.0.1`（APK WebView 页面源）。允许这些来源的 CORS 预检。
- 每个客户端每分钟最多创建 60 条新短链，超出返回 429；已有短码的相同路由直接返回，不占用该额度。打开游戏菜单会预取短链，所以额度按「浏览菜单」而不只是「点击复制」的真实量级设置；仍避免被当作公开写入接口刷满。
- 跳转响应 `Cache-Control: no-store`；404 页面 `noindex`。
- 公开接口 CORS 不允许携带凭据。

### 3.4 站点源

抽出 `requestOrigin(req)` 复用于 SEO 与重定向：优先 `SITE_URL`/`RENDER_EXTERNAL_URL`，否则使用可信的 `X-Forwarded-Proto` + Host。短链返回的 `url` 使用 `shortOrigin(req)`：`SHORT_URL_ORIGIN` 显式配置优先；未设置时使用请求源，但生产 App Links 裸域 `bawanggame.asia` 自动映射为 `https://www.bawanggame.asia`。这样漏配环境变量也不会让旧 APK 抢走短链，自托管域名仍保持自身源。

短链刻意使用 App Links 未认领的 `www` 主机：已安装 APK 的 launch parser 只认 `#/play/...`，无法解析 `/s/<code>`；若短链落在 `bawanggame.asia`，旧 APK 会把页面抢进应用并停在大厅。`www` 上的 `/s/<code>` 留在浏览器，302 后进入 `#/play/...`，旧 APK 也能继续使用。新 APK 的 manifest 同时把 https filter 限定为 `path="/"`（站内路由都在 hash 里），不再认领 `/s/`。

## 4. 客户端

新增 `apps/web/src/short-links.js`：

- `shareApiUrl()`：`VITE_SHARE_URL` 为完整地址时使用；浏览器同源 `/api/share-links`；本机/打包宿主（`localhost`、`127.0.0.1`、`?host=rn`）使用 `PUBLIC_SITE_URL + '/api/share-links'`。
- `createShortLink(route)`：2.5 秒超时、`credentials: 'omit'`，只接受 http(s) 返回地址；任何失败返回空串。

`Library.jsx` 的 `shareGame` 先显示「正在生成短链接…」，成功复制短链并提示，失败则无感回退长链接。

### 4.1 剪贴板写入（2026-12-15 修复）

首版先复制长链接，等接口返回后再写一次短链。第二次写入已经离开点击的用户激活窗口，iOS Safari 和部分 WebView 会拒绝，剪贴板里留下长链接；页面却按接口成功显示了短链提示。修复后：

- `warmShortLink(route)`：游戏菜单打开时预取短链，同一路由复用同一个请求/结果；失败后删除缓存，下次分享重试。
- 预取结果保留 24 小时；超过后重新向服务端确认，避免长开页面一直复制已被存储淘汰或丢失的短码。
- 复制时若短链已就绪，只写入短链，不再先写长链接。
- 短链仍在请求时，用 promise-backed `ClipboardItem` 把这一次点击的写入留给短链；浏览器不支持时立即复制长链接，避免第二次写入被拒。
- 短链接口失败、超时或复制被拒时仍回退长链接；后一次分享继续使前一次失效（`stale`）。

## 5. 部署

- `Dockerfile`：`SHARE_DIR=/app/.data/share-links`，创建可写目录。
- `compose.yaml`：暴露 `SHARE_DIR`，挂载命名卷 `share-links`。
- `nginx.conf`：`/s/` 与 `/api/` 一样代理到 Node。
- `apps/web/vite.config.js`：开发代理 `/s`。
- `android-release.yml`：为 APK 注入 `VITE_SHARE_URL`，默认生产地址；服务端允许 APK 的本机源跨域创建短链。

## 6. 验收

- 单元测试：路由校验、短码解析、幂等、持久化、容量淘汰。
- HTTP 测试：创建、跳转、未知短码、跨域拒绝、非法参数、限流。
- Web 测试：同源/跨域 API 地址选择、成功解析、失败回退空串。
- 冒烟：构建后启动服务，`curl` 创建短链并 `curl -I` 验证 302；浏览器中复制链接得到 `/s/`。
- 回归：`pnpm test`、`pnpm typecheck`、`pnpm build`、`pnpm verify:direct-links`（旧链接仍可用）。
- 未验证：真实社交平台展开、二维码识别、APK 真机分享（无真机时明确标注）。

## 7. 残余风险

- 短链数据在无持久卷的部署（如 Render 免费实例）会随重启丢失；此时短链失效，但旧长链接仍可用。
- 短链服务不可用时客户端会回退长链，用户不会得到错误提示（仅提示文案不同）。
- 旧 APK 仍生成旧长链接；打开新短链时依赖 `www` 主机不被旧 APK 认领，浏览器 302 后进入新路由。该行为需在 Android 真机确认。
- `www.bawanggame.asia` 必须与主站由同一服务端提供；更换域名或自托管短链主机时，需要设置 `SHORT_URL_ORIGIN`。
- 存储中单个损坏条目会被跳过，但整个 JSON 文件损坏时短链接口仍返回 503；客户端回退长链，不影响分享。
- 经平台代理（如 Cloudflare）进入时，`CF-Connecting-IP` 仅在 loopback nginx 对端被信任为限流键；其他代理拓扑下可能退化为共享 IP 桶。
