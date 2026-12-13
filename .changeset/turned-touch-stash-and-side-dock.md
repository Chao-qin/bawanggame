---
"@xiaochao/web": patch
---

再修横屏弹层滚动：`orientation.js` 现在把映射后的触摸坐标同时缓存在事件对象上，`rotated-scroll.js` 优先读取它；部分浏览器/WebView 的 `screenX` 恒为 0，之前会退化成不滚动。横屏收起的工具栏恢复侧边停靠，不再固定在顶部中间。
