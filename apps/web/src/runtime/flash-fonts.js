import { versioned } from './loadScript.js'

// 魔域 2.3 draws fixed-height nameplates. Match by content so renames keep
// the fix and other releases retain their original font selection.
const MOYU_23 = '37a18f01da531639810eeaddf4c8214513a02a983ac920a29652487a93566bdd'

export function flashFontOptions(sha256) {
  if (sha256 !== MOYU_23) return {}
  return {
    deviceFontRenderer: 'embedded',
    fontSources: [versioned('/ruffle/fonts/compact-sc.otf')],
    defaultFonts: { sans: ['Noto Sans SC'] },
  }
}
