// Items: rAthena's item_db (db/pre-re/item_db_*.yml) gives the authoritative English names and numbers;
// the English client table (iteminfo.lua or iteminfo.lub) adds the written descriptions where it describes the
// same item as the server; icon paths are verified against the installed client data.
import { clientLine, listOf, plainText, readDatabase, titleCase } from "./util.mjs"
import { decoders, loadLua } from "../lua/index.mjs"
import { itemTranslations } from "./item-translations.mjs"

const typeNames = {
  healing: "Healing Item", usable: "Usable Item", delayconsume: "Delayed Usable Item", etc: "Miscellaneous",
  weapon: "Weapon", armor: "Armor", card: "Card", petegg: "Pet Egg", petarmor: "Pet Armor", ammo: "Ammunition",
  shadowgear: "Shadow Gear", cash: "Cash Item",
}

const weaponTypes = {
  "1hsword": "One-handed Sword", "2hsword": "Two-handed Sword", dagger: "Dagger", katar: "Katar", "1haxe": "One-handed Axe",
  "2haxe": "Two-handed Axe", huuma: "Fuuma Shuriken", mace: "Mace", "1hspear": "One-handed Spear", "2hspear": "Two-handed Spear",
  "2hstaff": "Two-handed Staff", book: "Book", staff: "Staff", bow: "Bow", knuckle: "Knuckle", musical: "Musical Instrument",
  whip: "Whip", revolver: "Revolver", rifle: "Rifle", shotgun: "Shotgun", gatling: "Gatling Gun", grenade: "Grenade Launcher",
  fist: "Bare Fist",
}

// The client's weapon kinds (WEAPONTYPE_* in weapontable.lub), by rAthena's SubType.
const weaponViews = {
  dagger: 1, "1hsword": 2, "2hsword": 3, "1hspear": 4, "2hspear": 5, "1haxe": 6, "2haxe": 7, mace: 8, "2hmace": 9, staff: 10,
  bow: 11, knuckle: 12, musical: 13, whip: 14, book: 15, katar: 16, revolver: 17, rifle: 18, gatling: 19, shotgun: 20,
  grenade: 21, huuma: 22, "2hstaff": 23,
}

const ammoTypes = {
  arrow: "Arrow", dagger: "Throwing Dagger", bullet: "Bullet", grenade: "Grenade", shuriken: "Shuriken", kunai: "Kunai",
  throwweapon: "Throwing Weapon", cannonball: "Cannon Ball",
}

const cardSubTypes = { enchant: "Enchant" }

const locationNames = {
  head_top: "Upper Headgear", head_mid: "Middle Headgear", head_low: "Lower Headgear", armor: "Armor",
  right_hand: "Right Hand", left_hand: "Left Hand", both_hand: "Both Hands", garment: "Garment", shoes: "Footgear",
  right_accessory: "Right Accessory", left_accessory: "Left Accessory", both_accessory: "Accessory", ammo: "Ammunition",
  costume_head_top: "Costume Upper Headgear", costume_head_mid: "Costume Middle Headgear", costume_head_low: "Costume Lower Headgear",
  costume_garment: "Costume Garment", shadow_armor: "Shadow Armor", shadow_weapon: "Shadow Weapon", shadow_shield: "Shadow Shield",
  shadow_shoes: "Shadow Shoes", shadow_right_accessory: "Shadow Right Accessory", shadow_left_accessory: "Shadow Left Accessory",
}

const jobLabel = key => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Bard Dancer/, "Bard/Dancer").replace(/Kagerou Oboro/, "Kagerou/Oboro")

// Custom Bifrost items (defined in db/import/item_db.yml) reuse verified client icons and carry
// plain English descriptions because they are not in the upstream Korean iteminfo tables.
const customItems = new Map([
  [32001, {
    iconFromId: 12215,
    description: [
      "A mystical scroll that steadies your focus while chanting spells.",
      "Prevents spell casting from being interrupted by attacks for 5 minutes.",
      "The effect disappears upon death.",
      "",
      "Type: Magic scroll",
      "Duration: 5 minutes (clears on death)",
      "Weight: 1",
    ],
  }],
])

export async function loadItemDatabase(rathenaDir) {
  const files = ["item_db_usable.yml", "item_db_equip.yml", "item_db_etc.yml", "import/item_db.yml"]
  const entries = []
  for (const file of files) entries.push(...(await readDatabase(rathenaDir, file)))
  // Later files win, as they do in rAthena when ids repeat.
  const byId = new Map()
  for (const entry of entries) byId.set(entry.Id, entry)
  return [...byId.values()].sort((a, b) => a.Id - b.Id)
}

/** The identifier-to-name lookup other builders use (skill item costs, quest rewards). */
export function itemNameIndex(entries) {
  const names = new Map()
  for (const entry of entries) {
    names.set(entry.AegisName, plainText(String(entry.Name)).trim())
    names.set(entry.Id, plainText(String(entry.Name)).trim())
  }
  return names
}

/**
 * Cleans an iteminfo description line. Separators become empty lines; Korean leftovers and lines that
 * cannot be shown as they are come back as null.
 */
export function cleanItemLine(raw) {
  const line = clientLine(raw)
  if (line === null) return null
  // A line that the client table lost to a missing font ("?? ??? 5% ??.") holds no words at all.
  if (/^[?%0-9 .,:()+-]+$/.test(line) && (line.match(/[?]/g) ?? []).length >= 2) return null
  // A navigation link whose tags are mixed up ("[Ninja<INFO]>alberta.gat,168,138,...") leaves its markup
  // behind after clientLine; such a line needs a translation as much as a Korean one does.
  if (/<\/?(?:NAVI|INFO|ITEM|URL)\b/i.test(line)) return null
  return /^_{5,}$/.test(line.trim()) ? "" : line
}

// Words that stay lowercase inside a title.
const smallWords = new Set("of the and in on for to with a an or at by from vs de la le du des del as is it its".split(" "))

/**
 * Item names in the rAthena database are mostly title case, but a few hundred event and quest items are
 * written as sentences ("Sealing bandage", "First aid Box"). Capitalise their words so the whole table reads
 * the same way. Names that are already title case, and words such as "of", are left alone.
 */
export function titleCaseName(name) {
  const words = name.split(" ")
  const lowerContent = word => /^[a-z]{3,}$/.test(word) && !smallWords.has(word)
  if (!words.some(lowerContent)) return name
  return words.map((word, index) => {
    if (/^[a-z]/.test(word) && (index === 0 || !smallWords.has(word))) return word[0].toUpperCase() + word.slice(1)
    return word
  }).join(" ")
}

function tidyLines(lines) {
  const out = []
  for (const line of lines) {
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue
    out.push(line)
  }
  while (out.length && out[out.length - 1] === "") out.pop()
  return out
}

/**
 * Reads the English item table (plain .lua or compiled .lub) into Map(id -> { description, resource }).
 * `known`, when given, holds the ids of the items the game server has: only their untranslated lines are
 * reported in `dropped`, because the description of any other item never reaches a player.
 * @param {Uint8Array} bytes
 * @param {{ known?: Set<number> }} [options]
 * @returns {Map<number, any> & { dropped?: { lines: number, items: number, ids: number[] } }}
 */
export function readItemInfo(bytes, { known } = {}) {
  const globals = loadLua(bytes, { decode: raw => Buffer.from(raw).toString("latin1") })
  const table = globals.get("tbl")
  /** @type {any} */
  const result = new Map()
  // The English table still carries untranslated Korean and Japanese for a few items. item-translations.mjs
  // supplies English for them; `dropped` lists the items with a line that has no translation. Such an item of
  // the game server's keeps no client description, so it gets the generated one (buildItems) instead of a
  // description with lines missing: players' English tables differ, and one of them must not stop a start.
  const dropped = { lines: 0, items: 0, ids: [] }
  result.dropped = dropped
  if (!table) return result
  for (const [id, entry] of table.entries()) {
    if (typeof id !== "number" || !entry?.get) continue
    const lines = []
    const description = entry.get("identifiedDescriptionName")
    if (description?.entries) {
      let missing = 0
      for (let n = 1; description.get(n) !== null; n++) {
        const line = cleanItemLine(description.get(n))
        if (line !== null) {
          lines.push(line)
          continue
        }
        // A translation stands in only for a line this install cannot show. The translations are keyed by
        // line number, and another English table (iRO's iteminfo.lub) has English text of its own there.
        const translation = itemTranslations.get(id)?.get(n - 1)
        if (translation === undefined) missing++
        else if (translation !== null) lines.push(plainText(translation))
      }
      if (missing && (!known || known.has(id))) {
        dropped.lines += missing
        dropped.items++
        dropped.ids.push(id)
        lines.length = 0
      }
    }
    const resource = entry.get("identifiedResourceName")
    result.set(id, {
      name: readableName(entry.get("identifiedDisplayName")),
      description: tidyLines(lines),
      resource: typeof resource === "string" && resource ? nameVariants(Buffer.from(resource, "latin1")) : null,
      server: entry.get("Server"),
    })
  }
  return result
}

/**
 * Spellings of a Korean file name: the correct one and the one Node's euc-kr decoder gives (which is how
 * server/grf.mjs spells file names that use rare Hangul). The second differs only rarely.
 */
export function nameVariants(bytes) {
  const variants = [decoders.cp949(bytes).trim()]
  const legacy = decoders.eucKr(bytes).trim()
  if (legacy !== variants[0]) variants.push(legacy)
  return variants
}

/** Reads `id#name#` tables (idnum2itemresnametable.txt and friends) into Map(id -> [file name spellings]). */
export function readIdTable(bytes) {
  const map = new Map()
  for (const line of bytes.toString("latin1").split(/\r?\n/)) {
    const match = /^(\d+)#([^#]*)#/.exec(line)
    if (match && match[2].trim()) map.set(Number(match[1]), nameVariants(Buffer.from(match[2], "latin1")))
  }
  return map
}

/**
 * Reads the client's own item names (data/idnum2itemdisplaynametable.txt) into Map(id -> name). Only English
 * names are kept: iRO writes its own there (UGC_Token at 673), while a translated kRO client such as ROenglishRE
 * keeps kRO's Korean ones, which say nothing a comparison with rAthena's English names could use.
 */
export function readItemNames(bytes) {
  const map = new Map()
  for (const line of bytes.toString("latin1").split(/\r?\n/)) {
    const match = /^(\d+)#([^#]*)#/.exec(line)
    const name = match?.[2].replace(/_/g, " ").trim()
    if (name && /^[\x20-\x7e]+$/.test(name) && /[a-z]/i.test(name)) map.set(Number(match[1]), name)
  }
  return map
}

// "(null)" and "Unknown Item" stand where a client table has no name for an item, so they say nothing of it.
function readableName(raw) {
  if (typeof raw !== "string") return null
  const name = clientLine(raw)?.trim()
  return name && /[a-z]/i.test(name) && !/^(\(null\)|unknown item)$/i.test(name) ? name : null
}

// Words that many different items share in their names. iRO's "Costume: Blue Christmas Cheer Box" at 12294 is not
// rAthena's "PC-Room Coin Box", and a label in front of a name ("Costume", "[Event]", "Rental") says nothing either.
const commonNameWords = new Set(["box", "pack", "package", "crate", "bundle", "costume", "event", "rental"])

function singular(word) {
  if (word.length <= 3) return word
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`
  if (/(?:x|ch|sh|ss)es$/.test(word)) return word.slice(0, -2)
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word
}

function nameWords(name) {
  return name.toLowerCase().replace(/_/g, " ").replace(/'s\b/g, "")
    .replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2")
    .split(/[^a-z0-9]+/).filter(Boolean).map(singular)
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

// A spelling slip between two translations of one name (Krierg and Krieg, Brysinggamen and Brisingamen): one
// letter in a short word, two in a long one.
function closeSpelling(a, b) {
  const shorter = Math.min(a.length, b.length)
  return editDistance(a, b) <= (shorter >= 8 ? 2 : shorter >= 5 ? 1 : 0)
}

// One word of a name read as another: equal, abbreviated ("Inc" for "Increase") or misspelt.
function sameWord(a, b) {
  if (a === b || closeSpelling(a, b)) return true
  return Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))
}

/**
 * True when two English item names can name the same item: the same letters once spacing, punctuation and
 * plurals are ignored ("Crossbow" and "Cross Bow"), one inside the other ("Arbalest" and "Arbalest Bow"), or a
 * distinctive word in common, abbreviated or misspelt ("F Inc Agi 10 Scroll" and "Level 10 Increase Agility Scroll").
 */
export function sameItemName(first, second) {
  const a = nameWords(first)
  const b = nameWords(second)
  const joinedA = a.join("")
  const joinedB = b.join("")
  if (closeSpelling(joinedA, joinedB)) return true
  if (Math.min(joinedA.length, joinedB.length) >= 5 && (joinedA.includes(joinedB) || joinedB.includes(joinedA))) return true
  const distinctive = words => words.filter(word => word.length >= 3 && !/^\d+$/.test(word) && !commonNameWords.has(word))
  const others = distinctive(b)
  return distinctive(a).some(word => others.some(other => sameWord(word, other)))
}

// What kind of equipment the game server's item is, from rAthena's Type and Locations; null for anything else.
function equipmentKind(entry) {
  const type = (entry.Type ?? "").toLowerCase()
  if (type === "weapon" || type === "card" || type === "ammo") return type
  if (type !== "armor") return null
  const where = Object.keys(entry.Locations ?? {}).filter(key => entry.Locations[key]).map(key => key.toLowerCase())
  if (where.some(key => key.includes("head"))) return "headgear"
  if (where.some(key => key.includes("garment"))) return "garment"
  if (where.some(key => key.includes("accessory"))) return "accessory"
  if (where.includes("shoes")) return "shoes"
  if (where.includes("left_hand")) return "shield"
  return where.includes("armor") ? "armor" : null
}

// The kind a description's "Class:" or "Type:" line names, in the words iRO and ROenglishRE use. "Costume" can be
// a headgear or a garment, so it names no kind; a Huuma Shuriken is a weapon, any other shuriken ammunition.
/** @type {[RegExp, string | null][]} */
const describedKinds = [
  [/pet|costume/, null],
  [/huuma/, "weapon"],
  [/arrow|bullet|projectile|throwing|kunai|shuriken|cannon|ammo/, "ammo"],
  [/dagger|sword|mace|bow|staff|rod|spear|axe|katar|whip|book|knuckle|instrument|pistol|revolver|rifle|shotgun|gatling|grenade|weapon/, "weapon"],
  [/headgear/, "headgear"],
  [/accessor/, "accessory"],
  [/shield/, "shield"],
  [/garment/, "garment"],
  [/shoe|footwear|footgear/, "shoes"],
  [/^armou?r/, "armor"],
  [/^card/, "card"],
]

function describedKind(lines) {
  for (const line of lines) {
    const label = /^\s*(?:item\s+)?(?:class|type)\s*:\s*([a-z][a-z' /-]*)/i.exec(line)?.[1].toLowerCase()
    if (label) return describedKinds.find(([pattern]) => pattern.test(label))?.[1] ?? null
  }
  return null
}

/**
 * True when the English client table describes another item than the one the game server has at this id.
 * Official clients reuse kRO's item ids for their own items: at 673 rAthena has kRO's Bronze Coin and iRO a
 * "UGC Token", at 12294-12297 rAthena has PC-Room Coin Boxes and iRO costume and buff boxes. Bifrost's own
 * costumes sit on ids that newer clients give to weapons and accessories.
 *
 * A name that differs is weak evidence on its own: translators name one kRO item differently (ROenglishRE's
 * "Pointed Shoes" are rAthena's "High Heels"). Equipment is therefore judged by its kind (a description of a
 * musical instrument on a server headgear), and any other item only when the client's own item name table
 * disagrees too, which iRO keeps in English and a translated kRO client in Korean. iRO also renamed a few items
 * it kept (Sachet is its Incense_Bag); those get the generated description, which is plainer but true.
 * @param {any} entry rAthena item entry
 * @param {{name: string|null, description: string[]}} client the English client table's entry
 * @param {string|undefined} internalName the client's own name for the id (readItemNames), when it is English
 */
export function describesOtherItem(entry, client, internalName) {
  const names = [client.name, internalName].filter(Boolean)
  if (!names.length) return false
  const ours = [plainText(String(entry.Name ?? "")), String(entry.AegisName ?? "")].filter(Boolean)
  if (ours.some(name => names.some(other => sameItemName(name, other)))) return false
  const kind = equipmentKind(entry)
  if (kind) {
    const described = describedKind(client.description)
    return described !== null && described !== kind
  }
  return Boolean(internalName)
}

function healText(script) {
  if (!script) return null
  const amount = text => {
    const rand = /^rand\((\d+),(\d+)\)$/.exec(text)
    if (rand) return rand[1] === rand[2] ? rand[1] : `${rand[1]}-${rand[2]}`
    return /^\d+$/.test(text) ? text : null
  }
  const heal = /itemheal\s+(rand\(\s*\d+\s*,\s*\d+\s*\)|\d+)\s*,\s*(rand\(\s*\d+\s*,\s*\d+\s*\)|\d+)/.exec(script)
  if (!heal) return null
  const hp = amount(heal[1].replace(/\s+/g, ""))
  const sp = amount(heal[2].replace(/\s+/g, ""))
  const parts = []
  if (hp && hp !== "0") parts.push(`${hp} HP`)
  if (sp && sp !== "0") parts.push(`${sp} SP`)
  return parts.length ? `Restores ${parts.join(" and ")}.` : null
}

function generatedDescription(entry, info) {
  const lines = []
  const type = (entry.Type ?? "Etc").toLowerCase()
  if (type === "weapon") lines.push(`Type: ${weaponTypes[(entry.SubType ?? "").toLowerCase()] ?? "Weapon"}`)
  else if (type === "armor" || type === "shadowgear") lines.push(`Type: ${typeNames[type]}`)
  else if (type === "ammo") lines.push(`Type: ${ammoTypes[(entry.SubType ?? "").toLowerCase()] ?? "Ammunition"}`)
  else lines.push(`Type: ${typeNames[type] ?? titleCase(type)}`)
  const heal = healText(entry.Script)
  if (heal) lines.push(heal)
  if (entry.Attack) lines.push(`Attack: ${entry.Attack}`)
  if (entry.MagicAttack) lines.push(`Magic Attack: ${entry.MagicAttack}`)
  if (entry.Defense) lines.push(`Defense: ${entry.Defense}`)
  if (entry.Range) lines.push(`Range: ${entry.Range}`)
  if (info.locations.length) lines.push(`Equips on: ${listOf(info.locations)}`)
  lines.push(`Weight: ${info.weight}`)
  if (info.slots) lines.push(`Slots: ${info.slots}`)
  if (info.weaponLevel) lines.push(`Weapon Level: ${info.weaponLevel}`)
  if (info.armorLevel > 1) lines.push(`Armor Level: ${info.armorLevel}`)
  if (info.requiredLevel) lines.push(`Required Level: ${info.requiredLevel}`)
  if (entry.Gender && entry.Gender !== "Both") lines.push(`Gender: ${entry.Gender}`)
  if (entry.Jobs) {
    const jobs = Object.keys(entry.Jobs).filter(key => entry.Jobs[key] && key !== "All").map(jobLabel)
    if (entry.Jobs.All && jobs.length === 0) lines.push("Jobs: All")
    else if (jobs.length) lines.push(`Jobs: ${listOf(jobs)}`)
  }
  if (entry.Refineable) lines.push("Can be refined.")
  return lines
}

/**
 * Builds item records.
 * @param {object} input
 * @param {any[]} input.entries rAthena item entries
 * @param {Map<number, {name: string|null, description: string[], resource: string|null}>} input.itemInfo English client table
 * @param {Map<number, string>} [input.names] the client's own English item names (readItemNames)
 * @param {Map<number, string>} input.resources idnum2itemresnametable
 * @param {Map<number, string[]>} input.cardArt num2cardillustnametable, each name in the spellings an archive may use
 * @param {(message: string) => void} [input.log]
 * @param {{hasAsset: (path: string) => boolean}} input.catalog
 */
export function buildItems({ entries, itemInfo, names = new Map(), resources, cardArt, catalog, log }) {
  const items = new Map()
  const stats = { described: 0, generated: 0, replaced: 0, icons: 0, collections: 0, noResource: 0 }
  // Ids whose English client description belongs to another item than the server's (describesOtherItem).
  const replaced = new Set()
  for (const entry of entries) {
    const type = (entry.Type ?? "Etc").toLowerCase()
    const sell = entry.Sell ?? (entry.Buy !== undefined ? Math.floor(entry.Buy / 2) : 0)
    const buy = entry.Buy ?? (entry.Sell !== undefined ? entry.Sell * 2 : 0)
    const locations = Object.keys(entry.Locations ?? {})
      .filter(key => entry.Locations[key])
      .map(key => locationNames[key.toLowerCase()] ?? titleCase(key))
    // A shield is the left hand slot of an armor entry; weapons keep their hand names.
    const normalized = type === "armor" ? locations.map(name => (name === "Left Hand" ? "Shield" : name)) : locations
    const info = {
      locations: normalized,
      weight: Number(((entry.Weight ?? 0) / 10).toFixed(1)),
      slots: entry.Slots ?? 0,
      weaponLevel: type === "weapon" ? entry.WeaponLevel ?? 1 : 0,
      armorLevel: type === "armor" ? entry.ArmorLevel ?? 1 : 0,
      requiredLevel: entry.EquipLevelMin ?? 0,
    }
    const custom = customItems.get(entry.Id)
    const client = itemInfo.get(entry.Id)
    let description
    if (custom?.description?.length) {
      description = custom.description
      stats.described++
    } else if (client?.description.some(Boolean) && !describesOtherItem(entry, client, names.get(entry.Id))) {
      description = client.description
      stats.described++
    } else {
      if (client?.description.some(Boolean)) replaced.add(entry.Id)
      description = generatedDescription(entry, info)
      stats.generated++
    }

    // The resource name decides the icon; the client's id table beats the English table because it is
    // what the Korean client itself uses. Custom Bifrost items explicitly pick their own icon source so
    // an unrelated Renewal/private-server entry at the same id never overrides it.
    const variants = (custom?.iconFromId ? (resources.get(custom.iconFromId) ?? itemInfo.get(custom.iconFromId)?.resource) : null)
      ?? resources.get(entry.Id) ?? client?.resource ?? null
    let resource = variants?.[0] ?? null
    let icon = null
    let collection = null
    let sprite = null
    if (variants) {
      for (const variant of variants) {
        const lower = variant.toLowerCase()
        const iconPath = `유저인터페이스/item/${lower}.bmp`
        const collectionPath = `유저인터페이스/collection/${lower}.bmp`
        const spritePath = `아이템/${lower}`
        const found = [catalog.hasAsset(`data/texture/${iconPath}`), catalog.hasAsset(`data/texture/${collectionPath}`), catalog.hasAsset(`data/sprite/${spritePath}.spr`)]
        if (!found.some(Boolean)) continue
        resource = variant
        if (found[0]) icon = iconPath
        if (found[1]) collection = collectionPath
        if (found[2]) sprite = spritePath
        break
      }
      if (icon) stats.icons++
      if (collection) stats.collections++
    } else {
      stats.noResource++
    }

    const record = {
      id: entry.Id,
      aegis: entry.AegisName,
      name: titleCaseName(plainText(String(entry.Name)).trim()),
      category: type,
      type: typeNames[type] ?? titleCase(type),
      subType: subTypeName(entry, type),
      locations: normalized,
      weight: info.weight,
      atk: entry.Attack ?? 0,
      matk: entry.MagicAttack ?? 0,
      def: entry.Defense ?? 0,
      range: entry.Range ?? 0,
      slots: info.slots,
      weaponLevel: info.weaponLevel,
      requiredLevel: info.requiredLevel,
      price: buy,
      sell,
      description: tidyLines(description.map(line => plainText(line))),
      icon,
      collection,
      sprite,
      resource,
    }
    if (type === "armor") record.armorLevel = info.armorLevel
    // The sprite a worn weapon or shield is drawn with. The map server names them by item id; a weapon
    // without its own View is drawn as the plain weapon of its kind.
    const view = entry.View ?? (type === "weapon" ? weaponViews[(entry.SubType ?? "").toLowerCase()] : undefined)
    if (view && (type === "weapon" || type === "armor")) record.view = view
    if (type === "card") {
      const art = (cardArt.get(entry.Id) ?? []).find(variant => catalog.hasAsset(`data/texture/유저인터페이스/cardbmp/${variant.toLowerCase()}.bmp`))
      if (art) record.illustration = `유저인터페이스/cardbmp/${art.toLowerCase()}.bmp`
    }
    items.set(entry.Id, record)
  }
  stats.replaced = replaced.size
  log?.(`Items: ${items.size} (${stats.described} English client descriptions, ${stats.generated} generated, ${stats.icons} icons, ${stats.collections} collection images, ${stats.noResource} without a resource name)`)
  if (replaced.size) {
    log?.(`Items: ${replaced.size} English client descriptions describe another item than the game server has at that id and were generated instead: ${[...replaced].join(", ")}`)
  }
  return { items, stats, replaced }
}

function subTypeName(entry, type) {
  const sub = (entry.SubType ?? "").toLowerCase()
  if (!sub || sub === "0") return null
  if (type === "weapon") return weaponTypes[sub] ?? titleCase(entry.SubType)
  if (type === "ammo") return ammoTypes[sub] ?? titleCase(entry.SubType)
  if (type === "card") return cardSubTypes[sub] ?? titleCase(entry.SubType)
  return titleCase(entry.SubType)
}
