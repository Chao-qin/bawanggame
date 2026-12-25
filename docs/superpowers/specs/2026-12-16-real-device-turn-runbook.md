# 真机与公网 TURN 验收手册（#177）

> 这份手册只做一件事：把“只能在真实设备/公网主机上完成”的验证变成可重复的命令，而不是口头结论。

## 1. 公网 TURN

### 1.1 部署

在目标主机上准备：

- 一个玩家可达的公网 IPv4（`TURN_IP`）。
- 放行 `3478/tcp`、`3478/udp`、`49160-49200/udp`。
- 如果经过云厂商 NAT/安全组，确认三组端口都映射到运行 coturn 的主机。

```bash
cd /path/to/xiaochao-bawang
TURN_SECRET="$(openssl rand -hex 32)" \
TURN_IP=<公网IP> \
TURN_URL="turn:<公网IP>:3478,turn:<公网IP>:3478?transport=tcp" \
docker compose --profile turn up -d
```

应用侧同时设置 `TURN_URL` 与 `TURN_SECRET`，让 `/__ice` 返回短时凭据。

### 1.2 先看配置是否完整

```bash
TURN_SECRET=... TURN_IP=203.0.113.10 TURN_URL=turn:203.0.113.10:3478 \
  docker compose --profile turn config >/dev/null && echo config-ok
```

### 1.3 真正走中继的验证

```bash
VERIFY_BASE_URL=https://<站点域名>/ pnpm verify:turn
```

或显式指定凭据（不经 `/__ice`）：

```bash
TURN_URL="turn:<公网IP>:3478,turn:<公网IP>:3478?transport=tcp" \
TURN_USER=<短期用户名> TURN_PASS=<短期密码> \
VERIFY_BASE_URL=https://<站点域名>/ pnpm verify:turn
```

通过标准：

```json
{
  "ok": true,
  "message": "relay-ok",
  "localType": "relay",
  "remoteType": "relay",
  "protocol": "udp",
  "relay": { "a": 2, "b": 2 }
}
```

`ok:false` 时看 `error`：没有 TURN、`ice=new`、`relay=0/0` 分别对应凭据、SDP/候选、端口/NAT 问题。

本地已用 coturn 4.6.2 + 局域网 IP 实测同一脚本通过（relay/relay，UDP，DataChannel `relay-ok`）。

## 2. 真实 Android

前提：`adb devices` 能看到设备（不是模拟器）。

```bash
adb devices
adb install -r ~/Downloads/xiaochao-v2-signed.apk
adb shell am start -n com.xiaochao.bawang/.MainActivity
```

逐项记录：

- [ ] 冷启动 3 次，无闪退；`adb logcat -d | grep -i "FATAL EXCEPTION"` 为空。
- [ ] 导入一个 JAR/SWF，杀进程重开，游戏仍在。
- [ ] 玩 10 分钟：屏幕常亮、音频正常、切后台再回来不重载。
- [ ] 全屏 / 旋转到横屏 / 返回竖屏，工具栏和键盘不遮挡画面。
- [ ] 存档：保存、退出、重进、读取；读档前快照存在且可回滚。
- [ ] 云备份入口按设计隐藏（静态宿主无 `/__sync`）。
- [ ] 系统返回键：游戏中先问退出；大厅返回不退出应用。
- [ ] 键盘弹出时输入框可见，不压住底栏。

证据：`adb shell screencap` 截图、`adb logcat` 片段、设备型号与系统版本。

## 3. 真实 iPhone / iPad

Safari 打开 `https://<站点域名>/`：

- [ ] 安全区：刘海/底部横条不遮挡顶栏和底栏。
- [ ] 音频：首次点击后有声；静音开关、来电中断后能恢复。
- [ ] 添加到主屏幕，standalone 打开，导航与全屏正常。
- [ ] 旋转；下拉刷新；侧滑返回不误触游戏退出。
- [ ] 存档/导入文件：文件选择器可用，导入后有覆盖预览。
- [ ] 分享卡：生成并保存 PNG，相册可见。

证据：设备型号、iOS 版本、逐项截图/录屏。

## 4. 结论写法

只有同时满足以下条件才能写“真机验证通过”：

- 真实设备型号与系统版本；
- 每一项的通过/失败与截图或日志；
- 失败项有 issue 号；
- 公网 TURN 有 `verify:turn` 的 `ok:true` 输出。

模拟器、Playwright WebKit 的结果只能写成“模拟环境通过”，不能替代真机结论。