// Whether the host that served this page is still there.
//
// A page outlives its host. When the host closes, the page falls back to the sign-in screen, and the music
// of that screen would play on for as long as the tab lives, in a tab that nobody may be looking at. So the
// page asks the host for a small file: at once when the game connection is lost, and now and then while it
// waits at the sign-in screen, where no connection is open that could tell it. When the host does not
// answer, the page goes quiet and says so (client/main.mjs). After that it asks again only when the player
// comes back to the page or presses the button, so a page that is left behind does nothing at all.
//
// The answers are "here"; "refused", a host that is there and no longer takes this invite (a host that
// starts again makes a new one); and "gone", when nothing answered.
//
// The parts that touch the browser (fetch, the timers) are passed in, so the rules are tested in Node.

/** How long the host has for its answer. */
export const hostAnswerMs = 5000

/** Asks the host for the head of the text tables' manifest, which only the invite opens. */
export async function askHost(token, { fetcher = globalThis.fetch, timeoutMs = hostAnswerMs } = {}) {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), timeoutMs)
  try {
    const response = await fetcher(`/locale/${token}/en/manifest.json`, { method: "HEAD", cache: "no-store", signal: stop.signal })
    if (response.ok) return "here"
    return response.status === 403 ? "refused" : "gone"
  } catch {
    return "gone"
  } finally {
    clearTimeout(timer)
  }
}

/**
 * `ask()` resolves to one of the answers. `idle()` says whether no game connection is open. `onChange(answer)`
 * is called when the answer is not the one before.
 */
export function createHostWatch({ ask, idle = () => true, onChange = (..._) => {}, everyMs = 30000, againMs = 3000, timers = globalThis }) {
  let state = "here"
  let running
  let timer

  async function look(sure) {
    let answer = await ask()
    // One question without an answer is not yet a closed host: the network may have dropped for a moment.
    // It is asked once more, unless something else says the same (`sure`). A refusal is an answer, and stands.
    if (answer === "gone" && state === "here" && !sure) {
      await new Promise(resolve => timers.setTimeout(resolve, againMs))
      answer = await ask()
    }
    if (answer !== state) {
      state = answer
      onChange(state)
    }
    return state
  }

  // One look at a time: whoever asks while one is under way gets its answer.
  function check({ sure = false } = {}) {
    running ??= look(sure).finally(() => { running = undefined })
    return running
  }

  return {
    /** The last answer. */
    get state() { return state },
    /** Asks now. `sure`: the game connection was lost as well, so one question without an answer is enough. */
    check,
    /** Asks every `everyMs` while the host was there at the last look and no game connection is open. */
    start() {
      timer ??= timers.setInterval(() => {
        if (state === "here" && idle()) check().catch(() => {})
      }, everyMs)
    },
    stop() {
      timers.clearInterval(timer)
      timer = undefined
    },
  }
}
