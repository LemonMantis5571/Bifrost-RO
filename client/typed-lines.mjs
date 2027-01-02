// The lines typed before in a chat box: the Up and Down keys bring them back, as in the original client. The line being
// written when the first of them is asked for comes back after the newest one.

const kept = 50

/** @template Line */
export function createTypedLines() {
  /** @type {Line[]} */
  let lines = []
  // Where among them the box stands: behind the last one while a new line is written.
  let at = 0
  /** @type {Line | undefined} */
  let draft
  return {
    /** @param {Line} line @param {(a: Line, b: Line) => boolean} [same] a line said twice in a row is kept once */
    add(line, same = (a, b) => a === b) {
      if (!lines.length || !same(lines[lines.length - 1], line)) lines = [...lines, line].slice(-kept)
      at = lines.length
      draft = undefined
    },
    /**
     * The line for the Up or the Down key, or nothing when there is none that way.
     * @param {string} key
     * @param {Line} written what the box holds now
     */
    take(key, written) {
      const next = key === "ArrowUp" ? at - 1 : key === "ArrowDown" ? at + 1 : at
      if (next === at || next < 0 || next > lines.length) return undefined
      if (at === lines.length) draft = written
      at = next
      return at === lines.length ? draft : lines[at]
    },
  }
}
