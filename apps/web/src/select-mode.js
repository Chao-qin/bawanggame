/** Phone keeps the Picker/Sheet; tablet and desktop share the anchored listbox with different row sizes. */
export function selectMode(win = typeof window === 'undefined' ? null : window) {
  if (!win?.matchMedia) return 'sheet'
  if (win.matchMedia('(max-width: 767px)').matches) return 'sheet'
  if (win.matchMedia('(max-width: 1023px)').matches) return 'pad'
  return 'desktop'
}
