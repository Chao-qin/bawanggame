// The reasons the web page offers for installing the app. One is picked at random each open, so the invitation does
// not become the same banner every visit. Kept out of the component so it can be tested without JSX.
export const GUIDE_REASONS = [
  { key: 'direct', title: '游戏链接，一点就进', body: '装 App 后，别人发来的游戏链接会直接打开游戏，不再停在浏览器里等加载。' },
  { key: 'desktop', title: '把喜欢的游戏放上桌面', body: '在 App 里给游戏创建桌面图标，图标就是游戏封面，点一下直接开玩。' },
  { key: 'offline', title: '下载过的游戏，断网也能玩', body: '游戏和存档都留在手机里，地铁上、旅途中也能接着上次的进度。' },
  { key: 'save', title: '存档、按键方案都替你记住', body: 'App 会稳妥保存游戏进度和你的按键习惯，换页面也不怕丢。' },
  { key: 'screen', title: '没有地址栏，画面更大', body: '全屏沉浸的掌机画面，屏幕按键跟手，横屏竖屏都更舒服。' },
  { key: 'fast', title: '少一步，快一点', body: '跳过浏览器加载和地址栏操作，打开就能回到大厅继续玩。' },
  { key: 'update', title: '新游戏和新版本不漏掉', body: 'App 会把新上架的游戏和版本更新提醒你，不用自己到处找。' },
  { key: 'stable', title: '玩久了也更稳', body: '为老游戏准备的运行环境，退出、切后台、旋转屏幕都更省心。' },
]

function randomIndex(length) {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1)
    crypto.getRandomValues(buffer)
    return buffer[0] % length
  }
  return Math.floor(Math.random() * length)
}

/** `random(length)` is injectable for tests; a number is used directly. */
export function pickGuideReason(random = randomIndex) {
  const index = typeof random === 'function' ? random(GUIDE_REASONS.length) : Number(random)
  return GUIDE_REASONS[((index % GUIDE_REASONS.length) + GUIDE_REASONS.length) % GUIDE_REASONS.length]
}
