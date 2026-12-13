# 模拟器存档与本机游戏备份

## 背景

四个问题来自同一轮反馈：

1. 横屏（`orientation.js` 把 `#root` 旋转 90°）时，游戏内设置等弹层无法用触摸滚动。
2. Flash 横屏游戏启动时，播放器左侧（旋转后的页面上方）露出一条舞台色/潮汐色的竖条。
3. 用户在 Java / 冒泡游戏里主动点「退出游戏」后，还会再问一次「退出当前游戏？」。
4. 网页和 App 更新/重装后，本机安装的游戏和游戏进度是否会丢失；当前缺少模拟器级别存档。

## 结论与方案

### 1. 横屏弹层滚动

根因有两层：

- antd-mobile 给每个 top/bottom `Popup` 的 0×0 包装层写了内联 `touch-action: none`。它是弹层内容的祖先，会阻止弹层自己的滚动容器接管手指。站内只有 `.sheetPopup` 覆盖过它，`RuntimeSheet` 没有。
- 页面被旋转 90° 后，弹层的“竖直”方向在屏幕上变成水平方向。即使浏览器接受手势，`pan-y` 也只在原布局坐标里成立，真实设备上不可靠。

修复：

- `mobile-ui.css` 统一把 `.adm-popup` 的 `touch-action` 覆盖为 `pan-y`；旋转态下为 `pan-x pan-y`。
- 新增 `rotated-scroll.js`：只在 `html[data-forced-rotation='cw']` 下，对 popup 内的竖直滚动容器接管触摸拖动，按旋转后的布局坐标移动 `scrollTop`；水平列表优先保留自己的手势。
- 回归检查：`apps/web/verify-runtime-sheets.mjs`（`pnpm verify:runtime-sheets`），横屏和竖屏各跑一遍。

### 2. 启动时左侧竖条

`.playerStage` 在横屏被 `--runtime-toolbar-strip` 让出一条 56px 的工具栏区，而启动/失败遮罩只覆盖 stage。遮罩旁边的 strip 显示播放器底图，形成接缝。修复：`RuntimeStatus.jsx` 给播放器加 `runtimeStarting` / `runtimeFailed` 时，`mobile-ui.css` 用 `::after` 把整个播放器表面涂成 `--ui-stage`，遮罩和工具栏仍在其上。

> 后续修正（PR #126）：`--runtime-toolbar-strip` 本身已删除。横屏舞台现在只保留安全区，游戏在屏幕正中；工具栏浮在舞台上方，启动时隐藏，折叠态固定在顶部居中。启动/失败标志现在加在 `body`（`body.runtimeStarting` / `body.runtimeFailed`），避免 React 重渲染 `.player` 的 className 时被抹掉；`::after` 仍作为启动/失败时铺满播放器的兜底层。

### 3. 游戏自己退出不再确认

`App.jsx` 里工具栏返回走 `requestBack`（先确认），而运行时自己调用的 `onExit` 现在直接走 `onBack`。Java / 冒泡游戏内的「退出游戏」不再弹二次确认；工具栏「返回大厅」仍保留确认，避免误触。

### 4. 本机游戏在更新/重装后的命运

- 网页更新、APK 覆盖安装：页面 origin 不变（APK 的本地服务端口保存在应用文件里，见 `apps/mobile/src/host/fixedPort.ts`），`localStorage` / IndexedDB 保留，已安装游戏和存档**不会**消失。
- 卸载重装、清除站点数据：操作系统会清空 WebView / 浏览器的 origin 存储。页面无法阻止，这是平台行为。

可交付的修复：**本机游戏备份**。

- `local-backup.js` 把一个 tab 的本机游戏（J2ME JAR / Flash SWF）导出为单个 JSON（`xiaochao.local-games`，二进制 base64）。
- 游戏库标题栏的「备份」下载该文件；「添加」文件选择器同时接受 `.json` 备份，导入时逐款恢复，已安装的计为重复。
- 打包 App 里 WebView 不会自己处理 `a[download]`，所以页面通过新的 `files.share` host 能力调用 Android 系统文件选择器（SAF，`ACTION_CREATE_DOCUMENT`），由用户选择保存位置（Downloads/云盘/SD 卡），重装应用后仍在；iOS 写进缓存后打开系统分享面板保存到「文件/云盘」。旧版 App 没有 `files.share` 或 SAF 不可用时退回 Downloads 路径写和分享面板。
- 备份只包含“游戏本体”；J2ME 存档槽有自己的导出，三个运行时的统一「存档」页负责其余进度（见下）。

### 5. 模拟器级别存档

设置面板新增「存档」tab（`EmulatorSavesPanel.jsx`），对三个运行时使用同一套交互：保存当前进度、列出存档、读取、删除。读取会重启游戏，让运行时的启动流程应用存档。

| 运行时 | 存档内容 | 自动持久化 | 读档 |
| --- | --- | --- | --- |
| J2ME | 现有 `runtime/j2me/saves.js` 的 RecordStore + 存储卡文件快照 | 已有（RMS/文件落盘） | `Saves.restore(key)` 写 pending，重启后应用 |
| 冒泡（MRP） | 新增 `MrpSaves`：vmrp 虚拟文件系统快照，排除预载的游戏/平台/字库 | 新增：写文件后 1.5s 自动备份到「自动备份」槽，启动时先恢复 | pending 槽在 `preRun` 中、游戏运行前写回 |
| Flash | 新增 `flash-saves.js`：Ruffle SharedObject 所在的 localStorage 区（按 host + SWF 文件名限定；目录里的 Flash 游戏） | Ruffle 自己写 localStorage | 写回存档区，重挂载 Flash 播放器 |

MRP 的快照上限 32 MiB；超过时保留已收集的文件并记录实际大小，避免把整个页面存储配额吃满。MRP 和 J2ME 在游戏自己退出前会等待一次文件系统 flush（有 1.5 s 上限），避免“刚存档就退出”丢掉最后写入。

## 验收

- `pnpm verify:runtime-sheets` 横屏、竖屏均通过：弹层可滚动，启动遮罩覆盖整个播放器。
- `pnpm test:web` 覆盖 `rotated-scroll`、`flash-saves`、`local-backup` 的单元测试。
- 浏览器手工/脚本验证：
  - Flash：写入保存区 → 存档 → 修改 → 读档 → 值恢复，播放器重载，面板再次可用。
  - J2ME：存档槽 +1；读档后 pending 被应用、槽数 +1（自动备份）且游戏重新启动。
  - MRP：写入文件 → 存档 → 删除文件 → 读档 → 文件恢复；不建槽时自动备份在重新进入游戏后恢复。
  - 游戏内主动退出：直接回大厅；工具栏返回仍弹确认；Java 存储卡文件和冒泡自动备份在退出前落盘。
  - 本机 Flash 游戏导出备份 → 清空 IndexedDB → 导入备份 → 游戏回到列表。
- 未验证：iOS/Android 真机上的触摸滚动手感、真实卸载重装（需要设备）、APK 里的 SAF/分享保存路径（需要重新打 APK 并在真机确认），以及 MRP 游戏的长时间运行。
- **已知限制**：本机导入的 Flash 游戏由 `blob:` 临时地址加载，Ruffle 的 SharedObject 键名没有稳定名字，因此这些游戏的「存档」tab 显示说明而不提供槽位；目录里的 Flash 游戏正常。要让本机 SWF 也支持，需要把它们从稳定的同源 URL 提供（需要服务器/宿主配合），不在本次范围。
- **已知限制**：MRP/Flash 的存档槽只存在于本机 IndexedDB，「游戏库备份」只备份游戏本体；存档槽没有导出/导入。面板已明确提示重装前先用「备份」保留游戏本体，槽位随卸载/清除站点数据一起清空。
