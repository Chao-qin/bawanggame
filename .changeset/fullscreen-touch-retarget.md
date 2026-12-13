---
"@xiaochao/web": patch
---

修复横屏全屏下弹层仍不能滑动：部分浏览器在全屏时把触摸事件的 target 重定向到全屏元素 `#root`，`orientation.js` 现在也映射这类事件，`rotated-scroll.js` 会在全屏根元素作为 target 时按映射点或最上层的弹层找到滚动容器。新增全屏重定向触点的浏览器回归检查。

