import { useLayoutEffect, useRef } from 'react'
import { packStoreCards } from '../store-masonry.js'

export function StoreMasonry({ className, children, ...props }) {
  const grid = useRef(null)
  useLayoutEffect(() => {
    const wall = grid.current
    const cards = Array.from(wall.children)
    function layout() {
      const css = getComputedStyle(wall)
      const columns = Number(css.getPropertyValue('--store-columns'))
      const gap = parseFloat(css.columnGap)
      const width = parseFloat(css.width)
      if (!columns || !width) return
      const stride = (width + gap) / columns
      const heights = cards.map((card) => card.getBoundingClientRect().height)
      const { positions, height } = packStoreCards(heights, columns, gap)
      cards.forEach((card, i) => {
        const left = positions[i].column * stride + 'px'
        const top = positions[i].top + 'px'
        if (card.style.left !== left) card.style.left = left
        if (card.style.top !== top) card.style.top = top
      })
      // The infinite-scroll sentinel follows the tallest column, including after a resize.
      const nextHeight = `${height}px`
      if (wall.style.height !== nextHeight) wall.style.height = nextHeight
    }
    layout()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', layout)
      return () => window.removeEventListener('resize', layout)
    }
    // Changing the wall height also resizes the parent swiper observed by Embla.
    // Batch those writes outside the current ResizeObserver delivery.
    let frame
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(layout)
    })
    for (const card of cards) observer.observe(card)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [children])
  return <div className={className} ref={grid} {...props}>{children}</div>
}
