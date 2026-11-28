// IDs of the new-version popups and announcements the user closed, kept in the app's own files. The page cannot keep
// them itself: its browser storage is per loopback port, which changes each launch (deviceId.ts), so every closed
// popup would come back on the next launch. The page announces its full list (web updates.js) and gets it back
// through the injected bridge.
import type { DeviceIdFiles } from './deviceId'

// The same bound as the page's MAX_DISMISSED.
export const MAX_DISMISSED = 50

/** The string IDs of a stored or posted list, most recent last, without duplicates. */
export function cleanDismissed(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids = value.filter((item): item is string => typeof item === 'string' && item.length > 0)
  return ids.filter((item, index) => ids.lastIndexOf(item) === index).slice(-MAX_DISMISSED)
}

async function readDismissed(files: DeviceIdFiles, path: string): Promise<string[]> {
  try {
    if (!(await files.exists(path))) return []
    return cleanDismissed(JSON.parse(await files.readFile(path, 'utf8')))
  } catch {
    // No file yet or an unreadable one: popups the user closed may show once more.
    return []
  }
}

export type DismissedNotices = {
  /** The list to hand the page: the saved one at first, then the latest the page posted during this launch. */
  load(): Promise<string[]>
  /** Saves a posted list; writes run one after another, so a slower earlier write cannot land after a later one. */
  save(value: unknown): Promise<void>
}

export function dismissedNotices(files: DeviceIdFiles, path: string): DismissedNotices {
  let latest: Promise<string[]> | null = null
  let queue = Promise.resolve()
  return {
    load: () => (latest ??= readDismissed(files, path)),
    save(value) {
      const ids = cleanDismissed(value)
      // Kept in memory too: a restart of the asset server within this launch moves the page to a new port again.
      latest = Promise.resolve(ids)
      // A failed write is dropped: the popup only comes back on a later launch.
      queue = queue.then(() => files.writeFile(path, JSON.stringify(ids), 'utf8')).catch(() => {})
      return queue
    },
  }
}
