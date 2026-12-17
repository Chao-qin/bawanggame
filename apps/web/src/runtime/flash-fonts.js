import { versioned } from './loadScript.js'

// Fixed-height Flash labels need compact ascent/descent. Only map _sans so
// Ruffle keeps separate serif and monospace defaults.
export function flashFontOptions() {
  return {
    deviceFontRenderer: 'embedded',
    fontSources: [versioned('/ruffle/fonts/compact-sc.otf')],
    defaultFonts: { sans: ['Noto Sans SC'] },
  }
}
