import { useEffect, useRef } from 'react'

/** Registers how a tab reads its data again in `refresher` (a ref: tab id → function), for the lobby's pull to refresh.
 *  The function resolves to whether it worked. */
export function useRefresher(refresher, id, refresh) {
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    refresher.current[id] = () => latest.current()
    return () => { delete refresher.current[id] }
  }, [refresher, id])
}
