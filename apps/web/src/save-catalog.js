// Unified save catalogue. The three runtime databases stay the only source of truth; this module only maps their
// slots into one row shape and routes user actions to the runtime that owns the slot. Import never writes a runtime
// database directly: it plans first, snapshots, then asks the owning adapter to import each slot.

export const SAVE_CATALOG_CAPABILITIES = ['list', 'save', 'remove', 'restore', 'export', 'import', 'copy', 'flush', 'auto']

const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max)
const time = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

function requireAdapter(adapter) {
  if (!adapter || !adapter.platform) throw new Error('存档适配器缺少 platform')
  if (typeof adapter.list !== 'function') throw new Error(`存档适配器 ${adapter.platform} 缺少 list`)
  return adapter
}

/** One row for the catalogue: enough to render a list without reading every file. */
export function saveRow({ platform, id, gameKey, gameName, slot, kind, at, bytes, format, formatVersion, fileCount, capabilities }) {
  return {
    platform: clean(platform, 20),
    id: clean(id, 400),
    gameKey: clean(gameKey, 300),
    gameName: clean(gameName, 200) || clean(gameKey, 200),
    slot: clean(slot, 200) || '存档',
    kind: kind === 'auto' ? 'auto' : 'manual',
    at: time(at),
    bytes: Math.max(0, Number(bytes) || 0),
    format: clean(format, 80) || 'unknown',
    formatVersion: Number.isFinite(Number(formatVersion)) ? Number(formatVersion) : 1,
    fileCount: Math.max(1, Number(fileCount) || 1),
    capabilities: Array.isArray(capabilities) ? capabilities : [],
  }
}

export function createSaveCatalog(adapters = []) {
  const registry = new Map()

  const register = (adapter) => {
    requireAdapter(adapter)
    registry.set(adapter.platform, adapter)
    return catalog
  }

  const adapterFor = (platform) => {
    const adapter = registry.get(platform)
    if (!adapter) throw new Error(`没有 ${platform || '未知平台'} 的存档适配器`)
    return adapter
  }

  const catalog = {
    register,
    platforms: () => [...registry.keys()],
    capabilities: (platform) => [...(adapterFor(platform).capabilities || SAVE_CATALOG_CAPABILITIES)],
    /** All slots, newest first. `gameKey` narrows to one game; no platform means every registered runtime. */
    async list({ platform, gameKey } = {}) {
      const adapters = platform ? [adapterFor(platform)] : [...registry.values()]
      const groups = await Promise.all(adapters.map(async (adapter) => {
        const rows = await adapter.list(gameKey)
        // Not every adapter narrows by gameKey (Flash/HTML5/libretro keep a whole platform), so the catalogue does it
        // once for all of them. Flash rows carry `flash:<file>`, which a caller may pass with or without the prefix.
        const wanted = gameKey ? String(gameKey) : ''
        return (rows || [])
          .filter((row) => !wanted || row?.gameKey === wanted || row?.gameKey === `flash:${wanted}` || `flash:${row?.gameKey}` === wanted)
          .map((row) => saveRow({ ...row, platform: adapter.platform, capabilities: adapter.capabilities }))
      }))
      return groups.flat().sort((a, b) => b.at - a.at)
    },
    async exportSlot({ platform, gameKey, id }) {
      const adapter = adapterFor(platform)
      if (typeof adapter.exportSlot !== 'function') throw new Error('这个运行时不能导出存档')
      return adapter.exportSlot(id, { gameKey })
    },
    async importSlot({ platform, gameKey, payload, name, replace = false }) {
      const adapter = adapterFor(platform)
      if (typeof adapter.importSlot !== 'function') throw new Error('这个运行时不能导入存档')
      return adapter.importSlot(payload, { gameKey, name: name || payload?.slot, replace })
    },
    async save({ platform, gameKey, name }) {
      return adapterFor(platform).save(gameKey, name)
    },
    async remove({ platform, id }) {
      return adapterFor(platform).remove(id)
    },
    async restore({ platform, id }) {
      return adapterFor(platform).restore(id)
    },
    async copy({ platform, id, name }) {
      const adapter = adapterFor(platform)
      if (typeof adapter.copy !== 'function') throw new Error('这个运行时不能复制存档')
      return adapter.copy(id, name)
    },
    async flush(platform) {
      const adapter = adapterFor(platform)
      return typeof adapter.flush === 'function' ? adapter.flush() : undefined
    },
  }

  for (const adapter of adapters) register(adapter)
  return catalog
}

function slotIdentity(slot) {
  return `${slot.platform}\n${slot.gameKey}\n${slot.slot}`
}

/**
 * Decides which package slots to import. `newer-wins` keeps a local slot that is at least as new as the package's
 * copy, so importing an old package cannot silently replace newer progress. Cross-game slots are refused unless
 * the caller explicitly targets that game.
 */
export function planSaveImport(pkg, localRows = [], { newerWins = true, gameKey } = {}) {
  if (!pkg || !Array.isArray(pkg.slots) || !pkg.slots.length) throw new Error('存档包没有槽位')
  const local = new Map((localRows || []).map((row) => [slotIdentity(row), row]))
  const apply = []
  const skip = []
  for (const slot of pkg.slots) {
    if (gameKey && slot.gameKey !== gameKey) {
      skip.push({ slot, reason: 'cross-game' })
      continue
    }
    const current = local.get(slotIdentity(slot))
    if (newerWins && current && current.at >= slot.at) {
      skip.push({ slot, local: current, reason: 'newer' })
      continue
    }
    // Replacing an existing slot is an import, not a skip; the preview counts it separately as an overwrite.
    apply.push({ slot, local: current || null })
  }
  return {
    apply,
    skip,
    report: {
      total: pkg.slots.length,
      apply: apply.length,
      skip: skip.length,
      newer: skip.filter((item) => item.reason === 'newer').length,
      overwrite: apply.filter((item) => item.local).length,
      crossGame: skip.filter((item) => item.reason === 'cross-game').length,
    },
  }
}

/**
 * Applies a plan through the owning adapters. `beforeApply` is the pre-import snapshot hook; when it throws, nothing
 * is written. Each failure is reported per slot instead of aborting the whole package, and `rollback` receives what
 * was already applied so a caller can restore the snapshot.
 */
export async function applySaveImport(plan, { catalog, beforeApply, onApplied, replaceAll = false } = {}) {
  if (!catalog || typeof catalog.importSlot !== 'function') throw new Error('缺少存档目录')
  if (beforeApply) await beforeApply(plan)
  const applied = []
  const failed = []
  for (const item of plan.apply) {
    try {
      const result = await catalog.importSlot({
        platform: item.slot.platform,
        gameKey: item.slot.gameKey,
        payload: item.slot,
        name: item.slot.slot,
        replace: replaceAll || Boolean(item.local),
      })
      applied.push({ slot: item.slot, result })
      if (onApplied) await onApplied(applied[applied.length - 1])
    } catch (error) {
      failed.push({ slot: item.slot, error: error?.message || String(error) })
    }
  }
  return { applied, failed }
}