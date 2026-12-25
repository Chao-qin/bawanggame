import { base64ToText, parseSavePackage, textToBase64 } from '../save-package.js'
import { exportHtml5Save, HTML5_FORMAT, importHtml5Save, listHtml5Saves, removeHtml5Saves } from './html5-saves.js'
import { exportLibretroSave, importLibretroSave, LIBRETRO_FORMAT, libretroDisplayName, listLibretroSaves, removeLibretroSave, restoreLibretroSave } from './libretro-saves.js'
import { copyFlashSlot, exportFlashSlot, importFlashSlot, listAllFlashSaves, listFlashSaves, removeFlashSaves, restoreFlashSaves, saveFlashSaves } from './flash-saves.js'
import { saveRow, createSaveCatalog } from '../save-catalog.js'
import { createJ2meIndexedAdapter, createMrpIndexedAdapter } from './save-stores.js'

const J2ME_FORMAT = 'xiaochao-j2me-saves'
const MRP_FORMAT = 'xiaochao-mrp-saves'
const FLASH_FORMAT = 'xiaochao-flash-saves'

const j2meLegacy = (slot) => ({
  format: J2ME_FORMAT,
  version: 1,
  game: slot.gameKey,
  name: slot.slot,
  at: slot.at,
  files: slot.files.map((file) => ({ path: file.path, data: file.data })),
})

/** The J2ME runtime exposes one game at a time; `gameKey`/`gameName` come from the open game. */
export function createJ2meAdapter({ saves, gameKey, gameName }) {
  if (!saves || typeof saves.list !== 'function') throw new Error('Java 存档 API 还没有就绪')
  const capabilities = ['list', 'save', 'remove', 'restore', 'export', 'import']
  return {
    platform: 'j2me',
    capabilities,
    async list() {
      const slots = await saves.list()
      return (slots || []).map((slot) => saveRow({
        platform: 'j2me', id: slot.key, gameKey: slot.game || gameKey, gameName: slot.gameName || gameName,
        slot: slot.name, kind: slot.auto ? 'auto' : 'manual', at: slot.at, bytes: saves.size?.(slot) || 0,
        format: J2ME_FORMAT, formatVersion: 1, fileCount: slot.files?.length, capabilities,
      }))
    },
    async save(_gameKey, name) { return saves.save(name) },
    async remove(id) { return saves.remove(id) },
    async restore(id) { return saves.restore(id) },
    async exportSlot(id) {
      const text = await saves.exportText(id)
      return (await parseSavePackage(text)).slots[0]
    },
    async importSlot(payload, { name, replace = false } = {}) {
      const taken = replace ? [] : ((await saves.list()) || []).map((slot) => slot.name)
      return saves.importText(JSON.stringify(j2meLegacy({ ...payload, slot: name || payload.slot })), taken)
    },
  }
}

/** The MRP runtime also exposes one game at a time. */
export function createMrpAdapter({ saves, gameKey, gameName }) {
  if (!saves || typeof saves.list !== 'function') throw new Error('冒泡存档 API 还没有就绪')
  const capabilities = ['list', 'save', 'remove', 'restore', 'export', 'import', 'copy', 'flush', 'auto']
  return {
    platform: 'mrp',
    capabilities,
    async list() {
      const slots = await saves.list()
      return (slots || []).map((slot) => saveRow({
        platform: 'mrp', id: slot.key, gameKey: slot.game || gameKey, gameName: slot.gameName || gameName,
        slot: slot.name, kind: slot.auto ? 'auto' : 'manual', at: slot.at,
        bytes: saves.size?.(slot) || slot.size || 0, format: MRP_FORMAT, formatVersion: 1,
        fileCount: slot.files?.length, capabilities,
      }))
    },
    async save(_gameKey, name) { return saves.save(name) },
    async remove(id) { return saves.remove(id) },
    async restore(id) { return saves.restore(id) },
    async copy(id, name) { return saves.copy(id, name) },
    async flush() { return saves.flush() },
    async exportSlot(id) {
      const payload = await saves.exportSlot(id)
      return {
        platform: 'mrp', gameKey: payload.game, gameName: gameName || payload.game, slot: payload.name,
        kind: payload.auto ? 'auto' : 'manual', at: payload.at, format: MRP_FORMAT, formatVersion: 1,
        files: (payload.files || []).map((file) => ({ path: file.path, data: file.data, encoding: 'binary' })),
      }
    },
    async importSlot(payload, { name, replace = false } = {}) {
      return saves.importSlot({
        format: MRP_FORMAT, version: 1, game: payload.gameKey, name: name || payload.slot, at: payload.at,
        files: payload.files.map((file) => ({ path: file.path, data: file.data })),
      }, { replace })
    },
  }
}

/** Every Flash slot in this origin; the save centre can open it without a game frame. */
export function createFlashLibraryAdapter({ location = globalThis.location } = {}) {
  const capabilities = ['list', 'remove', 'restore', 'export', 'import', 'copy']
  return {
    platform: 'flash',
    capabilities,
    async list() {
      const slots = await listAllFlashSaves()
      return (slots || []).map((slot) => saveRow({
        platform: 'flash', id: slot.key, gameKey: slot.game, gameName: slot.game.replace(/^flash:/, ''),
        slot: slot.name, kind: 'manual', at: slot.at, bytes: slot.size, format: FLASH_FORMAT, formatVersion: 1,
        fileCount: Object.keys(slot.entries || {}).length, capabilities,
      }))
    },
    async remove(id) { return removeFlashSaves(id) },
    async restore(id) { return restoreFlashSaves(id, { location }) },
    async copy(id, name) { return copyFlashSlot(id, name) },
    async exportSlot(id) {
      const payload = await exportFlashSlot(id, { location })
      return {
        platform: 'flash', gameKey: payload.game, gameName: payload.game.replace(/^flash:/, ''), slot: payload.name,
        kind: 'manual', at: payload.at, format: FLASH_FORMAT, formatVersion: 1,
        files: Object.entries(payload.entries || {}).map(([path, value]) => ({ path, data: textToBase64(value), encoding: 'utf8' })),
      }
    },
    async importSlot(payload, { name, replace = false } = {}) {
      const gameId = payload.gameKey
      const entries = Object.fromEntries((payload.files || []).map((file) => [file.path, base64ToText(file.data)]))
      return importFlashSlot({
        format: FLASH_FORMAT, version: 1, game: gameId, name: name || payload.slot, at: payload.at, entries,
      }, { gameId, location, name: name || payload.slot, replace })
    },
  }
}

/** The Flash runtime adapter for the open game: it can also save the live save area. */
export function createFlashAdapter({ gameId, location = globalThis.location } = {}) {
  if (!gameId) throw new Error('Flash 存档缺少游戏标识')
  const capabilities = ['list', 'save', 'remove', 'restore', 'export', 'import', 'copy']
  return {
    platform: 'flash',
    capabilities,
    async list() {
      const slots = await listFlashSaves(gameId)
      return (slots || []).map((slot) => saveRow({
        platform: 'flash', id: slot.key, gameKey: slot.game, gameName: slot.name,
        slot: slot.name, kind: 'manual', at: slot.at, bytes: slot.size, format: FLASH_FORMAT, formatVersion: 1,
        fileCount: Object.keys(slot.entries || {}).length, capabilities,
      }))
    },
    async save(_gameKey, name) { return saveFlashSaves(gameId, name) },
    async remove(id) { return removeFlashSaves(id) },
    async restore(id) { return restoreFlashSaves(id, { location }) },
    async copy(id, name) { return copyFlashSlot(id, name) },
    async exportSlot(id) {
      const payload = await exportFlashSlot(id, { location })
      return {
        platform: 'flash', gameKey: payload.game, gameName: payload.name, slot: payload.name, kind: 'manual',
        at: payload.at, format: FLASH_FORMAT, formatVersion: 1,
        files: Object.entries(payload.entries || {}).map(([path, value]) => ({ path, data: textToBase64(value), encoding: 'utf8' })),
      }
    },
    async importSlot(payload, { name, replace = false } = {}) {
      const entries = Object.fromEntries((payload.files || []).map((file) => [file.path, base64ToText(file.data)]))
      return importFlashSlot({
        format: FLASH_FORMAT, version: 1, game: payload.gameKey, name: name || payload.slot, at: payload.at, entries,
      }, { gameId, location, name: name || payload.slot, replace })
    },
  }
}
/** The HTML5 platform keeps one current save per game; the sandbox bridge writes it through this app. */
export function createHtml5LibraryAdapter({ storage = globalThis.localStorage } = {}) {
  const capabilities = ['list', 'remove', 'export', 'import']
  return {
    platform: 'html5',
    capabilities,
    async list() {
      return (listHtml5Saves(storage) || []).map((slot) => saveRow({
        platform: 'html5', id: slot.key, gameKey: slot.file, gameName: slot.file.replace(/\/index\.html$/i, ''),
        slot: '当前存档', kind: 'manual', at: slot.at, bytes: slot.size,
        format: HTML5_FORMAT, formatVersion: 1, fileCount: 1, capabilities,
      }))
    },
    async remove(id) { return removeHtml5Saves(id, storage) },
    async exportSlot(id) { return exportHtml5Save(id, storage) },
    async importSlot(payload, { name } = {}) { return importHtml5Save(payload, { name, storage }) },
  }
}

/** Browser libretro saves are per ROM, owned by the runner's parent: battery/quick saves plus our manual slots. */
export function createLibretroLibraryAdapter({ storage = globalThis.localStorage } = {}) {
  const capabilities = ['list', 'remove', 'restore', 'export', 'import']
  return {
    platform: 'libretro',
    capabilities,
    async list() {
      return (listLibretroSaves(storage) || []).map((slot) => saveRow({
        platform: 'libretro', id: slot.key, gameKey: slot.file, gameName: libretroDisplayName(slot.file, storage),
        slot: slot.name, kind: slot.kind === 'auto' ? 'auto' : 'manual', at: slot.at, bytes: slot.bytes,
        format: LIBRETRO_FORMAT, formatVersion: 1, fileCount: slot.state && slot.sram ? 2 : 1, capabilities,
      }))
    },
    async remove(id) { return removeLibretroSave(id, storage) },
    async restore(id) { return restoreLibretroSave(id, storage) },
    async exportSlot(id) { return exportLibretroSave(id, storage) },
    async importSlot(payload, { name, replace = false } = {}) { return importLibretroSave(payload, { storage, name, replace }) },
  }
}

/** The save centre outside a game: every slot in this origin, read through each runtime's own database. */
export function createSaveLibraryCatalog({ location = globalThis.location } = {}) {
  return createSaveCatalog([
    createJ2meIndexedAdapter(),
    createMrpIndexedAdapter(),
    createFlashLibraryAdapter({ location }),
    createHtml5LibraryAdapter(),
    createLibretroLibraryAdapter(),
  ])
}
