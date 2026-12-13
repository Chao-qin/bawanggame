# 旧域名迁移提示与倒计时跳转

| 项目 | 约定 |
| --- | --- |
| 目标 | 旧域名继续可访问时，首页先说明已迁移，倒计时结束后跳到 `SITE_URL`；旧域名可以随时下线而不影响新域名。 |
| 范围 | 服务端（Nest 静态兜底 + nginx 分流）、`.env.example`、`compose.yaml`、`start.sh`。前端构建产物不变。 |
| 保留行为 | 新域名与其他未列出的 Host 行为完全不变；旧域名的静态资源、接口、`sitemap.xml`/`robots.txt` 与 404 仍按原规则响应；`LEGACY_HOSTS` 为空时任何 Host 都直接得到应用。 |
| 验收 | 旧域名 `GET /` 返回 200 的提示页（`no-store`、`noindex`、倒计时秒数可配）；`HEAD /` 无响应体；带查询串和 hash 访问时跳转后仍保留；新域名返回原应用；Docker 与裸 Node 两种运行方式行为一致。 |

## 配置

| 变量 | 说明 |
| --- | --- |
| `SITE_URL` | 新域名（完整 origin），既是跳转目标，也是 `sitemap.xml`/`robots.txt` 的规范地址。未设置时不提示，直接正常服务。 |
| `LEGACY_HOSTS` | 旧域名列表，逗号分隔；忽略大小写、空白和端口（`frp-net.com:59352` 与 `frp-net.com` 等价），支持带方括号的 IPv6 字面量。 |
| `LEGACY_REDIRECT_SECONDS` | 倒计时秒数，限定 1–30，默认 5。 |

## 判断方式

按请求的 `Host` 判断，不看来源 IP、路径或 Referer：同一个站点可以被多个域名、反向代理和隧道指向，只有 Host 能说明访客用哪个域名进来。

提示页由服务端返回，而不是前端路由。旧域名加载整个 SPA 才能跳转，会让迁移提示本身依赖应用资源；服务端页面只有一个响应，静态资源、接口都保持原行为，也便于缓存头写成 `no-store`。

## 两层一致

`nginx.conf` 先用 `$host` 和 `$uri` 两个 map 判断「旧域名 + 文档路径」，只把这种请求转到 Node（`start.sh` 根据同一个 `LEGACY_HOSTS` 生成 `/tmp/nginx/legacy-hosts.map`）；其他路径仍由 nginx 按静态文件直接返回，与线上域名完全一致。这样 nginx 不会把 `public/index.html` 直接发出去，而裸 Node（`pnpm start`、`deploy.sh`、测试）没有 nginx 参与，两层必须各自能独立工作。

两层用同一套归一化：忽略大小写、端口、首尾空白和末尾的一个点，只接受能渲染成裸 Host 的值（`[a-z0-9.-]+` 或方括号 IPv6）。nginx 不接受重复的 map key，所以 `start.sh` 写完前去重；Node 侧同样用 `Set` 去重并丢弃无法匹配的值，同一份配置在两层的判定一致。`nginx.conf` 依赖 `start.sh` 生成的 `legacy-hosts.map`，只渲染配置、不跑 `start.sh` 的自定义部署需要自行提供该文件。

## 为什么要提示页而不是 301

301 会被浏览器和中间缓存长期记住，迁移期的说明（新地址、收藏夹需要更新）就再也没有机会展示；提示页用 200 + 客户端跳转，可以随时改文案、改秒数或直接下线旧域名。提示页带 `noindex, nofollow` 和指向新域名的 `canonical`，旧域名不会和被迁移的目标重复收录。

## 退场

把旧域名从 `LEGACY_HOSTS` 删除，旧域名立刻恢复成普通站点；要彻底退场则停掉旧域名的 DNS 或隧道，无需再改代码。
