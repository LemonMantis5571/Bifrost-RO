// A* over GAT walkability, so characters walk around walls the way the server's path does.
// Cells use rAthena coordinates (x east, y north). Diagonal steps may not cut corners.

export function findPath(isWalkable, width, height, from, to, limit = 4000) {
  if (!isWalkable(to.x, to.y)) return undefined
  if (from.x === to.x && from.y === to.y) return [from]
  const key = (x, y) => y * width + x
  const open = new Map([[key(from.x, from.y), { x: from.x, y: from.y, g: 0, f: 0, parent: undefined }]])
  const closed = new Set()
  const heuristic = (x, y) => {
    const dx = Math.abs(x - to.x)
    const dy = Math.abs(y - to.y)
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)
  }
  open.get(key(from.x, from.y)).f = heuristic(from.x, from.y)
  let expanded = 0
  while (open.size && expanded++ < limit) {
    let current
    for (const node of open.values()) if (!current || node.f < current.f) current = node
    if (current.x === to.x && current.y === to.y) {
      const path = []
      for (let node = current; node; node = node.parent) path.push({ x: node.x, y: node.y })
      return path.reverse()
    }
    open.delete(key(current.x, current.y))
    closed.add(key(current.x, current.y))
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const x = current.x + dx
        const y = current.y + dy
        if (x < 0 || y < 0 || x >= width || y >= height || closed.has(key(x, y)) || !isWalkable(x, y)) continue
        if (dx && dy && (!isWalkable(current.x + dx, current.y) || !isWalkable(current.x, current.y + dy))) continue
        const g = current.g + (dx && dy ? Math.SQRT2 : 1)
        const known = open.get(key(x, y))
        if (!known || g < known.g) open.set(key(x, y), { x, y, g, f: g + heuristic(x, y), parent: current })
      }
    }
  }
  return undefined
}
