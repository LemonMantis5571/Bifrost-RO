// The menu a right click opens in the world (client/game/world-menu.mjs): what is offered for whom.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createWorldMenu } = await import("../game/world-menu.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

const me = 2000001, bob = 2000002

function game() {
  const state = new GameState()
  state.reset(me)
  state.chooseCharacter({ name: "Me" })
  const sent = [], told = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const controls = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const { worldMenu } = createWorldMenu(/** @type {any} */ ({ state, session, tell: text => told.push(text), windows: { whispers: { open: name => sent.push(["whispers", name]) } }, game: { controls, hud: {} } }))
  /** Opens the menu over an actor: its lines, by what they say. */
  const over = actor => {
    document.body.children.length = 0
    worldMenu({ kind: "actor", actor }, 0, 0)
    return new Map((document.body.children.at(-1)?.querySelectorAll("button") ?? []).map(button => [button.textContent, button]))
  }
  return { state, sent, told, over }
}
const player = { kind: "player", id: bob, name: "Bob" }

test("a monster is attacked, alone or with the companions the player has", () => {
  const { state, sent, over } = game()
  const poring = { kind: "monster", id: 9, name: "Poring" }
  assert.deepEqual([...over(poring).keys()], [ui.world.attack("Poring")])
  state.homunculus = /** @type {any} */ ({ gid: 70, alive: true })
  state.mercenary = /** @type {any} */ ({ gid: 80 })
  const lines = over(poring)
  assert.deepEqual([...lines.keys()], [ui.world.attack("Poring"), ui.homunculus.attack("Poring"), ui.mercenary.attack("Poring")])
  lines.get(ui.mercenary.attack("Poring")).click()
  assert.deepEqual(sent, [["homunAttack", 80, 9, true]])
})

test("only the party's leader invites, and nobody who is in the party already", () => {
  const { state, over } = game()
  const invite = ui.party.invitePlayer("Bob")
  assert.ok(over(player).has(invite))
  const members = new Map([[me, { accountId: me, leader: true }]])
  state.party = /** @type {any} */ ({ members })
  assert.ok(over(player).has(invite))
  members.set(bob, { accountId: bob, leader: false })
  assert.ok(!over(player).has(invite))
  members.delete(bob)
  members.set(me, { accountId: me, leader: false })
  assert.ok(!over(player).has(invite))
})

test("a guild member invites only with the right to, and only the master makes allies", () => {
  const { state, over } = game()
  const invite = ui.guild.invitePlayer("Bob"), ally = ui.guild.allyPlayer("Bob")
  state.guild = /** @type {any} */ ({ id: 7, master: false, mode: 0 })
  assert.ok(!over(player).has(invite))
  state.guild = /** @type {any} */ ({ id: 7, master: false, mode: 0x01 })
  assert.ok(over(player).has(invite))
  assert.ok(!over({ ...player, guildId: 8 }).has(ally))
  state.guild = /** @type {any} */ ({ id: 7, master: true, mode: 0x11 })
  assert.ok(over({ ...player, guildId: 8 }).has(ally))
  assert.ok(!over({ ...player, guildId: 7 }).has(ally))
})

test("adoption is offered to a first job in the party, and says that the Wedding Ring must be worn", () => {
  const { state, sent, told, over } = game()
  state.self.level = 70
  state.party = /** @type {any} */ ({ members: new Map([[bob, { accountId: bob }]]) })
  state.entities.set(bob, { id: bob, kind: 0, name: "Bob", job: 3 })
  const adopt = ui.adoption.adopt("Bob")
  over(player).get(adopt).click()
  assert.deepEqual(told, [ui.adoption.ring])
  state.items.set(2, { index: 2, id: 2634, count: 1, equipped: 128 })
  over(player).get(adopt).click()
  assert.deepEqual(sent, [["adoptRequest", bob]])
  state.entities.get(bob).job = 7
  assert.ok(!over(player).has(adopt))
})

test("another player can be followed from the menu too, as a finger has no Shift and right click", () => {
  const { sent, over } = game()
  over(player).get(ui.world.followPlayer("Bob")).click()
  assert.deepEqual(sent, [["follow", bob]])
})

test("a whisper to another player is written in a window of its own", () => {
  const { sent, over } = game()
  over(player).get(ui.world.whisper("Bob")).click()
  assert.deepEqual(sent, [["whispers", "Bob"]])
})
