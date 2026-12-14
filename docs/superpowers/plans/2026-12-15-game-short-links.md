# 游戏分享短链实现计划

对应 spec：`docs/superpowers/specs/2026-12-15-game-short-links-design.md`

## 任务拆解

1. **服务端纯逻辑**
   - `apps/server/src/shares/share-route.ts`：`normalizeShareRoute`、`shareCode` 生成。
   - `apps/server/src/shares/share-store.ts`：持久化、幂等、容量淘汰。
2. **服务端 HTTP**
   - `apps/server/src/shares/shares.module.ts`：`POST /api/share-links`、`GET /s/:code`、CORS、限流、404 页面。
   - `apps/server/src/common/site-origin.ts`：抽出 `requestOrigin`，SEO 复用。
   - `apps/server/src/app.module.ts`：注册模块（放在 Assets 兜底之前）。
3. **客户端**
   - `apps/web/src/short-links.js` 与测试。
   - `apps/web/src/components/Library.jsx`：先短链后回退。
4. **部署配置**
   - `Dockerfile`、`compose.yaml`、`nginx.conf`、`apps/web/vite.config.js`、`android-release.yml`、`.env.example`、`render.yaml`。
   - `SHORT_URL_ORIGIN`：短链写在 `www` 主机，避开已安装 APK 的 App Links；新 APK manifest 只认领 `path="/"`（路由都在 hash 里）。
5. **文档与发版**
   - `.changeset/short-share-links.md`（minor）。
   - `docs/release.md` 补充短链配置。
6. **验证**
   - `pnpm --filter @xiaochao/server test`
   - `pnpm test:web`
   - `pnpm typecheck`
   - `pnpm build`
   - 本地服务 HTTP 冒烟（创建 / 302 / 404 / 预检）
   - `pnpm verify:direct-links`（需可用 Chrome）
7. **交付**
   - 提交、推送、创建 PR、冷启动 review、修复、合并。
   - 重建 Docker 镜像并重启 `xiaochao-bawang-web-1`。
   - 版本 bump、tag、推送 tag。

## 验收命令

```bash
cd ~/work/project/xiaochao-bawang-wt-short-share-links
pnpm --filter @xiaochao/server test
pnpm test:web
pnpm typecheck
pnpm build
PORT=18090 NOTICES_DIR=$(mktemp -d) SHARE_DIR=$(mktemp -d) SITE_URL=http://127.0.0.1:18090 pnpm start
```
