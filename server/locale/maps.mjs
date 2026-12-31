// Map display names. The English client table (mapinfo_true.lub or mapinfo.lub) names most maps; the
// rest get a title generated from the map's file name through a table of the well known prefixes.
import { loadLua, redecode, decoders } from "../lua/index.mjs"
import { curatedMapNames } from "./map-names.mjs"
import { plainText } from "./util.mjs"

// Prefix -> English place name. A trailing number in the map name is appended ("prt_fild08" -> "Prontera Field 08").
const prefixes = {
  prt_fild: "Prontera Field", prt_sewb: "Prontera Culvert", prt_church: "Prontera Church", prt_castle: "Prontera Castle",
  prt_monk: "Saint Capitolina Abbey", prt_in: "Inside Prontera", prt_are: "Prontera Arena", prt_maze: "Prontera Maze",
  prt_gld: "Prontera Guild Hall", prt_lib: "Prontera Library", prt_cas: "Prontera Castle", prt_mz: "Labyrinth Forest",
  prontera: "Prontera", geffen: "Geffen", geffen_in: "Inside Geffen", gef_fild: "Geffen Field", gef_dun: "Geffen Dungeon",
  gef_tower: "Geffen Tower", gef_cas: "Geffen Castle", gef_pk: "Geffen Arena", payon: "Payon", payon_in: "Inside Payon",
  pay_fild: "Payon Field", pay_dun: "Payon Cave", pay_arche: "Payon Archer Village", pay_gld: "Payon Guild Hall",
  morocc: "Morocc", moc_fild: "Morocc Field", moc_pryd: "Pyramids", moc_ruins: "Morocc Ruins", moc_castle: "Morocc Castle",
  alberta: "Alberta", alberta_in: "Inside Alberta", alb2trea: "Alberta Dock", alb_ship: "Alberta Ship",
  aldebaran: "Aldebaran", aldeba_in: "Inside Aldebaran", alde_dun: "Clock Tower", c_tower: "Clock Tower",
  izlude: "Izlude", izlu2dun: "Byalan Island Cave", izlude_in: "Inside Izlude", comodo: "Comodo", cmd_fild: "Comodo Field",
  cmd_in: "Inside Comodo", beach_dun: "Comodo Beach Cave", umbala: "Umbala", um_fild: "Umbala Field", um_dun: "Umbala Dungeon",
  yuno: "Juno", yuno_fild: "Juno Field", yuno_pre: "Juno Prelude", y_dun: "Juno Dungeon", schg_cas: "Schwaltzvalt Castle",
  juperos: "Juperos", jupe_core: "Juperos Core", abyss: "Abyss Lake", abbey: "Abbey", amatsu: "Amatsu", ama_fild: "Amatsu Field",
  ama_dun: "Amatsu Dungeon", ama_in: "Inside Amatsu", gonryun: "Kunlun", gon_fild: "Kunlun Field", gon_dun: "Kunlun Dungeon",
  louyang: "Louyang", lou_fild: "Louyang Field", lou_dun: "Louyang Dungeon", ayothaya: "Ayothaya", ayo_fild: "Ayothaya Field",
  ayo_dun: "Ayothaya Dungeon", turtle: "Turtle Island", tur_dun: "Turtle Dungeon", xmas: "Lutie", xmas_fild: "Lutie Field",
  xmas_dun: "Lutie Dungeon", xmas_in: "Inside Lutie", einbroch: "Einbroch", einbech: "Einbech", ein_fild: "Einbroch Field",
  ein_dun: "Einbech Dungeon", ein_in: "Inside Einbroch", lighthalzen: "Lighthalzen", lhz_fild: "Lighthalzen Field",
  lhz_dun: "Bio Laboratory", lhz_in: "Inside Lighthalzen", lhz_cube: "Lighthalzen Cube", hugel: "Hugel", hu_fild: "Hugel Field",
  hu_in: "Inside Hugel", rachel: "Rachel", ra_fild: "Rachel Field", ra_san: "Rachel Sanctuary", ra_in: "Inside Rachel",
  ra_temple: "Rachel Temple", ra_temin: "Rachel Temple Interior", veins: "Veins", ve_fild: "Veins Field", thor_v: "Thor's Volcano",
  thor_camp: "Thor's Camp", glast_01: "Glast Heim", gl_church: "Glast Heim Church", gl_chyard: "Glast Heim Graveyard",
  gl_cas: "Glast Heim Castle", gl_knt: "Glast Heim Chivalry", gl_prison: "Glast Heim Prison", gl_sew: "Glast Heim Culvert",
  gl_step: "Glast Heim Staircase", gl_in: "Inside Glast Heim", gl_dun: "Glast Heim Dungeon", mjolnir: "Mt. Mjolnir",
  mjo_dun: "Mt. Mjolnir Cave", orcsdun: "Orc Dungeon", anthell: "Anthell", ice_dun: "Ice Dungeon", iz_dun: "Byalan Dungeon",
  treasure: "Treasure Island", tha_t: "Thanatos Tower", tha_scene: "Thanatos Tower", nif_fild: "Niflheim Field", niflheim: "Niflheim",
  nif_in: "Inside Niflheim", odin_tem: "Odin Temple", abbey_: "Abbey", dic_dun: "Dicastes Dungeon", dicastes01: "Dicastes",
  mosk_fild: "Mosk Field", mosk_dun: "Mosk Dungeon", mosk_in: "Inside Mosk", moscovia: "Moscovia", bra_dun: "Brasilis Dungeon",
  brasilis: "Brasilis", bra_fild: "Brasilis Field", dewata: "Dewata", dew_fild: "Dewata Field", dew_dun: "Dewata Dungeon",
  malangdo: "Malangdo", mal_dun: "Malangdo Dungeon", mal_in: "Inside Malangdo", malaya: "Malaya Port", ma_fild: "Malaya Field",
  ma_dun: "Malaya Dungeon", ma_in: "Inside Malaya", eclage: "Eclage", ecl_fild: "Eclage Field", ecl_tdun: "Eclage Tower",
  ecl_in: "Inside Eclage", ecl_hub: "Eclage", mid_camp: "Midgard Camp", mid_fild: "Midgard Field", ve_in: "Inside Veins",
  splendide: "Splendide", spl_fild: "Splendide Field", spl_in: "Inside Splendide", manuk: "Manuk", man_fild: "Manuk Field",
  man_in: "Inside Manuk", nameless_n: "Nameless Island", nameless_i: "Nameless Island Interior", nameless_in: "Nameless Island Interior",
  new_: "Training Ground", prt_sew: "Prontera Culvert", pvp_y: "PvP Arena", pvp_n: "PvP Arena", pvp_c: "PvP Arena",
  guild_vs: "Guild Arena", guild_room: "Guild Room", schg_dun: "Schwaltzvalt Dungeon", arug_dun: "Arunafeltz Dungeon",
  arug_cas: "Arunafeltz Castle", aru_gld: "Arunafeltz Guild Hall", sec_pri: "Security Prison", rockrdg: "Rockridge",
  verus: "Verus", ver_fild: "Verus Field", verus_in: "Inside Verus", dali: "Dali", sword: "Swordman Guild", job_: "Job Quest Room",
  jawaii: "Jawaii", jaw_fild: "Jawaii Field", jaw_in: "Inside Jawaii", ayo_in: "Inside Ayothaya", valkyrie: "Valkyrie",
  odin: "Odin", prt_fild_: "Prontera Field", poring_c: "Poring Village", poring_w: "Poring Village", quiz_: "Quiz Room",
  que_: "Quest Room", force_: "Force Room", cell: "Chamber", iz_: "Izlude", jail: "Jail", sec_: "Security Zone",
  turbo_: "Turbo Track", ordeal: "Ordeal Room", hunter_: "Hunter Hall", dungeon: "Dungeon", himinn: "Himinn", prt: "Prontera",
  moc: "Morocc", pay: "Payon", gef: "Geffen", alde: "Aldebaran", ein: "Einbroch", lhz: "Lighthalzen", hu: "Hugel",
  ra: "Rachel", ve: "Veins", gl: "Glast Heim", yuno_in: "Inside Juno", bat_a: "Battleground Arena", bat_b: "Battleground Arena",
  bat_c: "Battleground Arena", bg_: "Battleground", n_castle: "Nogg Road Castle", nguild: "Novice Guild Hall",
  siege_test: "Siege Test Map", sp_: "Special Area", x_: "Anniversary Area", ep: "Episode", lasa: "Lasagna", lasa_fild: "Lasagna Field",
  lasa_dun: "Lasagna Dungeon", lasa_in: "Inside Lasagna", dungeon_: "Dungeon", e_tower: "Endless Tower", tower_: "Tower",
  tower: "Endless Tower", mag_dun: "Magma Dungeon", abyss_: "Abyss Lake", jupe_cave: "Juperos Cave", abbey01: "Abbey", ayo: "Ayothaya",
  gon: "Kunlun", lou: "Louyang", ama: "Amatsu", um: "Umbala", tur: "Turtle Island", xm: "Lutie",
}

const prefixList = Object.keys(prefixes).sort((a, b) => b.length - a.length)

/**
 * Generates a title such as "Prontera Field 08" for a map file name without client data. A name that only looks
 * like an abbreviation is not guessed at: an invented place name is worse than saying that the map has none,
 * so those maps are called "Unnamed map (file name)".
 */
export function titleFromMapName(name) {
  const lower = name.toLowerCase()
  if (prefixes[lower]) return prefixes[lower]
  const tournament = /^([0-9]{4})rwc_(f?[0-9]+)$/.exec(lower)
  if (tournament) return `${tournament[1]} Ragnarok World Championship Arena ${tournament[2].toUpperCase()}`
  const arena = /^([0-9]{4})arena([0-9]+)$/.exec(lower)
  if (arena) return `${arena[1]} Arena ${arena[2]}`
  const instance = /^(\d)@(.+)$/.exec(lower)
  if (instance) {
    const inner = titleFromMapName(instance[2])
    return inner.startsWith("Unnamed") ? `Unnamed instance map (${lower})` : `${inner} (Instance)`
  }
  for (const prefix of prefixList) {
    if (!lower.startsWith(prefix)) continue
    const rest = lower.slice(prefix.length).replace(/^[_-]+/, "")
    if (!rest) return prefixes[prefix]
    // Only append things that read as a floor or variant number.
    if (/^\d+[a-z]?(-\d+)?$/.test(rest)) return `${prefixes[prefix]} ${rest.length > 1 ? rest : rest.padStart(2, "0")}`
    if (/^[a-z]\d*$/.test(rest)) return `${prefixes[prefix]} ${rest.toUpperCase()}`
  }
  return `Unnamed map (${lower})`
}

/** rAthena's instance database: Map(map name -> instance name) for the entrance and every extra map. */
export function readInstanceNames(entries) {
  const names = new Map()
  for (const entry of entries ?? []) {
    if (!entry?.Name) continue
    const maps = [entry.Enter?.Map, ...Object.keys(entry.AdditionalMaps ?? {})].filter(Boolean)
    for (const map of maps) names.set(String(map).toLowerCase(), plainText(String(entry.Name)).trim())
  }
  return names
}

/** Reads mapinfo_true.lub / mapinfo.lub (plain or compiled) into Map(map name -> display name). */
export function readMapInfo(bytes) {
  const globals = loadLua(bytes, { decode: raw => Buffer.from(raw).toString("latin1") })
  const table = globals.get("mapTbl")
  const names = new Map()
  if (!table) return names
  for (const [key, entry] of table.entries()) {
    const display = entry?.get?.("displayName")
    if (typeof key !== "string" || typeof display !== "string") continue
    const name = key.replace(/\.rsw$/i, "").toLowerCase()
    const text = plainText(redecode(display, decoders.windows1252)).trim()
    if (text) names.set(name, text)
  }
  return names
}

/**
 * Names come from the English client first, then rAthena's instance database, then map-names.mjs, then a table
 * of well known prefixes; a map without any of them is "Unnamed map (file name)".
 * @param {{ names: Iterable<string>, clientNames: Map<string,string>, instanceNames?: Map<string,string>, curatedNames?: Map<string,string>,
 *   log?: (message: string) => void }} input
 * @returns {{ maps: Record<string,string>, generated: number }}
 */
export function buildMaps({ names, clientNames, instanceNames = new Map(), curatedNames = curatedMapNames, log }) {
  const maps = {}
  let generated = 0
  for (const raw of [...new Set([...names].map(name => name.toLowerCase()))].sort()) {
    const client = clientNames.get(raw)
    if (client) maps[raw] = client
    else if (instanceNames.has(raw)) maps[raw] = instanceNames.get(raw)
    else if (curatedNames.has(raw)) maps[raw] = curatedNames.get(raw)
    else {
      maps[raw] = plainText(titleFromMapName(raw))
      generated++
    }
  }
  log?.(`Maps: ${Object.keys(maps).length} (${Object.keys(maps).length - generated} named by the English client, ${generated} generated)`)
  return { maps, generated }
}
