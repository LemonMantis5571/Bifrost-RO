// How far in front each headgear (and the garment) is drawn, as the game client decides it: by
// data/luafiles514/lua files/datainfo/tb_layer_priority.lub, whose GetLayerPriority(direction, layer, acc_id) the
// client asks for each worn piece. It returns the look's own number for that facing, else the look's Default, else
// the slot's default (Default_Mid, Default_Top, Default_Bottom, Default_Robe: 100, 200, 300, 400 in current
// clients). A larger number is drawn further in front, and a negative one behind the body and head; see
// docs/SPRITE_LAYERS.md for the evidence. Looks are the accessory view ids the map server sends, which the table
// names through datainfo/accessoryid.lub, so that runs first.
//
// The result goes into appearance.json's equipment (layerPriority), which client/render/actor.mjs reads. It uses
// only the Lua reader, so it can run in a browser too.
import { LuaTable, createLua, isBytecode, parseBytecode, toJS } from "../lua/index.mjs"

const accessoryIds = "data/luafiles514/lua files/datainfo/accessoryid.lub"
const priorityFile = "data/luafiles514/lua files/datainfo/tb_layer_priority.lub"
const slots = { headMid: "Default_Mid", headTop: "Default_Top", headBottom: "Default_Bottom", robe: "Default_Robe" }

// A table keyed by number; toJS turns one keyed exactly 1, 2, 3 ... into an array, which would shift every key.
const byKey = value => (Array.isArray(value) ? Object.fromEntries(value.map((item, index) => [String(index + 1), item])) : value ?? {})

/**
 * Reads the client's layer priorities: { defaults: { headMid, headTop, headBottom, robe }, items: { "<view>":
 * { d?: number, dir?: { "<facing>": number } } } }. Resolves to undefined when the client has no such table.
 */
export async function readLayerPriority({ read, log }) {
  const bytes = await read(priorityFile)
  if (!bytes || !isBytecode(bytes)) return undefined
  const globals = new LuaTable()
  const lua = createLua({ globals })
  try {
    const ids = await read(accessoryIds)
    if (ids && isBytecode(ids)) lua.runChunk(parseBytecode(ids).main)
    lua.runChunk(parseBytecode(bytes).main)
  } catch (error) {
    log?.(`Layer priority: the client's table could not be read (${error.message}).`)
    return undefined
  }
  const table = toJS(globals.get("TB_Layer_Priority"))
  if (!table) return undefined
  const defaults = {}
  for (const [part, name] of Object.entries(slots)) if (typeof table[name] === "number") defaults[part] = table[name]
  const items = {}
  for (const [view, entry] of Object.entries(byKey(table.Items_List))) {
    if (!/^\d+$/.test(view) || !entry || typeof entry !== "object") continue
    const record = {}
    if (typeof entry.Default === "number") record.d = entry.Default
    const facings = Object.entries(byKey(entry.Direction)).filter(([facing, value]) => /^\d+$/.test(facing) && typeof value === "number")
    if (facings.length) record.dir = Object.fromEntries(facings)
    if (record.d !== undefined || record.dir) items[view] = record
  }
  return { defaults, items }
}
