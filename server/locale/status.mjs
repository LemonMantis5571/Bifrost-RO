// Status effects (the icons in the status bar). Ids come from the client's EFST table; names prefer the
// skill that causes the status, then the English name the client prints in parentheses, then the
// identifier. Descriptions are generated from rAthena's status.yml because the client text is Korean.
import { LuaTable, decoders, loadLua, toJS } from "../lua/index.mjs"
import { listOf, plainText, titleCase } from "./util.mjs"

const statNames = {
  All: "all stats", MaxHp: "Max HP", MaxSp: "Max SP", Regen: "HP and SP recovery", Res: "Physical resistance", Mres: "Magic resistance",
  MDef2: "Soft MDEF", Dspd: "Damage delay", Atk_Ele: "Attack element", Mode: "Behavior", Dye: "Color", Crate: "Critical damage",
  Smatk: "Spell MATK",
  Str: "STR", Agi: "AGI", Vit: "VIT", Int: "INT", Dex: "DEX", Luk: "LUK", Hit: "HIT", Flee: "FLEE", Flee2: "Perfect Dodge",
  Critical: "Critical rate", Atk: "ATK", Atk2: "ATK", Watk: "Weapon ATK", Matk: "MATK", Smatk: "Spell MATK", Patk: "P. ATK",
  Def: "DEF", Def2: "Soft DEF", Mdef: "MDEF", Mdef2: "Soft MDEF", Speed: "Movement speed", Aspd: "Attack speed",
  Maxhp: "Max HP", Maxsp: "Max SP", Regen: "Natural recovery", Cri: "Critical rate", Crate: "Critical attack",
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
  NoSit: "Cannot sit", NoPickItem: "Cannot pick up items", NoDropItem: "Cannot drop items", NoSitdown: "Cannot sit",
  Cloak: "Hidden", Hide: "Hidden", Prevent: "Protected", Mount: "Mounted",
}

const clientPrefix = /^EFST_/

/** Reads the EFST id table and the client's state icon text. */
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
 * @param {{ ids: Record<string, number>, english: Map<number,string>, database: object[], skillsByAegis: Map<string, object> }} input
 */
export function buildStatus({ ids, english, database, skillsByAegis, log }) {
  const byIcon = new Map()
  for (const entry of database) if (entry.Icon) byIcon.set(entry.Icon, entry)
  const status = {}
  let named = 0
  let described = 0
  for (const [key, id] of Object.entries(ids)) {
    if (typeof id !== "number" || !clientPrefix.test(key)) continue
    const entry = byIcon.get(key)
    const skill = entry?.DurationLookup ? skillsByAegis.get(entry.DurationLookup) : null
    const label = english.get(id) || skill?.name || titleCase(key.replace(clientPrefix, ""))
    if (english.get(id) || skill) named++
    const description = describeStatus(entry, skill?.name)
    if (!description.length) description.push(`Status effect: ${label}.`)
    else described++
    const record = { id, key, name: plainText(label).trim(), description: description.map(line => plainText(line)) }
    if (skill) record.skill = skill.id
    status[String(id)] = record
  }
  log?.(`Status effects: ${Object.keys(status).length} (${named} with a real English name, ${described} with a described effect)`)
  return { status, named, described }
}
