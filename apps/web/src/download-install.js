// The download center's recovery path: a finished download that was never written into the library can be installed
// after a refresh, and an interrupted store download can be resumed and installed with one button instead of making the
// player search the store again.
import { downloads } from './downloads.js'
import { installJar, installSwf } from './game-install.js'
import { addFromHomebrew } from './localRoms.js'

const DUPLICATE = new Set(['already_installed', 'already_exists'])

export function canInstall(job) {
  return job?.installer?.type === 'j2me' || job?.installer?.type === 'flash' || job?.installer?.type === 'libretro-homebrew'
}

function notifyLocalChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('xiaochao:local-change'))
}

/** Installs the stored bytes of a `ready` job and only then releases its chunks. */
export async function installDownloaded(job, queue = downloads()) {
  if (!canInstall(job)) throw new Error('这个下载没有可用的入库信息')
  const installer = job.installer
  const blob = await queue.readBlob(job.id)
  if (!blob) throw new Error('下载分块已不可用（可能已在另一个页面入库或已被清理），请删除这条任务')
  let duplicate = false
  try {
    if (installer.type === 'j2me') {
      await installJar({ id: installer.id, name: installer.name || job.label, iconUrl: installer.iconUrl, blob })
    } else if (installer.type === 'libretro-homebrew') {
      await addFromHomebrew({ ...installer, name: installer.name || job.label }, blob)
    } else {
      await installSwf({ name: installer.name || job.label, sourceUrl: installer.sourceUrl, coverUrl: installer.coverUrl, blob, description: installer.description, artwork: installer.artwork })
    }
  } catch (error) {
    if (!DUPLICATE.has(error?.code)) throw error
    duplicate = true
  }
  await queue.ack(job.id)
  notifyLocalChange()
  return { name: installer.name || job.label, duplicate }
}

/**
 * Continues an interrupted download and, when its caller knew where it belongs, installs it in the same action.
 * Runtime resources have no installer: they finish into `ready` and the next game launch reads them back.
 */
export async function resumeDownloaded(job, queue = downloads()) {
  const result = await queue.resume(job.id)
  if (!canInstall(job)) return { name: job.label, cached: true }
  return installDownloaded({ ...job, ...result?.job, status: 'ready' }, queue)
}
