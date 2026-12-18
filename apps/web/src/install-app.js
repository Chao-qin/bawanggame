import { APK_DOWNLOAD_URL } from './updates.js'

/** One install entry for the rail and the in-page guide: prefer the browser prompt, fall back to the APK. */
let deferredPrompt = null

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event
  })
  window.addEventListener('appinstalled', () => { deferredPrompt = null })
}

export function installPromptReady() {
  return Boolean(deferredPrompt)
}

export async function installApp() {
  const prompt = deferredPrompt
  if (!prompt) {
    window.open(APK_DOWNLOAD_URL, '_blank', 'noopener')
    return 'download'
  }
  try {
    deferredPrompt = null
    await prompt.prompt()
    const choice = await prompt.userChoice
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed'
  } catch {
    return 'failed'
  }
}