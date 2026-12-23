// EmulatorJS uses libretro joypad button indices for each controller.
export const LIBRETRO_KEYS = Object.freeze({ KeyX: 0, KeyV: 2, Enter: 3, ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyQ: 10, KeyE: 11 })
export const LIBRETRO_DEFAULT_TRIGGERS = Object.freeze(Object.fromEntries(Object.keys(LIBRETRO_KEYS).map(code => [code, [[code]]])))

export function createLibretroInput(win, gameFile) {
  const engine = win.InputMapping
  if (!engine?.create) return null
  const controller = engine.create({ family: 'flash', gameId: `libretro:${gameFile}`, keyboard: true, gamepad: false, trustedOnly: true, repeat: false,
    sink: {
      press: code => { const index = LIBRETRO_KEYS[code]; if (index !== undefined) win.EJS_emulator?.gameManager?.simulateInput(0, index, 1) },
      release: code => { const index = LIBRETRO_KEYS[code]; if (index !== undefined) win.EJS_emulator?.gameManager?.simulateInput(0, index, 0) },
    },
  })
  return controller
}
