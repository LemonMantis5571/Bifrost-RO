// The route the Field Journal marks (client/world-navigation.mjs): from portal to portal, to a spot on a map, and
// what is said where no way is known. world.test.mjs has the first portal, a destination without a spot and a
// cancelled request.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createWorldNavigation } from "../world-navigation.mjs"

// A player on map `map`, over a host that knows the way `routes` gives for each question.
function guide(t, map, routes) {
  t.mock.timers.enable({ apis: ["setInterval"] })
  const state = { map, position: { x: 1, y: 1 }, navigationMark: undefined }
  const asked = [], walked = [], marked = [], notices = []
  const navigation = createWorldNavigation({
    state, walk: point => walked.push(point), mark: point => marked.push(point), notify: text => notices.push(text),
    api: { request: async path => { asked.push(path); if (routes[path] instanceof Error) throw routes[path]; return { route: routes[path] ?? null } } },
  })
  t.after(() => navigation.close())
  return { state, navigation, asked, walked, marked, notices }
}
const turn = () => new Promise(resolve => setImmediate(resolve))

test("each map entered on the way marks its own portal, without the player asking again", async t => {
  const { state, navigation, asked, walked } = guide(t, "prontera", {
    "route?from=prontera&to=geffen": [{ map: "prontera", x: 22, y: 203, to: "prt_fild05" }, { map: "prt_fild05", x: 19, y: 197, to: "geffen" }],
    "route?from=prt_fild05&to=geffen": [{ map: "prt_fild05", x: 19, y: 197, to: "geffen" }],
  })
  await navigation.navigate({ map: "geffen", x: 119, y: 107 })
  assert.equal(navigation.status, "prt_fild05 > geffen")
  state.map = "prt_fild05"
  t.mock.timers.tick(1000)
  await turn()
  assert.deepEqual(state.navigationMark, { map: "prt_fild05", x: 19, y: 197 })
  t.mock.timers.tick(5000)
  await turn()
  assert.equal(asked.length, 2, "a map's way is asked for once")
  navigation.next()
  assert.deepEqual(walked, [{ map: "prt_fild05", x: 19, y: 197 }])
})

test("a spot on the player's own map stays marked until the player stands beside it", async t => {
  const { state, navigation, marked, notices } = guide(t, "prontera", { "route?from=prontera&to=prontera": [] })
  await navigation.navigate({ map: "prontera", x: 50, y: 60 })
  assert.deepEqual(marked, [{ map: "prontera", x: 50, y: 60 }])
  state.position = { x: 50, y: 57 }
  t.mock.timers.tick(1000)
  assert.deepEqual(state.navigationMark, { map: "prontera", x: 50, y: 60 }, "three cells away is not there yet")
  state.position = { x: 50, y: 58 }
  t.mock.timers.tick(3000)
  assert.equal(state.navigationMark, undefined)
  assert.equal(navigation.status, "")
  assert.deepEqual(notices, ["Destination reached."], "said once")
})

test("a way that cannot be asked for is told once, asked for again later, and leaves no mark of the map before", async t => {
  const further = "route?from=prt_fild05&to=geffen"
  const routes = { "route?from=prontera&to=geffen": [{ map: "prontera", x: 22, y: 203, to: "prt_fild05" }], [further]: new Error("Request failed (502)") }
  const { state, navigation, notices } = guide(t, "prontera", routes)
  await navigation.navigate({ map: "geffen", x: 119, y: 107 })
  state.map = "prt_fild05"
  for (let second = 0; second < 5; second++) { t.mock.timers.tick(1000); await turn() }
  assert.deepEqual(notices, ["Request failed (502)"])
  assert.equal(state.navigationMark, undefined, "the last map's portal is not on this one")
  routes[further] = [{ map: "prt_fild05", x: 19, y: 197, to: "geffen" }]
  for (let second = 0; second < 10; second++) { t.mock.timers.tick(1000); await turn() }
  assert.deepEqual(state.navigationMark, { map: "prt_fild05", x: 19, y: 197 })
})

test("a map no portal leads to is said so, and nothing is marked to walk to", async t => {
  const { state, navigation, walked, marked } = guide(t, "prontera", {})
  await navigation.navigate({ map: "abyss_03", x: 10, y: 10 })
  assert.match(navigation.status, /^No known portal route to abyss_03/)
  assert.equal(state.navigationMark, undefined)
  navigation.next()
  assert.deepEqual([walked, marked], [[], []])
})
