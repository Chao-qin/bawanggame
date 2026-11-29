// Paging and filtering of the game lists (components/ListView.jsx).
export const PAGE_SIZE = 24

/** Games whose name or vendor contains the query, ignoring surrounding spaces and case. */
export function filterGames(games, query) {
  const text = query.trim().toLowerCase()
  if (!text) return games
  return games.filter((game) => [game.name, game.vendor].some((value) => (value || '').toLowerCase().includes(text)))
}

export function pageCount(total, size = PAGE_SIZE) {
  return Math.max(1, Math.ceil(total / size))
}

export function clampPage(page, pages) {
  return Math.min(Math.max(1, page), pages)
}

/** The page buttons to show: the first, the last and the current one with its neighbours; null is a gap. */
export function pageNumbers(page, pages) {
  const shown = [1, page - 1, page, page + 1, pages].filter((value, index, list) => value >= 1 && value <= pages && list.indexOf(value) === index)
  return shown.flatMap((value, index) => (index && value - shown[index - 1] > 1 ? [null, value] : [value]))
}

/** What a list shows. Loaded games stay on screen while the rest is loading or has failed. */
export function listStatus({ offline = false, loading, error, shown, total }) {
  if (shown) return 'ready'
  if (offline) return 'offline'
  if (total) return 'empty'
  return loading ? 'loading' : error ? 'error' : 'empty'
}
