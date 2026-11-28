// Whether the host is still there: the question the page asks, and when it asks it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { askHost, createHostWatch } from "../host-watch.mjs"

const token = "0123456789abcdef0123456789abcdef"

test("the host is asked for the head of a file that only the invite opens", async () => {
  const asked = []
  const fetcher = answer => async (url, options) => {
    asked.push({ url, method: options.method, cache: options.cache })
    if (answer instanceof Error) throw answer
    return answer
  }
  assert.equal(await askHost(token, { fetcher: fetcher({ ok: true, status: 200 }) }), "here")
  assert.deepEqual(asked[0], { url: `/locale/${token}/en/manifest.json`, method: "HEAD", cache: "no-store" })
  // A host that started again has a new invite, and turns the old one away.
  assert.equal(await askHost(token, { fetcher: fetcher({ ok: false, status: 403 }) }), "refused")
  // Only the bridge is left, or the host fails: there is nothing to play on.
  assert.equal(await askHost(token, { fetcher: fetcher({ ok: false, status: 502 }) }), "gone")
  assert.equal(await askHost(token, { fetcher: fetcher(new TypeError("Failed to fetch")) }), "gone")
})

test("a host that takes too long to answer counts as gone", async () => {
  const fetcher = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")))
  })
  assert.equal(await askHost(token, { fetcher, timeoutMs: 20 }), "gone")
})

// Timers that run when the test says so.
function fakeTimers() {
  const waiting = []
  let every
  return {
    setTimeout(run, ms) { waiting.push({ run, ms }) },
    setInterval(run, ms) { every = { run, ms }; return 1 },
    clearInterval() { every = undefined },
    get every() { return every },
    get waiting() { return waiting.map(entry => entry.ms) },
    elapse() { waiting.shift().run() },
  }
}

function setup(answers, options = {}) {
  const timers = fakeTimers()
  const changes = []
  let asked = 0
  const watch = createHostWatch({
    ask: async () => { asked++; return answers.shift() ?? "here" },
    onChange: answer => changes.push(answer),
    timers, ...options,
  })
  return { watch, timers, changes, asked: () => asked }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

test("one question without an answer is asked once more before the host counts as gone", async () => {
  const blip = setup(["gone", "here"])
  const looking = blip.watch.check()
  await settle()
  assert.deepEqual(blip.timers.waiting, [3000])
  assert.equal(blip.watch.state, "here")
  blip.timers.elapse()
  assert.equal(await looking, "here")
  assert.deepEqual(blip.changes, [])
  assert.equal(blip.asked(), 2)

  const closed = setup(["gone", "gone"])
  const second = closed.watch.check()
  await settle()
  closed.timers.elapse()
  assert.equal(await second, "gone")
  assert.deepEqual(closed.changes, ["gone"])
  assert.equal(closed.watch.state, "gone")
})

test("with the game connection lost as well, one question is enough", async () => {
  const { watch, timers, changes, asked } = setup(["gone"])
  assert.equal(await watch.check({ sure: true }), "gone")
  assert.deepEqual(changes, ["gone"])
  assert.deepEqual(timers.waiting, [])
  assert.equal(asked(), 1)
})

test("a refusal stands at once, and a host that answers again is said to be back", async () => {
  const { watch, timers, changes, asked } = setup(["refused", "refused", "gone", "here", "here"])
  assert.equal(await watch.check(), "refused")
  assert.deepEqual(timers.waiting, [])
  assert.equal(await watch.check(), "refused") // the same answer again changes nothing
  assert.deepEqual(changes, ["refused"])
  assert.equal(await watch.check(), "gone") // from a host that is not there, one answer is enough
  assert.equal(await watch.check(), "here")
  assert.deepEqual(changes, ["refused", "gone", "here"])
  assert.equal(await watch.check(), "here")
  assert.equal(changes.length, 3)
  assert.equal(asked(), 5)
})

test("whoever asks while a look is under way gets its answer", async () => {
  const { watch, asked } = setup(["gone"])
  const [first, second] = [watch.check({ sure: true }), watch.check()]
  assert.equal(first, second)
  assert.equal(await second, "gone")
  assert.equal(asked(), 1)
})

test("the host is asked now and then only at the sign-in screen, and not at all once it is gone", async () => {
  let idle = false
  const { watch, timers, changes, asked } = setup(["here", "gone", "gone"], { idle: () => idle, everyMs: 30000 })
  watch.start()
  watch.start() // started twice is started once
  assert.equal(timers.every.ms, 30000)
  timers.every.run() // in the game: the connection itself tells of a host that closes
  await settle()
  assert.equal(asked(), 0)
  idle = true
  timers.every.run()
  await settle()
  assert.equal(asked(), 1)
  timers.every.run()
  await settle()
  timers.elapse()
  await settle()
  assert.deepEqual(changes, ["gone"])
  assert.equal(asked(), 3)
  timers.every.run() // a page that was left behind does nothing
  await settle()
  assert.equal(asked(), 3)
  watch.stop()
  assert.equal(timers.every, undefined)
})
