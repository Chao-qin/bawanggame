import { useEffect, useState } from 'react'
import { downloads } from './downloads.js'

/** The queue's current jobs. Restores saved (interrupted) jobs once, then follows every change. */
export function useDownloads() {
  const queue = downloads()
  const [jobs, setJobs] = useState(() => queue.list())
  useEffect(() => {
    let alive = true
    queue.restore().then(() => { if (alive) setJobs(queue.list()) }).catch(() => {})
    const off = queue.subscribe((next) => { if (alive) setJobs(next) })
    return () => {
      alive = false
      off()
    }
  }, [queue])
  return [jobs, queue]
}