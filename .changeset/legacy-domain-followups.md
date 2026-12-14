---
'@xiaochao/server': patch
---

旧域名迁移提示的边界修复：非法端口不再让提示页返回 500（`requestUrl` 回退到固定 base，Host 端口归一化与 nginx 1.22 一致）；方括号 Host 只接受 IPv6 字面量，与 `start.sh` 生成的 nginx map 保持一致；`SITE_URL` 与请求 Host 相同时不再产生自跳转循环；`@node` 转发归一化后的 `$host`，absolute-form 请求不会让两层判断不一致。发版 workflow 的默认上报/公告地址从旧域名 `frp-net.com:59352`（自签证书，WebView 会拒绝）改为 `https://bawanggame.asia`。
