// The World Map: where each field and dungeon lies on the install's picture of Midgard. The client's own
// worldviewdata tables (data/luafiles514/lua files/worldviewdata) give every map a box on worldmap.jpg; the
// rows of a dungeon share the box of its area and have a marker of their own in the _Dun table. Their names
// are Korean, so only the map file names and the boxes are kept: the page names each map from maps.json.
import { LuaTable, decoders, loadLua, toJS } from "../lua/index.mjs"

const folder = "data/luafiles514/lua files/worldviewdata/"
const files = ["worldviewdata_language", "worldviewdata_info", "worldviewdata_list", "worldviewdata_table", "worldviewdata_f"]

const box = row => row.slice(0, 4).map(Number)
const levels = text => (typeof text === "string" && /^[0-9~ -]*$/.test(text) ? text.trim() : "")

/**
 * The world map of Midgard as worldmap.json holds it, or undefined when the install lacks the tables.
 * `known` are the maps the server has; a map it lacks is left off the picture.
 */
export async function buildWorldMap({ read, known = new Set(), log = (..._) => {} }) {
  const globals = new LuaTable()
  let loaded = 0
  for (const file of files) {
    const bytes = await read(`${folder}${file}.lub`)
    if (!bytes) continue
    try {
      loadLua(bytes, { globals, decode: decoders.cp949 })
      loaded++
    } catch (error) {
      log(`World map: ${file}.lub could not be read (${error.message})`)
    }
  }
  if (!loaded) return undefined
  // World_List's first entry is Midgard: its name, its two tables and its picture.
  const midgard = toJS(globals.get("World_List"))?.[0]
  if (!Array.isArray(midgard)) return undefined
  const [, mainName, dungeonName, image] = midgard
  const main = toJS(globals.get(mainName)) ?? []
  const markers = toJS(globals.get(dungeonName)) ?? []
  const has = map => !known.size || known.has(map)

  const dungeonGroups = new Map()
  for (const row of markers) {
    if (!Array.isArray(row) || row.length < 5) continue
    dungeonGroups.set(Number(row[0]), { box: box(row.slice(1, 5)), levels: levels(row[6]), maps: [] })
  }
  const fields = []
  for (const row of main) {
    if (!Array.isArray(row) || row.length < 6) continue
    const map = String(row[1]).replace(/\.rsw$/i, "").toLowerCase()
    if (!has(map)) continue
    const group = dungeonGroups.get(Number(row[0]))
    if (group) group.maps.push({ map, levels: levels(row[7]) })
    else fields.push({ map, box: box(row.slice(2, 6)), levels: levels(row[7]) })
  }
  const dungeons = [...dungeonGroups.values()].filter(group => group.maps.length)
  return { image: /^[\x20-\x7e]+$/.test(image) ? image : "worldmap.jpg", fields, dungeons }
}
