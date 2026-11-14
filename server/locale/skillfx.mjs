// Which effect and sound files the game has for a skill, found by the skill's name.
//
// The original program decides in its own code what a skill looks and sounds like, so there is no table to
// read. But the files are named after the skills:
//
//   data/wav/effect/lg_cannonspear.wav                         a sound called like the skill
//   data/wav/effect/night_watch/nw_only_one_bullet.wav         the same, in a folder per job
//   data/wav/kings_grace.wav                                   or called like the skill without its job
//   data/texture/effect/cartrevolution.str                     an effect called like the skill
//   data/texture/effect/shadow_cross/shc_impact_crater/        a folder per skill, with one effect per part:
//       impact_crater/impact_crater.str                           the skill itself
//       impact_crater_hit/impact_crater_hit.str                   on what it hits
//       impact_crater_bottom/impact_crater_bottom.str             lying on the ground under it
//       (and "min_" copies of each, the plainer look the game offers; those are left out)
//
// Skills the game has no file for still get the colour of their element for the casting circle, and
// spells get the plain hit of their element. client/skill-effects.mjs has the hand-made table for the
// first and second jobs; it comes first, this fills in the rest.

const effectRoot = "data/texture/effect/"
const squash = text => text.toLowerCase().replace(/[^a-z0-9]/g, "")
// A skill's name without the letters of its job: LG_CANNONSPEAR -> cannonspear.
const bare = aegis => aegis.toLowerCase().replace(/^[a-z0-9]+_/, "")

// rAthena's element names -> the colours the client has for the casting circle.
const elements = { Fire: "fire", Water: "water", Wind: "wind", Earth: "earth", Holy: "holy", Ghost: "ghost", Dark: "ghost", Undead: "ghost", Poison: "earth", Neutral: "neutral" }
// The plain hit effects of the classic spells, for spells that have none of their own.
const plainHits = { fire: "firehit", water: "icecrash", wind: "lightning", earth: "earthhit", holy: "holyhit" }
// A bare name this short is too common a word to trust ("stun", "dust").
const shortest = 6

const parts = [["_hit", "hit"], ["_cast", "cast"], ["_bottom", "floor"], ["_buff", "buff"]]

/**
 * @param {object} options
 * @param {{Id:number, Name:string, Type?:string, TargetType?:string, Element?:string}[]} options.skillDb  rAthena's skill_db.yml
 * @param {Iterable<string>} options.names  every file of the installation, lower case
 * @returns {Record<string, {sound?:string, hit?:string, target?:string, self?:string, ground?:string, floor?:string, cast?:string, element?:string}>}
 *   effect names are relative to data/texture/effect/ and sounds to data/wav/, both without extension
 */
export function buildSkillEffects({ skillDb, names }) {
  const sounds = new Map() // squashed file name -> path
  const loose = new Map() // squashed name of an effect directly in the effect folder -> name
  const folders = new Map() // squashed folder name -> [effect files inside, relative to the effect folder]
  for (const name of names) {
    if (name.startsWith("data/wav/") && name.endsWith(".wav")) {
      const path = name.slice(9, -4)
      const depth = path.split("/").length
      // Sounds of skills are in data/wav/effect/ (or one folder further in); a few are right in data/wav/.
      if (depth === 1 || path.startsWith("effect/")) {
        const key = squash(path.slice(path.lastIndexOf("/") + 1))
        if (!sounds.has(key) || path.startsWith("effect/")) sounds.set(key, path)
      }
    } else if (name.startsWith(effectRoot) && name.endsWith(".str")) {
      const path = name.slice(effectRoot.length, -4)
      const segments = path.split("/")
      const file = segments.at(-1)
      if (segments.length === 1) loose.set(squash(file), path)
      else if (!file.startsWith("min_")) {
        // The folder that is named after the skill is any of the ones above the file.
        for (const folder of segments.slice(0, -1)) {
          const key = squash(folder)
          if (!folders.has(key)) folders.set(key, [])
          folders.get(key).push(path)
        }
      }
    }
  }

  const table = {}
  for (const skill of skillDb) {
    if (!skill?.Name || skill.TargetType === undefined || skill.TargetType === "None") continue
    const full = squash(skill.Name)
    const short = squash(bare(skill.Name))
    const keys = short.length >= shortest && short !== full ? [full, short, `new${short}`] : [full]
    const entry = {}

    const sound = keys.map(key => sounds.get(key)).find(Boolean)
    if (sound) entry.sound = sound

    const found = {}
    for (const key of keys) {
      for (const path of folders.get(key) ?? []) {
        const file = path.slice(path.lastIndexOf("/") + 1)
        // Numbered pieces ("..._07") belong to an effect the program puts together itself.
        if (/_\d+(_|$)/.test(file)) continue
        const part = parts.find(([ending]) => file.endsWith(ending))?.[1] ?? "main"
        found[part] ??= path
      }
      if (Object.keys(found).length) break
    }
    found.main ??= keys.map(key => loose.get(key)).find(Boolean)

    const target = skill.TargetType
    if (target === "Attack") {
      if (found.hit ?? found.main) entry.hit = found.hit ?? found.main
    } else if (target === "Ground" || target === "Trap") {
      if (found.main ?? found.hit) entry.ground = found.main ?? found.hit
    } else if (target === "Self") {
      if (found.main ?? found.buff) entry.self = found.main ?? found.buff
    } else if (found.main ?? found.buff) {
      entry.target = found.main ?? found.buff
    }
    if (found.floor) entry.floor = found.floor
    if (found.cast) entry.cast = found.cast

    const element = skill.Type === "Magic" ? elements[skill.Element ?? "Neutral"] : undefined
    if (element) entry.element = element
    if (target === "Attack" && !entry.hit && plainHits[element]) entry.hit = plainHits[element]

    if (Object.keys(entry).length) table[String(skill.Id)] = entry
  }
  return table
}
