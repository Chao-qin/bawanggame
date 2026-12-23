// What the app calls its game types and stores. The types go by their own names; no outside platform, company, player or
// source site is named on screen (names.test.js checks the sources).
export const RUNTIME_NAMES = Object.freeze({ j2me: 'Java 游戏', maopao: '冒泡游戏', flash: 'Flash 游戏', libretro: 'NES / GB / GBC / GBA 游戏', html5: 'HTML5 游戏' })
export const TAB_NAMES = Object.freeze({ ...RUNTIME_NAMES, 'flash-store': 'Flash 商城', store: 'Java 商城' })

/** `text` followed by a name, with the space Chinese text has before a Latin word. */
export const before = (text, name) => `${text}${/^[A-Za-z]/.test(name) ? ' ' : ''}${name}`

// Game data names the platform company as the maker of games it only carried: no player is shown that.
const PLATFORM = /斯凯|sky-?(mobi|engine)|冒泡社区/i
/** A game's maker, or what it says about itself, as a player is shown it. */
export const shownText = (text) => (typeof text === 'string' && !PLATFORM.test(text) ? text : '')
