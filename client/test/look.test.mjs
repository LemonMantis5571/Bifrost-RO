// A player's look: what a character list entry or an entity packet says of it, and which palette files
// recolour dyed hair and clothes.
import assert from "node:assert/strict"
import { test } from "node:test"
import { genderOf, lookOf, lookPalettes } from "../render/look.mjs"
import { drawCreature, drawSpriteFrame } from "../render/portrait.mjs"

const locale = { job: id => (id === 7 ? { bodySprite: { male: "human/body/m/knight_m", female: "human/body/f/knight_f" } } : undefined) }

test("a look carries the colours of hair and clothes, none unless given", () => {
  const plain = lookOf({ job: 7, hair: 3 }, "Male")
  assert.deepEqual([plain.hairColor, plain.clothesColor, plain.weapon, plain.robe], [0, 0, 0, 0])
  const dyed = lookOf({ job: 7, hair: 3, hairColor: 5, clothesColor: 2, weapon: 1201 }, "Female")
  assert.deepEqual([dyed.hairColor, dyed.clothesColor, dyed.weapon, dyed.sex], [5, 2, 1201, "Female"])
  assert.equal(genderOf("Female"), "female")
  assert.equal(genderOf(1), "male")
})

test("dyed hair and clothes name a palette each; their own colours name none", () => {
  assert.deepEqual(lookPalettes(locale, lookOf({ job: 7, hair: 3 }, "Male")), {})
  const palettes = lookPalettes(locale, lookOf({ job: 7, hair: 3, hairColor: 5, clothesColor: 2 }, "Male"))
  // data/palette/<head>/<head><style>_<sex>_<colour>.pal and data/palette/<body>/<body sprite>_<colour>.pal,
  // with the game's Korean words for head, body and male.
  const head = String.fromCodePoint(0xba38, 0xb9ac)
  const male = String.fromCodePoint(0xb0a8)
  assert.equal(palettes.head, `data/palette/${head}/${head}3_${male}_5.pal`)
  assert.equal(palettes.body, `data/palette/${String.fromCodePoint(0xbab8)}/knight_m_2.pal`)
  // A job the game files have no body for has no clothes to dye; hair is dyed all the same.
  assert.deepEqual(Object.keys(lookPalettes(locale, lookOf({ job: 99, hair: 1, hairColor: 1, clothesColor: 1 }, "Female"))), ["head"])
})

// An act file without actions, and a sprite of one picture `side` pixels wide and high (client/formats/spr.mjs).
const act = Uint8Array.from([0x41, 0x43, 0, 2, 0, 0, ...new Array(10).fill(0)])
const spr = side => {
  const bytes = new Uint8Array(12 + side * side + 1024)
  bytes.set([0x53, 0x50, 0, 2, 1, 0, 0, 0, side & 255, side >> 8, side & 255, side >> 8])
  return bytes
}

test("portraits keep the sprites drawn last, and no more than some of them", async () => {
  const asked = []
  const assets = { bytes: async path => { asked.push(path); return path.endsWith(".spr") ? spr(1500) : act } }
  const draw = name => drawSpriteFrame({}, { assets, sprite: `kept/${name}` })
  const again = async name => { asked.length = 0; await draw(name); return asked.length > 0 }
  await draw("a")
  assert.equal(await again("a"), false)
  // 9 MB of pictures each.
  for (const name of ["b", "c", "d", "e", "f"]) await draw(name)
  assert.equal(await again("f"), false)
  assert.equal(await again("a"), true)
})

test("a portrait whose sprite failed to arrive is asked for again, one the install lacks is not", async () => {
  for (const [name, draw] of [["frame", drawSpriteFrame], ["creature", drawCreature]]) {
    let asked = 0
    const install = answer => {
      const read = async () => { asked++; return answer() }
      return { bytes: read, load: read }
    }
    const failed = install(() => { throw new Error("Could not load (502).") })
    const lacking = install(() => undefined)
    assert.equal(await draw({}, { assets: failed, sprite: `lost/${name}` }), false)
    assert.equal(await draw({}, { assets: lacking, sprite: `lost/${name}` }), false)
    assert.equal(asked, 4, name)
    await draw({}, { assets: lacking, sprite: `lost/${name}` })
    assert.equal(asked, 4, name)
  }
})
