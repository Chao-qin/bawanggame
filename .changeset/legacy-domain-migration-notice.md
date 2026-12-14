---
'@xiaochao/server': minor
---

旧域名迁移提示：`LEGACY_HOSTS` 列出的域名访问首页时返回迁移说明，倒计时（`LEGACY_REDIRECT_SECONDS`，默认 5 秒）后跳到 `SITE_URL`，保留原查询串和 hash。新域名与其他 Host 行为不变，旧域名的接口、静态资源和 404 仍按原规则响应；列表为空时所有 Host 直接得到应用。Docker 中的 nginx 用同一份列表分流，裸 Node 运行同样生效。
