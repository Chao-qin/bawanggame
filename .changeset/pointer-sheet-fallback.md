---
"@xiaochao/web": patch
---

横屏回退下再加一层输入兜底：没有 Touch 事件、`screenX` 恒为 0 或全屏把 target 重定向到根元素时，弹层拖动改用 PointerEvent，并在坐标未映射时用原始 `clientX` 推导旋转布局的纵向轴；指针路径只在触摸路径找不到滚动容器或迟迟没有 touchstart 时接管。

