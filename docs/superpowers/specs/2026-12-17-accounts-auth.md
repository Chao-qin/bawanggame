# 账号：用户名 + 密码

2026-12-17。替代「只有设备 token」的临时方案：玩家用**用户名 + 密码**注册和登录，换设备后还是同一个账号。

## 1. 模型

- 一个账号：`id`（`u_` + 20 位）、昵称、头像、**用户名**、**密码哈希**、`created_at`/`updated_at`、若干会话。
- 用户名：3–20 位，`a-z0-9_`，大小写不敏感，存储为小写；客户端和服务端用同一套规则（`auth-validation.js` / `account.ts`）。
- 密码：8–128 个字符（按字符数，不 trim，允许空格）；服务端用 **scrypt + 每账号随机 salt**，编码为 `scrypt$<salt>$<key>`；校验用 `timingSafeEqual`。
- 会话：登录/注册返回 bearer token（24 字节随机，base64url）。服务端只存 **SHA-256 哈希**，每个账号最多保留 8 个会话（新登录取代最旧）。退出登录只删除当前会话。
- 身份：`identity.js` 优先用账号 id。登录后游戏圈作者、存档归属都指向同一个 `user_id`。

## 2. 接口（`/api/account`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `register` | `{username, password, name?, avatar?}` → 201 `{user, token}`；用户名占用 409 `username_taken`；每 IP 5 次/小时 429 `too_many_accounts` |
| POST | `login` | `{username, password}` → 200 `{user, token}`；失败 401 `bad_credentials`；同 IP / 同用户名 10 次失败/10 分钟 429 `too_many_attempts` |
| POST | `logout` | bearer → 200，删除该会话 |
| POST | `claim` | bearer + `{username, password}`，给旧的设备账号补上用户名密码；已有用户名 409 |
| GET | `me` | bearer → `{user}`；缺失/失效 401 |
| PATCH | `me` | bearer + `{name?, avatar?}` → `{user}` |

`publicAccount` 绝不返回密码或任何 token 哈希。旧的 `token_hash` 单会话记录在读取时迁移成 `token_hashes`，旧 token 继续有效。

## 3. 客户端

- **首启欢迎页**（`components/Welcome.jsx`）：昵称 + 用户名 + 密码 + 头像 → 注册；「先逛逛」作为游客；「已有账号？去登录」直达账号页。
- **账号页**（`components/LoginPage.jsx`，`#/login`）：登录 / 创建账号两个页签；已登录时显示账号卡 + 账号信息（用户名、密码已设置、注册时间、登录设备、云备份）与「退出登录」；旧的设备账号显示「设置用户名和密码」表单（claim）。登录/注册/claim 的错误显示在对应字段下方，并高亮该字段。
- **启动校验**：`App` 在挂载时调用 `refreshAccount()`；401 会清掉本地 token，网络失败则保留本地缓存。
- **资料页**（`components/ProfilePage.jsx`）：顶部身份卡只显示头像、昵称、`@用户名`（游客显示「还没有登录 · 换设备会变新游客」）和存档/已用空间；游客卡内直接给「登录 / 注册」。身份卡下先放账号设置与同步码云备份，再放游戏与收藏；不再展示本机 ID、同步码徽标或重复的账号行。
- **资料编辑**（`components/ProfileEditPage.jsx`）：昵称 + 头像；已登录时预览卡显示 `@用户名`，游客只显示加入时间；不展示本机 ID。
- 游戏圈仍以本机身份发帖；登录后身份 id 变成账号 id，之后的新帖跟随账号。

## 4. 迁移

- 旧设备账号没有用户名密码：保留原 token 可继续用；进「账号与登录」用 `claim` 补用户名密码，会话不丢。之后可在别的设备用用户名密码登录同一个 `user_id`。
- 游客（从未创建账号）：资料只在本机；随时可以注册或登录，登录后资料以账号为准。

## 5. 验证

- 服务端单测：`apps/server/test/account.test.ts`（密码哈希/校验、用户名/密码规则、会话上限、旧记录迁移、公开字段）。
- 客户端单测：`apps/web/src/auth-validation.test.js`。
- 接口冒烟（curl）：注册 201、重复 409、错密码 401、登录 200、`me` 200、PATCH 200、logout 200、logout 后 `me` 401、旧 token `claim` 后仍有效。
- 界面冒烟（390px）：首启注册 → 账号卡 → 退出 → 错密码提示 → 正确登录。

## 6. 已知边界

- 没有找回密码、邮箱/手机验证、注销账号；忘记密码只能换账号（下一步）。
- 没有会话过期/刷新；会话只在退出时删除。
- 限流存在进程内存里，重启清零；多实例部署要换成共享存储。
- 账号 API 允许 `Access-Control-Allow-Origin: *`（bearer 无 cookie，但仍建议收敛到站点源）。