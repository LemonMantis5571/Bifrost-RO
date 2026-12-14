// Garment layering (server/locale/garment-layers.mjs) checked against the game client's own _New_DrawOnTop for every
// job, action, facing and early frame, when BIFROST_GAME_ASSETS points at a game install; skipped otherwise.
import assert from "node:assert/strict"
import { test } from "node:test"
import { garmentOnTop } from "../../client/render/actor.mjs"
import { openAssets } from "../assets.mjs"
import { readGarmentLayers } from "../locale/garment-layers.mjs"
import { LuaTable, createLua, loadLua } from "../lua/index.mjs"

const gameDir = process.env.BIFROST_GAME_ASSETS
test("garment layers match the client's own function", { skip: !gameDir && "BIFROST_GAME_ASSETS is not set" }, async () => {
  const assets = await openAssets(gameDir)
  const read = name => assets.read(name).catch(() => undefined)
  const jobs = [0, 1, 7, 13, 14, 20, 23, 4002, 4008, 4054, 4060, 4252, 4218, 22]
  // Body sprites as jobs.json has them: the High Swordman (4002) and the transcendent Rune Knight (4060) share the
  // Swordman's and the Rune Knight's, and have no garment lists of their own.
  const sprites = { 1: "swordman", 4002: "swordman", 4054: "rune_knight", 4060: "rune_knight" }
  const layers = await readGarmentLayers({ read, robes: ["1", "2", "28"], jobs: jobs.map(String), sprites })
  if (!layers) return
  assert.equal(layers.borrows[4002], 1, "the High Swordman uses the Swordman's lists")
  assert.equal(layers.borrows[4060], 4054, "the transcendent Rune Knight uses the Rune Knight's lists")
  const globals = new LuaTable()
  const lua = createLua({ globals })
  const folder = "data/luafiles514/lua files/spreditinfo/"
  // Some installs keep a file as plain text instead of compiled bytecode (the older 2dlayerdir_f.lub in one
  // install), so each is loaded by whichever reader its form needs.
  for (const file of ["_new_biglayerdir_male.lub", "_new_biglayerdir_female.lub", "_new_smalllayerdir_male.lub", "_new_smalllayerdir_female.lub", "2dlayerdir_f.lub", "_new_2dlayerdir_f.lub"]) {
    const bytes = await read(folder + file)
    if (bytes) loadLua(bytes, { globals })
  }
  const drawOnTop = globals.get("_New_DrawOnTop")
  if (!drawOnTop) return
  for (const [sex, name] of [[globals.get("SEX_MALE"), "Male"], [globals.get("SEX_FEMALE"), "Female"]]) {
    for (const job of jobs) {
      for (let act = 0; act < 104; act++) {
        for (let frame = 0; frame < 10; frame++) {
          const client = Boolean(lua.call(drawOnTop, 1, sex, layers.borrows[job] ?? job, act, frame)[0])
          assert.equal(garmentOnTop(layers, { robe: "1", sex: name, job, act, frame }), client, `${name} job ${job} act ${act} frame ${frame}`)
        }
      }
    }
  }
})
