// Whether a garment is drawn over or under the body, as the game client decides it: by its spreditinfo scripts
// (data/luafiles514/lua files/spreditinfo/), whose _New_DrawOnTop(robeID, sex, jobID, actNum, motNum) the client
// asks for every frame. The answer depends on the garment's size type (LayerSizeTypeList, big unless listed), the
// sex, the job (or the job it borrows from, LAYER_ALL_TABLE_LIST), the action and facing (actNum = action * 8 +
// facing) and the animation frame: the garment is on top unless that frame is listed for the job and action, and a
// job with no list always has it on top. Older clients have the same functions without "_New_".
//
// The tables are read through the client's own getters, so the rule above is the only logic copied, and the build
// checks it against the client's function on a sample of cases. The result goes into appearance.json's equipment
// (garmentLayers), which client/render/actor.mjs reads. It uses only the Lua reader, so it can run in a browser
// too.
import { LuaTable, createLua, isBytecode, parseBytecode, toJS } from "../lua/index.mjs"

const folder = "data/luafiles514/lua files/spreditinfo/"
const files = ["biglayerdir_male.lub", "biglayerdir_female.lub", "smalllayerdir_male.lub", "smalllayerdir_female.lub",
  "_new_biglayerdir_male.lub", "_new_biglayerdir_female.lub", "_new_smalllayerdir_male.lub", "_new_smalllayerdir_female.lub",
  "2dlayerdir_f.lub", "_new_2dlayerdir_f.lub"]
// The two sets of functions, the newer first.
const sets = [
  { onTop: "_New_DrawOnTop", table: "_New_GetLayerDirTbl", borrow: "GetSpriteInherite2Job" },
  { onTop: "DrawOnTop", table: "GetLayerDirTbl", borrow: "GetSpriteInheriteJob" },
]

// A table keyed by number; toJS turns one keyed exactly 1, 2, 3 ... into an array, which would shift every key.
const byKey = value => (Array.isArray(value) ? Object.fromEntries(value.map((item, index) => [String(index + 1), item])) : value ?? {})
// A job's table: action and facing -> the frames drawn with the garment under the body, as a bitmask (bit n for
// frame n), which keeps appearance.json small; a list past frame 30 stays a list of frame numbers.
const frameLists = value => Object.fromEntries(Object.entries(byKey(value)).map(([act, frames]) => {
  const list = Object.values(byKey(frames)).filter(Number.isInteger)
  return [act, list.every(frame => frame >= 0 && frame <= 30) ? list.reduce((mask, frame) => mask | (1 << frame), 0) : list]
}))

/** Whether `frame` is listed in one of frameLists' entries (a bitmask or a list). */
export const frameListed = (entry, frame) => (Array.isArray(entry) ? entry.includes(frame) : frame >= 0 && frame <= 30 && Boolean((entry >> frame) & 1))

/**
 * Reads the client's garment layering. `read(name)` gives a file's bytes; `robes` are the garment look ids;
 * `jobs` the job ids; `sprites` each job's body sprite (job id -> sprite path), so a job without lists of its own
 * uses those of the job whose sprite it shares (see below). Resolves to undefined when the client has no such
 * scripts or their tables are empty.
 */
export async function readGarmentLayers({ read, robes = [], jobs = [], sprites = {}, log }) {
  const globals = new LuaTable()
  const lua = createLua({ globals })
  let loaded = 0
  for (const file of files) {
    const bytes = await read(folder + file)
    if (!bytes || !isBytecode(bytes)) continue
    try {
      lua.runChunk(parseBytecode(bytes).main)
      loaded++
    } catch (error) {
      log?.(`Garment layers: ${file} could not be read (${error.message}).`)
    }
  }
  if (!loaded) return undefined
  const call = (name, ...args) => {
    const fn = globals.get(name)
    return fn ? lua.call(fn, ...args)[0] : undefined
  }
  const female = globals.get("SEX_FEMALE") ?? 0
  const male = globals.get("SEX_MALE") ?? 1
  const small = globals.get("LAYER_SMALL") ?? 1
  // The first set whose tables hold anything.
  const set = sets.find(candidate => globals.get(candidate.onTop) && [male, female].some(sex => Object.keys(byKey(toJS(call(candidate.table, sex, 0)))).length))
  if (!set) return undefined

  // A garment's size type picks its tables; every garment is "big" unless its size type says otherwise.
  const sizes = {}
  for (const robe of robes) if (call("GetLayerSizeType", Number(robe)) === small) sizes[robe] = "small"
  const smallRobe = Object.keys(sizes)[0]
  const tables = { big: {}, small: {} }
  for (const [size, robe] of [["big", robes.find(id => !sizes[id]) ?? 0], ["small", smallRobe]]) {
    if (robe === undefined) continue
    for (const [sex, name] of [[male, "male"], [female, "female"]]) {
      tables[size][name] = Object.fromEntries(Object.entries(byKey(toJS(call(set.table, sex, Number(robe))))).map(([job, acts]) => [job, frameLists(acts)]))
    }
  }
  // Jobs that use another job's lists.
  const borrows = {}
  for (const job of jobs) {
    const used = call(set.borrow, Number(job))
    if (typeof used === "number" && used !== Number(job)) borrows[job] = used
  }
  // The client's tables list jobs by the sprite they draw: the High first classes, the transcendent third jobs and
  // the Expanded Super Novice have no lists of their own and wear the sprites of Swordman, Rune Knight, Super Novice
  // and so on, which do. Such a job uses the lists of the listed job with the same body sprite (the lowest id),
  // since taking "no list" literally would put the garment over the body in every facing.
  const listed = new Set(Object.keys(tables.big.male ?? {}))
  const bySprite = new Map()
  for (const job of [...listed].map(Number).sort((a, b) => a - b)) if (sprites[job] && !bySprite.has(sprites[job])) bySprite.set(sprites[job], job)
  const spriteBorrows = new Set()
  for (const job of jobs) {
    if (listed.has(String(job)) || borrows[job] !== undefined) continue
    const shared = bySprite.get(sprites[job])
    if (shared !== undefined && shared !== Number(job)) {
      borrows[job] = shared
      spriteBorrows.add(String(job))
    }
  }
  const layers = { sizes, borrows, under: tables }

  // The rule (garmentOnTop in client/render/actor.mjs) against the client's own function, on a sample.
  // A job that borrows by sprite is checked as the job it borrows from, the one the client's lists are for.
  const sample = [...new Set([0, 1, 7, 8, 13, ...jobs.slice(0, 40)].map(Number))]
  let differ = 0
  for (const sex of [male, female]) {
    for (const job of sample) {
      for (let act = 0; act < 104; act += 3) {
        for (let frame = 0; frame < 8; frame++) {
          const robe = robes.find(id => !sizes[id]) ?? 0
          const client = Boolean(call(set.onTop, Number(robe), sex, spriteBorrows.has(String(job)) ? layers.borrows[job] : job, act, frame))
          const listed = layers.under.big[sex === female ? "female" : "male"]?.[layers.borrows[job] ?? job]
          const ours = !listed || listed[act] === undefined || !frameListed(listed[act], frame)
          if (client !== ours) differ++
        }
      }
    }
  }
  if (differ) log?.(`Garment layers: ${differ} sampled frames differ from the client's ${set.onTop}; garments may sit on the wrong side.`)
  return layers
}
