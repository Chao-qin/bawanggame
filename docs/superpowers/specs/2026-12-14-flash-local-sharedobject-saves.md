# 本机 Flash 游戏自己的存档在二次进入后消失

## 目标

- 从 Flash 商城下载或从文件导入的 Flash 游戏，在游戏内保存的进度（Ruffle 的 SharedObject）在重新进入游戏后仍然存在。
- 本机 Flash 游戏与在线 Flash 游戏一样，可以使用模拟器存档槽备份和恢复自己的存档区。

## 原因

Ruffle 用 SWF 的 movie URL 生成 SharedObject 的 localStorage 键：

```text
<host>/<movie path>/<object name>
```

本机游戏此前用 `URL.createObjectURL(record.data)` 播放。`blob:` URL 每次启动都有新的随机 id：

```text
/http://127.0.0.1:8080/<random uuid>/SaveName
```

因此每次进入游戏，Ruffle 都在一个全新的、空的存档区读写；游戏自然看不到上一次的进度。这个键也不以页面 host 开头，模拟器存档槽无法识别它，所以本机游戏的存档槽此前被禁用。

## 设计

- 本机游戏改用 Ruffle 的 `load({ data, swfFileName })`，直接传 `ArrayBuffer`，避免在 JS 堆里再复制一份 SWF。`load_data` 以页面 URL 的目录和 `swfFileName` 构造 movie URL，不再带随机 id。
- `localFlashName(record.id)` 生成稳定、可读、单段的虚拟文件名：`local-flash-<record id>.swf`。同一记录每次启动得到同一路径，不同记录互不冲突。
- `flashSaveScope(game)` 给出存档路径段：在线游戏是 SWF 文件名，本机游戏是虚拟文件名。模拟器存档面板用它读取/写入本机游戏的存档区。
- 本机游戏启动时清理旧版本留下的 `/<origin>/<uuid>/<name>` blob 存档键。这些键的随机 id 已被丢弃、永远读不到，只会占满同一 origin 的 localStorage 配额。
- 本机游戏卸载时删除它的 Ruffle 存档区和该游戏的模拟器存档槽；卸载界面明确提示会删除存档。
- 移除“本机 Flash 游戏没有稳定存档名，存档槽不适用”的限制。

## 兼容性

- 在线 Flash 游戏仍用原 URL 播放，存档键不变。
- 旧版本用 `blob:` URL 写下的存档键带有已不可考的随机 id，无法安全映射回具体游戏；更新后首次启动本机游戏会删除这些不可达的键，用户需要在游戏内重新存档一次。新存档从此稳定保留。
- 本机游戏的存档身份是安装记录的 id。卸载会删除存档；重装或从游戏库备份恢复会得到新 id，旧进度不会自动接续。Flash 存档槽目前没有导出入口；需要保留进度时不要卸载。
- 在线商店版本与本机下载版本使用不同的 movie 路径（`/flash/<file>` 与 `local-flash-<id>.swf`），两者的游戏内存档互不相通。

## 验收

- `node --test apps/web/src/runtime/flash-saves.test.js`：本机虚拟名稳定，存档区按整段文件名匹配，旧 blob 键只清理当前 origin 的不可达项。
- `pnpm verify:flash-local-save`：浏览器中导入一个会写 `SharedObject` 的 SWF，首次进入写到 `host/local-flash-<id>.swf/SaveTest`；模拟器存档槽能读出该键；离开再进入后仍是同一个键和同一个值。
- `pnpm verify:runtime-saves`：在线 Flash 游戏的模拟器存档槽保存/读取不回退。
- `pnpm test:web`、server 测试、`pnpm typecheck`、`pnpm build` 通过。
