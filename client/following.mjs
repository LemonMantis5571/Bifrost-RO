// Walking after another player, which the original client does on Shift + right click: once a second it asks to walk to
// where they stand or are going, and it gives up when they have been out of sight for ten seconds (both times are those
// of roBrowserLegacy's MapControl, which follows the original client). Whoever goes through a portal is so followed
// through it, and found again on the other side.

/** @typedef {{ x: number, y: number }} Cell */

const everyMs = 1000
const lostMs = 10000

/**
 * @param {object} parts
 * @param {(id: number) => Cell | undefined} parts.whereTo where somebody stands or is walking to; nothing when out of sight
 * @param {() => Cell | undefined} parts.here the character's own cell
 * @param {() => "walk" | "face" | "wait"} parts.can what the character can do now: walk, only turn as it sits, or nothing for the moment
 * @param {(cell: Cell) => void} parts.walk
 * @param {(cell: Cell) => void} parts.face
 * @param {(name: string) => void} [parts.onLost] they were out of sight for too long
 */
export function createFollowing({ whereTo, here, can, walk, face, onLost = (..._) => {} }) {
  /** @type {{ id: number, name: string } | undefined} */
  let target
  /** Where they were last seen going. @type {Cell | undefined} */
  let last
  let actedAt = -Infinity
  let seenAt = 0
  const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

  function step(now = performance.now()) {
    if (!target) return
    const seen = whereTo(target.id)
    if (seen) {
      last = seen
      seenAt = now
    } else if (now - seenAt > lostMs) {
      const { name } = target
      stop()
      onLost(name)
      return
    }
    if (now - actedAt < everyMs) return
    const own = here()
    const way = can()
    if (!own || !last || way === "wait") return
    actedAt = now
    if (way === "face") {
      if (seen) face(last)
      return
    }
    // Beside them is close enough, as nobody can stop on an occupied cell. Once they are gone, their last cell is
    // gone to: it may be a portal.
    if (apart(own, last) > (seen ? 1 : 0)) walk(last)
  }

  function stop() {
    target = undefined
    last = undefined
  }

  return {
    get target() { return target },
    start(id, name, now = performance.now()) {
      target = { id, name }
      last = undefined
      actedAt = -Infinity
      seenAt = now
      step(now)
    },
    stop,
    step,
    /** Another map, or another place on it: cells of the one before mean nothing, and the ten seconds begin anew. */
    moved(now = performance.now()) {
      last = undefined
      seenAt = now
    },
  }
}
