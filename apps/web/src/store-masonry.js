/** Keep source order stable when the catalog appends pages. Each card fills the shortest lane. */
export function packStoreCards(heights, columns, gap) {
  const bottoms = Array(columns).fill(0)
  const positions = heights.map((height) => {
    const top = Math.min(...bottoms)
    const column = bottoms.indexOf(top)
    bottoms[column] = top + height + gap
    return { column, top }
  })
  return { positions, height: Math.max(0, Math.max(...bottoms) - gap) }
}
