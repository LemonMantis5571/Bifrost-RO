// Headgear layer priority (server/locale/layer-priority.mjs) against the game client's own GetLayerPriority for
// every listed look and facing, when BIFROST_GAME_ASSETS points at a game install; skipped otherwise.
import assert from "node:assert/strict"
import { test } from "node:test"
import { layerPriority } from "../../client/render/actor.mjs"
import { openAssets } from "../assets.mjs"
import { readLayerPriority } from "../locale/layer-priority.mjs"
import { LuaTable, createLua, loadLua } from "../lua/index.mjs"

const gameDir = process.env.BIFROST_GAME_ASSETS
test("layer priorities match the client's own function", { skip: !gameDir && "BIFROST_GAME_ASSETS is not set" }, async () => {
  const assets = await openAssets(gameDir)
  const read = name => assets.read(name).catch(() => undefined)
  const table = await readLayerPriority({ read })
  if (!table) return
  const globals = new LuaTable()
  const lua = createLua({ globals })
  for (const file of ["accessoryid.lub", "tb_layer_priority.lub"]) loadLua(await read(`data/luafiles514/lua files/datainfo/${file}`), { globals })
  const ask = globals.get("GetLayerPriority")
  const layers = { headBottom: 2, headTop: 3, headMid: 4 }
  const views = [...Object.keys(table.items).map(Number), 1, 2, 17, 2299, 2396]
  for (const view of views) {
    for (let facing = 0; facing < 8; facing++) {
      for (const [part, layer] of Object.entries(layers)) {
        assert.equal(layerPriority(table, part, view, facing), lua.call(ask, facing, layer, view)[0], `look ${view} ${part} facing ${facing}`)
      }
    }
  }
  // Older tables have no Default_Robe, and the client's function then answers nothing for the garment; Bifrost
  // keeps the slot's 400 there (docs/SPRITE_LAYERS.md), so only a table with the default is compared.
  if (table.defaults.robe !== undefined) assert.equal(layerPriority(table, "robe", 0, 0), lua.call(ask, 0, 8, 0)[0], "the garment's default")
})
