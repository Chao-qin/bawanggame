# 按键方案、手柄震动、主题与列表三态 设计

## 任务契约

目标行为：

1. **手柄震动**：虚拟机发出的震动（J2ME `Display.vibrate`、Nokia `DeviceControl`、MRP `mr_startShake`）传到已连接的手柄；没有手柄时用手机震动。可在「键盘」页开关、调强度、试震。
2. **按键方案**：多套方案，维度为「游戏类型（必选）× 游戏（可选，空 = 该类型所有游戏通用）× 横竖屏（可选）」。一个虚拟按键可有多个触发，每个触发可以是组合键。方案还带屏幕键盘的显示与样式，从而区分「手柄玩」「触屏玩」「键盘玩」。
3. **游戏内快捷切换**：顶栏键盘按钮打开快捷面板：切换方案、显示/隐藏屏幕键盘、直接改当前方案的映射、为本游戏新建方案。首页「键盘」页管理全部方案。
4. **首页顶部**重新设计；右上角「键盘 / 桌面 / 主题」统一为一组操作。
5. **主题**：跟随系统 / 深色 / 浅色 / 复古掌机，首页右上角切换，本机保存，游戏内外一致。
6. **列表三态**：J2ME、冒泡、Flash、Flash 商城、52java 商城统一加载 / 出错（可重试）/ 空；全部有搜索；全部有分页。
7. **设置面板穿帮**：游戏内设置面板滚动时，内容从标题/页签上方露出的问题消失。

不可破坏：J2ME 帧同步输入、触屏按键零额外延迟、旧的全局/单游戏映射（升级后自动迁移成方案，不丢）、Flash 未绑定按键直达 Ruffle、返回键与退出确认、APK 内嵌环境、五个页签的路由与文案、`apps/web/verify.mjs` 既有冒烟检查的语义。

验收：`pnpm build`、`pnpm test`、`pnpm typecheck`、`pnpm mobile:typecheck`、移动端宿主测试通过；浏览器里走完「新建方案 → 游戏内切换 → 组合键触发 → 主题切换 → 五个列表三态与分页 → 设置面板滚动」。真机与真实手柄不在本机能力内，列入残余风险。

## 契约一：输入引擎（`runtime/j2me/input-mapping.js`）

控制（control）字符串：键盘 `event.code` 或 `event.key`；`button:N`、`axis:N:+/-`；屏幕键 `screen:<action>`（屏幕上的虚拟键本身也能当触发键）。
触发表 `triggers`：`{ [action]: string[][] }`，外层是「任一满足即可」，内层是「同时按住」的组合，长度 1–3。

```js
InputMapping.family(name)            // { actions, defaults: { keyboard, gamepad, triggers } }；triggers 由默认表推出，含 5 / Digit5 两种写法
InputMapping.normalizeTriggers(family, value)  // 丢掉未知动作、空组合、超长组合；组合内去重、排序；同一动作内去重
InputMapping.create({ ... })         // 启动时读 root.__XIAOCHAO_INPUT_PROFILE__?.triggers，没有则用旧的单游戏 / 全局 / 默认表
controller.triggers()                // 当前触发表副本
controller.setTriggers(triggers)     // 换表：先释放所有按住的动作，不写存储
controller.captureChord(onDone, onChange?) // 收集按下的控制，全部松开后 onDone(controls[])；onChange(controls[]) 实时回显；
                                           // 收集期间按键与屏幕键都不进游戏；captureChord 时已按住的控制不算
controller.cancelCapture()
controller.legacyBindings()          // 旧的单游戏映射 { keyboard?, gamepad? }，没有则 null（含 J2ME 旧 keymap 迁移来的）
controller.dropLegacyBindings()      // 删除旧的单游戏映射
controller.hasGamepad(), press/release/repeat/destroy/family/actions/pollGamepads 语义不变
window 事件 'xiaochao:inputcontroller'  // create 与 destroy 之后派发，供 React 感知控制器出现/消失
```

保留 `keyboardBindings()` / `gamepadBindings()`（单键触发的扁平视图，`phoneActionOf` 用）；旧的单键 capture / set / clear / reset API 在没有调用方后删除。

组合规则：

- 每个触发在其组合全部按住时成立；若有一个成立的触发是它的严格超集，它被压住。
- 控制同时是更长组合的一部分且自己有单键触发时，单键触发延后 60ms；60ms 内组合成立则单键不发；60ms 内松开则补发一次「按下+松开」（间隔至少 34ms）。不属于任何组合的控制零延迟。
- 组合触发后，被它严格包含的单键和更短的组合都不再触发，直到它们自己的某个控制松开重按；按住 A 反复点 B 可反复触发 A+B。
- 屏幕键默认等价于 `screen:X → X`；表里若有 `screen:X` 的单键触发则以表为准。没有任何含 `screen:X` 的触发时走原来的直通路径（零延迟、不进解析器）。
- 失焦、隐藏、断开手柄、换表、销毁都要释放全部动作并清计时器。
- Flash 里只属于组合的键盘键照常进游戏，只有完成组合的那一下不进。Shift+8 / Shift+3 是 * / #，除非组合里带 Shift。

## 契约二：震动（`apps/web/src/runtime/rumble.js`）

```js
readRumble() / writeRumble(patch)   // localStorage 'xiaochao.rumble.v1'：{ enabled: true, strength: 0.4|0.7|1（默认 0.7）, keys: false, phone: true }
RUMBLE_EVENT = 'xiaochao:rumble'
startRumble(ms, { level = 1 })      // 有支持震动的手柄 → vibrationActuator.playEffect('dual-rumble')（>5000ms 分段续发），
                                    // 旧接口 hapticActuators[0].pulse；没有 → phone 开启时走宿主 / navigator.vibrate
stopRumble()
rumbleSupport()                     // { connected: boolean, rumble: boolean, names: string[] }
testRumble()
installRumble(win)                  // win.__XIAOCHAO_RUMBLE__ = { start(ms, level), stop() }，供内核与 MRP 调用；iframe 与主窗口都装
```

内核与 MRP 只调 `window.__XIAOCHAO_RUMBLE__`，不存在时退回 `navigator.vibrate`。`keys` 打开时，手柄触发的按键也给一次短震（由引擎的 `options.onGamepadPress` 或等价挂点通知）。退出游戏、页面隐藏时停止。APK 宿主的 `haptic` 消息增加游戏震动类型，允许长时长与停止，按键震动仍限制 8–40ms。

## 契约三：方案存储（`apps/web/src/keyboard/schemes.js`，纯函数 + localStorage）

```js
SCHEMES_KEY = 'xiaochao.input.schemes.v1'   SCHEMES_EVENT = 'xiaochao:schemes'
scheme = { id, name, runtime: 'j2me'|'maopao'|'flash', game: string|null, gameName: string, orientation: 'portrait'|'landscape'|null,
           triggers, keypad: { visible: boolean|null, style: string|null } }   // null = 跟随「键盘」页全局选择
store  = { version: 1, schemes: [], active: { [slot]: schemeId } }             // slot = `${runtime}|${game}|${orientation}`
listSchemes / saveScheme / removeScheme / duplicateScheme / matchingSchemes({ runtime, game, orientation })
resolveScheme({ runtime, game, orientation })   // 本游戏手动选过且仍匹配的 → 本游戏自己的方案（指定方向的优先，同级取最早创建）→ 该类型的默认方案 → 内置默认
selectScheme(context, id)                       // 不限方向的方案，选一次两个方向都生效
setDefaultScheme(id, on) / isDefaultScheme(scheme)  // 通用方案显式设为该类型的默认；新建、编辑方案都不会改变正在用的方案
addChord(id, action, chord, defaults)           // 录制结果写回录制开始时的方案；超过 12 种按法返回失败
templates(runtime)   // 内置：默认（键盘+手柄+触屏）、手柄（隐藏屏幕键盘）、触屏（只用屏幕键盘）、键盘（隐藏屏幕键盘）
```

每个 runtime 永远有一个内置默认方案 `builtin:<runtime>`，可编辑、可恢复、不可删除；旧的 `xiaochao.input.v1.global.<family>` 首次读取时成为它的内容。旧的单游戏映射在该游戏启动、拿到控制器后迁移为「<游戏名>（原单独映射）」方案。localStorage 写失败时返回失败并在界面提示，不静默丢。

`game` 用 React 侧 `game.file`（本机 JAR 加 `local:` 前缀），不用内核的 gameId。

React 侧 `useActiveScheme({ runtime, game, orientation })` 解析方案、设 `window.__XIAOCHAO_INPUT_PROFILE__`、在控制器出现或方案变化时 `setTriggers`；方案的 `keypad` 作为覆盖层，不写回全局 prefs。

## 契约四：主题令牌

`html[data-app-theme="dark|light|retro"]`（不要用 body 的 `data-theme`，J2ME 在用）。`apps/web/src/theme.js`：`readTheme() / writeTheme(id) / applyTheme() / installTheme() / useTheme()`，`localStorage 'xiaochao.theme.v1'` = `system|dark|light|retro`，同步 `<meta name="theme-color">`，其他文档靠 `storage` 事件同步。

令牌：保留现有 `--ui-*`，新增 `--ui-accent-ink`（强调色上的文字）、`--ui-accent-soft`（选中底色）、`--ui-success`、`--ui-overlay`、`--ui-shadow`、`--ui-display-font`。所有组件只用令牌，不写死颜色；游戏画面舞台与屏幕键盘保持深色，顶栏与面板跟随主题。

## App 固定端口（`apps/mobile/src/host/fixedPort.ts`）

网页存储按源（含端口）隔离，App 首次启动在 20000–29999 选一个端口存到 App 文件，以后一直用它；Android 的静态服务器在端口被别的进程占用时也报告成功，所以每次启动用一次性文件核对。端口这次拿不到就临时换一个，不改存下的端口。App 内不注册 service worker，首页每次启动重新取。

## 可写范围

| 线 | 文件 |
|---|---|
| A 引擎与震动 | `runtime/j2me/**`、`runtime/mrp/mrp-runtime.js`、`apps/web/src/runtime/{rumble,haptics,loadScript,cleanup}*`、`apps/mobile/**` |
| B 方案与游戏内面板 | `apps/web/src/keyboard/**`、`apps/web/src/runtime/**` 中除 A 以外的文件、`App.jsx` 的 `Player` 函数与其 import、`mobile-ui.css` 中 `.runtimeSheet`…`.bindingTable` 段 |
| C 首页、主题、列表 | `App.jsx` 其余部分、`main.jsx`、`theme.js`、`components/**`、`admin/admin.css`、`mobile-ui.css` 其余、`uno.config.js`、`index.html`、`verify.mjs` |

## 分工以外的规则

不加依赖；只测行为不变量；不提交构建产物（`runtime/j2me/bld` 是仓库跟踪的内核产物，改内核时随之提交）；改动 `runtime/` 下脚本要升 `RUNTIME_VERSION`（由 A 线升到 `20261128-4`）。
