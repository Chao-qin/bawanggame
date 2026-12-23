// Helpers for home 「继续游戏」: match a save slot's game key to a game in the current library tab.
export function j2meStorageId(file) {
  return encodeURIComponent(String(file || '')).replace(/%/g, '_').replace(/[^A-Za-z0-9._-]/g, '_')
}

export function resolveGameForSave(row, games = []) {
  if (!row) return null
  const key = String(row.gameKey || '')
  if (row.platform === 'j2me') return games.find((game) => j2meStorageId(game.file) === key) || null
  if (row.platform === 'flash') {
    const file = key.replace(/^flash:/, '')
    return games.find((game) => game.file === file) || null
  }
  if (row.platform === 'mrp') {
    const file = key.replace(/^mrp:/, '')
    return games.find((game) => game.file === file) || null
  }
  if (row.platform === 'html5') return games.find((game) => game.file === key) || null
  if (row.platform === 'libretro') {
    if (key.startsWith('local:')) return games.find((game) => game.kind === 'libretro' && game.local === true && game.file === key.slice(6)) || null
    return games.find((game) => game.kind === 'libretro' && game.local !== true && game.file === key) || null
  }
  return null
}