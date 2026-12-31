// The lists the server offers a choice from (client/game/choices.mjs): what is asked, what the answer sends, and that
// cancelling tells the server too where it waits for an answer.
import assert from "node:assert/strict"
import { test } from "node:test"
import { me, parts, question, turn } from "./support/parts.mjs"

const { createChoices } = await import("../game/choices.mjs")
const { nothingChosen } = await import("../protocol.mjs")
const { ui } = await import("../strings.mjs")

function game() {
  const made = parts()
  const hears = createChoices(made.parts)
  return { ...made, hear: event => hears[event.type]?.(event) }
}

test("a Pet Incubator asks which egg, or says there is none", async () => {
  const { state, sent, told, hear } = game()
  hear({ type: "petEggs", indexes: [] })
  assert.deepEqual(told, [ui.pet.noEggs])
  state.items.set(4, { index: 4, id: 9001, count: 1, equipped: 0 })
  hear({ type: "petEggs", indexes: [4] })
  await turn()
  const asked = await question()
  assert.deepEqual([asked.text, asked.options], [ui.pet.chooseEgg, ["Item 9001"]])
  await asked.answer(4)
  assert.deepEqual(sent, [["hatchEgg", 4]])
})

test("a refine or repair that is cancelled tells the server, which keeps the character waiting otherwise", async () => {
  const { sent, told, hear } = game()
  const item = { index: 3, id: 1101, refine: 7, cards: [0, 0, 0, 0] }
  hear({ type: "refineList", items: [item] })
  const refine = await question()
  assert.deepEqual(refine.options, ["+7 Item 1101"])
  await refine.cancel()
  hear({ type: "repairList", items: [item] })
  await (await question()).answer(0)
  hear({ type: "repairList", items: [item] })
  await (await question()).cancel()
  assert.deepEqual(sent, [["refineWeapon", nothingChosen.index], ["repairItem", item], ["repairItem", { index: nothingChosen.index, id: nothingChosen.item }]])
  hear({ type: "refineList", items: [] })
  assert.deepEqual(told, [ui.choose.noRefine])
})

test("Change Cart offers the carts the base level allows, and only for the character's own skill", async () => {
  const { state, sent, hear } = game()
  state.self.level = 66
  hear({ type: "skillEffect", skill: 154, source: me + 1, ok: true })
  assert.equal(await question(), undefined)
  hear({ type: "skillEffect", skill: 154, source: me, ok: true })
  const asked = await question()
  assert.equal(asked.options.length, 3)
  await asked.answer(3)
  assert.deepEqual(sent, [["changeCart", 3]])
})

test("the stars' places and targets are named", () => {
  const { told, hear } = game()
  hear({ type: "starSkill", star: 0, name: "prontera.gat", result: 1 })
  hear({ type: "starSkill", star: 1, name: "Poring", result: 11 })
  assert.deepEqual(told, [ui.choose.place(ui.choose.stars[0], "Map prontera"), ui.choose.target(ui.choose.stars[1], "Poring")])
})
