// The route a character walks, found exactly as the game server finds it.
//
// This is rAthena's path_search (src/map/path.cpp, the search without the "easy" flag), which in turn
// copies the original game client's. It is not a shortest-path search: its estimate of the remaining way
// is the Manhattan distance, which overrates diagonals, so it tends to walk straight first and cut across
// late; ties are settled by the order neighbours are tried in and by how its heap happens to move things.
// Walking any other route, however sensible, puts the character on screen somewhere the server does not
// have it, and the next click then pulls it back. So every quirk is kept, including these two:
//
//   * Cells are remembered in a table of 32 x 32 entries, indexed by (x + y * 32) mod 1024. Two cells that
//     land on the same entry cannot both be remembered, and the search then gives up: a way round a large
//     obstacle, or a goal too far off, is "no path" even where one exists.
//   * A path of more than 32 steps is refused.
//
// Having found a path, the server (unit_walktoxy in src/map/unit.cpp) still refuses to walk it when
//
//   * it is longer than `max_walk_path` steps (conf/battle/client.conf; 17 unless the host changed it), or
//   * it is longer than 14 steps and the straight line between the two cells is not clear (rAthena's
//     OFFICIAL_WALKPATH rule: a long walk must not lead round an obstacle).
//
// When the server refuses, it does not move the character at all, and findPath returns undefined.
// Cells use rAthena coordinates (x east, y north). A diagonal step needs both cells beside it free.

const moveCost = 10
const diagonalCost = 14
/** The longest path the search can hold, in steps (and the width of its table). */
export const maxWalkPath = 32
/** The longest path the server lets a character walk in one go: rAthena's `max_walk_path`. */
export const walkLimit = 17
/** Beyond this many steps the straight line to the goal must be clear. */
export const clearLineBeyond = 14
const tableSize = maxWalkPath * maxWalkPath
const open = 0
const closed = 1

// The heap of rAthena's BHEAP_PUSH2 / BHEAP_POP2 / BHEAP_UPDATE, step for step: which of two equally good
// cells comes out first depends on it.
function settleUp(heap, start, index) {
  while (index > start) {
    const parent = (index - 1) >> 1
    if (heap[parent].f - heap[index].f <= 0) break
    ;[heap[parent], heap[index]] = [heap[index], heap[parent]]
    index = parent
  }
}

function settleDown(heap, from) {
  let index = from
  let left = index * 2 + 1
  while (left < heap.length) {
    const right = index * 2 + 2
    const child = right >= heap.length || heap[left].f - heap[right].f < 0 ? left : right
    ;[heap[index], heap[child]] = [heap[child], heap[index]]
    index = child
    left = index * 2 + 1
  }
  settleUp(heap, from, index)
}

function push(heap, node) {
  heap.push(node)
  settleUp(heap, 0, heap.length - 1)
}

function pop(heap) {
  const top = heap[0]
  const last = heap.pop()
  if (heap.length) {
    heap[0] = last
    settleDown(heap, 0)
  }
  return top
}

/**
 * The cells walked from `from` to `to`, both included, or undefined when the server would not walk it.
 * @param {(x:number, y:number) => boolean} isWalkable
 * @param {number} width  cells east to west
 * @param {number} height  cells south to north
 */
export function findPath(isWalkable, width, height, from, to) {
  const { x: x0, y: y0 } = from
  const { x: x1, y: y1 } = to
  // The starting cell is not checked: a character standing in a wall must be able to leave it.
  if (x0 < 0 || x0 >= width || y0 < 0 || y0 >= height) return undefined
  if (x1 < 0 || x1 >= width || y1 < 0 || y1 >= height || !isWalkable(x1, y1)) return undefined

  // Most legs touch only a few slots. Initialise each on first use, keeping rAthena's zeroed
  // entry even for (0, 0), which shares the sentinel value of an unused slot.
  const table = new Array(tableSize)
  const heap = []
  const entryOf = (x, y) => {
    const index = (x + y * maxWalkPath) & (tableSize - 1)
    return table[index] ??= { x: 0, y: 0, g: 0, f: 0, flag: open, parent: undefined }
  }
  const estimate = (x, y) => moveCost * (Math.abs(x1 - x) + Math.abs(y1 - y))

  // Offers the cell (x, y), reached from `parent` at cost `g`. Returns true when the search must give up.
  const offer = (x, y, g, parent) => {
    const node = entryOf(x, y)
    if (node.x === x && node.y === y) {
      // Seen before: keep the cheaper way to it.
      if (g < node.g) {
        node.g = g
        node.parent = parent
        node.f = g + estimate(x, y)
        if (node.flag === closed) {
          push(heap, node)
        } else {
          const at = heap.indexOf(node)
          if (at < 0) return true
          settleUp(heap, 0, at)
          settleDown(heap, at)
        }
        node.flag = open
      }
      return false
    }
    // The entry belongs to another cell: this one cannot be remembered.
    if (node.x || node.y) return true
    node.x = x
    node.y = y
    node.g = g
    node.parent = parent
    node.f = g + estimate(x, y)
    node.flag = open
    push(heap, node)
    return false
  }

  const start = entryOf(x0, y0)
  start.x = x0
  start.y = y0
  start.f = estimate(x0, y0)
  push(heap, start)

  let current
  for (;;) {
    if (!heap.length) return undefined
    current = pop(heap)
    current.flag = closed
    const { x, y, g } = current
    if (x === x1 && y === y1) break

    const north = y < height - 1 && isWalkable(x, y + 1)
    const south = y > 0 && isWalkable(x, y - 1)
    const east = x < width - 1 && isWalkable(x + 1, y)
    const west = x > 0 && isWalkable(x - 1, y)
    // The server's order: south-east, east, north-east, north, north-west, west, south-west, south.
    let failed = false
    if (south && east && isWalkable(x + 1, y - 1)) failed = offer(x + 1, y - 1, g + diagonalCost, current) || failed
    if (east) failed = offer(x + 1, y, g + moveCost, current) || failed
    if (north && east && isWalkable(x + 1, y + 1)) failed = offer(x + 1, y + 1, g + diagonalCost, current) || failed
    if (north) failed = offer(x, y + 1, g + moveCost, current) || failed
    if (north && west && isWalkable(x - 1, y + 1)) failed = offer(x - 1, y + 1, g + diagonalCost, current) || failed
    if (west) failed = offer(x - 1, y, g + moveCost, current) || failed
    if (south && west && isWalkable(x - 1, y - 1)) failed = offer(x - 1, y - 1, g + diagonalCost, current) || failed
    if (south) failed = offer(x, y - 1, g + moveCost, current) || failed
    if (failed) return undefined
  }

  const path = []
  for (let node = current; node; node = node.parent) path.push({ x: node.x, y: node.y })
  const steps = path.length - 1
  if (steps > maxWalkPath || steps > walkLimit) return undefined
  if (steps > clearLineBeyond && !clearLine(isWalkable, from, to)) return undefined
  return path.reverse()
}

/**
 * Whether the straight line between two cells crosses only walkable ones (the end cells are not looked
 * at). rAthena's path_search_long, which is also its line of sight for arrows and spells.
 */
export function clearLine(isWalkable, from, to) {
  let { x: x0, y: y0 } = from
  let { x: x1, y: y1 } = to
  let dx = x1 - x0
  if (dx < 0) {
    ;[x0, x1] = [x1, x0]
    ;[y0, y1] = [y1, y0]
    dx = -dx
  }
  const dy = y1 - y0
  const weight = dx > Math.abs(dy) ? dx : Math.abs(dy)
  let wx = 0
  let wy = 0
  while (x0 !== x1 || y0 !== y1) {
    wx += dx
    wy += dy
    if (wx >= weight) {
      wx -= weight
      x0++
    }
    if (wy >= weight) {
      wy -= weight
      y0++
    } else if (wy < 0) {
      wy += weight
      y0--
    }
    if ((x0 !== x1 || y0 !== y1) && !isWalkable(x0, y0)) return false
  }
  return true
}

/**
 * Where to walk when `to` itself cannot be walked to in one go (too far, or the search gives up): the cell
 * nearest to it on the straight line from `from` that can. Undefined when not even the first step can.
 */
export function reachToward(isWalkable, width, height, from, to) {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))
  // Nothing further off than the walk limit can be walked to, so the look starts there.
  for (let step = Math.min(steps, walkLimit); step >= 1; step--) {
    const cell = { x: Math.round(from.x + ((to.x - from.x) * step) / steps), y: Math.round(from.y + ((to.y - from.y) * step) / steps) }
    const path = findPath(isWalkable, width, height, from, cell)
    if (path) return { cell, path }
  }
  return undefined
}

// The long-walk search runs synchronously. Keep one workspace for the largest map so walking a few
// cells costs only the cells touched, even on a large map. A nested search borrows its own workspace.
let spare

function workspace(size) {
  const buffer = spare
  spare = undefined
  if (buffer && buffer.state.length >= size && buffer.generation < 0x7fffffff) return buffer
  return { cost: new Float64Array(size), parent: new Int32Array(size), state: new Int32Array(size), generation: 0 }
}

/**
 * A way from `from` to `to` however far apart they are: a shortest one, round whatever is in between.
 * This is the player's long walk across a map, not what the server walks in one go; nextLeg() cuts it
 * into stretches the server will take. Undefined when there is no way, or none within `limit` cells looked at.
 */
export function planRoute(isWalkable, width, height, from, to, limit = 60000) {
  if (!Number.isInteger(from.x) || !Number.isInteger(from.y) || from.x < 0 || from.y < 0 || from.x >= width || from.y >= height) return undefined
  if (!Number.isInteger(to.x) || !Number.isInteger(to.y)) return undefined
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height || !isWalkable(to.x, to.y)) return undefined
  const goal = to.y * width + to.x
  const origin = from.y * width + from.x
  if (goal === origin) return [{ x: from.x, y: from.y }]
  const buffer = workspace(width * height)
  try {
    return searchRoute(isWalkable, width, height, origin, goal, to, limit, buffer)
  } finally {
    if (!spare || spare.state.length < buffer.state.length) spare = buffer
  }
}

function searchRoute(isWalkable, width, height, origin, goal, to, limit, buffer) {
  // Positive marks mean open, negative marks mean closed. Older generations are unseen, so no
  // array needs clearing between routes. Float64 keeps the same costs and heap ties as JS numbers.
  const { cost, parent, state } = buffer
  const mark = ++buffer.generation
  state[origin] = mark
  cost[origin] = 0
  parent[origin] = -1
  const estimate = cell => {
    const dx = Math.abs((cell % width) - to.x)
    const dy = Math.abs(Math.floor(cell / width) - to.y)
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)
  }
  // A binary heap of [priority, cell].
  const heap = [[estimate(origin), origin]]
  const add = entry => {
    let index = heap.push(entry) - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (heap[parent][0] <= heap[index][0]) break
      ;[heap[parent], heap[index]] = [heap[index], heap[parent]]
      index = parent
    }
  }
  const take = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let least = index
        if (left < heap.length && heap[left][0] < heap[least][0]) least = left
        if (right < heap.length && heap[right][0] < heap[least][0]) least = right
        if (least === index) break
        ;[heap[least], heap[index]] = [heap[index], heap[least]]
        index = least
      }
    }
    return top
  }
  let looked = 0
  while (heap.length && looked++ < limit) {
    const [, cell] = take()
    if (state[cell] === -mark) continue
    state[cell] = -mark
    if (cell === goal) {
      const path = []
      for (let at = goal; at !== -1; at = parent[at]) path.push({ x: at % width, y: Math.floor(at / width) })
      return path.reverse()
    }
    const x = cell % width
    const y = Math.floor(cell / width)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !isWalkable(nx, ny)) continue
        if (dx && dy && (!isWalkable(nx, y) || !isWalkable(x, ny))) continue
        const next = ny * width + nx
        if (state[next] === -mark) continue
        const reached = cost[cell] + (dx && dy ? Math.SQRT2 : 1)
        if (state[next] !== mark || reached < cost[next]) {
          state[next] = mark
          cost[next] = reached
          parent[next] = cell
          add([reached + estimate(next), next])
        }
      }
    }
  }
  return undefined
}

/**
 * The next stretch of a long walk from `from` to `to`: the furthest cell along the way there that the
 * server will walk to in one go. `to` itself when that is near enough; undefined when there is no way on.
 */
export function nextLeg(isWalkable, width, height, from, to) {
  if (findPath(isWalkable, width, height, from, to)) return to
  // A click on something that cannot be stood on (a wall, a fountain) means the nearest spot beside it.
  const goal = isWalkable(to.x, to.y) ? to : nearestWalkable(isWalkable, width, height, to) ?? to
  if (goal !== to && findPath(isWalkable, width, height, from, goal)) return goal
  const route = planRoute(isWalkable, width, height, from, goal)
  if (!route) return reachToward(isWalkable, width, height, from, to)?.cell
  for (let index = Math.min(route.length - 1, walkLimit); index >= 1; index--) {
    if (findPath(isWalkable, width, height, from, route[index])) return route[index]
  }
  return undefined
}

/** The walkable cell nearest to `cell`, looking up to `reach` cells away; undefined when there is none. */
export function nearestWalkable(isWalkable, width, height, cell, reach = 6) {
  let best
  let bestDistance = Infinity
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = cell.x + dx
      const y = cell.y + dy
      if (x < 0 || y < 0 || x >= width || y >= height || !isWalkable(x, y)) continue
      const distance = Math.hypot(dx, dy)
      if (distance < bestDistance) {
        bestDistance = distance
        best = { x, y }
      }
    }
  }
  return best
}
