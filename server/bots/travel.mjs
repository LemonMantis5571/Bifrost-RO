// Authentic Pre-Renewal world travel router for Bifrost bots.
//
// Plans map-to-map journeys across Rune-Midgarts without ever depending on a custom Warper NPC:
//   1. Real rAthena map warp portals (loaded from warps.json / server/locale/warps.mjs)
//   2. Official Pre-Renewal Kafra Corporation Teleport Services (Prontera, Alberta, Izlude, Geffen, Payon,
//      Morocc, Al De Baran, Comodo, Umbala, Juno, Pharos Beacon)
//   3. Official Pre-Renewal boats, ferries, and instance entrances (Captain Janssen -> e_tower,
//      Tower Protection Stone -> 1@tower, Fisk, Izlude Sailor -> Byalan, Mr. Claus -> Lutie, foreign port ships)
//   4. Butterfly Wing back to the Prontera hub when crossing continents is cheaper than walking on foot
//   5. Optional custom Warper / Town Warper shortcuts ONLY when actually present on the current map —
//      seamlessly falling back to Kafra + boats + portals when disabled (`warper=0`) or locked (`towns_only`).
import { readFile } from "node:fs/promises"
import path from "node:path"
import { buildPortalAreas, buildWarps } from "../locale/warps.mjs"
import { distance, isTowerMap, normalizeMapName } from "./navigation.mjs"

// Landmark NPC sprites in Prontera / Alberta / Endless Tower.
export const npcSprites = {
  warper: 811,
  townWarper: 721,
  healer: 909,
  towerStone: 406,
  invisibleNpc: 844,
}

// Official Kafra Employee sprites across Pre-Renewal towns.
export const kafraSprites = Object.freeze([112, 113, 114, 115, 116, 117, 721, 860, 861])

// Custom Warper & Town Warper menu matchers by map ID (used ONLY when such an NPC is actually spawned).
export const warperTownPatterns = Object.freeze({
  prontera: /^Prontera$/i,
  izlude: /^Izlude$/i,
  payon: /^Payon$/i,
  geffen: /^Geffen$/i,
  morocc: /^Morocc$/i,
  alberta: /^Alberta$/i,
  aldebaran: /^Al ?De ?Baran$/i,
  yuno: /^Juno$/i,
  comodo: /^Comodo$/i,
  umbala: /^Umbala$/i,
  xmas: /^Lutie$/i,
  amatsu: /^Amatsu$/i,
  gonryun: /^(Kunlun|Gonryun)$/i,
  louyang: /^L(ou|uo)yang$/i,
  ayothaya: /^Ayothaya$/i,
  moscovia: /^Moscovia$/i,
  einbroch: /^Einbroch$/i,
  einbech: /^Einbech$/i,
  lighthalzen: /^Lighthalzen$/i,
  hugel: /^Hugel$/i,
  rachel: /^Rachel$/i,
  veins: /^Veins$/i,
  niflheim: /^Niflheim$/i,
  jawaii: /^Jawaii$/i,
  manuk: /^Manuk$/i,
  mid_camp: /^Midgarts Expedition Camp$/i,
  nameless_i: /^Nameless Island \(Day\)$/i,
  nameless_n: /^Nameless Island \(Night\)$/i,
  splendide: /^Splendide$/i,
  thor_camp: /^Thor Camp$/i,
})

// Pre-Renewal Warper spawn locations from rAthena `npc/custom/warper.txt` (lines 1339-1375).
export const warperSpots = Object.freeze({
  alb2trea: { x: 57, y: 70 },
  alberta: { x: 28, y: 240 },
  aldebaran: { x: 145, y: 118 },
  amatsu: { x: 203, y: 87 },
  ayothaya: { x: 209, y: 169 },
  comodo: { x: 194, y: 158 },
  einbech: { x: 59, y: 38 },
  einbroch: { x: 69, y: 202 },
  gef_fild10: { x: 71, y: 339 },
  geffen: { x: 124, y: 72 },
  glast_01: { x: 372, y: 308 },
  gonryun: { x: 162, y: 122 },
  hugel: { x: 101, y: 151 },
  izlu2dun: { x: 110, y: 92 },
  izlude: { x: 132, y: 120 },
  jawaii: { x: 253, y: 138 },
  lighthalzen: { x: 162, y: 102 },
  louyang: { x: 208, y: 103 },
  manuk: { x: 274, y: 146 },
  mid_camp: { x: 216, y: 288 },
  mjolnir_02: { x: 85, y: 364 },
  moc_ruins: { x: 64, y: 164 },
  morocc: { x: 159, y: 97 },
  moscovia: { x: 229, y: 191 },
  nameless_n: { x: 259, y: 213 },
  niflheim: { x: 205, y: 179 },
  pay_arche: { x: 42, y: 134 },
  payon: { x: 182, y: 108 },
  prontera: { x: 159, y: 192 },
  prt_fild05: { x: 279, y: 223 },
  rachel: { x: 135, y: 116 },
  splendide: { x: 205, y: 153 },
  thor_camp: { x: 249, y: 76 },
  umbala: { x: 106, y: 150 },
  veins: { x: 214, y: 123 },
  xmas: { x: 150, y: 136 },
  yuno: { x: 162, y: 47 },
})

// Official Pre-Renewal Kafra Teleport network (`npc/kafras/functions_kafras.txt` + `npc/kafras/kafras.txt`).
export const kafraTeleports = Object.freeze({
  prontera: {
    spots: [{ x: 146, y: 89 }, { x: 152, y: 326 }, { x: 151, y: 29 }, { x: 29, y: 207 }, { x: 282, y: 200 }],
    destinations: [
      { to: "izlude", label: "Izlude" },
      { to: "geffen", label: "Geffen" },
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "gef_fild10", label: "Orc Dungeon" },
      { to: "alberta", label: "Alberta" },
    ],
  },
  alberta: {
    spots: [{ x: 113, y: 60 }, { x: 28, y: 229 }],
    destinations: [
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "prontera", label: "Prontera" },
    ],
  },
  aldebaran: {
    spots: [{ x: 143, y: 119 }],
    destinations: [
      { to: "geffen", label: "Geffen" },
      { to: "yuno", label: "Juno" },
      { to: "izlude", label: "Izlude" },
      { to: "mjolnir_02", label: "Mjolnir Dead Pit" },
    ],
  },
  comodo: {
    spots: [{ x: 195, y: 150 }],
    destinations: [
      { to: "morocc", label: "Morocc" },
      { to: "cmd_fild07", label: "Comodo Pharos Beacon" },
      { to: "umbala", label: "Umbala" },
    ],
  },
  cmd_fild07: {
    spots: [{ x: 136, y: 134 }],
    destinations: [
      { to: "comodo", label: "Comodo" },
      { to: "morocc", label: "Morocc" },
    ],
  },
  geffen: {
    spots: [{ x: 120, y: 62 }, { x: 203, y: 123 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "aldebaran", label: "Al De Baran" },
      { to: "gef_fild10", label: "Orc Dungeon" },
      { to: "mjolnir_02", label: "Mjolnir Dead Pit" },
    ],
  },
  izlude: {
    spots: [{ x: 134, y: 87 }],
    destinations: [
      { to: "geffen", label: "Geffen" },
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "aldebaran", label: "Al De Baran" },
    ],
  },
  morocc: {
    spots: [{ x: 156, y: 97 }, { x: 160, y: 258 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "payon", label: "Payon" },
      { to: "alberta", label: "Alberta" },
      { to: "comodo", label: "Comodo" },
      { to: "cmd_fild07", label: "Comodo Pharos Beacon" },
    ],
  },
  umbala: {
    spots: [{ x: 87, y: 160 }],
    destinations: [{ to: "comodo", label: "Comodo" }],
  },
  payon: {
    spots: [{ x: 181, y: 104 }, { x: 175, y: 226 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "alberta", label: "Alberta" },
      { to: "morocc", label: "Morocc" },
    ],
  },
  yuno: {
    spots: [{ x: 152, y: 187 }, { x: 327, y: 108 }, { x: 277, y: 221 }],
    destinations: [{ to: "aldebaran", label: "Al De Baran" }],
  },
})

const escRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const exactRe = text => new RegExp(`^${escRe(text)}$`, "i")

// Helper to build numbered Warper submenu entries matching `Disp(label, first, last); Pick(prefix, offset)`.
function numberedWarper(sectionRe, group, label, prefix, first, last, { offset = 0, skip = [] } = {}) {
  const skipped = new Set(skip)
  const out = {}
  for (let n = first; n <= last; n++) {
    const selectIdx = n - first + 1
    if (skipped.has(selectIdx)) continue
    const mapNum = selectIdx - offset
    const map = `${prefix}${mapNum < 10 ? "0" : ""}${mapNum}`
    out[map] = [sectionRe, exactRe(group), exactRe(`${label} ${n}`)]
  }
  return out
}

function namedWarper(sectionRe, group, entries) {
  const out = {}
  for (const [map, option] of entries) {
    out[map] = [sectionRe, exactRe(group), exactRe(option)]
  }
  return out
}

const DUNGEON_MENU = /^\s*~\s*Dungeons$/i
const FIELD_MENU = /^\s*~\s*Fields$/i
const GUILD_DUNGEON_MENU = /^\s*~\s*Guild Dungeons$/i

// All Pre-Renewal Dungeons & Guild Dungeons from rAthena `npc/custom/warper.txt` at RATHENA_REF.
// Used only when the full Warper is enabled (`mode === "all"`), never in towns-only mode.
export const warperDungeonMenus = Object.freeze({
  ...numberedWarper(DUNGEON_MENU, "Abyss Lakes", "Abyss Lakes", "abyss_", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Amatsu Dungeon", "Amatsu Dungeon", "ama_dun", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Anthell", "Anthell", "anthell", 1, 2),
  ...namedWarper(DUNGEON_MENU, "Ayothaya Dungeon", [["ayo_dun01", "Ancient Shrine Maze"], ["ayo_dun02", "Inside Ancient Shrine"]]),
  ...namedWarper(DUNGEON_MENU, "Beach Dungeon", [["beach_dun", "Beach Dungeon 1"], ["beach_dun2", "Beach Dungeon 2"], ["beach_dun3", "Beach Dungeon 3"]]),
  ...namedWarper(DUNGEON_MENU, "Bio Labs", [["lhz_dun01", "Bio Lab 1"], ["lhz_dun02", "Bio Lab 2"], ["lhz_dun03", "Bio Lab 3"]]),
  ...numberedWarper(DUNGEON_MENU, "Byalan Dungeon", "Byalan Dungeon", "iz_dun", 1, 5, { offset: 1 }),
  ...namedWarper(DUNGEON_MENU, "Clock Tower", [
    ["c_tower1", "Clock Tower 1"], ["c_tower2", "Clock Tower 2"], ["c_tower3", "Clock Tower 3"], ["c_tower4", "Clock Tower 4"],
    ["alde_dun01", "Basement 1"], ["alde_dun02", "Basement 2"], ["alde_dun03", "Basement 3"], ["alde_dun04", "Basement 4"],
  ]),
  ...numberedWarper(DUNGEON_MENU, "Coal Mines", "Coal Mines", "mjo_dun", 1, 3),
  ...namedWarper(DUNGEON_MENU, "Culvert", [["prt_sewb1", "Culvert 1"], ["prt_sewb2", "Culvert 2"], ["prt_sewb3", "Culvert 3"], ["prt_sewb4", "Culvert 4"]]),
  ...numberedWarper(DUNGEON_MENU, "Cursed Abbey", "Cursed Abbey", "abbey", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Einbroch Dungeon", "Einbroch Dungeon", "ein_dun", 1, 2),
  ...numberedWarper(DUNGEON_MENU, "Gefenia", "Gefenia", "gefenia", 1, 4),
  ...numberedWarper(DUNGEON_MENU, "Geffen Dungeon", "Geffen Dungeon", "gef_dun", 1, 4, { offset: 1 }),
  ...namedWarper(DUNGEON_MENU, "Glast Heim", [
    ["glast_01", "Entrance"], ["gl_cas01", "Castle 1"], ["gl_cas02", "Castle 2"],
    ["gl_knt01", "Chivalry 1"], ["gl_knt02", "Chivalry 2"], ["gl_chyard", "Churchyard"],
    ["gl_sew01", "Culvert 1"], ["gl_sew02", "Culvert 2"], ["gl_sew03", "Culvert 3"], ["gl_sew04", "Culvert 4"],
    ["gl_church", "St. Abbey"], ["gl_step", "Staircase Dungeon"],
    ["gl_dun01", "Underground Cave 1"], ["gl_dun02", "Underground Cave 2"],
    ["gl_prison", "Underground Prison 1"], ["gl_prison1", "Underground Prison 2"],
  ]),
  ...numberedWarper(DUNGEON_MENU, "Hidden Dungeon", "Hidden Dungeon", "prt_maze", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Ice Dungeon", "Ice Dungeon", "ice_dun", 1, 4),
  ...namedWarper(DUNGEON_MENU, "Juperos", [["jupe_cave", "Entrance"], ["juperos_01", "Juperos 1"], ["juperos_02", "Juperos 2"], ["jupe_core", "Core"]]),
  ...numberedWarper(DUNGEON_MENU, "Kiel Dungeon", "Kiel Dungeon", "kh_dun", 1, 2),
  ...numberedWarper(DUNGEON_MENU, "Kunlun Dungeon", "Kunlun Dungeon", "gon_dun", 1, 3),
  ...namedWarper(DUNGEON_MENU, "Luoyang Dungeon", [["lou_dun01", "The Royal Tomb"], ["lou_dun02", "Inside the Royal Tomb"], ["lou_dun03", "Suei Long Gon"]]),
  ...numberedWarper(DUNGEON_MENU, "Magma Dungeon", "Magma Dungeon", "mag_dun", 1, 2),
  ...numberedWarper(DUNGEON_MENU, "Moscovia Dungeon", "Moscovia Dungeon", "mosk_dun", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Nidhogg's Dungeon", "Nidhogg's Dungeon", "nyd_dun", 1, 2),
  ...namedWarper(DUNGEON_MENU, "Odin Temple", [["odin_tem01", "Odin Temple 1"], ["odin_tem02", "Odin Temple 2"], ["odin_tem03", "Odin Temple 3"]]),
  ...numberedWarper(DUNGEON_MENU, "Orc Dungeon", "Orc Dungeon", "orcsdun", 1, 2),
  ...numberedWarper(DUNGEON_MENU, "Payon Dungeon", "Payon Dungeon", "pay_dun", 1, 5, { offset: 1 }),
  ...namedWarper(DUNGEON_MENU, "Pyramids", [
    ["moc_pryd01", "Pyramids 1"], ["moc_pryd02", "Pyramids 2"], ["moc_pryd03", "Pyramids 3"],
    ["moc_pryd04", "Pyramids 4"], ["moc_pryd05", "Basement 1"], ["moc_pryd06", "Basement 2"],
  ]),
  ...numberedWarper(DUNGEON_MENU, "Rachel Sanctuary", "Rachel Sanctuary", "ra_san", 1, 5),
  ...namedWarper(DUNGEON_MENU, "Sphinx", [
    ["in_sphinx1", "Sphinx 1"], ["in_sphinx2", "Sphinx 2"], ["in_sphinx3", "Sphinx 3"], ["in_sphinx4", "Sphinx 4"], ["in_sphinx5", "Sphinx 5"],
  ]),
  ...numberedWarper(DUNGEON_MENU, "Sunken Ship", "Sunken Ship", "treasure", 1, 2),
  ...numberedWarper(DUNGEON_MENU, "Thanatos Tower", "Thanatos Tower", "tha_t", 1, 12),
  ...numberedWarper(DUNGEON_MENU, "Thor Volcano", "Thor Volcano", "thor_v", 1, 3),
  ...numberedWarper(DUNGEON_MENU, "Toy Factory", "Toy Factory", "xmas_dun", 1, 2),
  ...namedWarper(DUNGEON_MENU, "Turtle Dungeon", [
    ["tur_dun01", "Entrance"], ["tur_dun02", "Turtle Dungeon 1"], ["tur_dun03", "Turtle Dungeon 2"], ["tur_dun04", "Turtle Dungeon 3"],
  ]),
  ...namedWarper(DUNGEON_MENU, "Umbala Dungeon", [
    ["um_dun01", "Carpenter's Shop in the Tree"],
    ["um_dun02", "Passage to a Foreign World"],
    ["yggdrasil01", "Hvergermil's Fountain"],
  ]),
  ...namedWarper(GUILD_DUNGEON_MENU, "Baldur", [["gld_dun01", "Baldur F1"]]),
  ...namedWarper(GUILD_DUNGEON_MENU, "Luina", [["gld_dun02", "Luina F1"]]),
  ...namedWarper(GUILD_DUNGEON_MENU, "Valkyrie", [["gld_dun03", "Valkyrie F1"]]),
  ...namedWarper(GUILD_DUNGEON_MENU, "Britoniah", [["gld_dun04", "Britoniah F1"]]),
  arug_dun01: [GUILD_DUNGEON_MENU, /^Arunafeltz$/i],
  schg_dun01: [GUILD_DUNGEON_MENU, /^Schwarzwald$/i],
})

// All Pre-Renewal Fields from rAthena `npc/custom/warper.txt`. `Restrict("Pre-RE", ...)` in warper.txt blocks
// those maps only in Renewal (`checkre(0)`), so every Pre-RE field below is reachable on our Pre-Renewal server.
export const warperFieldMenus = Object.freeze({
  ...numberedWarper(FIELD_MENU, "Amatsu Fields", "Amatsu Field", "ama_fild", 1, 1),
  ...numberedWarper(FIELD_MENU, "Ayothaya Fields", "Ayothaya Field", "ayo_fild", 1, 2),
  ...numberedWarper(FIELD_MENU, "Comodo Fields", "Comodo Field", "cmd_fild", 1, 9),
  ...numberedWarper(FIELD_MENU, "Einbroch Fields", "Einbroch Field", "ein_fild", 1, 10),
  ...numberedWarper(FIELD_MENU, "Geffen Fields", "Geffen Field", "gef_fild", 0, 14, { offset: 1 }),
  ...numberedWarper(FIELD_MENU, "Hugel Fields", "Hugel Field", "hu_fild", 1, 7),
  ...numberedWarper(FIELD_MENU, "Juno Fields", "Juno Field", "yuno_fild", 1, 12),
  ...numberedWarper(FIELD_MENU, "Kunlun Fields", "Kunlun Field", "gon_fild", 1, 1),
  ...numberedWarper(FIELD_MENU, "Lighthalzen Fields", "Lighthalzen Field", "lhz_fild", 1, 3),
  ...numberedWarper(FIELD_MENU, "Luoyang Field", "Luoyang Field", "lou_fild", 1, 1),
  ...numberedWarper(FIELD_MENU, "Lutie Field", "Lutie Field", "xmas_fild", 1, 1),
  ...numberedWarper(FIELD_MENU, "Manuk Fields", "Manuk Field", "man_fild", 1, 3),
  ...numberedWarper(FIELD_MENU, "Mjolnir Fields", "Mjolnir Field", "mjolnir_", 1, 12),
  ...numberedWarper(FIELD_MENU, "Moscovia Fields", "Moscovia Field", "mosk_fild", 1, 2),
  ...numberedWarper(FIELD_MENU, "Niflheim Fields", "Niflheim Field", "nif_fild", 1, 2),
  ...numberedWarper(FIELD_MENU, "Payon Forests", "Payon Forest", "pay_fild", 1, 11),
  ...numberedWarper(FIELD_MENU, "Prontera Fields", "Prontera Field", "prt_fild", 0, 11, { offset: 1 }),
  ...numberedWarper(FIELD_MENU, "Rachel Fields", "Rachel Field", "ra_fild", 1, 13),
  ...namedWarper(FIELD_MENU, "Sograt Deserts", [
    1, 2, 3, 7, 11, 12, 13, 16, 17, 18, 19, 20, 21, 22,
  ].map(n => [`moc_fild${n < 10 ? "0" : ""}${n}`, `Sograt Desert ${n}`])),
  ...numberedWarper(FIELD_MENU, "Splendide Fields", "Splendide Field", "spl_fild", 1, 3),
  ...numberedWarper(FIELD_MENU, "Umbala Fields", "Umbala Field", "um_fild", 1, 4),
  ...numberedWarper(FIELD_MENU, "Veins Fields", "Veins Field", "ve_fild", 1, 7),
})

// The 23 towns covered by `rathena/npc/bifrost_warper_towns.txt` when Warper Mode is `towns_only`.
const townWarperMaps = new Set([
  "prontera", "izlude", "payon", "geffen", "morocc", "alberta", "aldebaran", "yuno", "comodo", "umbala", "xmas",
  "amatsu", "gonryun", "louyang", "ayothaya", "moscovia", "einbroch", "einbech", "lighthalzen", "hugel", "rachel",
  "veins", "niflheim",
])

// Official Pre-Renewal boats, ferries, and instance entrances (always present with zero custom NPCs).
export const officialTransitNpcs = Object.freeze([
  {
    id: "janssen",
    from: "alberta",
    to: "e_tower",
    spot: { x: 214, y: 77 },
    sprites: [709],
    namePattern: /janssen/i,
    matchers: [/Sure thing|Yes|Let's go|donate|10,000/i],
    cost: 1.8,
    multiTalk: true, // First-time ET intro takes 4 quick clicks (in_102tower 0 -> 1 -> 2 -> 3 -> 4)
  },
  {
    id: "towerStoneEnter",
    from: "e_tower",
    to: "1@tower",
    spot: { x: 81, y: 105 },
    sprites: [406],
    namePattern: /tower protection stone/i,
    matchers: [/Enter the/i],
    cost: 1.2,
  },
  {
    id: "towerStoneReturn",
    from: "e_tower",
    to: "alberta",
    spot: { x: 81, y: 105 },
    sprites: [406],
    namePattern: /tower protection stone/i,
    matchers: [/Return to Alberta/i],
    cost: 1.5,
  },
  {
    id: "fiskIzlude",
    from: "alberta",
    to: "izlude",
    spot: { x: 189, y: 151 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Izlude Marina/i],
    cost: 1.5,
  },
  {
    id: "fiskSunken",
    from: "alberta",
    to: "alb2trea",
    spot: { x: 189, y: 151 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Sunken Ship/i],
    cost: 1.5,
  },
  {
    id: "fiskReturn",
    from: "alb2trea",
    to: "alberta",
    spot: { x: 39, y: 50 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Yes please/i],
    cost: 1.5,
  },
  {
    id: "sailorByalan",
    from: "izlude",
    to: "izlu2dun",
    spot: { x: 201, y: 181 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Byalan Island/i],
    cost: 1.5,
  },
  {
    id: "sailorAlberta",
    from: "izlude",
    to: "alberta",
    spot: { x: 201, y: 181 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Alberta Marina/i],
    cost: 1.5,
  },
  {
    id: "sailorByalanReturn",
    from: "izlu2dun",
    to: "izlude",
    spot: { x: 108, y: 27 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Yeah/i],
    cost: 1.5,
  },
  {
    id: "mrClaus",
    from: "aldebaran",
    to: "xmas_fild01",
    spot: { x: 223, y: 222 },
    sprites: [718],
    namePattern: /claus/i,
    matchers: [/Move to/i],
    cost: 1.5,
  },
  {
    id: "shipAmatsu",
    from: "alberta",
    to: "amatsu",
    spot: { x: 245, y: 93 },
    sprites: [709],
    namePattern: /sea captain/i,
    matchers: [/Go to Amatsu/i, /All Aboard/i],
    cost: 1.8,
  },
  {
    id: "shipAmatsuReturn",
    from: "amatsu",
    to: "alberta",
    spot: { x: 194, y: 79 },
    sprites: [709],
    namePattern: /sea captain/i,
    matchers: [/Back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipGonryun",
    from: "alberta",
    to: "gon_fild01",
    spot: { x: 245, y: 69 },
    sprites: [776],
    namePattern: /kunlun envoy/i,
    matchers: [/Visit Kunlun/i, /To Kunlun/i],
    cost: 1.8,
  },
  {
    id: "shipGonryunReturn",
    from: "gon_fild01",
    to: "alberta",
    spot: { x: 255, y: 79 },
    sprites: [776],
    namePattern: /kunlun envoy/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipLouyang",
    from: "alberta",
    to: "lou_fild01",
    spot: { x: 245, y: 45 },
    sprites: [815],
    namePattern: /girl/i,
    matchers: [/Go to Luoyang/i, /Yes/i],
    cost: 1.8,
  },
  {
    id: "shipLouyangReturn",
    from: "lou_fild01",
    to: "alberta",
    spot: { x: 190, y: 100 },
    sprites: [815],
    namePattern: /girl/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipAyothaya",
    from: "alberta",
    to: "ayothaya",
    spot: { x: 247, y: 42 },
    sprites: [843],
    namePattern: /aibakthing/i,
    matchers: [/Go to Ayothaya/i, /ready/i],
    cost: 1.8,
  },
  {
    id: "shipAyothayaReturn",
    from: "ayothaya",
    to: "alberta",
    spot: { x: 152, y: 68 },
    sprites: [843],
    namePattern: /aibakthing/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipMoscovia",
    from: "alberta",
    to: "moscovia",
    spot: { x: 245, y: 66 },
    sprites: [960],
    namePattern: /moscovia/i,
    matchers: [/Go to Moscovia/i, /Let's go/i],
    cost: 1.8,
  },
  {
    id: "shipMoscoviaReturn",
    from: "moscovia",
    to: "alberta",
    spot: { x: 166, y: 53 },
    sprites: [960],
    namePattern: /moscovia/i,
    matchers: [/Return to Alberta/i],
    cost: 1.8,
  },
  // The Brasilis crew in npc/cities/brasilis.txt has its Pre-Renewal departure in npc/pre-re/cities/brasilis.txt.
  { id: "shipBrasilis", from: "alberta", to: "brasilis", spot: { x: 247, y: 115 }, sprites: [100],
    namePattern: /^Crewman/i, matchers: [/Take me to Brasilis/i], cost: 1.8 },
  { id: "shipBrasilisReturn", from: "brasilis", to: "alberta", spot: { x: 316, y: 57 }, sprites: [100],
    namePattern: /^Crewman/i, matchers: [/Go back to Alberta/i], cost: 1.8 },
  // Official Pre-Renewal dungeon transit NPCs (require native quest access where applicable; rAthena checks it).
  {
    id: "culvertGuardian",
    from: "prt_fild05",
    to: "prt_sewb1",
    spot: { x: 270, y: 212 },
    sprites: [105],
    namePattern: /culvert guardian/i,
    matchers: [/^Sure[.]$/i],
    cost: 1.3,
  },
  {
    id: "turtleBoat",
    from: "alberta",
    to: "tur_dun01",
    spot: { x: 247, y: 122 },
    sprites: [709],
    namePattern: /sailor/i,
    matchers: [/How can I get there\?/i, /Turtle island/i],
    cost: 1.8,
  },
  {
    id: "turtleBoatReturn",
    from: "tur_dun01",
    to: "alberta",
    spot: { x: 165, y: 29 },
    sprites: [709],
    namePattern: /sailor/i,
    matchers: [/Go to Alberta/i],
    cost: 1.8,
  },
  {
    id: "odinBoat",
    from: "hugel",
    to: "odin_tem01",
    spot: { x: 209, y: 109 },
    sprites: [709],
    namePattern: /boatman/i,
    matchers: [/^Sure!$/i],
    cost: 1.8,
  },
  {
    id: "odinBoatReturn",
    from: "odin_tem01",
    to: "hugel",
    spot: { x: 93, y: 146 },
    sprites: [709],
    namePattern: /boatman/i,
    matchers: [/take me back to Hugel/i],
    cost: 1.8,
  },
  {
    id: "ayoRuinsEnter",
    from: "ayo_fild01",
    to: "ayo_fild02",
    spot: { x: 129, y: 197 },
    sprites: [842],
    namePattern: /puraim/i,
    matchers: [/^Yes[.]$/i],
    cost: 1.4,
  },
  {
    id: "ayoRuinsReturn",
    from: "ayo_fild02",
    to: "ayo_fild01",
    spot: { x: 25, y: 154 },
    sprites: [843],
    namePattern: /aik/i,
    matchers: [/^Yes[.]$/i],
    cost: 1.4,
  },
  {
    id: "amatsuDungeonEnter",
    from: "ama_in02",
    to: "ama_dun01",
    spot: { x: 115, y: 177 },
    sprites: [767],
    namePattern: /soldier/i,
    matchers: [/^Open the gate$/i, /^I will go in$/i],
    cost: 1.5,
  },
  {
    id: "amatsuDungeonReturn",
    from: "ama_dun01",
    to: "ama_in02",
    spot: { x: 229, y: 7 },
    sprites: [767],
    namePattern: /soldier/i,
    matchers: [/^Yes, I do$/i],
    cost: 1.5,
  },
  {
    id: "lhzSewerPipe",
    from: "lighthalzen",
    to: "lhz_cube",
    spot: { x: 313, y: 301 },
    sprites: [111],
    namePattern: /sewer pipe/i,
    matchers: [/^Enter$/i],
    cost: 1.6,
  },
])

// Maps that must never be used as intermediate transit hops (quest rooms, guild castles, indoor dead ends, airships).
const blockedTransitPattern = /^(que_|job_|pvp_|arena_|bat_|gld_|airplane|airport|turbo_|sec_|new_zone)|(_cas\d|_gld$|_airport$|_in\d*$|_church$|_castle$)/i
const allowedTransitRooms = new Set(["in_orcs01", "gef_tower", "lhz_cube", "ama_in02"])

// The War of Emperium castles and the guild realm fields their gates stand in (npc/warps/guildcastles.txt).
const castleMap = /^(prtg|payg|gefg|aldeg)_cas0[1-5]$/i
const guildRealm = /^(prt|pay|gef|alde)_gld$/i

export function isTransitBlocked(map) {
  const clean = normalizeMapName(map)
  if (!clean) return true
  if (allowedTransitRooms.has(clean)) return false
  if (/^in_sphinx\d$/i.test(clean)) return false
  return blockedTransitPattern.test(clean)
}

/** Loads rAthena's map warp table from `.bifrost/locale/en/warps.json` or falls back to parsing the warp scripts. */
export async function loadWorldWarps(root) {
  const cached = path.join(root, ".bifrost", "locale", "en", "warps.json")
  const text = await readFile(cached, "utf8").catch(() => undefined)
  if (text) {
    try {
      return JSON.parse(text)
    } catch { /* fall back to scripts */ }
  }
  return buildWarps({ rathenaDir: path.join(root, ".bifrost", "rathena") }).catch(() => ({}))
}

/** The cells each portal covers, from the warp scripts copied out of the game server (none when they are not there). */
export function loadPortalAreas(root) {
  return buildPortalAreas({ rathenaDir: path.join(root, ".bifrost", "rathena") }).catch(() => ({}))
}

/**
 * Builds the directed world travel graph combining walkable warp portals, official Kafra teleports, and official
 * Pre-Renewal ships/ferries/instance entrances. Never assumes any custom Warper NPC exists.
 */
export function buildTravelGraph(warps = {}) {
  const edges = new Map()
  const add = (from, edge) => {
    const key = normalizeMapName(from)
    let list = edges.get(key)
    if (!list) {
      list = []
      edges.set(key, list)
    }
    list.push(edge)
  }

  // 1. Walkable map warp portals (grouped per (from -> to) so multiple gates to the same neighbor choose the nearest).
  for (const [rawFrom, list] of Object.entries(warps)) {
    const from = normalizeMapName(rawFrom)
    if (!from || !Array.isArray(list)) continue
    const byDest = new Map()
    for (const [x, y, rawTo] of list) {
      const to = normalizeMapName(rawTo)
      if (!to || to === from) continue
      let portals = byDest.get(to)
      if (!portals) {
        portals = []
        byDest.set(to, portals)
      }
      portals.push({ x, y })
    }
    for (const [to, portals] of byDest) {
      add(from, { kind: "portal", to, portals, cost: 1.0 })
    }
  }

  // 2. Official Kafra Corporation Teleport Services.
  for (const [from, kafra] of Object.entries(kafraTeleports)) {
    for (const dest of kafra.destinations) {
      add(from, {
        kind: "npc",
        id: `kafra:${from}:${dest.to}`,
        to: dest.to,
        spots: kafra.spots,
        sprites: kafraSprites,
        namePattern: /^Kafra(\s+Employee)?(#|$)/i,
        matchers: [/Use Teleport Service/i, new RegExp(`^${dest.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")],
        cost: 1.4,
      })
    }
  }

  // 3. Official ships, boats, ferries, and Endless Tower stone.
  for (const npc of officialTransitNpcs) {
    add(npc.from, {
      kind: "npc",
      id: npc.id,
      to: npc.to,
      spots: [npc.spot],
      sprites: npc.sprites,
      namePattern: npc.namePattern,
      matchers: npc.matchers,
      multiTalk: Boolean(npc.multiTalk),
      cost: npc.cost ?? 1.6,
    })
  }

  // 4. Official Pre-Renewal scripted touch-portals that are `script` warps rather than `warp` lines in warps.json:
  // Bio Lab 2 -> Bio Lab 3 (`lhz_dun5-1` at lhz_dun02,149,149; requires Lv 90+ Transcendent or Lv 95+ 2nd class).
  if (!(edges.get("lhz_dun02") ?? []).some(e => e.to === "lhz_dun03")) {
    add("lhz_dun02", { kind: "portal", to: "lhz_dun03", portals: [{ x: 149, y: 149 }], cost: 1.2 })
  }

  return edges
}

/** A name for one way out of a map, so a bot can rule out a door that will not open for it (quest-locked, gone). */
export function edgeKey(edge, from = edge.from) {
  if (edge.kind === "portal") return `portal:${normalizeMapName(from)}:${edge.to}`
  if (edge.kind === "warper") return `warper:${edge.shortcutKey}`
  return edge.id ?? `${edge.kind}:${normalizeMapName(from)}:${edge.to}`
}

// How long a bot keeps off a way out that did not work. A crowd round an NPC or a door the day has shut is gone by
// then; kept for ever, one unlucky walk took a portal or a Kafra line from that bot until the host restarted.
export const blockedForMs = 30 * 60000

/**
 * The route a bot follows, from the first step of a fresh plan. A plan is renewed every 45 seconds; when it says the
 * same step again (the same edgeKey), the step keeps the time and the tries already spent on it, or no step would
 * ever count as failed (stepFailing).
 */
export function renewRoute(previous, { goal, map, step, now }) {
  const same = step && previous?.step && previous.map === map && edgeKey(previous.step, map) === edgeKey(step, map)
  const { tries, since, askedAt, nearest } = same ? previous : { tries: 0, since: now, askedAt: now, nearest: Infinity }
  return { goal, map, step, replanAt: now + (step ? 45000 : 60000), tries, since, askedAt, nearest }
}

/**
 * Whether a bot has spent three minutes on its route's step without getting nearer to it, asked at every turn with
 * the distance left. Time spent on something else (a fight, a rest) does not count, and neither does a long walk
 * that still closes in.
 */
export function stepFailing(route, away, now) {
  if (now - route.askedAt > 15000) route.since += now - route.askedAt
  route.askedAt = now
  if (away < route.nearest - 4) Object.assign(route, { nearest: away, since: now, tries: 0 })
  return now - route.since > 180000
}

/** Picks the closest coordinate from `spots` to `position` (falling back to the first spot). */
export function nearestSpot(spots, position) {
  if (!spots?.length) return undefined
  if (!position || spots.length === 1) return spots[0]
  let best = spots[0]
  let bestDist = distance(position, best)
  for (let i = 1; i < spots.length; i++) {
    const d = distance(position, spots[i])
    if (d < bestDist) {
      best = spots[i]
      bestDist = d
    }
  }
  return best
}

/**
 * Shortest multi-hop route from `fromMap` to `toMap` across portals, Kafras, official boats, and (optionally)
 * Butterfly Wing back to `saveMap` (`prontera`) or a currently visible custom Warper NPC.
 *
 * Returns `{ cost, steps }` where each step is one concrete action (`portal`, `npc`, `butterflyWing`, or `warper`),
 * or `undefined` when the destination is quest-locked or unreachable without a custom Warper.
 */
/** @param {any} graph @param {string} fromMap @param {string} toMap @param {any} [options] what searchWorld takes */
export function planWorldRoute(graph, fromMap, toMap, options = {}) {
  const start = normalizeMapName(fromMap)
  const rawGoal = normalizeMapName(toMap)
  if (!start || !rawGoal || start === rawGoal) return undefined

  // Outside Endless Tower, any floor 2@tower..6@tower is entered through 1@tower first.
  const goal = !isTowerMap(start) && isTowerMap(rawGoal) ? "1@tower" : rawGoal
  if ((goal === "e_tower" || isTowerMap(goal)) && !isTowerMap(start) && options.towerCooldownBlocked) return undefined
  const prev = new Map()
  const dist = searchWorld(graph, start, goal, options, prev)
  if (!dist.has(goal)) return undefined
  const steps = []
  for (let cur = goal; cur !== start;) {
    const hop = prev.get(cur)
    if (!hop) return undefined
    const e = hop.edge
    const spot = e.kind === "portal"
      ? nearestSpot(e.portals, hop.from === start ? options.position : undefined)
      : e.kind === "npc"
        ? nearestSpot(e.spots, hop.from === start ? options.position : undefined)
        : e.spot
    steps.push({ ...e, from: hop.from, spot })
    cur = hop.from
  }
  steps.reverse()
  return { cost: dist.get(goal), steps }
}

// One decision (a hunting ground, shop or quest) can compare dozens of destinations. Share a
// distance table just for that decision, so a new blocked edge or a map reload takes effect at once.
export function worldCostsFrom(graph, fromMap, options = {}) {
  const start = normalizeMapName(fromMap)
  const fullWarper = options.visibleWarper?.mode === "all" || options.warperHubs?.mode === "all"
  let distances
  return toMap => {
    const goal = normalizeMapName(toMap)
    if (!start || !goal || goal === start) return undefined
    // Castle access, tower floors and the full Warper menu depend on the particular goal.
    if (fullWarper || castleMap.test(goal) || isTowerMap(goal) || goal === "e_tower") {
      return planWorldRoute(graph, start, goal, options)?.cost
    }
    distances ??= searchWorld(graph, start, undefined, options)
    return distances.get(goal)
  }
}

/** @param {any} graph @param {string} start @param {string | undefined} goal @param {Record<string, any>} options @param {Map<string, any>} [prev] */
function searchWorld(graph, start, goal, {
  saveMap = "prontera",
  hasButterflyWing = false,
  visibleWarper, // optional { id, job, position, mode: "all" | "towns_only" } actually spotted in view!
  warperHubs, // optional { mode: "all" | "towns_only", blockedMaps?: Set<string> } to walk/wing to a town Warper
  // The shortcutKey()s and edgeKey()s this bot found shut: a Set, or a Map to when each is tried again.
  blockedShortcuts = new Map(),
  blockedEdges = new Map(),
  towerCooldownBlocked = false,
  maxCost = 18,
}, prev) {
  const castleJourney = castleMap.test(goal) || castleMap.test(start)

  const warperEdgesFor = (from, { id, position: spot, mode }, baseCost) => {
    if (isTowerMap(from)) return []
    const out = []
    const keyBase = `${from}:${mode}`
    const push = (to, matchers) => {
      if (to === from || blockedShortcuts.has(`${keyBase}:${to}`)) return
      out.push({ kind: "warper", shortcutKey: `${keyBase}:${to}`, mode, to, npcId: id, spot, matchers, cost: baseCost })
    }
    if (mode === "all") {
      push("e_tower", [/^\s*~\s*Instances$/i, /^Endless Tower$/i])
      if (warperDungeonMenus[goal]) push(goal, warperDungeonMenus[goal])
      if (warperFieldMenus[goal]) push(goal, warperFieldMenus[goal])
      // Also allow warping directly to any dungeon floor when `goal` is reached through it (e.g. indoor rooms).
      if (!warperDungeonMenus[goal] && !warperFieldMenus[goal] && !warperTownPatterns[goal]) {
        for (const [to, matchers] of Object.entries(warperDungeonMenus)) push(to, matchers)
      }
    }
    for (const [townMap, pattern] of Object.entries(warperTownPatterns)) {
      if (mode === "towns_only" && !townWarperMaps.has(townMap)) continue
      push(townMap, mode === "all" ? [/^\s*~\s*Towns$/i, pattern] : [pattern])
    }
    return out
  }

  // Build any extra one-hop edges available right from `start` (Butterfly Wing & visible Warper shortcut).
  const startExtras = []
  if (hasButterflyWing && !isTowerMap(start) && start !== saveMap) {
    startExtras.push({ kind: "butterflyWing", to: saveMap, cost: 2.2 })
  }
  if (visibleWarper && !isTowerMap(start)) {
    startExtras.push(...warperEdgesFor(start, visibleWarper, 0.9))
  }

  // Only a journey to a particular goal needs the steps back to the start.
  const dist = new Map([[start, 0]])
  const queue = [{ map: start, cost: 0 }]

  while (queue.length) {
    let bestIdx = 0
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[bestIdx].cost) bestIdx = i
    }
    const { map, cost } = queue.splice(bestIdx, 1)[0]
    if (cost > (dist.get(map) ?? Infinity)) continue
    if (map === goal) break
    if (cost >= maxCost) continue

    let neighbors = map === start ? [...(graph.get(map) ?? []), ...startExtras] : (graph.get(map) ?? [])
    // When `warperHubs` is enabled and no Warper is already in view on `map`, allow walking to the town's Warper spot.
    const hasHubWarper = warperHubs && warperSpots[map]
      && (warperHubs.mode === "all" || townWarperMaps.has(map))
      && !warperHubs.blockedMaps?.has(map)
    if (hasHubWarper && !(map === start && visibleWarper)) {
      neighbors = [...neighbors, ...warperEdgesFor(map, { id: undefined, position: warperSpots[map], mode: warperHubs.mode }, 1.05)]
    }
    for (const edge of neighbors) {
      // A room can be a destination even if it cannot be crossed on the way elsewhere.
      const terminal = isTransitBlocked(edge.to) && !(castleJourney && guildRealm.test(normalizeMapName(edge.to)))
      if (terminal && goal && edge.to !== goal) continue
      if (blockedEdges.size && blockedEdges.has(edgeKey(edge, map))) continue
      if (towerCooldownBlocked && (edge.to === "e_tower" || isTowerMap(edge.to))) continue
      // Don't route through another town's Kafra if Butterfly Wing from start can jump directly in 1 step.
      const nextCost = cost + edge.cost
      if (nextCost > maxCost) continue
      if (nextCost < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nextCost)
        prev?.set(edge.to, { from: map, edge })
        if (!terminal || edge.to === goal) queue.push({ map: edge.to, cost: nextCost })
      }
    }
  }

  return dist
}
