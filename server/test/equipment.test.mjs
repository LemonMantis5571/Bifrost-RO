// The table of what characters wear: weapon, headgear and garment sprite names read from the client's Lua
// tables and kept only when the sprite file exists.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildEquipment, equipmentPaths } from "../locale/equipment.mjs"

const tables = "data/luafiles514/lua files/datainfo/"
const files = {
  "weapontable.lub": 'WeaponNameTable = { [1] = "_dagger", [2] = "_sword", [31] = "_1207" }\nExpansion_Weapon_IDs = { [31] = 1 }',
  "accname.lub": 'AccNameTable = { [17] = "_ribbon", [18] = "_missing" }',
  "spriterobename.lub": 'RobeNameTable = { [1] = "AngelWings", [2] = "nowhere" }',
}

test("weapons, headgear and garments are named from the client tables, and only existing headgear is kept", async () => {
  const read = async name => (name.startsWith(tables) && files[name.slice(tables.length)] ? Buffer.from(files[name.slice(tables.length)]) : undefined)
  // Built from the builder's own folder names, so this test needs no Korean text.
  const probe = await buildEquipment({ read: async () => undefined, catalog: { hasAsset: () => false }, names: [] })
  const ribbon = `data/sprite/${probe.accessoryFolder.male}_ribbon.spr`
  const robe = `data/sprite/${probe.robeFolder}/angelwings/x/novice_x.spr`
  const names = [ribbon, robe]
  const equipment = await buildEquipment({ read, catalog: { hasAsset: name => names.includes(name) }, names })
  assert.deepEqual(equipment.weapons, { 1: "_dagger", 2: "_sword", 31: "_1207" })
  assert.deepEqual(equipment.weaponBase, { 31: 1 })
  assert.deepEqual(equipment.accessories, { 17: "_ribbon" })
  assert.deepEqual(equipment.robes, { 1: "angelwings" })
  assert.equal(equipment.shields[1].length > 1, true)
})

test("a job's weapons, shields and garments are filed under its sprite name", () => {
  const paths = equipmentPaths("race", "novice", "male")
  assert.match(paths.weapon, /^race[/]novice[/]novice_.$/u)
  assert.match(paths.shield, /[/]novice[/]novice_.$/u)
  assert.match(paths.robe, /^.[/]novice_.$/u)
})
