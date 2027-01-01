// How the character and those around it show in the world (client/game/appearance.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { me, parts } from "./support/parts.mjs"

const { createAppearance } = await import("../game/appearance.mjs")

function game({ watching = false } = {}) {
  const shown = { gear: undefined, parties: 0, asked: 0, teamOf: undefined }
  const scene = {
    setSelfHealth: (...bars) => { shown.bars = bars }, setSelfGear: gear => { shown.gear = gear },
    setTeams: teamOf => { shown.teamOf = teamOf }, setParty: () => { shown.parties++ },
  }
  const made = parts({ scene, watching, askPartyVitals: () => { shown.asked++ } })
  return { ...made, shown, ...createAppearance(made.parts) }
}

test("the weapon and shield in hand are what the bag says is worn; a two-handed weapon has no shield", () => {
  const { state, shown, showCharacter } = game()
  state.inventoryReady = false
  showCharacter()
  assert.equal(shown.gear, undefined, "nothing is known before the bag has come")
  state.inventoryReady = true
  state.items.set(2, { index: 2, id: 1101, count: 1, equipped: 2 })
  state.items.set(3, { index: 3, id: 2101, count: 1, equipped: 32 })
  showCharacter()
  assert.deepEqual(shown.gear, { weapon: 1101, shield: 2101 })
  state.items = new Map([[4, { index: 4, id: 1116, count: 1, equipped: 34 }]])
  showCharacter()
  assert.deepEqual(shown.gear, { weapon: 1116, shield: 0 })
})

test("the party's HP and SP are asked for when someone joins or leaves, not at every change", () => {
  const { state, shown } = game()
  const member = (accountId, name) => ({ accountId, charId: accountId, name, leader: accountId === me, online: true, map: "prontera", level: 1, job: 0 })
  state.apply({ type: "party", name: "Us", members: [member(me, "Me")] })
  assert.equal(shown.asked, 1)
  state.apply({ type: "partyHp", accountId: me, hp: 10, maxHp: 40 })
  assert.equal(shown.asked, 1)
  state.apply({ type: "party", name: "Us", members: [member(me, "Me"), member(5, "Bob")] })
  assert.equal(shown.asked, 2)
  state.reset(me)
  state.apply({ type: "party", name: "Us", members: [member(me, "Me"), member(5, "Bob")] })
  assert.equal(shown.asked, 3, "the next sign-in asks anew")
})

test("where sides fight, name tags say friend or foe; a spectator sees the two sides", () => {
  const { state, shown } = game()
  state.isEnemy = id => id === 5
  state.isTeammate = id => id === 6
  state.apply({ type: "mapProperty", property: 3 })
  assert.deepEqual([5, 6, 7].map(shown.teamOf), ["enemy", "ally", undefined])
})

test("the world knows the character's own level, for the aura of the highest one", () => {
  const { parts: made, state, showCharacter } = game()
  state.self.level = 99
  showCharacter()
  assert.equal(made.scene.selfLevel, 99)
})
