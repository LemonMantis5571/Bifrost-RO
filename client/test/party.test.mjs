// The Party window (client/ui/party.mjs): forming a party, its settings and members, and the friends list on its
// second tab. The game's state is the real one; the session writes down what it was asked to send.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createParty } = await import("../ui/party.mjs")
const { decodeMapPacket } = await import("../map-events.mjs")
const { lengths, partyRefuse } = await import("../protocol.mjs")

const me = 2000001, bob = 2000002, eve = 2000003
const member = (accountId, name, over = {}) => ({ accountId, name, leader: false, online: true, map: "prontera", job: 1, level: 50, ...over })

const fire = (node, type) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} }) }
const isBox = node => (node.type ?? node.attributes.type) === "checkbox"
const textOf = node => (node instanceof Node ? node.textContent + node.children.map(textOf).join("") : String(node))

function open() {
  const state = new GameState()
  state.reset(me)
  state.apply({ type: "map", map: "prontera", position: { x: 1, y: 1 } })
  const sent = [], whispered = [], told = [], followed = [], near = new Set()
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { jobName: job => `Job ${job}`, mapName: map => map }
  const win = createParty({ state, locale, session, assets: undefined, onWhisper: name => whispered.push(name), onNotice: text => told.push(text), onFollow: id => followed.push(id), inSight: id => near.has(id) })
  win.open()
  const button = text => win.root.querySelectorAll("button").find(node => textOf(node) === text)
  const rows = () => win.root.querySelectorAll("div").filter(node => /^member( |$)/.test(node.className))
  const row = name => rows().find(node => textOf(node).includes(name))
  const submit = text => { const form = win.root.querySelector("form"); form.querySelector("input").value = text; fire(form, "submit") }
  // The labels of the menu a right click opens, and a press on one of them.
  const menu = node => { document.body.children = []; fire(node, "contextmenu"); return document.body.querySelectorAll("button") }
  return { state, win, sent, followed, near, whispered, told, button, rows, row, submit, menu }
}
const party = (...members) => ({ type: "party", name: "Porings", members })

test("a name founds a party, and the window then lists its members with the leader first", () => {
  const { state, sent, rows, submit } = open()
  submit("  ")
  assert.deepEqual(sent, [], "a party needs a name")
  submit(" Porings ")
  assert.deepEqual(sent, [["partyCreate", "Porings"]])
  state.apply(party(member(eve, "Eve", { online: false }), member(bob, "Bob"), member(me, "Me", { leader: true })))
  assert.deepEqual(rows().map(node => ["Me", "Bob", "Eve"].find(name => textOf(node).includes(name))), ["Me", "Bob", "Eve"])
  submit("Alice")
  assert.deepEqual(sent.at(-1), ["partyInvite", "Alice"], "the same place now invites")
})

test("the leader changes how EXP is shared, one setting at a time, and nobody else can", () => {
  const { state, win, sent } = open()
  state.apply(party(member(me, "Me", { leader: true }), member(bob, "Bob")))
  const option = text => win.root.querySelectorAll("button").find(node => textOf(node).startsWith(text))
  state.apply({ type: "partyOption", expShare: 0, itemPickup: true, itemShare: false })
  option(ui.party.expShare).click()
  assert.deepEqual(sent, [["partyOption", { expShare: true, itemPickup: true, itemShare: false }]])
  state.apply({ type: "partyOption", expShare: 1 })
  option(ui.party.expShare).click()
  assert.deepEqual(sent.at(-1), ["partyOption", { expShare: false, itemPickup: true, itemShare: false }], "what the server took is the next click's start")

  sent.length = 0
  state.apply(party(member(me, "Me"), member(bob, "Bob", { leader: true })))
  option(ui.party.expShare).click()
  assert.deepEqual(sent, [])
})

test("the leader hands the party over or removes a member from the menu, and an offline member can only be removed", () => {
  const { state, sent, row, menu } = open()
  state.apply(party(member(me, "Me", { leader: true }), member(bob, "Bob"), member(eve, "Eve", { online: false })))
  const [, lead, expel] = menu(row("Bob"))
  assert.deepEqual([lead, expel].map(node => node.textContent), [ui.party.delegateLeader, ui.party.expel])
  lead.click()
  expel.click()
  assert.deepEqual(sent, [["partyDelegateLeader", bob], ["partyExpel", bob, "Bob"]])
  assert.deepEqual(menu(row("Eve")).map(node => node.textContent), [ui.party.expel])
  assert.deepEqual(menu(row("Me")), [], "not on oneself")

  state.apply(party(member(me, "Me"), member(bob, "Bob", { leader: true })))
  assert.deepEqual(menu(row("Bob")).map(node => node.textContent), [ui.world.whisper("Bob")], "and not for a member who does not lead")
})

test("a member's health changes on its own line, and leaves the name being typed below alone", () => {
  const { state, win, row } = open()
  state.apply(party(member(me, "Me"), member(bob, "Bob", { leader: true })))
  const typed = win.root.querySelector("input")
  typed.value = "Ali"
  state.apply({ type: "partyHealth", accountId: bob, hp: 45, maxHp: 100 })
  assert.ok(textOf(row("Bob")).includes("45%"))
  state.apply({ type: "parameter", values: { hp: 80, maxHp: 100 } })
  assert.ok(textOf(row("Me")).includes("80%"))
  assert.equal(win.root.querySelector("input"), typed)
  assert.equal(typed.value, "Ali")
})

test("a name being typed outlives what happens to the others, in the party and among the friends", () => {
  const { state, win, button, rows, sent } = open()
  state.apply(party(member(me, "Me", { leader: true }), member(bob, "Bob")))
  const typing = text => {
    const field = win.root.querySelector("input")
    field.value = text
    field.focus()
  }
  const holds = text => {
    const field = win.root.querySelector("input")
    assert.equal(field.value, text)
    assert.equal(document.activeElement, field, "the cursor is still in it")
  }
  typing("Ali")
  state.apply(party(member(me, "Me", { leader: true }), member(bob, "Bob", { map: "payon" }), member(eve, "Eve")))
  assert.equal(rows().length, 3)
  holds("Ali")

  state.apply({ type: "friends", friends: [{ accountId: bob, charId: 12, name: "Bob" }] })
  button(ui.friends.tab).click()
  typing("Al")
  state.apply({ type: "friendOnline", accountId: bob, charId: 12, online: true })
  holds("Al")
  assert.deepEqual(sent, [])
})

test("friends who are online come first and are whispered with a double click; one is removed from the menu, and one asked by name", () => {
  const { state, sent, whispered, told, button, rows, row, submit, menu } = open()
  state.apply({ type: "friends", friends: [{ accountId: bob, charId: 12, name: "Bob" }, { accountId: eve, charId: 13, name: "Eve" }] })
  button(ui.friends.tab).click()
  state.apply({ type: "friendOnline", accountId: eve, charId: 13, online: true })
  assert.deepEqual(rows().map(node => (textOf(node).includes("Eve") ? "Eve" : "Bob")), ["Eve", "Bob"])
  fire(row("Eve"), "dblclick")
  fire(row("Bob"), "dblclick")
  assert.deepEqual(whispered, ["Eve"], "nobody can whisper to someone who is away")

  const [remove] = menu(row("Bob"))
  assert.equal(remove.textContent, ui.friends.remove)
  remove.click()
  assert.deepEqual(sent, [["friendRemove", bob, 12]])
  submit("Alice")
  assert.deepEqual(sent.at(-1), ["friendAdd", "Alice"])
  assert.deepEqual(told, [ui.friends.asked("Alice")])
})

test("the box that blocks invitations asks the server, and shows what the server keeps for the character", () => {
  const { state, win, sent } = open()
  const box = win.root.querySelectorAll("input").find(isBox)
  assert.ok(!box.checked)
  box.checked = true
  fire(box, "change")
  assert.deepEqual(sent, [["partyRefuse", true]])
  assert.deepEqual([...partyRefuse(true)], [0xc8, 0x02, 1])
  // ZC_PARTY_CONFIG, as clif_partyinvitationstate writes it when the character enters the game.
  assert.equal(lengths.map.get(0x02c9), 3)
  state.apply(decodeMapPacket(0x02c9, Uint8Array.of(0xc9, 0x02, 0)))
  assert.equal(box.checked, false)
  state.apply(decodeMapPacket(0x02c9, Uint8Array.of(0xc9, 0x02, 1)))
  assert.equal(box.checked, true)
  assert.equal(state.refusesParty, true)
  state.apply(party(member(me, "Me", { leader: true })))
  assert.equal(win.root.querySelectorAll("input").some(isBox), false, "nobody invites a member of a party")
})

test("the crown moves to the new leader, and with it the leader's menu", () => {
  const { state, row, rows, menu } = open()
  state.apply(party(member(me, "Me", { leader: true }), member(bob, "Bob")))
  // ZC_CHANGE_GROUP_MASTER, as clif_party_leaderchanged writes it: the old leader, then the new one.
  assert.equal(lengths.map.get(0x07fc), 10)
  const bytes = new Uint8Array(10)
  new DataView(bytes.buffer).setUint16(0, 0x07fc, true)
  new DataView(bytes.buffer).setUint32(2, me, true)
  new DataView(bytes.buffer).setUint32(6, bob, true)
  state.apply(decodeMapPacket(0x07fc, bytes))
  assert.deepEqual([...state.party.members.values()].map(entry => entry.leader), [false, true])
  assert.equal(rows()[0], row("Bob"), "the leader stands first")
  assert.equal(menu(row("Bob")).length, 1, "only a leader may pass the lead on or expel")
})

test("a member's menu whispers to them, and follows them while they are in sight", () => {
  const { state, near, whispered, followed, row, menu } = open()
  state.apply(party(member(me, "Me"), member(bob, "Bob", { leader: true }), member(eve, "Eve", { online: false })))
  const [whisper] = menu(row("Bob"))
  whisper.click()
  assert.deepEqual(whispered, ["Bob"])
  near.add(bob)
  menu(row("Bob")).find(node => node.textContent === ui.world.followPlayer("Bob")).click()
  assert.deepEqual(followed, [bob])
  assert.deepEqual(menu(row("Eve")), [], "nothing to do with someone who is offline")
})

test("the friends list says whose whispers open a window", async () => {
  const { createToggles } = await import("../toggles.mjs")
  const state = new GameState()
  state.reset(me)
  const toggles = createToggles({ storage: undefined, root: undefined })
  const win = createParty({ state, locale: {}, session: {}, assets: undefined, toggles })
  win.open()
  win.root.querySelectorAll("button").find(node => textOf(node) === ui.friends.tab).click()
  const box = text => win.root.querySelectorAll("label").find(node => textOf(node) === text).querySelector("input")
  assert.equal(box(ui.whispers.options.chatStrangers).checked, true)
  fire(box(ui.whispers.options.chatStrangers), "change")
  assert.deepEqual([toggles.get("chatStrangers"), toggles.get("chatFriends")], [false, true])
  assert.equal(box(ui.whispers.options.chatStrangers).checked, false)
})
