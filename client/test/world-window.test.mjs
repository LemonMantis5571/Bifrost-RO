// The Field Journal (client/ui/world.mjs) over a stand-in for the host: hiring a companion and paying for it, orders
// that wait for the bot, and the atlas. world.test.mjs has the roster's filters, wardrobe.test.mjs the outfits.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createWorldWindow } = await import("../ui/world.mjs")
const words = ui.world

const me = 2000001
const mira = (over = {}) => ({ id: "botmira", name: "Mira", job: "Priest", level: 80, online: true, hp: 10, maxHp: 10, skills: [], ...over })
const turns = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)) }

// `answer(path, body)` is the host; it is asked for the roster as soon as the window opens.
async function open(t, answer) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] })
  const state = new GameState()
  state.reset(me)
  const asked = [], sent = [], routes = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return true } })
  const win = createWorldWindow({
    state, session, assets: undefined, costumes: undefined, selfLook: () => undefined,
    api: { request: async (path, body) => { asked.push(body ? { path, ...body } : path); return answer(path, body) } },
    locale: { prepareItems: async () => {}, item: () => undefined, skill: () => undefined, entity: () => undefined, job: () => undefined, equipmentSprites: () => ({}) },
    navigation: { status: "", navigate: entry => routes.push(entry), next() {}, stop() {} },
  })
  win.open()
  await turns()
  const lead = (leader = true) => { state.party = { members: new Map([[me, { accountId: me, leader }]]) } }
  const holds = (node, label) => [node, ...node.querySelectorAll("span"), ...node.querySelectorAll("strong")].some(each => each.textContent === label)
  const press = async (label, node = win.root) => { node.querySelectorAll("button").find(button => holds(button, label)).click(); await turns() }
  const status = () => win.root.querySelectorAll("p").find(node => node.attributes["aria-live"]).textContent
  // Lets `ms` go by, with the host answering in between.
  const pass = async ms => { for (let left = ms; left > 0; left -= 250) { t.mock.timers.tick(250); await turns() } }
  const posts = () => asked.filter(request => typeof request === "object")
  return { win, state, asked, posts, sent, routes, lead, press, status, pass }
}

test("only a party's leader recruits, and a bot is asked into the party before the host is", async t => {
  let bot = mira()
  const { posts, sent, lead, press, status, pass } = await open(t, (path, body) => (body ? { status: "done", message: "Mira joins you" } : { bots: [bot] }))
  await press(words.recruit)
  assert.equal(status(), words.createParty)
  lead(false)
  await press(words.recruit)
  assert.equal(status(), words.leaderOnly)
  assert.deepEqual([sent, posts()], [[], []])

  lead()
  await press(words.recruit)
  assert.deepEqual(sent, [["partyInvite", "Mira"]])
  assert.deepEqual(posts(), [], "she has not come yet")
  bot = mira({ leaderAccountId: me })
  await pass(1000)
  assert.deepEqual(posts(), [{ path: "companions", bot: "botmira", action: "recruit" }])
  assert.equal(status(), "Mira joins you")
})

test("an invitation nobody takes up ends by itself and hires nobody", async t => {
  const { asked, posts, lead, press, status, pass } = await open(t, () => ({ bots: [mira()] }))
  lead()
  await press(words.recruit)
  await pass(10_000)
  assert.equal(status(), words.inviteFailed)
  const questions = asked.length
  await pass(5000)
  assert.equal(asked.length, questions)
  assert.deepEqual(posts(), [])
})

test("a hiring fee is paid only after the player agrees, and never in the middle of an NPC's conversation", async t => {
  let paid = false
  const { state, posts, sent, lead, press, status, pass } = await open(t, (path, body) => {
    if (!body) return { bots: [mira({ leaderAccountId: me })] }
    if (!body.receipt) return { paymentRequired: { fee: 8000, item: 0, count: 0, code: "a1b2" } }
    if (!paid) throw new Error("The fee has not arrived")
    return { status: "done", message: "Hired" }
  })
  lead()
  await press(words.recruit)
  await press(words.cancel, document.body)
  assert.equal(status(), words.cancelled)
  state.npc = { id: 7 }
  await press(words.recruit)
  await press(words.recruit, document.body)
  assert.equal(status(), words.closeNpc)
  assert.deepEqual(sent, [], "nothing was paid")

  state.npc = undefined
  await press(words.recruit)
  await press(words.recruit, document.body)
  assert.deepEqual(sent, [["whisper", "npc:BifrostWorldHire", "hire#a1b2"]])
  await pass(2000)
  paid = true
  await pass(1000)
  assert.equal(status(), "Hired")
  assert.equal(sent.length, 1, "the fee is paid once however long the receipt takes")
  assert.deepEqual(posts().at(-1), { path: "companions", bot: "botmira", action: "recruit", receipt: "a1b2" })
})

test("an order shows the bot's own answer, and one the bot never answers is not asked about for ever", async t => {
  let answered = false
  const { asked, posts, press, status, pass } = await open(t, (path, body) => {
    if (body) return { status: "pending", id: 5 }
    if (path === "commands/5") return answered ? { status: "failed", message: "Stand within two cells of the companion" } : { status: "pending" }
    return { bots: [mira({ companion: {} })] }
  })
  await press(words.stay)
  assert.deepEqual(posts(), [{ path: "companions", bot: "botmira", action: "order", order: "stay" }])
  assert.equal(status(), words.pending)
  answered = true
  await pass(500)
  assert.equal(status(), "Stand within two cells of the companion")

  answered = false
  await press(words.stay)
  await pass(10_000)
  const questions = asked.length
  await pass(10_000)
  assert.equal(asked.length, questions)
})

test("an atlas page that cannot be fetched says why, whichever button asked for it", async t => {
  let down = false
  const { win, press, status } = await open(t, async path => {
    if (path === "companions") return { bots: [] }
    if (down) throw new Error("Request failed (502)")
    return { entries: [{ kind: "monster", name: "Poring", id: 1002, level: 1, drops: [{ id: 909, name: "Jellopy", rate: 70 }] }], total: 100 }
  })
  const kind = value => { const list = win.root.querySelector("select"); list.value = value; list.onchange() }
  const fails = async act => {
    down = true
    await act()
    await turns()
    assert.equal(status(), "Request failed (502)")
    down = false
    // An entry has a way back, a list its kinds.
    if (win.root.querySelector("select")) kind("monster")
    else await press(words.back)
    await turns()
    assert.equal(status(), "", "the next page that comes takes the message away")
  }
  await press(words.atlas)
  await fails(() => press(words.next))
  await press(words.next)
  await fails(() => press(words.previous))
  await fails(() => kind("item"))
  await press("Poring")
  await fails(() => press("Jellopy (70%)"))
  await press("Poring")
  await fails(() => press(words.back))
})

test("the atlas shows the answer to the last search, even when an older one comes later, and marks a route from it", async t => {
  const waiting = new Map()
  const { win, routes, press, asked } = await open(t, path => (path === "companions" ? { bots: [] } : new Promise(resolve => waiting.set(path, resolve))))
  const find = (name, map) => ({ entries: [{ kind: "npc", name, map, x: 10, y: 20 }], total: 1 })
  const search = async text => {
    const field = win.root.querySelectorAll("input").find(node => node.attributes["aria-label"] === words.searchAtlas)
    field.value = text
    field.onchange()
    await turns()
  }
  await press(words.atlas)
  waiting.get("search?q=&kind=&offset=0")({ entries: [], total: 0 })
  await turns()
  await search("kafra")
  await search("tool & dealer")
  assert.equal(asked.at(-1), "search?q=tool%20%26%20dealer&kind=&offset=0")
  waiting.get(asked.at(-1))(find("Tool Dealer", "prt_in"))
  await turns()
  waiting.get("search?q=kafra&kind=&offset=0")(find("Kafra Employee", "prontera"))
  await turns()
  const names = win.root.querySelectorAll("strong").map(node => node.textContent)
  assert.deepEqual(names, ["Tool Dealer"])
  await press(words.navigate)
  assert.equal(routes[0].map, "prt_in")
})
