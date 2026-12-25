// Writing a finished download into the device's game library. The store and the download center use the same code, so
// an install recovered after a refresh produces exactly the record the store would have produced.
import { fetchArtwork } from './artwork.js'
import { localJarName } from './lobby-data.js'
import { addFromUrl } from './localFlash.js'
import { requestPersistentStorage } from './storage-persistence.js'

const artworkOf = (url) => fetchArtwork(url).catch(() => undefined)

/** A 52java / runtime JAR. `iconUrl` is optional; a failed cover download never loses the game itself. */
export async function installJar({ id, name, iconUrl, blob }) {
  if (!blob?.size) throw new Error('下载文件为空')
  if (typeof window === 'undefined' || !window.LocalJars?.add) throw new Error('本机存储不可用')
  const file = new File([blob], localJarName(name, id), { type: 'application/java-archive' })
  const record = await window.LocalJars.add(file, { sourceId: String(id), icon: await artworkOf(iconUrl) })
  requestPersistentStorage()
  return record
}

/**
 * A store or direct-link SWF. `addFromUrl` keeps the URL as the dedupe key, so reopening the same store entry after a
 * recovered install is still recognized as installed.
 */
export async function installSwf({ name, sourceUrl, coverUrl, blob, description = '', artwork }) {
  if (!blob?.size) throw new Error('下载文件为空')
  const cover = artwork instanceof Blob && artwork.size ? artwork : await artworkOf(coverUrl)
  const record = await addFromUrl(sourceUrl, { name, description, artwork: cover, coverUrl: coverUrl || '' }, async () => blob)
  requestPersistentStorage()
  return record
}
