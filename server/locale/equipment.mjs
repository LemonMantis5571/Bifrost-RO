// What characters wear: the sprite names behind the view ids the map server sends for weapons, shields,
// headgear and garments (robes). They come from the client's own tables (weapontable, accname,
// spriterobename) and are checked against the installed files, so the browser only asks for sprites that
// exist. The names are Korean file names inside the game data; nothing here is shown to a player.
import { LuaTable, decoders, loadLua, toJS } from "../lua/index.mjs"

const tables = "data/luafiles514/lua files/datainfo/"
const genderMark = { male: "남", female: "여" }
// The monster sprite folder ("monster"), spelled with code points.
const monsterFolder = String.fromCodePoint(0xbaac, 0xc2a4, 0xd130)

// Shield views 1 to 4 are the classic shields; every other view has a file named after its number.
const classicShields = { 1: "_가드", 2: "_버클러", 3: "_쉴드", 4: "_미러쉴드" }

async function loadTables(read, files, unreadable) {
  // Runs the scripts once per decoder: the archive spells a few rare syllables the euc-kr way, and the
  // spelling has to match the archive's for the file to be found.
  const runs = []
  for (const decode of [decoders.cp949, decoders.eucKr]) {
    const globals = new LuaTable()
    for (const file of files) {
      const bytes = await read(tables + file)
      if (!bytes) continue
      // Without one of these tables the pieces it names are not drawn, which is no reason not to start.
      try {
        loadLua(bytes, { globals, decode })
      } catch (error) {
        if (!runs.length) unreadable?.(tables + file, error)
      }
    }
    runs.push(globals)
  }
  return runs
}

// A table keyed by view id. toJS turns a table whose keys are exactly 1, 2, 3, ... into an array, which
// would shift every id by one, so arrays are turned back into 1-based objects.
function byId(value) {
  if (!Array.isArray(value)) return value ?? {}
  return Object.fromEntries(value.map((item, index) => [String(index + 1), item]))
}

const spellings = (runs, name) => runs.map(globals => byId(toJS(globals.get(name))))

/**
 * appearance.json's `equipment` part.
 * @param {{ read: (name: string) => Promise<Uint8Array|undefined>, catalog: { hasAsset(name: string): boolean }, names: Iterable<string>, log?: Function, unreadable?: (name: string, error: Error) => void }} input
 */
export async function buildEquipment({ read, catalog, names, log, unreadable }) {
  const equipment = {
    weapons: {}, weaponBase: {}, shields: { ...classicShields }, numberedShield: "_방패",
    accessories: {}, accessoryFolder: { male: `악세사리/${genderMark.male}/${genderMark.male}`, female: `악세사리/${genderMark.female}/${genderMark.female}` },
    robes: {}, robeFolder: "로브",
  }

  const weaponRuns = await loadTables(read, ["weapontable.lub", "weapontable_f.lub"], unreadable)
  // Weapon files carry the job's name, so they cannot be checked here; the client falls back to the
  // weapon's basic kind when a job has no file for a particular weapon.
  for (const [names, expansion] of weaponRuns.map(globals => [byId(toJS(globals.get("WeaponNameTable"))), byId(toJS(globals.get("Expansion_Weapon_IDs")))])) {
    for (const [id, name] of Object.entries(names)) if (typeof name === "string" && name && !equipment.weapons[id]) equipment.weapons[id] = name
    for (const [id, base] of Object.entries(expansion)) if (typeof base === "number") equipment.weaponBase[id] = base
  }

  const accessoryRuns = await loadTables(read, ["accessoryid.lub", "accname.lub", "accname_f.lub"], unreadable)
  let missingAccessories = 0
  const accessoryNames = spellings(accessoryRuns, "AccNameTable")
  for (const id of new Set(accessoryNames.flatMap(table => Object.keys(table)))) {
    const found = accessoryNames.map(table => table[id]).find(name => typeof name === "string" && name
      && Object.values(equipment.accessoryFolder).some(folder => catalog.hasAsset(`data/sprite/${folder}${name}.spr`)))
    if (found) equipment.accessories[id] = found
    else missingAccessories++
  }

  // A garment has one folder of sprites, one file per job and gender.
  const robeFolders = new Set()
  const robePrefix = `data/sprite/${equipment.robeFolder}/`
  for (const name of names) {
    if (name.startsWith(robePrefix)) robeFolders.add(name.slice(robePrefix.length).split("/")[0])
  }
  const robeRuns = await loadTables(read, ["spriterobeid.lub", "spriterobename.lub", "spriterobename_f.lub"], unreadable)
  const robeNames = spellings(robeRuns, "RobeNameTable")
  for (const id of new Set(robeNames.flatMap(table => Object.keys(table)))) {
    const found = robeNames.map(table => table[id]).find(name => typeof name === "string" && name && robeFolders.has(name.toLowerCase()))
    if (found) equipment.robes[id] = found.toLowerCase()
  }

  // A pet wearing its accessory is its own monster pictures moved by another act file, which petinfo's
  // PetAccActNameTable names by the accessory's look (the value rAthena sends as the pet's lower headgear).
  equipment.petAccessories = {}
  const petRuns = await loadTables(read, ["petinfo.lub"], unreadable)
  const petAccessoryNames = spellings(petRuns, "PetAccActNameTable")
  for (const id of new Set(petAccessoryNames.flatMap(table => Object.keys(table)))) {
    const found = petAccessoryNames.map(table => table[id])
      .find(name => typeof name === "string" && /[.]act$/i.test(name) && catalog.hasAsset(`data/sprite/${monsterFolder}/${name}`))
    if (found) equipment.petAccessories[id] = `${monsterFolder}/${found.slice(0, -4)}`
  }

  log?.(`Equipment: ${Object.keys(equipment.weapons).length} weapon kinds, ${Object.keys(equipment.accessories).length} headgear sprites (${missingAccessories} without a file), ${Object.keys(equipment.robes).length} garments`)
  return equipment
}

/** The sprite stems a job's weapons, shields and garments are filed under, per gender. */
export function equipmentPaths(race, stem, gender) {
  const mark = genderMark[gender]
  return {
    weapon: `${race}/${stem}/${stem}_${mark}`,
    shield: `방패/${stem}/${stem}_${mark}`,
    robe: `${mark}/${stem}_${mark}`,
  }
}
