// What the particle emitters of each map give off: the dust that blows through Morocc, the glow on Prontera's fountain. A map's
// .rsw only says where an emitter stands. What comes out of it is in the map's own script in the install,
// data/luafiles514/lua files/effecttool/<map>.lub, which lists the emitters in the same order. The client draws them
// (client/render/map-effects/emitters.mjs).
import { LuaTable, loadLua, toJS } from "../lua/index.mjs"

const folder = "data/luafiles514/lua files/effecttool/"

// The scripts name Direct3D's blend factors. The original client's screen keeps no alpha, which then counts as one. So the alpha of
// the screen (7) is one (2), and what is left of it (8) and the saturating factor (11) are zero (1).
const factors = { 7: 2, 8: 1, 11: 1 }
const blend = (source, destination) => [source, destination].map(factor => factors[factor] ?? factor)

// An entry of a table; toJS makes an array of one whose keys are 1, 2, 3 ..., and these begin at 0.
const entries = table => {
  const plain = table instanceof LuaTable ? toJS(table) : undefined
  return Array.isArray(plain) ? [undefined, ...plain] : Object.assign([], plain)
}

/**
 * The emitters of every map whose script the install has: map -> { styles, emitters, winds? }, where `emitters` has the number of its
 * style for each emitter of the map in the order of the .rsw, or null for one that draws nothing, and `winds` what its winds look
 * like, likewise. `read(name)` gives a file's bytes and
 * `known` has the names of the install's files in lower case.
 */
export async function buildEmitters({ read, known, log }) {
  // A script names a picture from data/texture/ on. The client's effect pictures are named from data/texture/effect/ on, and a name
  // that begins with / is one of data/texture/ itself.
  const pictureOf = name => {
    const file = String(name ?? "").toLowerCase().replace(/[\\/]+/g, "/")
    if (file.startsWith("effect/") && known.has(`data/texture/${file}`)) return file.slice(7)
    if (known.has(`data/texture/${file}`)) return `/${file}`
    return known.has(`data/texture/effect/${file}`) ? file : undefined
  }
  const maps = {}
  for (const name of known) {
    if (!name.startsWith(folder) || !name.endsWith(".lub")) continue
    const map = name.slice(folder.length, -4)
    const globals = new LuaTable()
    try {
      loadLua(await read(name), { globals })
    } catch (error) {
      log?.(`The effects of ${map} could not be read (${error.message}).`)
      continue
    }
    const table = kind => entries(globals.get(`_${map.replaceAll("@", "")}_${kind}`))
    const styles = [], numbers = new Map()
    const emitters = Array.from(table("emitterInfo"), entry => {
      const picture = entry && pictureOf(entry.texture)
      if (!picture) return null
      const style = {
        picture, blend: blend(entry.srcmode[0], entry.destmode[0]), color: entry.color.slice(0, 3), most: entry.maxcount[0],
        rate: entry.rate, life: entry.life, size: entry.size, spread: entry.radius, from: entry.dir1, to: entry.dir2, pull: entry.gravity, speed: entry.speed[0],
      }
      // Some give off pictures of another shape, and some pictures that do not face the camera but are turned about the three axes.
      if (entry.scale) style.shape = entry.scale
      if (entry.billboard_off?.[0]) style.turn = entry.rotate_angle
      const key = JSON.stringify(style)
      if (!numbers.has(key)) numbers.set(key, styles.push(style) - 1)
      return numbers.get(key)
    })
    const winds = Array.from(table("windEffectInfo"), entry => {
      const picture = entry && pictureOf(entry.texture)
      if (!picture) return null
      const [most, ...color] = entry.color
      return {
        picture, blend: blend(entry.srcMode, entry.destMode), color, most, rings: entry.particleNum, radius: entry.radius, height: entry.height,
        thick: entry.thickness, speed: entry.speed, arc: entry.fullAngle, turn: [entry.rotateVector[0], 0, entry.rotateVector[1]],
      }
    })
    if (styles.length || winds.length) maps[map] = { styles, emitters, ...(winds.length ? { winds } : {}) }
  }
  return maps
}
