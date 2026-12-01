---
'@xiaochao/server': patch
---

Docker 镜像里由 nginx 直接返回静态资源（带长缓存、ETag 校验和预压缩），Node 只处理接口、WebSocket 与目录；服务端在 nginx 之后仍按真实访问者的地址做蓝牙就近房间和后台登录限流。
