// Status effects (the icons in the status bar). Ids come from the client's EFST table; names prefer the
// skill that causes the status, then the English name the client prints in parentheses, then the
// identifier. Descriptions are generated from rAthena's status.yml because the client text is Korean.
import { LuaTable, SymbolTable, decoders, loadLua, toJS } from "../lua/index.mjs"
import { listOf, plainText, titleCase } from "./util.mjs"

const statNames = {
  All: "all stats", MaxHp: "Max HP", MaxSp: "Max SP", Regen: "Natural recovery", Res: "Physical resistance", Mres: "Magic resistance",
  MDef2: "Soft MDEF", Dspd: "Damage delay", Atk_Ele: "Attack element", Mode: "Behavior", Dye: "Color", Crate: "Critical damage",
  Str: "STR", Agi: "AGI", Vit: "VIT", Int: "INT", Dex: "DEX", Luk: "LUK", Hit: "HIT", Flee: "FLEE", Flee2: "Perfect Dodge",
  Critical: "Critical rate", Atk: "ATK", Atk2: "ATK", Watk: "Weapon ATK", Matk: "MATK", Smatk: "Spell MATK", Patk: "P. ATK",
  Def: "DEF", Def2: "Soft DEF", Mdef: "MDEF", Mdef2: "Soft MDEF", Speed: "Movement speed", Aspd: "Attack speed",
  Maxhp: "Max HP", Maxsp: "Max SP", Cri: "Critical rate",
  Hplus: "Healing", Def_Ele: "Defensive element", Mdef2_: "MDEF", Batk: "Base ATK", Hp: "HP", Sp: "SP", Cast: "Cast time",
  Matk2: "MATK", Maxap: "Max AP", Ap: "AP", Pow: "POW", Sta: "STA", Wis: "WIS", Spl: "SPL", Con: "CON", Crt: "CRT",
}

const stateNames = {
  NoConsumeItem: "Cannot use items", NoPickItem: "Cannot pick up items", NoInteract: "Cannot interact", NoMoveCond: "Movement is restricted",
  NoUnEquipItem: "Cannot remove equipment", NoEquipItem: "Cannot change equipment", NoCastCond: "Casting is restricted",
  NoDropItem: "Cannot drop items", NoDeathPenalty: "No experience loss on death", NoPickItemCond: "Picking up items is restricted",
  NoDropItemCond: "Dropping items is restricted", NoChatCond: "Chatting is restricted", NoConsumeItemCond: "Using items is restricted",
  Nomove: "Cannot move",
  NoMove: "Cannot move", NoCast: "Cannot cast skills", NoAttack: "Cannot attack", NoSkill: "Cannot use skills",
  NoItem: "Cannot use items", NoEquip: "Cannot change equipment", NoDrop: "Cannot drop items", NoPickup: "Cannot pick up items",
  NoChat: "Cannot chat", NoWarp: "Cannot warp", NoTalk: "Cannot talk", NoConsume: "Cannot use consumables",
  NoSit: "Cannot sit", NoSitdown: "Cannot sit",
  Cloak: "Hidden", Hide: "Hidden", Prevent: "Protected", Mount: "Mounted",
}

const clientPrefix = /^EFST_/

// Custom Bifrost status overrides for otherwise unused client EFST icons.
const customStatuses = new Map([
  ["EFST_2011RWC_SCROLL", {
    name: "Uninterruptible Cast",
    description: [
      "Spell casting cannot be interrupted by attacks.",
      "Effect disappears upon death.",
    ],
  }],
])

/** Reads the EFST id table and the client's state icon text. */
/** @param {{ efstBytes: Uint8Array, iconBytes?: Uint8Array }} tables */
export function readStatusIds({ efstBytes, iconBytes }) {
  const globals = new LuaTable()
  loadLua(efstBytes, { globals, decode: decoders.cp949 })
  const ids = toJS(globals.get("EFST_IDs")) ?? {}
  const english = new Map()
  if (iconBytes) {
    loadLua(iconBytes, { globals, decode: decoders.cp949 })
    const list = globals.get("StateIconList")
    if (list) {
      for (const [id, entry] of list.entries()) {
        const first = toJS(entry?.get?.("descript"))?.[0]?.[0]
        if (typeof first !== "string") continue
        const match = /\(([A-Za-z][A-Za-z0-9 '.:,&!+/-]*)\)\s*$/.exec(first)
        if (match) english.set(id, plainText(match[1]).trim())
      }
    }
  }
  return { ids, english }
}

function describeStatus(entry, skillName) {
  const lines = []
  if (skillName) lines.push(`Effect of the skill ${skillName}.`)
  const stats = Object.keys(entry?.CalcFlags ?? {}).filter(key => entry.CalcFlags[key]).map(key => statNames[key] ?? titleCase(key))
  if (stats.length) lines.push(`Changes ${listOf([...new Set(stats)])}.`)
  const states = Object.keys(entry?.States ?? {}).filter(key => entry.States[key]).map(key => stateNames[key] ?? titleCase(key))
  if (states.length) lines.push(`${listOf(states).replace(/^./, ch => ch.toUpperCase())}.`)
  return lines
}

/**
 * status.json: EFST id -> { id, key, name, description }.
 * @param {{ ids: Record<string, number>, english: Map<number,string>, database: any[], skillsByAegis: Map<string, any>,
 *   log?: (message: string) => void }} input
 */
export function buildStatus({ ids, english, database, skillsByAegis, log }) {
  const byIcon = new Map()
  for (const entry of database) if (entry.Icon) byIcon.set(entry.Icon, entry)
  const status = {}
  let named = 0
  let described = 0
  for (const [key, id] of Object.entries(ids)) {
    if (typeof id !== "number" || !clientPrefix.test(key)) continue
    const custom = customStatuses.get(key)
    const entry = byIcon.get(key)
    const skill = entry?.DurationLookup ? skillsByAegis.get(entry.DurationLookup) : null
    const label = custom?.name || english.get(id) || skill?.name || titleCase(key.replace(clientPrefix, ""))
    if (custom || english.get(id) || skill) named++
    const description = custom?.description ? [...custom.description] : describeStatus(entry, skill?.name)
    if (!description.length) description.push(`Status effect: ${label}.`)
    else described++
    const record = { id, key, name: plainText(label).trim(), description: description.map(line => plainText(line)) }
    if (skill) record.skill = skill.id
    status[String(id)] = record
  }
  log?.(`Status effects: ${Object.keys(status).length} (${named} with a real English name, ${described} with a described effect)`)
  return { status, named, described }
}

/**
 * Status id -> the file name of its icon, from the client's StateIconImgList. The list is grouped by how
 * prominently the client shows an icon; the groups are merged here.
 */
export function readStatusIcons({ efstBytes, imageBytes }) {
  const globals = new LuaTable()
  loadLua(efstBytes, { globals, decode: decoders.cp949 })
  loadLua(imageBytes, { globals, decode: decoders.cp949 })
  const icons = new Map()
  for (const [, group] of globals.get("StateIconImgList")?.entries?.() ?? []) {
    for (const [id, file] of group?.entries?.() ?? []) if (typeof id === "number" && typeof file === "string") icons.set(id, file)
  }
  return icons
}

/** Gives each status the path of its icon (relative to data/texture/) when the installation has the file. */
export function attachStatusIcons(status, icons, catalog) {
  let attached = 0
  for (const [id, file] of icons) {
    const path = `effect/${file.toLowerCase()}`
    if (!status[id] || !catalog.hasAsset(`data/texture/${path}`)) continue
    status[id].icon = path
    attached++
  }
  return attached
}

// ---- the classic statuses' pictures ----
//
// The icon table above only covers newer statuses. The pictures of the classic ones (Blessing, Increase
// AGI, Two-Hand Quicken ...) are named in the game program itself: each is a file in data/texture/effect/
// called after the skill behind the status, in Korean. The client's skill table has those Korean names,
// so the picture is found by name. Names are compared without spaces, with (x) and [x] alike, and one
// differing letter is forgiven, because the two spellings do not always agree.

/** Skill id -> its Korean name, from the client's skill table. */
export function readKoreanSkillNames({ skillIdBytes, skillInfoBytes }) {
  const globals = new LuaTable()
  loadLua(skillIdBytes, { globals, decode: decoders.cp949 })
  loadLua(skillInfoBytes, { globals, decode: decoders.cp949, onMissingGlobal: name => (name === "JOBID" ? new SymbolTable() : undefined) })
  const names = new Map()
  for (const [id, entry] of globals.get("SKILL_INFO_LIST")?.entries?.() ?? []) {
    const name = entry?.get?.("SkillName")
    if (typeof id === "number" && typeof name === "string" && name.trim()) names.set(id, name)
  }
  return names
}

const squash = text => text.toLowerCase().replace(/[\s_]/g, "").replaceAll("(", "[").replaceAll(")", "]")

// True when the two differ by at most one letter put in, left out or changed.
function nearly(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const restA = a.slice(i)
  const restB = b.slice(i)
  return restA === restB || restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1)
}

// Classic Pre-Renewal status icons whose .tga filenames in data/texture/effect/ are hardcoded in the original
// client rather than matching SKILL_INFO_LIST (for example Assumptio uses the older Korean filename rather than
// the katakana skill name, and non-skill statuses like Weight Over 50/90 and ASPD potions have no skill row).
// Escaped code points keep this source free of Korean text.
const classicIconByKey = new Map([
  ["EFST_ASSUMPTIO", "\uc131\uccb4\uac15\ubcf5"],
  ["EFST_ASSUMPTIO2", "\uc131\uccb4\uac15\ubcf5"],
  ["EFST_WEIGHTOVER50", "\ubb34\uac8c50\uc774\uc0c1"],
  ["EFST_WEIGHTOVER90", "\ubb34\uac8c90\uc774\uc0c1"],
  ["EFST_RIDING", "\ub77c\uc774\ub529"],
  ["EFST_FALCON", "\ud314\ucf58"],
  ["EFST_SHOUT", "\uace0\uc131\uc9c0\ub974\uae30"],
  ["EFST_BROKENARMOR", "\uac11\uc637\ud30c\uad34"],
  ["EFST_BROKENWEAPON", "\ubb34\uae30\ud30c\uad34"],
  ["EFST_ILLUSION", "\ud658\uac01"],
  ["EFST_ATTHASTE_POTION1", "\uacf5\uc18d\ubb3c\uc57d"],
  ["EFST_ATTHASTE_POTION2", "\uacf5\uc18d\ubb3c\uc57d"],
  ["EFST_ATTHASTE_POTION3", "\uacf5\uc18d\ubb3c\uc57d"],
  ["EFST_ATTHASTE_INFINITY", "\uacf5\uc18d\ubb3c\uc57d"],
  ["EFST_EDP", "i_\uce58\ub3c5"],
  ["EFST_OVERTHRUSTMAX", "i_\uc624\ubc84\ub9e5\uc2a4"],
  ["EFST_DOUBLECASTING", "i_\ub354\ube14\uce90\uc2a4\ud305"],
  ["EFST_PRESERVE", "i_\ud504\ub9ac\uc800\ube0c"],
  ["EFST_CHASEWALK2", "i_\uccb4\uc774\uc2a4\ud798"],
  ["EFST_TAROTCARD", "i_\ud0c0\ub85c\uce74\ub4dc"],
  ["EFST_GROUNDMAGIC", "i_\uc7a5\ud310"],
  ["EFST_BLOODING", "\ucd9c\ud608\uc0c1\ud0dc"],
  ["EFST_JOINTBEAT", "\uad00\uc808\uacf5\uaca9"],
  ["EFST_SPIDERWEB", "spiderweb"],
  ["EFST_RUN", "i_run"],
  ["EFST_STORMKICK_ON", "i_stormkick"],
  ["EFST_STORMKICK_READY", "i_stormkick"],
  ["EFST_DOWNKICK_ON", "i_downkick"],
  ["EFST_DOWNKICK_READY", "i_downkick"],
  ["EFST_TURNKICK_ON", "i_turnkick"],
  ["EFST_TURNKICK_READY", "i_turnkick"],
  ["EFST_COUNTER_ON", "i_counter"],
  ["EFST_COUNTER_READY", "i_counter"],
  ["EFST_DODGE_ON", "i_dodge"],
  ["EFST_DODGE_READY", "i_dodge"],
  ["EFST_PROPERTYDARK", "i_p_dark"],
  ["EFST_PROPERTYTELEKINESIS", "i_p_tele"],
  ["EFST_PLUSATTACKPOWER", "plusattackpower"],
  ["EFST_PLUSMAGICPOWER", "plusmagicpower"],
  ["EFST_KAIZEL", "i_kaizel"],
  ["EFST_KAAHI", "i_kaahi"],
  ["EFST_KAUPE", "i_kaupe"],
  ["EFST_SUN_COMFORT", "i_suncomfort"],
  ["EFST_MOON_COMFORT", "i_mooncomfort"],
  ["EFST_STAR_COMFORT", "i_starcomfort"],
  ["EFST_NOT_EXTREMITYFIST", "extremityfist"],
  ["EFST_CR_SHRINK", "i_shrink"],
  ["EFST_WZ_SIGHTBLASTER", "i_sightblaster"],
  ["EFST_RG_CCONFINE_M", "i_closeconfine"],
  ["EFST_RG_CCONFINE_S", "i_closeconfine"],
  ["EFST_GS_MADNESSCANCEL", "i_madness"],
  ["EFST_GS_GATLINGFEVER", "i_fever"],
  ["EFST_NJ_UTSUSEMI", "i_maemi"],
  ["EFST_NJ_BUNSINJYUTSU", "i_bunsin"],
  ["EFST_NJ_NEN", "i_nen"],
  ["EFST_GS_ADJUSTMENT", "i_adjustment"],
  ["EFST_GS_ACCURACY", "i_accuracy"],
  ["EFST_FOOD_STR", "str_gogi"],
  ["EFST_FOOD_STR_CASH", "str_gogi"],
  ["EFST_FOOD_AGI", "agi_gogi"],
  ["EFST_FOOD_AGI_CASH", "agi_gogi"],
  ["EFST_FOOD_VIT", "vit_gogi"],
  ["EFST_FOOD_VIT_CASH", "vit_gogi"],
  ["EFST_FOOD_DEX", "dex_gogi"],
  ["EFST_FOOD_DEX_CASH", "dex_gogi"],
  ["EFST_FOOD_INT", "int_gogi"],
  ["EFST_FOOD_INT_CASH", "int_gogi"],
  ["EFST_FOOD_LUK", "luk_gogi"],
  ["EFST_FOOD_LUK_CASH", "luk_gogi"],
  ["EFST_CASH_PLUSEXP", "exp"],
  ["EFST_CASH_RECEIVEITEM", "item"],
  ["EFST_CASH_PLUSONLYJOBEXP", "job"],
  ["EFST_CRITICALWOUND", "criticalwound"],
  ["EFST_SLOWCAST", "slowcast"],
  ["EFST_HELLPOWER", "npc_hellpower"],
  ["EFST_S_LIFEPOTION", "\uc18c\ud615\uc0dd\uba85\uc218"],
  ["EFST_L_LIFEPOTION", "\uc911\ud615\uc0dd\uba85\uc218"],
  ["EFST_PROTECT_DEF", "\ubb3c\ub9ac\ubc29\uc5b4\ud3ec\uc158"],
  ["EFST_PROTECT_MDEF", "\ub9c8\ubc95\ubc29\uc5b4\ud3ec\uc158"],
  ["EFST_HEALPLUS", "\ud68c\ubcf5\ub825\ud5a5\uc0c1\ud3ec\uc158"],
  ["EFST_ONEHANDQUICKEN", "i_onehand"],
  ["EFST_STEELBODY", "\uae08\uac15\ubd88\uad34"],
  ["EFST_EXPLOSIONSPIRITS", "\ud3ed\uae30"],
  ["EFST_DEVOTION", "\ud5cc\uc2e0"],
])

/**
 * Gives statuses that still have no picture the one named after their skill (or their classic client filename).
 * @param {object} input
 * @param {any} input.status  status.json as built so far (changed in place)
 * @param {any[]} input.statusDb  rAthena's status.yml (Status, Icon, DurationLookup)
 * @param {any[]} input.skillDb  rAthena's skill_db.yml (Id, Name, Status)
 * @param {Map<number,string>} input.koreanNames  skill id -> Korean name
 * @param {string[]} input.files  names of the .tga files in data/texture/effect/, lower case, without extension
 * @returns {number} how many statuses got a picture
 */
export function attachClassicIcons({ status, statusDb, skillDb, koreanNames, files }) {
  const idByAegis = new Map(skillDb.map(skill => [skill.Name, skill.Id]))
  const skillsOf = new Map()
  const add = (name, id) => {
    if (name === undefined || id === undefined) return
    if (!skillsOf.has(name)) skillsOf.set(name, new Set())
    skillsOf.get(name).add(id)
  }
  for (const skill of skillDb) add(skill.Status, skill.Id)
  const bySquash = new Map(files.map(file => [squash(file), file]))
  const squashed = [...bySquash.keys()]
  let attached = 0
  for (const record of Object.values(status)) {
    if (record.icon) continue
    const wanted = classicIconByKey.get(record.key)
    if (!wanted) continue
    const file = bySquash.get(squash(wanted))
    if (!file) continue
    record.icon = `effect/${file}.tga`
    attached++
  }
  for (const entry of statusDb) {
    const record = Object.values(status).find(candidate => candidate.key === entry.Icon)
    if (!record || record.icon) continue
    // The skill that first had the status comes first: later skills that reuse it are named differently.
    const skills = [...new Set([...(skillsOf.get(entry.Status) ?? []), idByAegis.get(entry.DurationLookup)])]
      .filter(id => id !== undefined).sort((a, b) => a - b)
    for (const id of skills) {
      const name = koreanNames.get(id)
      if (!name) continue
      const wanted = squash(name)
      // Chinese characters in brackets after some names are not part of the file name.
      const plain = wanted.replace(/\[[^\]]*\]$/, "")
      let file = bySquash.get(wanted) ?? bySquash.get(plain)
      if (!file && wanted.length >= 4) {
        const close = squashed.filter(other => nearly(other, wanted))
        if (close.length === 1) file = bySquash.get(close[0])
      }
      if (!file) continue
      record.icon = `effect/${file}.tga`
      attached++
      break
    }
  }
  return attached
}
