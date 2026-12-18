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
      const heights = cards.map((card) => parseFloat(getComputedStyle(card).height))
      const { positions, height } = packStoreCards(heights, columns, gap)
      cards.forEach((card, i) => {
        card.style.left = positions[i].column * stride + 'px'
        card.style.top = positions[i].top + 'px'
      })
      // The infinite-scroll sentinel must follow the tallest column, including after a resize.
      wall.style.height = height + 'px'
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
