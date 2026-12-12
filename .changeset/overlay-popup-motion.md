---
'@xiaochao/web': patch
---

修复游戏内底部弹层（设置等）打开、关闭「不自然」：去掉叠加在 antd-mobile react-spring 动画之上的 CSS `transition`——弹层位移与遮罩淡入不再被二次插值拖尾，交还给 spring 自身的缓动；`will-change` 合成层保留。同时移除设置弹层标签栏下方那条通栏横线，选中项自身的下划线仍保留。新增回归测试，禁止再对 react-spring 驱动的弹层基元（popup body / center-popup wrap / mask）用 CSS 过渡或动画移动其 transform/scale/opacity。
