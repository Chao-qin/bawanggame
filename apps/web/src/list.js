// Chunking and filtering of the game lists (components/ListView.jsx).
export const PAGE_SIZE = 24

/** Games whose name or vendor contains the query, ignoring surrounding spaces and case. */
export function filterGames(games, query) {
  const text = query.trim().toLowerCase()
  if (!text) return games
  return games.filter((game) => [game.name, game.vendor].some((value) => (value || '').toLowerCase().includes(text)))
}

/** What a list shows. Loaded games stay on screen while the rest is loading or has failed. */
export function listStatus({ offline = false, loading, error, shown, total }) {
  if (shown) return 'ready'
  if (offline) return 'offline'
  if (total) return 'empty'
  return loading ? 'loading' : error ? 'error' : 'empty'
}
