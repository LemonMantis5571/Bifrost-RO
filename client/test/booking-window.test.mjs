// The Party Booking window (client/ui/booking.mjs): searching the board, posting a party and changing or taking down
// the entry. The packets and the board itself are tested in booking.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { bookingMapId } = await import("../booking.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createBooking } = await import("../ui/booking.mjs")

const words = ui.booking
const maps = ["prontera", "gef_fild10", "pay_dun00"]
const orcs = bookingMapId(maps, "gef_fild10"), payon = bookingMapId(maps, "pay_dun00")
// Lets the window open: it reads the places to hunt first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
const fire = (node, type) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, preventDefault() {}, stopPropagation() {} }) }
const ad = (index, name, over = {}) => ({ index, name, posted: Date.now() / 1000, level: 60, map: payon, jobs: [8], ...over })

async function open() {
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me", level: 50 })
  state.apply({ type: "map", map: "prontera", position: { x: 1, y: 1 } })
  const sent = [], whispered = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = {
    leveling: async () => ({ spots: [{ map: "gef_fild10" }, { map: "pay_dun00" }, { map: "gone_dun01" }] }),
    mapList: () => maps, mapName: map => `Map ${map}`, jobName: job => `Job ${job}`,
  }
  const win = createBooking({ state, locale, session, onWhisper: name => whispered.push(name) })
  win.open()
  await drawn()
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const field = name => ["input", "select"].flatMap(tag => win.root.querySelectorAll(tag)).find(node => node.attributes.name === name)
  const choose = (name, value) => { field(name).value = value; fire(field(name), field(name).tag === "select" ? "change" : "input") }
  const search = () => fire(win.root.querySelector("form"), "submit")
  const listed = () => win.root.querySelectorAll("li").map(node => node.querySelector("strong").textContent)
  return { state, win, sent, whispered, button, field, choose, search, listed }
}

test("the board opens on parties for the player's own level, and is searched by a place or by a job", async () => {
  const { sent, field, choose, search } = await open()
  assert.deepEqual(sent, [["bookingSearch", { level: 50, map: 0, job: -1, from: 0, count: 10 }]])
  assert.equal(field("searchPlace").children.length, 3, "anywhere and the two places this host has")
  choose("searchLevel", "150")
  choose("searchPlace", orcs)
  search()
  assert.deepEqual(sent.at(-1), ["bookingSearch", { level: 99, map: orcs, job: -1, from: 0, count: 10 }])
  choose("searchJob", 8)
  search()
  assert.deepEqual(sent.at(-1), ["bookingSearch", { level: 99, map: 0, job: 8, from: 0, count: 10 }], "rAthena matches one of them, never both")
})

test("the newest entry stands first, and its button whispers to the one who posted it", async () => {
  const { state, whispered, listed, button } = await open()
  state.apply({ type: "bookingList", more: false, ads: [ad(3, "Bob"), ad(4, "Eve")] })
  assert.deepEqual(listed(), ["Eve", "Bob"])
  button(words.whisper).click()
  assert.deepEqual(whispered, ["Eve"])
  state.apply({ type: "bookingRemoved", index: 4 })
  assert.deepEqual(listed(), ["Bob"])
})

test("a party is posted with its level, its place and the jobs it wants", async () => {
  const { sent, button, choose } = await open()
  choose("postLevel", "0")
  choose("postPlace", payon)
  choose("job0", 8)
  choose("job3", 7)
  button(words.postButton).click()
  assert.deepEqual(sent.at(-1), ["bookingRegister", 50, payon, [8, 7]], "without a level it is the player's own")
})

test("the player's own entry stands apart from the others, where its jobs are changed and it is taken down", async () => {
  const { state, sent, listed, button, choose } = await open()
  state.apply({ type: "bookingAdded", ad: ad(5, "Me") })
  state.apply({ type: "bookingAdded", ad: ad(6, "Bob") })
  assert.deepEqual(listed(), ["Bob"])
  assert.equal(button(words.postButton), undefined, "the server keeps one entry a character")
  choose("job1", 7)
  button(words.saveJobs).click()
  assert.deepEqual(sent.at(-1), ["bookingUpdate", [8, 7]])
  button(words.takeDown).click()
  assert.deepEqual(sent.at(-1), ["bookingDelete"])
  state.apply({ type: "bookingTakenDown", result: 0 })
  assert.ok(button(words.postButton))
})

test("what the player is filling in stays while others post to the board", async () => {
  const { state, field, choose } = await open()
  choose("searchLevel", "70")
  choose("searchJob", 8)
  choose("job2", 7)
  choose("postLevel", "65")
  const before = field("job2")
  state.apply({ type: "bookingAdded", ad: ad(6, "Bob") })
  assert.notEqual(field("job2"), before, "the board was drawn anew")
  assert.deepEqual(["searchLevel", "searchJob", "postLevel", "job2"].map(name => field(name).value), ["70", "8", "65", "7"])
  choose("postPlace", payon)
  choose("job0", 9)
  state.apply({ type: "bookingRemoved", index: 6 })
  assert.deepEqual(["postLevel", "postPlace", "job0", "job2"].map(name => field(name).value), ["65", String(payon), "9", "7"], "in whichever order it was filled in")
})
