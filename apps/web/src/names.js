// What the app calls its game types and stores. Generic words only: no outside brand, platform, technology or source
// site is named on screen (names.test.js checks the sources).
export const RUNTIME_NAMES = Object.freeze({ j2me: '手机游戏', maopao: '社区游戏', flash: '网页游戏' })
export const TAB_NAMES = Object.freeze({ ...RUNTIME_NAMES, 'flash-store': '网页商城', store: '手机商城' })
