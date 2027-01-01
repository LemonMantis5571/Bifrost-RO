// The effects and sounds of items (item-effects.mjs), and (with BIFROST_GAME_ASSETS set to a
// Ragnarok installation) that the files are really there.
import assert from "node:assert/strict"
import test from "node:test"
import { soundPath } from "../audio.mjs"
import { itemLook, shownBy } from "../item-effects.mjs"
import { specialEffects } from "../skill-effects.mjs"

const ids = Object.values(shownBy).flat()

test("every item is listed once and has an effect or a sound", () => {
  assert.equal(new Set(ids).size, ids.length, "an item is listed twice")
  for (const id of ids) {
    const look = itemLook(id)
    assert.ok(look.effect || look.builtin || look.sound, `item ${id} has neither`)
  }
})

test("each potion has the effect of its own colour", () => {
  const potion = String.fromCodePoint(0xd3ec, 0xc158)
  for (const [name, id] of [["red", 501], ["orange", 502], ["yellow", 503], ["white", 504], ["blue", 505], ["green", 506]]) {
    assert.ok(itemLook(id).effect.endsWith(potion), `${name} potion`)
    assert.equal(itemLook(id), itemLook(shownBy[name][0]))
  }
  assert.equal(itemLook(512).effect, "fruit") // Apple
  assert.equal(itemLook(514).effect, "fruit_") // Grape
})

test("blue and green potions and grapes have a different sound from the rest", () => {
  const absorb = itemLook(505).sound
  assert.notEqual(absorb, "_heal_effect")
  for (const id of [506, 514, 607]) assert.equal(itemLook(id).sound, absorb)
  for (const id of [501, 504, 512]) assert.equal(itemLook(id).sound, "_heal_effect")
})

test("each stat's dishes have their own effect", () => {
  for (const [dishes, effect] of [["strDish", "food_str"], ["intDish", "food_int"], ["vitDish", "food_vit"], ["agiDish", "food_agi"], ["dexDish", "food_dex"], ["lukDish", "food_luk"]]) {
    assert.equal(shownBy[dishes].length, 12)
    for (const id of shownBy[dishes]) assert.equal(itemLook(id).effect, effect)
  }
})

test("each event firecracker has its own picture, and all share one sound", () => {
  const looks = [14546, 14547, 14548, 14549, 14550].map(itemLook)
  assert.equal(new Set(looks.map(look => look.builtin)).size, 5)
  assert.deepEqual([...new Set(looks.map(look => look.sound))], [itemLook(12018).sound])
})

test("other items have no effect", () => {
  assert.equal(itemLook(601), undefined) // Fly Wing
  assert.equal(itemLook(1201), undefined) // a Knife
})

// Effects that item scripts of rAthena's pre-re item_db send with specialeffect or specialeffect2.
const sentForItems = [9, 10, 18, 50, 88, 91, 98, 120, 224, 234, 247, 328, 338, 348, 366, 709]

test("every effect that an item script sends shows or hides something", () => {
  for (const id of sentForItems) {
    const look = specialEffects[id]
    assert.ok(look?.effect || look?.builtin || look?.hidesFor, `effect ${id} has no row`)
  }
})

const gameRoot = process.env.BIFROST_GAME_ASSETS
test("every effect and sound is in the installation", { skip: gameRoot ? false : "BIFROST_GAME_ASSETS is not set" }, async () => {
  const { openAssets } = await import("../../server/assets.mjs")
  const assets = await openAssets(gameRoot)
  try {
    const known = new Set(assets.names())
    const sprites = `data/sprite/${String.fromCodePoint(0xc774, 0xd329, 0xd2b8)}`
    const files = ids.map(itemLook).flatMap(({ effect = [], builtin = [], sound }) => [
      ...[effect].flat().map(name => `data/texture/effect/${name}.str`),
      ...[builtin].flat().filter(name => name.startsWith("sprite:")).map(name => `${sprites}/${name.split(":")[1]}.spr`),
      ...(sound ? [soundPath(`${sound}.wav`)] : []),
    ])
    for (const { effect, sound, soundsLater = [], landSounds = [] } of sentForItems.map(id => specialEffects[id])) {
      if (effect) files.push(`data/texture/effect/${effect}.str`)
      for (const name of [sound, ...soundsLater.map(([, later]) => later), ...landSounds]) if (name) files.push(soundPath(`${name}.wav`))
    }
    assert.deepEqual([...new Set(files)].filter(file => !known.has(file)), [])
  } finally {
    await assets.close()
  }
})
