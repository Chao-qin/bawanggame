# 键盘系统整理验收

基线 `bff97c9`，交付分支 `feat/keyboard-system-overhaul`。设计见 [键盘系统整理](../superpowers/specs/2026-11-28-keyboard-system-overhaul-design.md)。

## 审查与修复

独立冷审均使用 `anthropic/claude-opus-5-5`，reasoning low，只读，上下文不超过 300k。本会话未接入 OpenCode，未能按 AGENTS.md 优先使用免费 OpenCode 模型。R1 按 diff、feature audit、validation 顺序全部完成后才开始修复。

| 轮次 | 发现 | 裁决 |
|---|---|---|
| R1 diff | P2：T9 画布方向轮盘在「顺时针 / 逆时针 90°」时与经典键盘方向相反（测试只测了左右镜像，镜像自反看不出来）。P3：同一测试缺口；运行时清理时触屏键位适配器被删但没有通知，复用的画布键盘可能留着上一局的键位 | 已修复：轮盘每个方位按 `visualDpad(方位)` 取槽位，与 `touchpad.js` 一致，补 rotate-cw 测试；`cleanup.js` 删除适配器后派发空的 `xiaochao:touchlayout` |
| R1 feature | P2：改绑数字键时只移除 `Digit5`，字符写法 `5` 还留在原动作上，去重后的表格把同一个键显示在两个动作下。P3：游戏内「清除」「恢复为全局映射」后冲突提示不消失；旧 J2ME 映射迁移后该游戏不再跟随全局映射（状态行已标明「本游戏使用单独的映射」，可一键恢复，按设计接受） | 已修复：引擎抓键、`setKeyboardBinding` 与大厅 `bindControl` 都连同另一种写法一起移除，补测试；清除、恢复时清空提示。迁移行为记录为设计取舍 |
| R1 validation | 通过。P3：横屏时设置面板是居中 560px，不是满宽（沿用原有面板样式，可滚动，无横向溢出） | 记录，不改 |
| R2 diff | 通过，仅 P3：「清除」一个没有手柄绑定的动作也把手柄映射标成本游戏自有；抓键进行中运行时换了控制器，界面仍显示等待 | 已修复：清除时没有可删的绑定就不改动、不标自有，补测试；控制器更换时取消等待 |
| R2 feature | 通过，仅 P3：旧 J2ME 映射迁移时数字键的字符写法留在原动作；切换「横屏左右互换」连竖屏浮空位置也清空；游戏加载中打开「键盘」页签时触屏键位编辑区可能为空（取决于渲染时序） | 前两项已修复，补测试；第三项记录：适配器在 `forGame` 返回后同步赋值，React 的 effect 在其后执行，未能复现 |
| R3 diff | 通过，仅 P3：迁移旧 J2ME 映射时若 localStorage 写入失败（配额满、隐私模式），旧副本仍会被删除 | 记录，后续处理（只在存储异常时出现） |
| R3 feature | 通过，仅 P3：游戏已有自己的映射时，旧 J2ME 映射直接删除不合并；旧面板改键时已同步写入完整的自有映射，实际不丢键 | 记录，按设计接受 |

结论：`pass`。R3 后无 P0/P1/P2，剩余 P3 已记录。

## 实际验证

- `node --test --test-concurrency=4 apps/web/src/*.test.js apps/web/src/keyboard/*.test.js apps/web/src/runtime/*.test.js runtime/j2me/*.test.mjs`：127 项通过（含此前在 main 上就失败的 T9 竖屏下排功能键坐标用例，已修正浮点误差）。
- `vite build`：通过。
- `apps/web/verify.mjs`（无头 Chrome，开发服务器）：`RESULT PASS`；J2ME、MRP 段因本机无游戏固件跳过。
- 浏览器 390×844 / 844×390：键盘页两种视图无横向溢出；Flash 游戏顶栏 3 个按钮；设置面板页签切换；实际按键抓取 J→A 再 J→B 出现冲突提示并保存 `{"keyboard":{"KeyJ":"b"}}`；清除、恢复为全局映射正确；横屏左右互换后方向轮盘在右。
- 运行时脚本 URL 带 `v=20261128-1`（改动前浏览器缓存的旧引擎缺少新接口，已通过升版本解决）。

## 残余风险

- 真实 J2ME / MRP 游戏内的 T9 键位效果（数字顺序、轮盘朝向、功能键改派）只由单测覆盖，本机无游戏固件。
- `verify.mjs` 中 J2ME「设置 → 模拟器」页签检查未运行（需要 `VERIFY_J2ME_FILE`）。
- Android APK、WebView 返回键与真机未验证。
- 设置面板打开时按 Android 返回键不会先关面板（与 main 相同，非本次引入），未在真机确认。
- 游戏自己的映射不再合并之后新增的默认键（原本的合并会让被移走或清除的键复活），属于有意的取舍。
