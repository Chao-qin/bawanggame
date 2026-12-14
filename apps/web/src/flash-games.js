// The Flash games bundled with the page and the identity they share with the Flash store. Kept free of Vite/runtime
// imports so the Node tests can load it without a browser.
import { flashStoreCode } from './share-links.js'

export const FLASH_GAMES = [
  { kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', vendor: 'flash.homes · 经典 Flash', desc: '放下钩子抓取金块、钻石和宝物', size: 298548, iconUrl: null, local: false, catalogId: 'gold-miner', storeCode: '1GYM-20M5-TTD3', sha256: '0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb' },
  { kind: 'flash', file: 'fruit-madness.swf', name: 'Fruit Madness', vendor: 'Vladimir Belyaev · MIT', desc: '躲避水果并收集松饼', size: 2236139, iconUrl: null, local: false, catalogId: 'fruit-madness' },
  { kind: 'flash', file: 'sample-game.swf', name: 'Star Catcher', vendor: '内置输入测试', desc: '点击星星得分', size: 1767, iconUrl: null, local: false, catalogId: 'sample-game' },
]

/** A bundled Flash game the Flash store also serves, by the store's catalog code. Codes compare without case. */
export const bundledFlashForStoreCode = (code) => {
  const normalized = String(code || '').toUpperCase()
  return normalized ? FLASH_GAMES.find((game) => game.storeCode === normalized) : undefined
}

/** Whether a record in the local Flash library is the same file as one of the bundled games. Store copies keep the
 *  downloaded address; a file import keeps its SHA-256 in `dedupeKey`, which is the second identity for records whose
 *  source address was not kept. */
export function matchesBundledFlash(game, local) {
  if (!game?.storeCode || !local) return false
  return Boolean(
    flashStoreCode(local.sourceUrl) === game.storeCode.toUpperCase() ||
    (game.sha256 && (local.dedupeKey === `sha256:${game.sha256}` || local.sha256 === game.sha256)),
  )
}

/** The bundled Flash games that do not have a local store copy: one card, not 内置 + 本机已安装. */
export const bundledFlashWithoutCopies = (localGames = []) => FLASH_GAMES.filter((game) => !localGames.some((local) => matchesBundledFlash(game, local)))
