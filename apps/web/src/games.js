// The games each library tab offers besides those installed in this browser: the server's lists and the bundled Flash
// games. Shared by the library and the 「键盘」 page.
import { shownText } from './names.js'
import { MRP_CATALOG_URL, normalizeMrpEntry } from './maopao.js'
import { isEmbeddedHost } from './online.js'

export const FLASH_GAMES = [
  { kind: 'flash', file: 'gold-miner.swf', name: '黄金矿工', vendor: 'flash.homes · 经典 Flash', desc: '放下钩子抓取金块、钻石和宝物', size: 298548, iconUrl: null, local: false, catalogId: 'gold-miner' },
  { kind: 'flash', file: 'fruit-madness.swf', name: 'Fruit Madness', vendor: 'Vladimir Belyaev · MIT', desc: '躲避水果并收集松饼', size: 2236139, iconUrl: null, local: false, catalogId: 'fruit-madness' },
  { kind: 'flash', file: 'sample-game.swf', name: 'Star Catcher', vendor: '内置输入测试', desc: '点击星星得分', size: 1767, iconUrl: null, local: false, catalogId: 'sample-game' },
]

function normalizeServerJar(game) {
  return {
    kind: 'j2me',
    file: game.file,
    name: game.name || game.file,
    vendor: shownText(game.vendor),
    suiteName: game.suiteName,
    version: game.version,
    desc: '',
    size: 0,
    iconUrl: typeof game.iconUrl === 'string' ? game.iconUrl : game.icon ? '/__icon?jar=' + encodeURIComponent(game.file) : null,
    local: false,
  }
}

export const SERVER_LISTS = {
  // The RN package serves a static manifest from APK assets; desktop keeps
  // the Node endpoint so its live catalog and icon extraction still work.
  j2me: { url: () => (isEmbeddedHost() ? '/jar-manifest.json' : '/__jars'), timeout: 8000, normalize: normalizeServerJar },
  maopao: { url: () => MRP_CATALOG_URL, timeout: 30000, normalize: normalizeMrpEntry },
}

/** The server's games of a type; a type without a list has none. */
export async function fetchServerGames(kind, signal) {
  const source = SERVER_LISTS[kind]
  if (!source) return []
  const response = await fetch(source.url(), { signal })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return (await response.json()).map(source.normalize)
}
