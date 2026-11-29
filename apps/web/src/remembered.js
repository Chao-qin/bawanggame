import { useCallback, useState } from 'react'
import { readText, writeText } from './storage.js'

/** State a list keeps while its page is left and through a reload of this tab (search, page), like scroll positions. */
export function useRemembered(name, initial) {
  const key = `xiaochao.list.${name}`
  const [value, setValue] = useState(() => {
    try {
      const saved = JSON.parse(readText(key, 'sessionStorage'))
      return typeof saved === typeof initial ? saved : initial
    } catch { return initial }
  })
  return [value, useCallback((next) => {
    writeText(key, JSON.stringify(next), 'sessionStorage')
    setValue(next)
  }, [key])]
}
