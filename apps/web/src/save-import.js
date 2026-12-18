// Import rollback shared by the save centre and the backup page. A package can overwrite existing slots and create
// new ones; the snapshot stores the overwritten slots as a package and the created slots by identity.
import { applySaveImport, planSaveImport } from './save-catalog.js'
import { parseSavePackage } from './save-package.js'

export function createdSlots(plan) {
  return (plan?.apply || [])
    .filter((item) => !item.local)
    .map(({ slot }) => ({ platform: slot.platform, gameKey: slot.gameKey, slot: slot.slot }))
}

export async function rollbackImportSnapshot(snapshot, catalog) {
  if (!snapshot) return
  if (snapshot.package) {
    const parsed = await parseSavePackage(JSON.stringify(snapshot.package))
    await applySaveImport(planSaveImport(parsed, [], { newerWins: false }), { catalog, replaceAll: true })
  }
  if (snapshot.created?.length) {
    const live = await catalog.list()
    for (const item of snapshot.created) {
      const row = live.find((entry) => entry.platform === item.platform && entry.gameKey === item.gameKey && entry.slot === item.slot)
      if (row) await catalog.remove({ platform: row.platform, id: row.id })
    }
  }
}