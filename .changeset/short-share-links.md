---
"@xiaochao/web": minor
"@xiaochao/server": minor
---

游戏分享支持短链：服务端新增 `POST /api/share-links` 与 `GET /s/:code`，短码持久化并幂等复用；游戏库「复制链接」优先复制短链，短链服务不可用时自动回退原来的长链接。Docker/nginx 增加 `/s/` 路由和 `SHARE_DIR` 持久卷，APK 通过 `VITE_SHARE_URL` 请求生产短链接口。
