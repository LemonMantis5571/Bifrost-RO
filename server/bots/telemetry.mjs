// Hunt telemetry (Bifrost's own): one line of JSON per thing a bot squad does or suffers while it hunts, so a run
// can be replayed, measured and searched for defects afterwards (mvp-report.mjs reads these lines).
//
// Every event carries `t`, the milliseconds since the run began, so a video recorded alongside can be cut by the
// same clock: the `run.start` event holds the wall-clock time the run began, and the director's `recording.start`
// event holds the moment filming did. Fields that are undefined are dropped to keep the file small.
import { createWriteStream, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"

const stamp = (date = new Date()) => date.toISOString().replace(/[:.]/g, "-").slice(0, 19)

/**
 * A recorder for one run. `dir` is where `<run>.jsonl` goes (omit it to keep events in memory only, as the tests
 * do), `clock` is Date.now unless a test gives its own, `keep` bounds the events held in memory, and `echo` is
 * called with each event (the harness prints the important ones).
 * @param {{ dir?: string, run?: string, clock?: () => number, keep?: number, echo?: (event: any) => void }} [options]
 */
export function createTelemetry({ dir, run = stamp(), clock = Date.now, keep = 200000, echo } = {}) {
  const began = clock()
  const events = []
  let stream
  let file
  if (dir) {
    mkdirSync(dir, { recursive: true })
    file = path.join(dir, `${run}.jsonl`)
    stream = createWriteStream(file, { flags: "a" })
  }
  const telemetry = {
    run,
    file,
    began,
    events,
    /** Records `kind` for `who` (a bot's name, "squad" or "run") with the fields in `data`. */
    emit(kind, who = "run", data = {}) {
      const event = { t: clock() - began, kind, who }
      for (const [key, value] of Object.entries(data)) if (value !== undefined) event[key] = value
      events.push(event)
      if (events.length > keep) events.splice(0, events.length - keep)
      stream?.write(`${JSON.stringify(event)}\n`)
      echo?.(event)
      return event
    },
    /** The events of one kind (a string or a prefix ending in a dot, such as "hunt."), for tests and reports. */
    of(kind) {
      return events.filter(event => (kind.endsWith(".") ? event.kind.startsWith(kind) : event.kind === kind))
    },
    close() {
      return /** @type {Promise<void>} */ (new Promise(resolve => (stream ? stream.end(resolve) : resolve())))
    },
  }
  telemetry.emit("run.start", "run", { wall: began, run })
  return telemetry
}

/** The events of a run's JSONL file, in order; lines that are not JSON (a cut-off last line) are skipped. */
export function readEvents(file) {
  const events = []
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      // The run was killed in the middle of a write.
    }
  }
  return events
}

/**
 * Notes what a bot's position says about whether it is stuck: it calls `stuck(position, now)` once per tick and
 * gets back the number of milliseconds the bot has stood on the same cell (0 once it moved), so a caller can
 * decide how long a bot may stand still. A cell is the same when it is within `slack` cells of the last one.
 */
export function stillness({ slack = 1.5 } = {}) {
  let anchor
  let since = 0
  return (position, now) => {
    if (!position) return 0
    if (!anchor || Math.hypot(anchor.x - position.x, anchor.y - position.y) > slack) {
      anchor = { x: position.x, y: position.y }
      since = now
    }
    return now - since
  }
}
