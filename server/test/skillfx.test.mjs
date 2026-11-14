// The table of effect and sound files per skill, found by the skills' names in the game files.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildSkillEffects } from "../locale/skillfx.mjs"

const fx = "data/texture/effect/"
const names = [
  // Sounds: called like the skill, in a job's folder, or like the skill without its job.
  "data/wav/effect/lg_cannonspear.wav", "data/wav/effect/night_watch/nw_only_one_bullet.wav", "data/wav/kings_grace.wav",
  "data/wav/poring_attack.wav", "data/wav/effect/stun.wav",
  // Effects: one file, or a folder per skill with a file per part.
  `${fx}cartrevolution.str`,
  `${fx}shadow_cross/shc_impact_crater/impact_crater/impact_crater.str`,
  `${fx}shadow_cross/shc_impact_crater/impact_crater/min_impact_crater.str`,
  `${fx}shadow_cross/shc_impact_crater/impact_crater_hit/impact_crater_hit.str`,
  `${fx}shadow_cross/shc_impact_crater/impact_crater_bottom/impact_crater_bottom.str`,
  `${fx}dragon_knight/dk_vigor/vigor_buff/vigor_buff.str`,
  `${fx}dragon_knight/dk_vigor/vigor_cast/vigor_cast.str`,
  `${fx}conflagration/conflagration.str`,
  `${fx}conflagration/conflagration_bottom/conflagration_bottom.str`,
  `${fx}mineffect/new_cannonspear/new_cannonspear_06/new_cannonspear_06.str`,
  `${fx}mineffect/new_cannonspear/new_cannonspear_bottom/new_cannonspear_bottom.str`,
  `${fx}stun.str`, "data/texture/effect/cartrevolution.bmp",
]
const skillDb = [
  { Id: 153, Name: "MC_CARTREVOLUTION", Type: "Weapon", TargetType: "Attack" },
  { Id: 2317, Name: "LG_CANNONSPEAR", Type: "Weapon", TargetType: "Attack" },
  { Id: 5001, Name: "LG_KINGS_GRACE", Type: "Misc", TargetType: "Self" },
  { Id: 5340, Name: "SHC_IMPACT_CRATER", Type: "Weapon", TargetType: "Attack" },
  { Id: 5204, Name: "DK_VIGOR", Type: "Misc", TargetType: "Self" },
  { Id: 5372, Name: "EM_CONFLAGRATION", Type: "Magic", TargetType: "Ground", Element: "Fire" },
  { Id: 5402, Name: "NW_ONLY_ONE_BULLET", Type: "Weapon", TargetType: "Attack" },
  { Id: 2216, Name: "WL_EARTHSTRAIN", Type: "Magic", TargetType: "Ground", Element: "Earth" },
  { Id: 2211, Name: "WL_CRIMSONROCK", Type: "Magic", TargetType: "Attack", Element: "Fire" },
  { Id: 2213, Name: "WL_COMET", Type: "Magic", TargetType: "Attack", Element: "Neutral" },
  { Id: 468, Name: "SL_STUN", Type: "Magic", TargetType: "Attack", Element: "Water" },
  { Id: 1, Name: "NV_BASIC", TargetType: "None" },
  { Id: 263, Name: "MO_TRIPLEATTACK", Type: "Weapon" },
]

test("a skill gets the sound and the effects that are named after it", () => {
  const table = buildSkillEffects({ skillDb, names })
  assert.deepEqual(table[153], { hit: "cartrevolution" })
  // The folder's numbered pieces are the program's to put together; its ground layer is one whole effect.
  assert.deepEqual(table[2317], { sound: "effect/lg_cannonspear", floor: "mineffect/new_cannonspear/new_cannonspear_bottom/new_cannonspear_bottom" })
  assert.deepEqual(table[5001], { sound: "kings_grace" })
  assert.deepEqual(table[5340], {
    hit: "shadow_cross/shc_impact_crater/impact_crater_hit/impact_crater_hit",
    floor: "shadow_cross/shc_impact_crater/impact_crater_bottom/impact_crater_bottom",
  })
  assert.deepEqual(table[5204], { self: "dragon_knight/dk_vigor/vigor_buff/vigor_buff", cast: "dragon_knight/dk_vigor/vigor_cast/vigor_cast" })
  assert.deepEqual(table[5372], { ground: "conflagration/conflagration", floor: "conflagration/conflagration_bottom/conflagration_bottom", element: "fire" })
  assert.deepEqual(table[5402], { sound: "effect/night_watch/nw_only_one_bullet" })
})

test("a spell with no file of its own keeps the colour of its element, and its plain hit", () => {
  const table = buildSkillEffects({ skillDb, names })
  assert.deepEqual(table[2216], { element: "earth" })
  assert.deepEqual(table[2211], { element: "fire", hit: "firehit" })
  assert.deepEqual(table[2213], { element: "neutral" })
})

test("short common words, passive skills and skills without a target are left alone", () => {
  const table = buildSkillEffects({ skillDb, names })
  // "stun" is a file, but SL_STUN is not called that in full, and four letters are too few to go by.
  assert.deepEqual(table[468], { element: "water", hit: "icecrash" })
  assert.equal(table[1], undefined)
  assert.equal(table[263], undefined)
  assert.deepEqual(buildSkillEffects({ skillDb: [], names }), {})
})
