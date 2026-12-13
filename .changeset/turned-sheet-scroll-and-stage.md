---
"@xiaochao/web": patch
---

修复横屏回退页面里弹层仍然滑不动：Android Chrome 每个监听器拿到的 Touch 是新对象，`orientation.js` 写在 Touch 上的坐标不会传到文档级滚动监听；旋转页面的弹层拖动改用不会被重映射的 `screenX`。横屏舞台不再为工具栏预留左侧竖条，启动/失败遮罩覆盖整屏并隐藏工具栏，游戏回到屏幕正中。
