// Which sound goes with which weapon, voice and skill, and (with BIFROST_GAME_ASSETS set to a Ragnarok
// installation) that every file these tables name is really there.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { soundPath } from "../audio.mjs"
import { Actor } from "../render/actor.mjs"
import { Camera } from "../render/camera.mjs"
import { skillEffects, skillLook, skillSound, useGameEffects } from "../skill-effects.mjs"
import { armorSound, hitSound, jobFamily, listedSounds, swingSound, uiSounds, voiceSound } from "../sounds.mjs"

test("a weapon sounds like its kind when swung and when it lands", () => {
  assert.equal(swingSound(2), "attack_sword.wav")
  assert.equal(swingSound(11), "attack_bow.wav")
  assert.equal(swingSound(17), undefined) // a gun is heard when the shot lands
  assert.equal(hitSound(2), "_hit_sword.wav")
  assert.equal(hitSound(11), "_hit_arrow.wav")
  // Bare hands and knuckles have four sounds to choose from.
  assert.deepEqual([0, 0.3, 0.6, 0.999].map(pick => hitSound(0, pick)), ["_hit_fist1.wav", "_hit_fist2.wav", "_hit_fist3.wav", "_hit_fist4.wav"])
  assert.equal(hitSound(12, 0), "_hit_fist1.wav")
})

test("a job's voice and clothing follow the first job it grew from", () => {
  assert.equal(jobFamily(0), "novice")
  assert.equal(jobFamily(7), "swordman") // Knight
  assert.equal(jobFamily(9), "magician") // Wizard
  assert.equal(jobFamily(4008), "swordman") // Lord Knight
  assert.equal(jobFamily(4031), "acolyte") // Baby Priest
  assert.equal(jobFamily(4056), "archer") // Ranger
  assert.equal(jobFamily(4079), "thief") // Shadow Chaser
  assert.equal(jobFamily(9999), "novice")
  assert.equal(voiceSound("die", 7, "Male"), "die_male.wav")
  assert.equal(voiceSound("die", 9, "Female"), "die_magician_female.wav")
  assert.equal(voiceSound("damage", 12, 0), "damage_thief_female.wav")
  assert.equal(armorSound(14), "player_metal.wav")
  assert.equal(armorSound(8), "player_clothes.wav")
})

test("a skill names its sound file, and the files with Korean names are spelled without Korean text", () => {
  assert.equal(skillSound(19), "effect/ef_firearrow.wav")
  assert.equal(skillSound(28), "_heal_effect.wav")
  assert.equal(skillSound(42), "effect/merch_maemor.wav")
  assert.equal(skillSound(1), undefined)
  assert.equal(skillSound(99999), undefined)
  assert.equal([...uiSounds.click].length, 8)
  assert.equal(uiSounds.click.codePointAt(0), 0xbc84)
})

test("what the game files have for a skill fills in where the hand-made table has nothing", t => {
  t.after(() => useGameEffects(undefined))
  assert.equal(skillLook(5372), undefined)
  useGameEffects({ 5372: { ground: "conflagration/conflagration", sound: "effect/em_conflagration", element: "fire" }, 19: { hit: "something else", sound: "other" } })
  assert.equal(skillLook(5372).ground, "conflagration/conflagration")
  assert.equal(skillSound(5372), "effect/em_conflagration.wav")
  // Fire Bolt is in the hand-made table, which comes first.
  assert.equal(skillLook(19).hit, "firehit1")
  assert.equal(skillSound(19), "effect/ef_firearrow.wav")
})

// ---- the sounds that animation frames name ----

// One action of `frames` frames for each of the 8 directions; `events` maps a frame number to a sound name.
function sheet(actions, names) {
  const act = {
    events: names,
    actions: actions.flatMap(frames => Array.from({ length: 8 }, () => ({
      interval: 100, frames: frames.map(eventId => ({ layers: [{ sprIndex: 0, x: 0, y: 0 }], eventId, anchors: [] })),
    }))),
  }
  return { act, frameRect: () => ({ width: 10, height: 10, u0: 0, v0: 0, u1: 1, v1: 1 }) }
}

function monster() {
  // idle: nothing; walk: a step on frame 1; attack: a marker on frame 0, a cry on frame 2; hurt; die: a cry on frame 1.
  const body = sheet([[-1, -1], [-1, 1, -1, -1], [0, -1, 2, -1], [-1], [-1, 3, -1]], ["atk", "step.wav", "bite.wav", "die.wav"])
  const actor = new Actor({ id: 9, kind: "monster", cell: { x: 5, y: 5 }, sheets: { body } })
  const camera = new Camera()
  camera.update()
  const draw = now => {
    actor.quads(camera, () => 0, now)
    return [...actor.takeSounds()]
  }
  return { actor, camera, draw }
}

test("a walking monster makes its step sound once each time round, whichever way the camera looks", () => {
  const { actor, camera, draw } = monster()
  assert.deepEqual(draw(0), []) // first seen: nothing yet
  actor.walk([{ x: 5, y: 5 }, { x: 25, y: 5 }], 1000)
  assert.deepEqual(draw(1000), [])
  assert.deepEqual(draw(1110), ["step.wav"]) // frame 1
  assert.deepEqual(draw(1150), []) // still frame 1
  camera.yaw = Math.PI / 2 // another direction's copy of the same frame is not a new sound
  camera.update()
  assert.deepEqual(draw(1160), [])
  assert.deepEqual(draw(1350), [])
  assert.deepEqual(draw(1520), ["step.wav"]) // the second time round
})

test("an attack plays its cry but not the hit marker, even when frames are skipped", () => {
  const { actor, draw } = monster()
  draw(0)
  actor.attack({ x: 6, y: 5 }, 1000, 400)
  assert.deepEqual(draw(1000), [])
  assert.deepEqual(draw(1390), ["bite.wav"]) // jumped from frame 0 to frame 3: frame 2's sound is not lost
})

test("a dying monster cries once, and one that was already dead when seen is silent", () => {
  const { actor, draw } = monster()
  draw(0)
  actor.die(1000)
  assert.deepEqual(draw(1120), ["die.wav"])
  assert.deepEqual(draw(5000), [])
  const corpse = monster()
  corpse.draw(0)
  corpse.actor.die(-Infinity)
  assert.deepEqual(corpse.draw(100), [])
})

// ---- against a real installation ----

const gameRoot = process.env.BIFROST_GAME_ASSETS
describe("real game files", { skip: gameRoot ? false : "BIFROST_GAME_ASSETS is not set" }, () => {
  let assets
  before(async () => {
    const { openAssets } = await import("../../server/assets.mjs")
    assets = await openAssets(gameRoot)
  })
  after(() => assets?.close())

  test("every sound the tables name is in the installation", () => {
    const known = new Set(assets.names())
    const skills = Object.keys(skillEffects).map(id => skillSound(Number(id))).filter(Boolean)
    const missing = [...listedSounds(), ...skills].filter(file => !known.has(soundPath(file)))
    assert.deepEqual(missing, [])
  })

  test("every effect picture, effect sprite and thrown item the skill table names is in the installation", () => {
    const known = new Set(assets.names())
    // The game's effect sprite and interface folders, spelled from code points so the source stays ASCII.
    const spriteFolder = `data/sprite/${String.fromCodePoint(0xc774, 0xd329, 0xd2b8)}`
    const itemFolder = `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/item`
    const files = []
    for (const look of Object.values(skillEffects)) {
      for (const key of ["hit", "target", "self", "ground"]) if (typeof look[key] === "string") files.push(`data/texture/effect/${look[key]}.str`)
      for (const key of ["targetBuiltin", "selfBuiltin", "hitBuiltin", "projectile"]) {
        const [family, name] = String(look[key]).split(":")
        if (family === "sprite") files.push(`${spriteFolder}/${name}.spr`, `${spriteFolder}/${name}.act`)
        if (family === "thrown") files.push(`${itemFolder}/${name}.bmp`)
      }
    }
    assert.deepEqual(files.filter(file => !known.has(file.toLowerCase())), [])
  })
})
