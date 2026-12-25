export const SYSTEMS = { nes: 'NES (FC)', gb: 'GB', gbc: 'GBC', gba: 'GBA' }
export const DIRECTORY_TABS = Object.entries({ maopao: '冒泡', html5: 'HTML5', ...SYSTEMS })
export const STORE_TABS = [['flash-store', 'Flash'], ['store', 'Java'], ...DIRECTORY_TABS]
export const storeIndex = (id) => STORE_TABS.findIndex(([key]) => key === id)
export function revealTab(node) {
  if (!node) return
  const bar = node.parentElement
  const x = node.getBoundingClientRect().left - bar.getBoundingClientRect().left
  if (x < 0 || x + node.offsetWidth > bar.clientWidth) bar.scrollLeft += x + (node.offsetWidth - bar.clientWidth) / 2
}
