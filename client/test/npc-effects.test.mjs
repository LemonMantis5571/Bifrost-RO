// The effects that the scripts of rAthena's Pre-Renewal NPCs, and the server itself, show on a character or an NPC
// (specialeffect, clif_specialeffect): each draws and sounds as in the original client. Which file and which sounds belong to an
// effect, and on which tick, follows roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0,
// src/Renderer/Effects/Rag), which was checked frame by frame against the original client.
import assert from "node:assert/strict"
import test from "node:test"
import { skillEffects, specialEffects } from "../skill-effects.mjs"
import { soundPath } from "../audio.mjs"

const word = (...points) => String.fromCodePoint(...points)
const heal = "_heal_effect"

// The file each plays, and its sounds with the tick each is heard on, 60 to a second.
const films = {
  29: ["lightning"],
  65: ["invenom", [0, "effect/thief_invenom"]],
  66: ["cure", [0, "effect/acolyte_cure"]],
  70: ["brandish"],
  101: ["repairweapon", [20, "effect/black_weapon_repair_a"], [55, "effect/black_weapon_repair_a"]],
  102: ["crashearth", [30, "effect/wizard_fire_pillar_b"]],
  106: ["blastmine", [20, "effect/hunter_blastmine"]],
  107: ["claymore", [0, "effect/hunter_claymoretrap"]],
  108: ["freezing", [0, "effect/hunter_freezingtrap"]],
  124: ["venomdust", [0, "effect/assasin_poisonreact"]],
  131: ["autocounter", [0, "effect/knight_autocounter"]],
  135: ["icecrash"],
  144: ["brandish2"],
  186: ["yunta_1"],
  187: ["yunta_2"],
  188: ["yunta_3"],
  189: ["yunta_4"],
  190: ["yunta_5"],
  204: [word(0xbe68, 0xac04, 0xd3ec, 0xc158), [0, heal]],
  209: [word(0xcd08, 0xb85d, 0xd3ec, 0xc158), [0, `effect/${word(0xd761, 0xae30)}`]],
  210: ["fruit", [0, heal]],
  244: [word(0xb9e4, 0xc9c1, 0xb85c, 0xb4dc), [0, "effect/sage_magic rod"]],
  245: ["holy_cross", [0, "effect/cru_holy cross"]],
  256: ["enc_ice", [10, "_enemy_hit_wind1"]],
  258: ["enc_earth", [10, "_enemy_hit_wind1"]],
  372: ["devil"],
  567: ["moonlight_3", [0, "effect/h_moonlight_3"]],
  568: ["h_levelup", [0, "levelup"]],
  608: ["cook_suc", [45, heal]],
  609: ["cook_fail", [50, "caramel_die"]],
  699: ["flower_leaf"],
}

// What the sounds of the effects are that Bifrost draws itself (client/test/played-effects.test.mjs).
const drawn = {
  1: [[0, "effect/ef_hit2"]],
  2: [[0, "effect/ef_hit3"]],
  3: [[0, "effect/ef_hit4"]],
  4: [[0, "effect/ef_hit5"]],
  5: [[0, "effect/ef_hit6"]],
  6: [],
  7: [[0, heal]],
  12: [[0, "effect/ef_beginspell"]],
  13: [[0, "effect/ef_glasswall"]],
  16: [[0, "effect/ef_bash"]],
  20: [[0, "effect/assasin_enchantpoison"], [0, "effect/ef_poisonattack"]],
  21: [[0, "effect/ef_detoxication"]],
  27: [[0, "effect/ef_frostdiver"]],
  28: [[0, "effect/ef_frostdiver2"]],
  32: [[0, "effect/ef_napalmbeat"]],
  36: [],
  44: [],
  47: [],
  54: [[0, "effect/ef_beginspell"]],
  55: [[0, "effect/ef_beginspell"]],
  56: [[0, "effect/ef_beginspell"]],
  57: [[0, "effect/ef_beginspell"]],
  58: [[0, "effect/ef_beginspell"]],
  59: [[0, "effect/ef_beginspell"]],
  60: [],
  63: [],
  71: [],
  72: [],
  73: [],
  94: [],
  99: [[0, "effect/hunter_flasher"]],
  109: [],
  110: [],
  118: [[0, "effect/wizard_fire_ivy"]],
  121: [[0, "effect/ef_stonecurse"]],
  122: [[0, "effect/assasin_sonicblow"]],
  159: [],
  171: [],
  200: [],
  203: [],
  223: [[0, "effect/ef_firewall"]],
  225: [],
  227: [[0, "effect/ef_bash"], [35, "effect/rog_intimidate"]],
  231: [],
  233: [],
  253: [[0, "effect/\uD761\uAE30"]],
  276: [],
  297: [],
  307: [],
  310: [],
  314: [[0, "effect/ef_teleportation"]],
  316: [[0, "effect/ef_readyportal"], [14, "effect/ef_readyportal"], [28, "effect/ef_readyportal"], [42, "effect/ef_readyportal"], [56, "effect/ef_readyportal"], [70, "effect/ef_readyportal"], [84, "effect/ef_readyportal"], [98, "effect/ef_readyportal"], [112, "effect/ef_readyportal"], [126, "effect/ef_readyportal"], [140, "effect/ef_readyportal"], [154, "effect/ef_readyportal"], [168, "effect/ef_readyportal"], [182, "effect/ef_readyportal"], [196, "effect/ef_readyportal"]],
  317: [],
  322: [],
  324: [],
  342: [[0, "effect/ef_beginspell"]],
  343: [[0, "effect/ef_beginspell"]],
  359: [],
  362: [],
  363: [[0, "effect/vallentine"]],
  364: [[0, "effect/vallentine"]],
  373: [],
  377: [[5, "effect/mon_\uB9F9\uB8E1\uACFC\uAC15"]],
  408: [[0, "effect/ef_blessing"]],
  418: [],
  438: [[0, "effect/t_\uB9C8\uBC95\uBC18\uC0AC"]],
  461: [],
  462: [[15, "effect/t_\uD68C\uD53C"]],
  467: [],
  468: [],
  469: [],
  470: [],
  471: [],
  472: [],
  473: [],
  488: [[5, "effect/t_\uC548\uB77D\uD55C\uB9C8\uBC95"]],
  503: [[0, "effect/t_\uCE90\uC2A4\uD305"], [145, "effect/t_\uC601\uD63C"]],
  515: [],
  516: [],
  518: [[30, "effect/wizard_fire_pillar_b"]],
  543: [],
  561: [],
  572: [[10, "effect/t_\uB530\uB4EF\uD55C\uB9C8\uBC95"]],
  590: [],
  840: [[0, "effect/ef_beginspell"]],
  841: [[0, "effect/ef_beginspell"]],
  842: [[0, "effect/ef_beginspell"]],
  843: [[0, "effect/ef_beginspell"]],
  844: [[0, "effect/ef_beginspell"]],
  845: [[0, "effect/ef_beginspell"]],
  848: [],
}

const heardOf = look => [...(look.sound ? [[0, look.sound]] : []), ...(look.soundsLater ?? [])].map(([ms, sound]) => [Math.round(ms * 60 / 1000), sound])

test("an effect that is drawn has its sounds on time", () => {
  for (const [id, heard] of Object.entries(drawn)) {
    assert.ok(specialEffects[id]?.drawn, `effect ${id}`)
    assert.deepEqual(heardOf(specialEffects[id]), heard, `the sounds of effect ${id}`)
  }
})

test("an effect with a file of its own plays it, and its sounds on time", () => {
  for (const [id, [effect, ...heard]] of Object.entries(films)) {
    const look = specialEffects[id]
    assert.equal(look?.effect, effect, `effect ${id}`)
    assert.deepEqual(heardOf(look), heard, `the sounds of effect ${id}`)
  }
})

test("the server can make a character small or large, slowly or when it comes into view", () => {
  assert.deepEqual([specialEffects[420], specialEffects[421]], [{ size: 0.5, sizeFor: 750 }, { size: 0.5 }])
  assert.deepEqual([specialEffects[422], specialEffects[423]], [{ size: 1.5, sizeFor: 750 }, { size: 1.5 }])
})

// The weather that a game master or a flag of a map lets fall (clif_weather_check in rAthena's clif.cpp).
const falling = {
  162: "snow",
  163: "sakura",
  333: "leaves",
}

test("the weather of the server falls", () => {
  for (const [id, weather] of Object.entries(falling)) assert.equal(specialEffects[id].weather, weather, `effect ${id}`)
})

// The colours that effects give a character: the light it is multiplied by, when it begins and for how long, and in which ticks it shows.
const colours = {
  379: { color: [205, 205, 255], to: [5, 5, 255], lasts: 3333 },
  500: { color: [0, 0, 255], lasts: 517, every: 2 },
  505: { color: [250, 250, 100], after: 167, lasts: 433, every: 2 },
  521: { color: [255, 0, 0], after: 167, lasts: 683, every: 2 },
  542: { color: [255, 255, 255], to: [113, 113, 255], lasts: 2517 },
  544: { color: [255, 255, 255], to: [255, 184, 184], lasts: 3333, stays: true },
  599: { color: [250, 250, 100], after: 83, lasts: 350, every: 2 },
  625: { color: [198, 198, 255], lasts: 1000, every: 4 },
  626: { color: [255, 198, 198], lasts: 1000, every: 4 },
  848: { color: [182, 89, 255], after: 67, lasts: 1450, every: 2 },
}

test("an effect gives a character its colour on time", () => {
  for (const [id, tint] of Object.entries(colours)) assert.deepEqual(specialEffects[id].tint, tint, `effect ${id}`)
})

test("the quake of an NPC lasts a hundred ticks", () => {
  assert.deepEqual(specialEffects[563], { quake: 0.25, quakeFor: 1667 })
})

test("an NPC draws Holy Water as the skill does", () => {
  const { targetBuiltin, sound } = skillEffects[31]
  assert.deepEqual(specialEffects[39], { builtin: targetBuiltin, sound })
})

const gameRoot = process.env.BIFROST_GAME_ASSETS
test("the install has those files and sounds", { skip: gameRoot ? false : "BIFROST_GAME_ASSETS is not set" }, async () => {
  const { openAssets } = await import("../../server/assets.mjs")
  const assets = await openAssets(gameRoot)
  try {
    const known = new Set(assets.names())
    const sounds = [...Object.values(films).flatMap(([, ...heard]) => heard), ...Object.values(drawn).flat()].map(([, sound]) => soundPath(`${sound}.wav`))
    const files = [...Object.values(films).map(([effect]) => `data/texture/effect/${effect}.str`), ...sounds]
    assert.deepEqual(files.filter(file => !known.has(file)), [])
  } finally {
    await assets.close()
  }
})
