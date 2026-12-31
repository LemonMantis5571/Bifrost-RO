// Admin-only local HTTP server and API for managing Bifrost's Pre-Renewal rAthena server:
// server rates, gameplay rules, MOTD, registration lock, custom battle_conf, accounts, storages,
// characters, inventory, item grants with cards/refine, guilds, parties, live logs, and SQL backups.
//
// Security model:
// - Binds strictly to 127.0.0.1 on its own dedicated port (never exposed to --share / cloudflared).
// - Rejects any request carrying reverse-proxy headers (CF-Connecting-IP, X-Forwarded-For, Forwarded).
// - Every /api/* endpoint requires `Authorization: Bearer <adminToken>` checked in constant time.
import { spawn } from "node:child_process"
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { mkdir, open, readFile, readdir, rm, stat } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"
import { createLlmResponder, defaultLlmConfig } from "./bots/llm.mjs"
import { costumeGuide } from "./world/costume-guide.mjs"
import { drawBrandMark } from "./brand-mark.mjs"
import { runDocker, runSql } from "./docker.mjs"
import { readSettings, writeSettings } from "./files.mjs"
import { qrSvg } from "./qr.mjs"
import { readVersion, updateStatus } from "./releases.mjs"

const uiDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "admin-ui")
let adminIcon
const ratesFile = root => path.join(root, ".bifrost", "admin-rates.json")

export const npcCatalog = Object.freeze([
  // Progression systems
  { key: "huntingBoard", group: "progression", name: "Bounty Board & Leveling Guide", detail: "Bracketed Lv 1-99 Pre-RE hunting quests awarding EXP, Zeny & Kafra Points (prontera 151,185)" },
  { key: "milestones", group: "progression", name: "Milestone Rewards Manager", detail: "One-time Lv 10/30/50/70/90/99 & Rebirth packs (prontera 148,185)" },
  { key: "mvpBounty", group: "progression", name: "MVP & Mini-Boss KP Bounties", detail: "Awards Kafra Points on every Pre-RE MVP (40 KP + 20 KP party) & Mini-Boss (10 KP) kill" },
  { key: "cashBoutique", group: "progression", name: "Kafra Reward Boutique", detail: "Earnable Cash Shop replacement using #KAFRAPOINTS (Manuals, Bubble Gum, Gym Pass, Enriched Ores, Headgears; prontera 158,185)" },
  { key: "restedExp", group: "progression", name: "Rested EXP", detail: "Bifrost's own: time logged out builds a bonus (faster in a town, up to 1.5 levels); monsters give double EXP until it is used up" },
  { key: "levelingGuide", group: "progression", name: "Where to Level guide", detail: "Bifrost's own: an in-game guide (Alt+L) to the fields and dungeons that suit a character's level, with the monsters, their weaknesses and the way there" },
  { key: "jobMaster", group: "progression", name: "Progressive Job Master", detail: "Changes job at authentic Job 10 / 40-50 / Lv 99 Rebirth milestones without free levels (prontera 153,193)" },
  // Quality of Life
  { key: "warper", group: "qol", name: "Warper NPC", detail: "Town (or Town + Field + Dungeon) warper in Prontera & towns" },
  { key: "healer", group: "qol", name: "Healer & Buffer", detail: "Full HP/SP restore plus Blessing & Increase AGI (prontera 146,193)" },
  { key: "stylist", group: "qol", name: "Stylist", detail: "Hair style, hair dye, and clothes palette changer (prontera 167,193)" },
  { key: "cardRemover", group: "qol", name: "Card Remover", detail: "Safely unslots compounded cards from gear (prontera 164,193)" },
  { key: "platinumSkills", group: "qol", name: "Platinum Skills NPC", detail: "Instant quest/platinum skills without doing the fetch quests (prontera 152,193)" },
  { key: "classSupplies", group: "qol", name: "Class Supply Sellers", detail: "Arrows, traps, gemstones, bullets, kunai, bottles, and standard potions (prontera 143-170,180)" },
  { key: "consumablesShop", group: "qol", name: "Consumables & MVP Shop", detail: "Yggdrasil Berries/Seeds, Convex Mirrors, Token of Siegfried, +10 Foods, Scrolls (prontera 155,180)" },
  // Sandbox / Build Testing
  { key: "trainer", group: "sandbox", name: "Sandbox Trainer", detail: "Instant max levels, any job with full skill points, max stats, free Zeny (prontera 149,193)" },
  { key: "refineMaster", group: "sandbox", name: "100% Safe Refine Master", detail: "Guaranteed +1 to +10 weapon/armor refining with zero break chance (prontera 161,193)" },
  { key: "itemSearch", group: "sandbox", name: "Global Item Search", detail: "Search and buy any Pre-RE item by ID or partial name across all categories (prontera 155,193)" },
  { key: "gearShops", group: "sandbox", name: "Weapons / Armor / Headgear Shops", detail: "Direct Zeny shops for all Pre-RE equipment (prontera 159-165,188)" },
  { key: "cardShops", group: "sandbox", name: "Normal Cards A-Z Shops", detail: "Alphabetical shops selling regular monster cards (prontera 140-149,188)" },
  { key: "mvpCardShop", group: "sandbox", name: "MVP Cards Shop", detail: "Direct shop selling Pre-RE MVP boss cards (prontera 152,188)" },
  // Battlegrounds
  { key: "bgRecruiter", group: "battleground", name: "Battleground Recruiter", detail: "Beside the Kafra of 14 towns without Maroll's own recruiter: sends players to the battleground lobby and explains the Battlegrounds window (Alt+B)" },
])

// Battleground bots (Bifrost's own): how their gear is chosen (server/bots/builds.mjs, gearForTier).
export const battlegroundTiers = Object.freeze(["budget", "standard", "bis"])

// Bifrost's own NPCs are off until the host turns them on, so a new server plays like the original game.
// The admin page and `npm start -- --helpers on` turn them on.
export const defaultNpcs = Object.freeze(Object.fromEntries(npcCatalog.map(item => [item.key, false])))
export const allNpcs = Object.freeze(Object.fromEntries(npcCatalog.map(item => [item.key, true])))

const npcsWith = enabledKeys => {
  const on = new Set(enabledKeys)
  return Object.freeze(Object.fromEntries(npcCatalog.map(item => [item.key, on.has(item.key)])))
}

export const defaultRates = Object.freeze({
  baseExp: 1,
  jobExp: 1,
  questExp: 1,
  mvpExp: 1,
  dropCommon: 1,
  dropEquip: 1,
  dropCard: 1,
  dropMvp: 1,
  dropHeal: 1,
  dropUse: 1,
  mvpHpRate: 100,
  maxAspd: 190,
  maxStat: 99,
  instantCastDex: 150,
  deathPenaltyBase: 1,
  deathPenaltyJob: 1,
  partyShareGap: 15,
  partyEvenBonus: 0,
  multiLevelUp: true,
  unlimitedArrows: false,
  noSkillItems: false,
  pkMode: false,
  playerCommands: false,
  allowRegister: true,
  helpers: false,
  startPoint: "prontera",
  warperMode: "all",
  npcs: defaultNpcs,
  // Bot players who wait in the KVM (Level 80 and up), Tierra Gorge and Flavius queues, so one player joining starts a match.
  battlegroundBots: false,
  battlegroundTier: "standard",
  // Broadcast server-wide announcements when a battleground queue is filling up or starting.
  battlegroundAnnounce: true,
  // Bifrost's own: strong bot players now and then form a squad and hunt an MVP on their own. Applies live.
  botMvpHunts: true,
  // Bifrost's own: each start of the bots gives a signed-out bot below its starting 5,000,000 zeny that back.
  // Applies at the bots' next start.
  botZenyRefill: false,
  // Optional LLM conversational chat for bot players (Ollama or OpenAI-compatible API). Applies live.
  llmEnabled: defaultLlmConfig.enabled,
  llmEndpoint: defaultLlmConfig.endpoint,
  llmModel: defaultLlmConfig.model,
  llmApiKey: defaultLlmConfig.apiKey,
  motd: "",
  customBattleConf: "",
})

export const ratePresets = Object.freeze([
  { id: "classic", name: "1x", rates: { baseExp: 1, jobExp: 1, questExp: 1, mvpExp: 1, dropCommon: 1, dropEquip: 1, dropCard: 1, dropMvp: 1, dropHeal: 1, dropUse: 1 } },
  { id: "low", name: "5x", rates: { baseExp: 5, jobExp: 5, questExp: 5, mvpExp: 5, dropCommon: 5, dropEquip: 5, dropCard: 3, dropMvp: 3, dropHeal: 5, dropUse: 5 } },
  { id: "mid", name: "10x", rates: { baseExp: 10, jobExp: 10, questExp: 10, mvpExp: 10, dropCommon: 10, dropEquip: 10, dropCard: 5, dropMvp: 5, dropHeal: 10, dropUse: 10 } },
  { id: "high", name: "50x", rates: { baseExp: 50, jobExp: 50, questExp: 50, mvpExp: 50, dropCommon: 25, dropEquip: 25, dropCard: 15, dropMvp: 10, dropHeal: 25, dropUse: 25 } },
  { id: "fun", name: "100x", rates: { baseExp: 100, jobExp: 100, questExp: 100, mvpExp: 100, dropCommon: 50, dropEquip: 50, dropCard: 25, dropMvp: 20, dropHeal: 50, dropUse: 50 } },
])

export const serverPresets = Object.freeze([
  {
    id: "kro",
    name: "Official 1x",
    summary: "1x rates, new characters start on the Novice training grounds, no helper NPCs.",
    patch: {
      baseExp: 1, jobExp: 1, questExp: 1, mvpExp: 1,
      dropCommon: 1, dropEquip: 1, dropCard: 1, dropMvp: 1, dropHeal: 1, dropUse: 1,
      mvpHpRate: 100, deathPenaltyBase: 1, deathPenaltyJob: 1, partyShareGap: 15, partyEvenBonus: 0,
      startPoint: "novice_grounds", warperMode: "towns_only", helpers: false, playerCommands: false,
      npcs: npcsWith([]),
    },
  },
  {
    id: "smooth",
    name: "5x with friends",
    summary: "5x EXP and drops, 3x cards and MVP drops, 20% more EXP for even-share parties. Bounty Board, Rested EXP and the Where to Level guide, milestones, Kafra Boutique and helper NPCs; no gear or card shops.",
    patch: {
      baseExp: 5, jobExp: 5, questExp: 5, mvpExp: 5,
      dropCommon: 5, dropEquip: 5, dropCard: 3, dropMvp: 3, dropHeal: 5, dropUse: 5,
      mvpHpRate: 100, deathPenaltyBase: 1, deathPenaltyJob: 1, partyShareGap: 15, partyEvenBonus: 20,
      startPoint: "prontera", warperMode: "towns_only", helpers: true, playerCommands: true,
      npcs: npcsWith(["huntingBoard", "restedExp", "levelingGuide", "milestones", "mvpBounty", "cashBoutique", "jobMaster", "warper", "healer", "stylist", "cardRemover", "classSupplies"]),
    },
  },
  {
    id: "midrate",
    name: "10x",
    summary: "10x EXP and drops, 5x cards and MVP drops, a Warper to every map, all progression and helper NPCs; no gear or card shops.",
    patch: {
      baseExp: 10, jobExp: 10, questExp: 10, mvpExp: 10,
      dropCommon: 10, dropEquip: 10, dropCard: 5, dropMvp: 5, dropHeal: 10, dropUse: 10,
      mvpHpRate: 100, deathPenaltyBase: 0, deathPenaltyJob: 0, partyShareGap: 20, partyEvenBonus: 25,
      startPoint: "prontera", warperMode: "all", helpers: true, playerCommands: true,
      npcs: npcsWith(["huntingBoard", "restedExp", "levelingGuide", "milestones", "mvpBounty", "cashBoutique", "jobMaster", "warper", "healer", "stylist", "cardRemover", "platinumSkills", "classSupplies", "consumablesShop"]),
    },
  },
  {
    id: "sandbox",
    name: "Sandbox",
    summary: "50x rates and every Prontera NPC: the Trainer, safe refining, item search, gear and card shops. For trying out builds.",
    patch: {
      baseExp: 50, jobExp: 50, questExp: 50, mvpExp: 50,
      dropCommon: 25, dropEquip: 25, dropCard: 15, dropMvp: 10, dropHeal: 25, dropUse: 25,
      mvpHpRate: 100, deathPenaltyBase: 0, deathPenaltyJob: 0, partyShareGap: 99, partyEvenBonus: 20,
      startPoint: "prontera", warperMode: "all", helpers: true, playerCommands: true,
      npcs: allNpcs,
    },
  },
])

export const preRenewalJobs = Object.freeze([
  { id: 0, name: "Novice", tier: "Novice" },
  { id: 1, name: "Swordman", tier: "First" },
  { id: 2, name: "Magician", tier: "First" },
  { id: 3, name: "Archer", tier: "First" },
  { id: 4, name: "Acolyte", tier: "First" },
  { id: 5, name: "Merchant", tier: "First" },
  { id: 6, name: "Thief", tier: "First" },
  { id: 7, name: "Knight", tier: "Second" },
  { id: 8, name: "Priest", tier: "Second" },
  { id: 9, name: "Wizard", tier: "Second" },
  { id: 10, name: "Blacksmith", tier: "Second" },
  { id: 11, name: "Hunter", tier: "Second" },
  { id: 12, name: "Assassin", tier: "Second" },
  { id: 14, name: "Crusader", tier: "Second" },
  { id: 15, name: "Monk", tier: "Second" },
  { id: 16, name: "Sage", tier: "Second" },
  { id: 17, name: "Rogue", tier: "Second" },
  { id: 18, name: "Alchemist", tier: "Second" },
  { id: 19, name: "Bard", tier: "Second" },
  { id: 20, name: "Dancer", tier: "Second" },
  { id: 4001, name: "Novice High", tier: "Transcendent" },
  { id: 4002, name: "Swordman High", tier: "Transcendent" },
  { id: 4003, name: "Magician High", tier: "Transcendent" },
  { id: 4004, name: "Archer High", tier: "Transcendent" },
  { id: 4005, name: "Acolyte High", tier: "Transcendent" },
  { id: 4006, name: "Merchant High", tier: "Transcendent" },
  { id: 4007, name: "Thief High", tier: "Transcendent" },
  { id: 4008, name: "Lord Knight", tier: "Transcendent" },
  { id: 4009, name: "High Priest", tier: "Transcendent" },
  { id: 4010, name: "High Wizard", tier: "Transcendent" },
  { id: 4011, name: "Whitesmith", tier: "Transcendent" },
  { id: 4012, name: "Sniper", tier: "Transcendent" },
  { id: 4013, name: "Assassin Cross", tier: "Transcendent" },
  { id: 4015, name: "Paladin", tier: "Transcendent" },
  { id: 4016, name: "Champion", tier: "Transcendent" },
  { id: 4017, name: "Professor", tier: "Transcendent" },
  { id: 4018, name: "Stalker", tier: "Transcendent" },
  { id: 4019, name: "Creator", tier: "Transcendent" },
  { id: 4020, name: "Clown", tier: "Transcendent" },
  { id: 4021, name: "Gypsy", tier: "Transcendent" },
  { id: 23, name: "Super Novice", tier: "Extended" },
  { id: 24, name: "Gunslinger", tier: "Extended" },
  { id: 25, name: "Ninja", tier: "Extended" },
  { id: 4046, name: "Taekwon", tier: "Extended" },
  { id: 4047, name: "Star Gladiator", tier: "Extended" },
  { id: 4049, name: "Soul Linker", tier: "Extended" },
])

const validJobIds = new Set(preRenewalJobs.map(job => job.id))

export const towns = Object.freeze([
  { map: "prontera", x: 155, y: 185, name: "Prontera" },
  { map: "payon", x: 152, y: 230, name: "Payon" },
  { map: "geffen", x: 119, y: 59, name: "Geffen" },
  { map: "morocc", x: 156, y: 93, name: "Morocc" },
  { map: "alberta", x: 117, y: 56, name: "Alberta" },
  { map: "izlude", x: 128, y: 114, name: "Izlude" },
  { map: "aldebaran", x: 140, y: 131, name: "Aldebaran" },
  { map: "yuno", x: 157, y: 182, name: "Juno" },
  { map: "comodo", x: 209, y: 143, name: "Comodo" },
  { map: "lighthalzen", x: 158, y: 92, name: "Lighthalzen" },
  { map: "rachel", x: 130, y: 110, name: "Rachel" },
  { map: "einbroch", x: 64, y: 200, name: "Einbroch" },
  { map: "hugel", x: 96, y: 145, name: "Hugel" },
  { map: "veins", x: 216, y: 123, name: "Veins" },
])

const usernamePattern = /^[a-zA-Z0-9]{4,23}$/
const passwordPattern = /^[\x21-\x7e]{4,23}$/
const mapPattern = /^[a-z0-9_@-]{1,11}$/i
const battleConfLine = /^\s*(?:\/\/.*|[a-z0-9_]+\s*:\s*[\w.,/+-]+(?:\s*\/\/.*)?)?\s*$/i

class AdminError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function sqlString(value) {
  return `'${String(value).replaceAll("\\", "\\\\").replaceAll("'", "''")}'`
}

function parseIntInRange(value, min, max, label) {
  const num = Number(value)
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AdminError(400, `${label} must be a whole number between ${min} and ${max}.`)
  }
  return num
}

export function validateRates(input = {}) {
  const rate = (key, label, min = 1, max = 1000) => parseIntInRange(input[key] ?? defaultRates[key], min, max, label)
  const bool = key => (input[key] === undefined ? defaultRates[key] : Boolean(input[key]))
  const motd = String(input.motd ?? defaultRates.motd).replace(/\r\n/g, "\n").slice(0, 1000)
  const customBattleConf = String(input.customBattleConf ?? defaultRates.customBattleConf).replace(/\r\n/g, "\n").slice(0, 4000)
  for (const line of customBattleConf.split("\n")) {
    if (!battleConfLine.test(line)) {
      throw new AdminError(400, `Invalid custom battle_conf line: ${line.trim().slice(0, 60)}`)
    }
  }
  const startPoint = input.startPoint === "novice_grounds" ? "novice_grounds" : "prontera"
  const warperMode = input.warperMode === "towns_only" ? "towns_only" : "all"
  const legacyHelpers = input.helpers === undefined ? defaultRates.helpers : Boolean(input.helpers)
  const rawNpcs = input.npcs && typeof input.npcs === "object" ? input.npcs : undefined
  const npcs = Object.fromEntries(npcCatalog.map(({ key }) => [
    key,
    rawNpcs && rawNpcs[key] !== undefined ? Boolean(rawNpcs[key]) : (rawNpcs ? defaultNpcs[key] : legacyHelpers),
  ]))
  const anyNpcEnabled = Object.values(npcs).some(Boolean)
  const llmEndpoint = String(input.llmEndpoint ?? defaultRates.llmEndpoint).trim().slice(0, 300)
  if (llmEndpoint && !/^https?:\/\/\S+$/i.test(llmEndpoint)) {
    throw new AdminError(400, "LLM endpoint must be an http:// or https:// URL.")
  }
  const llmModel = String(input.llmModel ?? defaultRates.llmModel).trim().slice(0, 120)
  const llmApiKey = String(input.llmApiKey ?? defaultRates.llmApiKey).trim().slice(0, 256)
  return {
    baseExp: rate("baseExp", "Base EXP rate"),
    jobExp: rate("jobExp", "Job EXP rate"),
    questExp: rate("questExp", "Quest EXP rate"),
    mvpExp: rate("mvpExp", "MVP EXP rate"),
    dropCommon: rate("dropCommon", "Common drop rate"),
    dropEquip: rate("dropEquip", "Equip drop rate"),
    dropCard: rate("dropCard", "Card drop rate"),
    dropMvp: rate("dropMvp", "MVP drop rate"),
    dropHeal: rate("dropHeal", "Heal item drop rate"),
    dropUse: rate("dropUse", "Usable item drop rate"),
    mvpHpRate: rate("mvpHpRate", "MVP HP Rate (%)", 10, 500),
    maxAspd: rate("maxAspd", "Max ASPD", 150, 199),
    maxStat: rate("maxStat", "Max Stat", 99, 255),
    instantCastDex: rate("instantCastDex", "Instant Cast DEX", 50, 500),
    deathPenaltyBase: rate("deathPenaltyBase", "Base Death EXP Penalty (%)", 0, 100),
    deathPenaltyJob: rate("deathPenaltyJob", "Job Death EXP Penalty (%)", 0, 100),
    partyShareGap: rate("partyShareGap", "Party Share Level Gap", 0, 99),
    partyEvenBonus: rate("partyEvenBonus", "Party EXP Bonus (%)", 0, 100),
    multiLevelUp: bool("multiLevelUp"),
    unlimitedArrows: bool("unlimitedArrows"),
    noSkillItems: bool("noSkillItems"),
    pkMode: bool("pkMode"),
    playerCommands: bool("playerCommands"),
    allowRegister: bool("allowRegister"),
    helpers: anyNpcEnabled,
    battlegroundBots: bool("battlegroundBots"),
    battlegroundTier: battlegroundTiers.includes(input.battlegroundTier) ? input.battlegroundTier : defaultRates.battlegroundTier,
    battlegroundAnnounce: bool("battlegroundAnnounce"),
    botMvpHunts: bool("botMvpHunts"),
    botZenyRefill: bool("botZenyRefill"),
    llmEnabled: bool("llmEnabled"),
    llmEndpoint: llmEndpoint || defaultRates.llmEndpoint,
    llmModel: llmModel || defaultRates.llmModel,
    llmApiKey,
    startPoint,
    warperMode,
    npcs,
    motd,
    customBattleConf,
  }
}

export function formatBattleConf(rates) {
  const pct = multiplier => Math.round(multiplier * 100)
  const lines = [
    "// Managed by Bifrost Admin Dashboard",
    `base_exp_rate: ${pct(rates.baseExp)}`,
    `job_exp_rate: ${pct(rates.jobExp)}`,
    `quest_exp_rate: ${pct(rates.questExp)}`,
    `mvp_exp_rate: ${pct(rates.mvpExp)}`,
    `item_rate_common: ${pct(rates.dropCommon)}`,
    `item_rate_common_boss: ${pct(rates.dropCommon)}`,
    `item_rate_heal: ${pct(rates.dropHeal)}`,
    `item_rate_heal_boss: ${pct(rates.dropHeal)}`,
    `item_rate_use: ${pct(rates.dropUse)}`,
    `item_rate_use_boss: ${pct(rates.dropUse)}`,
    `item_rate_equip: ${pct(rates.dropEquip)}`,
    `item_rate_equip_boss: ${pct(rates.dropEquip)}`,
    `item_rate_card: ${pct(rates.dropCard)}`,
    `item_rate_card_boss: ${pct(rates.dropCard)}`,
    `item_rate_mvp: ${pct(rates.dropMvp)}`,
    `item_rate_adddrop: ${pct(rates.dropCommon)}`,
    `item_rate_treasure: ${pct(rates.dropEquip)}`,
    `mvp_hp_rate: ${rates.mvpHpRate ?? 100}`,
    `max_aspd: ${rates.maxAspd}`,
    `max_parameter: ${rates.maxStat}`,
    `castrate_dex_scale: ${rates.instantCastDex}`,
    `death_penalty_base: ${rates.deathPenaltyBase * 100}`,
    `death_penalty_job: ${rates.deathPenaltyJob * 100}`,
    `party_even_share_bonus: ${rates.partyEvenBonus}`,
    `multi_level_up: ${rates.multiLevelUp ? "yes" : "no"}`,
    `arrow_decrement: ${rates.unlimitedArrows ? 0 : 1}`,
    `item_check: ${rates.noSkillItems ? "no" : "yes"}`,
    `pk_mode: ${rates.pkMode ? 1 : 0}`,
  ]
  if (rates.customBattleConf?.trim()) {
    lines.push("// Custom admin overrides", ...rates.customBattleConf.trim().split("\n"))
  }
  lines.push("")
  return lines.join("\n")
}

export function formatLoginConf(rates) {
  return `new_account: ${rates.allowRegister ? "yes" : "no"}\n`
}

export function formatCharConf(rates) {
  if (rates.startPoint === "novice_grounds") {
    return "start_point: new_1-1,53,111\nstart_point_pre: new_1-1,53,111\n"
  }
  return "start_point: prontera,155,185\nstart_point_pre: prontera,155,185\n"
}

// How many levels apart a party may be and still share experience. rAthena keeps it with the settings its servers
// share (conf/inter_athena.conf), and the character server decides by it (src/char/int_party.cpp). Among the battle
// settings it is an unknown name and changes nothing.
export function formatInterConf(rates) {
  return `party_share_level: ${rates.partyShareGap}\n`
}

export function formatNpcsConf(rates) {
  const npcs = rates.npcs ?? defaultNpcs
  const lines = npcCatalog.map(({ key }) => `${key}=${npcs[key] ? 1 : 0}`)
  lines.push(`warperMode=${rates.warperMode === "towns_only" ? "towns_only" : "all"}`)
  lines.push(`battlegroundBots=${rates.battlegroundBots ? 1 : 0}`)
  lines.push(`battlegroundAnnounce=${rates.battlegroundAnnounce === false ? 0 : 1}`)
  return `${lines.join("\n")}\n`
}

export function formatGroupsYml(rates) {
  if (!rates.playerCommands) return ""
  return [
    "# Managed by Bifrost Admin Dashboard: safe quality-of-life @ commands for regular players (group 0).",
    "Header:",
    "  Type: PLAYER_GROUP_DB",
    "  Version: 1",
    "",
    "Body:",
    "  - Id: 0",
    "    Commands:",
    "      autoloot: true",
    "      alootid: true",
    "      autoloottype: true",
    "      showexp: true",
    "      showzeny: true",
    "      showdelay: true",
    "      commands: true",
    "      help: true",
    "      rates: true",
    "      mobinfo: true",
    "      iteminfo: true",
    "      whodrops: true",
    "      whereis: true",
    "      hominfo: true",
    "      homstats: true",
    "      servertime: true",
    "      uptime: true",
    "      noks: true",
    "      noask: true",
    "      refresh: true",
    "      duel: true",
    "      invite: true",
    "      accept: true",
    "      reject: true",
    "      leave: true",
    "",
  ].join("\n")
}

/**
 * Whether changing from `before` to `after` requires restarting rAthena.
 * NPC toggles, Warper mode, and battleground bots apply live via `bifrost_npc_state` and `onSettings`;
 * battle_conf rates/rules, the party share gap, player @ commands, registration lock, start point, and MOTD still
 * need a restart.
 */
export function settingsRequireRestart(before, after) {
  if (formatBattleConf(before) !== formatBattleConf(after)) return true
  if (formatLoginConf(before) !== formatLoginConf(after)) return true
  if (formatCharConf(before) !== formatCharConf(after)) return true
  if (formatInterConf(before) !== formatInterConf(after)) return true
  if (formatGroupsYml(before) !== formatGroupsYml(after)) return true
  if ((before.motd ?? "").trim() !== (after.motd ?? "").trim()) return true
  return false
}

/** SQL that updates `bifrost_npc_state` atomically and bumps `_version` so BifrostNpcControl applies it live. */
export function formatNpcStateSql(rates, version = String(Date.now())) {
  const npcs = rates.npcs ?? defaultNpcs
  const rows = [
    ["warperMode", rates.warperMode === "towns_only" ? "towns_only" : "all"],
    ["battlegroundBots", rates.battlegroundBots ? "1" : "0"],
    ["battlegroundAnnounce", rates.battlegroundAnnounce === false ? "0" : "1"],
    ...npcCatalog.map(({ key }) => [key, npcs[key] ? "1" : "0"]),
    ["_version", String(version)],
  ]
  const values = rows.map(([key, value]) => `(${sqlString(key)}, ${sqlString(value)})`).join(", ")
  return [
    "CREATE TABLE IF NOT EXISTS `bifrost_npc_state` (`key` VARCHAR(64) NOT NULL PRIMARY KEY, `value` VARCHAR(64) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
    `INSERT INTO \`bifrost_npc_state\` (\`key\`, \`value\`) VALUES ${values} ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`);`,
  ].join("\n")
}

export async function readSavedRates(root) {
  return await readSettings(ratesFile(root), { check: validateRates }) ?? { ...defaultRates }
}

export async function saveRates(root, rates) {
  const clean = validateRates(rates)
  await writeSettings(ratesFile(root), clean)
  return clean
}

function unescapeTsv(cell) {
  if (cell === "\\N") return null
  return cell.replace(/\\([nt\\r0])/g, (_, ch) => (ch === "n" ? "\n" : ch === "t" ? "\t" : ch === "r" ? "\r" : ch === "0" ? "\0" : "\\"))
}

export function parseTsv(stdout) {
  const lines = stdout.replace(/\r\n/g, "\n").split("\n").filter(Boolean)
  if (lines.length < 2) return []
  const headers = lines[0].split("\t")
  return lines.slice(1).map(line => {
    const cells = line.split("\t")
    const row = {}
    headers.forEach((header, index) => { row[header] = unescapeTsv(cells[index] ?? "") })
    return row
  })
}

function defaultQueryDb(projectDir) {
  return async sql => {
    try {
      return parseTsv(await runSql(sql, { cwd: projectDir }))
    } catch (error) {
      throw new AdminError(503, error.message)
    }
  }
}

function defaultWriteGameConfig(projectDir) {
  return async (ratesConf, helpersValue, loginConf = "", motd = "", npcsConf = "", charConf = "", groupsYml = "", interConf = "") => {
    const write = async (target, content) => {
      const result = await runDocker([
        "compose", "exec", "-T", "game", "sh", "-c", `mkdir -p /rathena/conf/import && cat > ${target}`,
      ], { cwd: projectDir, input: content })
      if (result.error) throw new AdminError(503, `Game container command failed: ${result.error.message}`)
      if (result.status !== 0) throw new AdminError(503, (result.stderr || "Could not write config into the game container.").trim())
    }
    const remove = target => runDocker(["compose", "exec", "-T", "game", "rm", "-f", target], { cwd: projectDir })
    await write("/rathena/conf/import/bifrost_rates.txt", ratesConf)
    await write("/rathena/conf/import/bifrost_helpers", `${helpersValue}\n`)
    await write("/rathena/conf/import/bifrost_login.txt", loginConf)
    if (npcsConf) await write("/rathena/conf/import/bifrost_npcs.conf", npcsConf)
    if (charConf) await write("/rathena/conf/import/bifrost_char.txt", charConf)
    if (interConf) await write("/rathena/conf/import/bifrost_inter.txt", interConf)
    if (groupsYml.trim()) await write("/rathena/conf/import/bifrost_groups.yml", groupsYml)
    else await remove("/rathena/conf/import/bifrost_groups.yml")
    if (motd.trim()) await write("/rathena/conf/import/bifrost_motd.txt", `${motd.trim()}\n`)
    else await remove("/rathena/conf/import/bifrost_motd.txt")
  }
}

// `docker compose restart|stop|start game`. The servers get a minute to save everyone online (stop_grace_period in
// compose.yml), so Docker may take longer than for any other command here.
function defaultGameCommand(projectDir, verb) {
  return async () => {
    const result = await runDocker(["compose", verb, "game"], { cwd: projectDir, timeout: 180_000 })
    if (result.error) throw new AdminError(503, `Could not ${verb} the game server: ${result.error.message}`)
    if (result.status !== 0) throw new AdminError(503, (result.stderr || `Could not ${verb} the game container.`).trim())
  }
}

function defaultServerStatus(projectDir) {
  return async () => {
    const result = await runDocker(["compose", "ps", "--format", "{{.Service}}\t{{.State}}\t{{.Health}}"], { cwd: projectDir })
    if (result.error || result.status !== 0) return { running: false, status: "unreachable" }
    const line = result.stdout.split(/\r?\n/).find(entry => entry.startsWith("game\t"))
    if (!line) return { running: false, status: "stopped" }
    const [, state = "unknown", health = ""] = line.split("\t")
    return { running: state === "running", status: health ? `${state} (${health})` : state }
  }
}

function defaultReadLogs(projectDir) {
  return async (lines = 150) => {
    const count = parseIntInRange(lines, 10, 1000, "Log line count")
    const result = await runDocker(["compose", "logs", "--no-color", `--tail=${count}`, "game"], { cwd: projectDir })
    if (result.error) throw new AdminError(503, `Could not read logs: ${result.error.message}`)
    return (result.stdout || result.stderr || "").trim()
  }
}

// rAthena's own records of what happened (sql-files/logs.sql): every item picked up, sold or shot is a line in
// them. No player misses them in a restored world, and they grow far past everything else in the database.
const logTables = ["atcommandlog", "branchlog", "cashlog", "chatlog", "feedinglog", "loginlog", "mvplog", "npclog", "picklog", "zenylog"]

// Stream mariadb-dump asynchronously so backups neither block the admin event loop nor hit a fixed buffer cap.
export function defaultDumpDatabase(projectDir) {
  return () => new Promise((resolve, reject) => {
    const child = spawn("docker", [
      "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db",
      "mariadb-dump", "--user=ragnarok", "--single-transaction", ...logTables.map(table => `--ignore-table=ragnarok.${table}`), "ragnarok",
    ], { cwd: projectDir, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    let stderr = ""
    let settled = false
    child.once("error", error => {
      if (settled) return
      settled = true
      reject(new AdminError(503, `Backup failed: ${error.message}`))
    })
    // Without file handles left there are no pipes, only the error (see runDocker in docker.mjs).
    if (!child.stdout) return
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", chunk => { if (stderr.length < 16384) stderr += chunk })
    child.once("exit", code => {
      if (settled) return
      settled = true
      if (code !== 0) reject(new AdminError(503, (stderr || "Could not dump database.").trim()))
    })
    // Wait until the dump emits its first byte or finishes so spawn/auth failures still return HTTP 503 cleanly.
    const onFirstChunk = chunk => {
      if (settled) return
      settled = true
      child.stdout.pause()
      const stream = Readable.from((async function* () {
        yield chunk
        for await (const next of child.stdout) yield next
        await /** @type {Promise<void>} */ (new Promise((res, rej) => {
          if (child.exitCode !== null) {
            if (child.exitCode === 0) res()
            else rej(new AdminError(503, (stderr || "Could not dump database.").trim()))
            return
          }
          child.once("exit", code => (code === 0 ? res() : rej(new AdminError(503, (stderr || "Could not dump database.").trim()))))
        }))
      })())
      resolve(stream)
    }
    child.stdout.once("data", onFirstChunk)
    child.stdout.once("end", () => {
      if (settled) return
      settled = true
      const finish = code => (code === 0
        ? resolve(Readable.from([]))
        : reject(new AdminError(503, (stderr || "Could not dump database.").trim())))
      if (child.exitCode !== null) finish(child.exitCode)
      else child.once("exit", finish)
    })
  })
}

// Sends a file of SQL to mariadb. It is read as it is sent, so its size does not matter.
export function defaultRestoreDatabase(projectDir) {
  return file => /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
    const child = spawn("docker", [
      "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db",
      "mariadb", "--user=ragnarok", "ragnarok",
    ], { cwd: projectDir, stdio: ["pipe", "ignore", "pipe"], windowsHide: true })
    let stderr = ""
    let unread
    child.once("error", error => reject(new AdminError(503, `Restore failed: ${error.message}`)))
    if (!child.stdin) return
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", chunk => { if (stderr.length < 16384) stderr += chunk })
    child.once("close", code => {
      if (code !== 0) reject(new AdminError(503, (stderr || "Could not restore database.").trim()))
      else if (unread) reject(new AdminError(503, `The backup could not be read: ${unread.message}`))
      else resolve()
    })
    // When mariadb stops at a mistake it closes the pipe, and what it printed says more than that.
    pipeline(createReadStream(file), child.stdin).catch(error => { if (error.code !== "EPIPE") unread = error })
  }))
}

/**
 * Writes an uploaded backup to `file` as it arrives and looks at it before anything is touched: it must be SQL, and
 * a dump must have its last line, which mariadb-dump writes when it is done. Half a dump would replace half a world.
 */
async function receiveBackup(source, file) {
  await pipeline(typeof source === "string" ? Readable.from([source]) : source, createWriteStream(file, { mode: 0o600 }))
  const { size } = await stat(file)
  const part = async (handle, from, length) => {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, from)
    return buffer.toString("utf8", 0, bytesRead)
  }
  const handle = await open(file)
  try {
    const head = await part(handle, 0, 65536)
    if (!head.trim()) throw new AdminError(400, "Backup SQL file is empty.")
    if (!/\b(?:CREATE|INSERT|DROP|SET|USE|ALTER|LOCK)\b/i.test(head)) throw new AdminError(400, "File does not look like a valid SQL backup.")
    const tail = await part(handle, Math.max(0, size - 4096), 4096)
    if (/^-- (?:MariaDB|MySQL) dump /m.test(head) && !/^-- Dump completed/m.test(tail)) {
      throw new AdminError(400, "This backup is cut short: its end is missing. Nothing was changed.")
    }
  } finally {
    await handle.close()
  }
}

export async function syncRatesToContainer({
  root,
  projectDir = root,
  writeGameConfig = defaultWriteGameConfig(projectDir),
  restartGame = defaultGameCommand(projectDir, "restart"),
  restart = false,
}) {
  const rates = await readSavedRates(root)
  const desiredConf = formatBattleConf(rates)
  const desiredHelpers = rates.helpers ? "on" : "off"
  const desiredLogin = formatLoginConf(rates)
  const desiredMotd = rates.motd.trim() ? `${rates.motd.trim()}\n` : ""
  const desiredNpcs = formatNpcsConf(rates)
  const desiredChar = formatCharConf(rates)
  const desiredGroups = formatGroupsYml(rates)
  const desiredInter = formatInterConf(rates)
  const check = await runDocker([
    "compose", "exec", "-T", "game", "sh", "-c",
    "cat /rathena/conf/import/bifrost_rates.txt 2>/dev/null; printf '---H---\\n'; cat /rathena/conf/import/bifrost_helpers 2>/dev/null; printf '---L---\\n'; cat /rathena/conf/import/bifrost_login.txt 2>/dev/null; printf '---M---\\n'; cat /rathena/conf/import/bifrost_motd.txt 2>/dev/null; printf '---N---\\n'; cat /rathena/conf/import/bifrost_npcs.conf 2>/dev/null; printf '---C---\\n'; cat /rathena/conf/import/bifrost_char.txt 2>/dev/null; printf '---G---\\n'; cat /rathena/conf/import/bifrost_groups.yml 2>/dev/null; printf '---I---\\n'; cat /rathena/conf/import/bifrost_inter.txt 2>/dev/null",
  ], { cwd: projectDir })
  const current = check.status === 0 ? check.stdout : ""
  const expected = `${desiredConf}---H---\n${desiredHelpers}\n---L---\n${desiredLogin}---M---\n${desiredMotd}---N---\n${desiredNpcs}---C---\n${desiredChar}---G---\n${desiredGroups}---I---\n${desiredInter}`
  if (current === expected && !restart) return { rates, changed: false }
  await writeGameConfig(desiredConf, desiredHelpers, desiredLogin, rates.motd, desiredNpcs, desiredChar, desiredGroups, desiredInter)
  await restartGame()
  return { rates, changed: true }
}

function createItemCatalog(root) {
  let list = null
  let byId = null
  async function load() {
    if (list) return { list, byId }
    const dir = path.join(root, ".bifrost", "locale", "en", "items")
    let files
    try {
      files = (await readdir(dir)).filter(name => /^\d+\.json$/.test(name))
    } catch {
      return { list: [], byId: new Map() }
    }
    const items = []
    const map = new Map()
    for (const file of files) {
      try {
        const chunk = JSON.parse(await readFile(path.join(dir, file), "utf8"))
        for (const item of Object.values(chunk)) {
          const entry = { id: item.id, name: item.name, type: item.type ?? "" }
          items.push(entry)
          map.set(item.id, entry)
        }
      } catch {
        // skip unreadable chunk
      }
    }
    items.sort((a, b) => a.id - b.id)
    list = items
    byId = map
    return { list, byId }
  }
  return {
    async search(query) {
      const q = String(query ?? "").trim().toLowerCase()
      if (!q) return []
      const { list: items } = await load()
      const matches = []
      for (const item of items) {
        if (String(item.id) === q || item.name.toLowerCase().includes(q)) {
          matches.push(item)
          if (matches.length >= 30) break
        }
      }
      return matches
    },
    async nameOf(id) {
      const { byId: map } = await load()
      return map.get(Number(id))?.name ?? `Item #${id}`
    },
  }
}

/** @param {Record<string, any>} [options] what it works with, which a test replaces */
export function createAdminBackend({
  root,
  projectDir = root,
  queryDb = defaultQueryDb(projectDir),
  writeGameConfig = defaultWriteGameConfig(projectDir),
  restartGame = defaultGameCommand(projectDir, "restart"),
  getServerStatus = defaultServerStatus(projectDir),
  readLogs = defaultReadLogs(projectDir),
  stopGame = defaultGameCommand(projectDir, "stop"),
  startGame = defaultGameCommand(projectDir, "start"),
  dumpDatabase = defaultDumpDatabase(projectDir),
  restoreDatabase = defaultRestoreDatabase(projectDir),
  itemCatalog = createItemCatalog(root),
  searchItems,
  // Told about every saved change, so the host can start or stop the battleground bots.
  onSettings = (..._) => {},
} = {}) {
  const catalog = searchItems
    ? { search: searchItems, nameOf: async id => `Item #${id}` }
    : itemCatalog

  const storageTables = async () => {
    const rows = await queryDb("SHOW TABLES LIKE 'storage%';")
    return rows.map(row => Object.values(row)[0]).filter(name => /^storage(_\d+)?$/.test(name))
  }

  // Two saves, or a save and a restore, must not take turns at the game server's files and its restarts.
  let last = Promise.resolve()
  const oneAtATime = task => {
    const next = last.then(task)
    last = next.catch(() => {})
    return next
  }

  // The newest copies of the world as it was before a restore; older ones are removed.
  const keptCopies = 3
  async function replaceDatabase(backup, folder) {
    const copy = path.join(folder, `before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`)
    try {
      const dump = await dumpDatabase()
      await pipeline(typeof dump === "string" ? Readable.from([dump]) : dump, createWriteStream(copy, { mode: 0o600 }))
    } catch (error) {
      await rm(copy, { force: true })
      throw new AdminError(503, `Nothing was changed, because the current data could not be copied first: ${error.message}`)
    }
    try {
      await restoreDatabase(backup)
    } catch (error) {
      await Promise.resolve(restoreDatabase(copy)).catch(again => {
        throw new AdminError(503, `The backup could not be restored (${error.message}), and the data from before could not be put back (${again.message}). It is kept in ${copy}.`)
      })
      throw new AdminError(503, `The backup could not be restored, so the world is as it was before: ${error.message}`)
    }
    const copies = (await readdir(folder)).filter(name => /^before-restore-.*\.sql$/.test(name)).sort()
    for (const name of copies.slice(0, -keptCopies)) await rm(path.join(folder, name), { force: true })
  }

  // BifrostNpcControl sets `_ready = '1'` in MariaDB once it starts polling `bifrost_npc_state`.
  // When absent (for example on an older game image before rebuild), NPC changes fall back to a restart.
  const liveNpcsReady = async () => {
    try {
      const rows = await queryDb("SELECT `value` FROM `bifrost_npc_state` WHERE `key` = '_ready' LIMIT 1;")
      return rows[0]?.value === "1"
    } catch {
      return false
    }
  }

  return {
    async overview() {
      const readCounts = async () => {
        const [row] = await queryDb(`
          SELECT (SELECT COUNT(*) FROM login WHERE account_id >= 2000000) AS accounts,
                 (SELECT COUNT(*) FROM \`char\`) AS characters,
                 (SELECT COUNT(*) FROM \`char\` WHERE online > 0) AS online,
                 (SELECT COUNT(*) FROM guild) AS guilds,
                 (SELECT COUNT(*) FROM party) AS parties,
                 (SELECT COUNT(*) FROM \`char\` c JOIN login l ON l.account_id = c.account_id WHERE c.online > 0 AND l.userid LIKE 'botbg%') AS bgBotsOnline;
        `)
        return row
      }
      // The database may still be starting, and then everything counts as none.
      const [rates, server, found, liveNpcs] = await Promise.all([
        readSavedRates(root), getServerStatus(), readCounts().catch(() => undefined), liveNpcsReady(),
      ])
      const counts = Object.fromEntries(["accounts", "characters", "online", "guilds", "parties", "bgBotsOnline"].map(key => [key, Number(found?.[key] ?? 0)]))
      return { server, counts, rates, liveNpcs, presets: ratePresets, serverPresets, npcCatalog, jobs: preRenewalJobs, towns }
    },

    updateRates: body => oneAtATime(async () => {
      const previous = await readSavedRates(root)
      const saved = await saveRates(root, body)
      onSettings(saved)
      const apply = body?.apply !== false
      let restarted = false
      if (apply) {
        await writeGameConfig(formatBattleConf(saved), saved.helpers ? "on" : "off", formatLoginConf(saved), saved.motd, formatNpcsConf(saved), formatCharConf(saved), formatGroupsYml(saved), formatInterConf(saved))
        const needsRestart = body?.forceRestart === true || settingsRequireRestart(previous, saved)
        const npcsUnchanged = JSON.stringify(previous.npcs) === JSON.stringify(saved.npcs) && previous.warperMode === saved.warperMode
        if (!needsRestart && await liveNpcsReady()) {
          await queryDb(formatNpcStateSql(saved))
        } else if (!needsRestart && npcsUnchanged) {
          // Only battleground bot settings (or nothing) changed; onSettings already applied them live.
        } else {
          await restartGame()
          restarted = true
        }
      }
      return { rates: saved, applied: apply, restarted }
    }),

    restartServer: () => oneAtATime(async () => {
      await restartGame()
      return { ok: true, server: await getServerStatus() }
    }),

    async getLogs(lines) {
      return { logs: await readLogs(lines) }
    },

    backupDatabase() {
      return dumpDatabase()
    },

    // Replaces the world with a backup: `source` is its SQL, as a string or a stream. The game server is stopped
    // first, because it would go on saving today's characters into the restored tables, and what the database holds
    // now is kept, so that a backup that fails halfway leaves the world as it was.
    restoreDatabaseBackup: source => oneAtATime(async () => {
      const folder = path.join(root, ".bifrost", "backups")
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const upload = path.join(folder, `upload-${randomUUID()}.sql`)
      try {
        await receiveBackup(source, upload)
        await stopGame()
        let failure
        try {
          await replaceDatabase(upload, folder)
        } catch (error) {
          failure = error
        }
        await startGame().catch(error => { failure ??= error })
        if (failure) throw failure
        return { ok: true, restarted: true }
      } finally {
        await rm(upload, { force: true })
      }
    }),

    async testLlmChat(body = {}, fetchImpl = globalThis.fetch) {
      const saved = await readSavedRates(root)
      const endpoint = String(body.llmEndpoint ?? saved.llmEndpoint ?? defaultLlmConfig.endpoint).trim()
      const model = String(body.llmModel ?? saved.llmModel ?? defaultLlmConfig.model).trim()
      const apiKey = String(body.llmApiKey ?? saved.llmApiKey ?? "").trim()
      if (!/^https?:\/\/\S+$/i.test(endpoint)) throw new AdminError(400, "LLM endpoint must be an http:// or https:// URL.")
      if (!model) throw new AdminError(400, "LLM model name is required.")
      const responder = createLlmResponder({
        getConfig: () => ({ enabled: true, endpoint, model, apiKey }),
        fetchImpl,
        timeoutMs: 12000,
      })
      const reply = await responder.ask({
        bot: { name: "Aldric", job: "Lord Knight", level: 92, map: "prontera", role: "wanderer" },
        speaker: "Host",
        text: "Hey, ready for an Endless Tower run?",
        channel: "whisper",
        bypassLimits: true,
      })
      if (!reply) throw new AdminError(502, "LLM returned an empty reply.")
      return { ok: true, reply }
    },

    async listAccounts() {
      const rows = await queryDb(`
        SELECT l.account_id, l.userid, l.sex, l.group_id, l.state, l.logincount, l.lastlogin,
               COUNT(c.char_id) AS char_count,
               COALESCE(MAX(kp.value), 0) AS kafra_points
        FROM login l
        LEFT JOIN \`char\` c ON c.account_id = l.account_id
        LEFT JOIN acc_reg_num kp ON kp.account_id = l.account_id AND kp.\`key\` = '#KAFRAPOINTS' AND kp.\`index\` = 0
        WHERE l.account_id >= 2000000
        GROUP BY l.account_id
        ORDER BY l.account_id ASC;
      `)
      return rows.map(row => ({
        accountId: Number(row.account_id),
        username: row.userid,
        sex: row.sex,
        groupId: Number(row.group_id),
        state: Number(row.state),
        banned: Number(row.state) === 5,
        loginCount: Number(row.logincount),
        lastLogin: row.lastlogin,
        charCount: Number(row.char_count),
        kafraPoints: Number(row.kafra_points ?? 0),
      }))
    },

    async setKafraPoints(accountId, body = {}) {
      const id = parseIntInRange(accountId, 2000000, 2147483647, "Account ID")
      const mode = body.mode === "add" ? "add" : "set"
      const amount = parseIntInRange(body.points ?? 0, mode === "add" ? -1000000 : 0, 10000000, "Kafra Points")
      if (mode === "add") {
        await queryDb(`
          INSERT INTO acc_reg_num (account_id, \`key\`, \`index\`, value)
          VALUES (${id}, '#KAFRAPOINTS', 0, GREATEST(0, ${amount}))
          ON DUPLICATE KEY UPDATE value = GREATEST(0, value + (${amount}));
        `)
      } else {
        await queryDb(`
          INSERT INTO acc_reg_num (account_id, \`key\`, \`index\`, value)
          VALUES (${id}, '#KAFRAPOINTS', 0, ${amount})
          ON DUPLICATE KEY UPDATE value = ${amount};
        `)
      }
      return { ok: true, accountId: id }
    },

    async createAccount(body = {}) {
      const username = String(body.username ?? "").trim()
      const password = String(body.password ?? "").trim()
      const sex = body.sex === "F" ? "F" : "M"
      const groupId = parseIntInRange(body.groupId ?? 0, 0, 99, "Group ID")
      if (!usernamePattern.test(username)) {
        throw new AdminError(400, "Username must be 4-23 ASCII letters or digits.")
      }
      if (!passwordPattern.test(password)) {
        throw new AdminError(400, "Password must be 4-23 printable ASCII characters (no spaces).")
      }
      const existing = await queryDb(`SELECT account_id FROM login WHERE userid = ${sqlString(username)} LIMIT 1;`)
      if (existing.length) throw new AdminError(409, "That username already exists.")
      await queryDb(`INSERT INTO login (userid, user_pass, sex, group_id) VALUES (${sqlString(username)}, ${sqlString(password)}, ${sqlString(sex)}, ${groupId});`)
      return { ok: true, username, sex, groupId }
    },

    async updateAccount(accountId, body = {}) {
      const id = parseIntInRange(accountId, 2000000, 2147483647, "Account ID")
      const sets = []
      if (body.groupId !== undefined) {
        sets.push(`group_id = ${parseIntInRange(body.groupId, 0, 99, "Group ID")}`)
      }
      if (body.banned !== undefined) {
        sets.push(`state = ${body.banned ? 5 : 0}`)
      }
      if (body.password !== undefined && String(body.password).length > 0) {
        const password = String(body.password)
        if (!passwordPattern.test(password)) {
          throw new AdminError(400, "Password must be 4-23 printable ASCII characters (no spaces).")
        }
        sets.push(`user_pass = ${sqlString(password)}`)
      }
      if (!sets.length) throw new AdminError(400, "Nothing to update.")
      await queryDb(`UPDATE login SET ${sets.join(", ")} WHERE account_id = ${id};`)
      return { ok: true, accountId: id }
    },

    async listStorage(accountId) {
      const id = parseIntInRange(accountId, 2000000, 2147483647, "Account ID")
      const tables = await storageTables()
      const items = []
      for (const table of tables) {
        const rows = await queryDb(`SELECT id, nameid, amount, refine, card0, card1, card2, card3 FROM \`${table}\` WHERE account_id = ${id} ORDER BY id ASC;`)
        for (const row of rows) {
          const itemId = Number(row.nameid)
          items.push({
            table,
            rowId: Number(row.id),
            itemId,
            name: await catalog.nameOf(itemId),
            amount: Number(row.amount),
            refine: Number(row.refine),
            cards: [Number(row.card0), Number(row.card1), Number(row.card2), Number(row.card3)].filter(Boolean),
          })
        }
      }
      return { accountId: id, items }
    },

    async deleteStorageItem(accountId, table, rowId) {
      const id = parseIntInRange(accountId, 2000000, 2147483647, "Account ID")
      const entryId = parseIntInRange(rowId, 1, 2147483647, "Storage row ID")
      if (!/^storage(_\d+)?$/.test(String(table))) throw new AdminError(400, "Invalid storage table.")
      await queryDb(`DELETE FROM \`${table}\` WHERE id = ${entryId} AND account_id = ${id};`)
      return { ok: true }
    },

    async deleteAccount(accountId) {
      const id = parseIntInRange(accountId, 2000000, 2147483647, "Account ID")
      const charRows = await queryDb(`SELECT char_id FROM \`char\` WHERE account_id = ${id};`)
      const charIds = charRows.map(row => Number(row.char_id)).filter(Number.isInteger)
      const statements = []
      if (charIds.length) {
        const list = charIds.join(",")
        for (const table of ["inventory", "cart_inventory", "skill", "hotkey", "quest", "sc_data", "bonus_script", "skillcooldown", "friends", "memo", "char_reg_num", "char_reg_str", "guild_member"]) {
          statements.push(`DELETE FROM ${table} WHERE char_id IN (${list});`)
        }
        statements.push(`DELETE FROM \`char\` WHERE account_id = ${id};`)
      }
      for (const table of await storageTables()) {
        statements.push(`DELETE FROM ${table} WHERE account_id = ${id};`)
      }
      for (const table of ["acc_reg_num", "acc_reg_str", "global_acc_reg_num", "global_acc_reg_str"]) {
        statements.push(`DELETE FROM ${table} WHERE account_id = ${id};`)
      }
      statements.push(`DELETE FROM login WHERE account_id = ${id};`)
      await queryDb(statements.join("\n"))
      return { ok: true, accountId: id, deletedCharacters: charIds.length }
    },

    async wipeAllAccounts(body = {}) {
      if (body?.confirm !== "WIPE") {
        throw new AdminError(400, 'Type "WIPE" to confirm wiping all accounts.')
      }
      const tables = [
        "char", "inventory", "cart_inventory", "skill", "hotkey", "quest", "sc_data", "bonus_script",
        "skillcooldown", "friends", "memo", "mail", "mail_attachments", "pet", "homunculus",
        "skill_homunculus", "skillcooldown_homunculus", "mercenary", "mercenary_owner",
        "skillcooldown_mercenary", "elemental", "achievement", "party", "party_bookings",
        "guild", "guild_alliance", "guild_castle", "guild_expulsion", "guild_member",
        "guild_position", "guild_skill", "guild_storage", "auction", "vending_items",
        "vendings", "buyingstore_items", "buyingstores", "acc_reg_num", "acc_reg_str",
        "global_acc_reg_num", "global_acc_reg_str", "char_reg_num", "char_reg_str",
        ...await storageTables(),
      ]
      const sql = [
        "DELETE FROM login WHERE account_id >= 2000000;",
        ...tables.map(table => `DELETE FROM \`${table}\`;`),
        "ALTER TABLE login AUTO_INCREMENT = 2000000;",
        "ALTER TABLE `char` AUTO_INCREMENT = 150000;",
      ].join("\n")
      await queryDb(sql)
      return { ok: true }
    },

    async listCharacters() {
      const rows = await queryDb(`
        SELECT c.char_id, c.account_id, l.userid, c.name, c.class, c.base_level, c.job_level,
               c.zeny, c.str, c.agi, c.vit, c.\`int\` AS intel, c.dex, c.luk,
               c.status_point, c.skill_point, c.hp, c.max_hp, c.sp, c.max_sp,
               c.last_map, c.last_x, c.last_y, c.online
        FROM \`char\` c
        LEFT JOIN login l ON l.account_id = c.account_id
        ORDER BY c.char_id ASC;
      `)
      return rows.map(row => ({
        charId: Number(row.char_id),
        accountId: Number(row.account_id),
        username: row.userid ?? "",
        name: row.name,
        job: Number(row.class),
        baseLevel: Number(row.base_level),
        jobLevel: Number(row.job_level),
        zeny: Number(row.zeny),
        str: Number(row.str),
        agi: Number(row.agi),
        vit: Number(row.vit),
        int: Number(row.intel),
        dex: Number(row.dex),
        luk: Number(row.luk),
        statusPoints: Number(row.status_point),
        skillPoints: Number(row.skill_point),
        hp: Number(row.hp),
        maxHp: Number(row.max_hp),
        sp: Number(row.sp),
        maxSp: Number(row.max_sp),
        map: row.last_map,
        x: Number(row.last_x),
        y: Number(row.last_y),
        online: Number(row.online) > 0,
      }))
    },

    async updateCharacter(charId, body = {}) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const [current] = await queryDb(`SELECT char_id, online FROM \`char\` WHERE char_id = ${id} LIMIT 1;`)
      if (!current) throw new AdminError(404, "Character not found.")
      if (Number(current.online) > 0 && !body.force) {
        throw new AdminError(409, "Character is currently online. Have the player log out first so edits are not overwritten.")
      }
      const sets = []
      if (body.job !== undefined) {
        const job = parseIntInRange(body.job, 0, 5000, "Job class")
        if (!validJobIds.has(job)) throw new AdminError(400, "Job class must be a valid Pre-Renewal class.")
        sets.push(`class = ${job}`)
      }
      if (body.baseLevel !== undefined) sets.push(`base_level = ${parseIntInRange(body.baseLevel, 1, 99, "Base level")}`)
      if (body.jobLevel !== undefined) sets.push(`job_level = ${parseIntInRange(body.jobLevel, 1, 70, "Job level")}`)
      if (body.zeny !== undefined) sets.push(`zeny = ${parseIntInRange(body.zeny, 0, 1000000000, "Zeny")}`)
      if (body.statusPoints !== undefined) sets.push(`status_point = ${parseIntInRange(body.statusPoints, 0, 5000, "Stat points")}`)
      if (body.skillPoints !== undefined) sets.push(`skill_point = ${parseIntInRange(body.skillPoints, 0, 500, "Skill points")}`)
      for (const [field, col, label] of [
        ["str", "str", "STR"], ["agi", "agi", "AGI"], ["vit", "vit", "VIT"],
        ["int", "`int`", "INT"], ["dex", "dex", "DEX"], ["luk", "luk", "LUK"],
      ]) {
        if (body[field] !== undefined) sets.push(`${col} = ${parseIntInRange(body[field], 1, 255, label)}`)
      }
      if (body.map !== undefined) {
        const map = String(body.map).trim().toLowerCase()
        if (!mapPattern.test(map)) throw new AdminError(400, "Invalid map name.")
        const x = parseIntInRange(body.x ?? 155, 1, 512, "Map X")
        const y = parseIntInRange(body.y ?? 185, 1, 512, "Map Y")
        sets.push(`last_map = ${sqlString(map)}`, `last_x = ${x}`, `last_y = ${y}`)
        if (body.updateSavePoint) {
          sets.push(`save_map = ${sqlString(map)}`, `save_x = ${x}`, `save_y = ${y}`)
        }
      }
      if (!sets.length) throw new AdminError(400, "Nothing to update.")
      await queryDb(`UPDATE \`char\` SET ${sets.join(", ")} WHERE char_id = ${id};`)
      return { ok: true, charId: id }
    },

    async characterAction(charId, body = {}) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const [current] = await queryDb(`SELECT char_id, online, base_level, job_level, class, max_hp, max_sp FROM \`char\` WHERE char_id = ${id} LIMIT 1;`)
      if (!current) throw new AdminError(404, "Character not found.")
      if (Number(current.online) > 0 && !body.force) {
        throw new AdminError(409, "Character is currently online. Have the player log out first.")
      }
      const action = String(body.action ?? "")
      if (action === "unstuck") {
        await queryDb(`UPDATE \`char\` SET last_map='prontera', last_x=155, last_y=185, save_map='prontera', save_x=155, save_y=185 WHERE char_id = ${id};`)
        return { ok: true, message: "Character moved to Prontera (155, 185)." }
      }
      if (action === "heal") {
        await queryDb(`UPDATE \`char\` SET hp = GREATEST(max_hp, 1), sp = GREATEST(max_sp, 1) WHERE char_id = ${id};`)
        return { ok: true, message: "Character HP and SP restored." }
      }
      if (action === "resetStats") {
        const level = Number(current.base_level) || 1
        const isHigh = Number(current.class) >= 4001 && Number(current.class) <= 4022
        let points = isHigh ? 100 : 48
        for (let lv = 1; lv < level; lv++) points += Math.floor(lv / 5) + 3
        await queryDb(`UPDATE \`char\` SET str=1, agi=1, vit=1, \`int\`=1, dex=1, luk=1, status_point=${points} WHERE char_id = ${id};`)
        return { ok: true, message: `Stats reset to 1 with ${points} stat points refunded.` }
      }
      if (action === "resetSkills") {
        const [spent] = await queryDb(`SELECT COALESCE(SUM(lv), 0) AS total FROM skill WHERE char_id = ${id} AND flag = 0;`)
        const refund = Number(spent?.total ?? 0)
        await queryDb(`DELETE FROM skill WHERE char_id = ${id} AND flag = 0;\nUPDATE \`char\` SET skill_point = skill_point + ${refund} WHERE char_id = ${id};`)
        return { ok: true, message: `Skills reset (${refund} skill points refunded).` }
      }
      throw new AdminError(400, "Unknown character action.")
    },

    async listInventory(charId) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const rows = await queryDb(`SELECT id, nameid, amount, equip, refine, card0, card1, card2, card3 FROM inventory WHERE char_id = ${id} ORDER BY id ASC;`)
      const items = []
      for (const row of rows) {
        const itemId = Number(row.nameid)
        items.push({
          rowId: Number(row.id),
          itemId,
          name: await catalog.nameOf(itemId),
          amount: Number(row.amount),
          equipped: Number(row.equip) > 0,
          refine: Number(row.refine),
          cards: [Number(row.card0), Number(row.card1), Number(row.card2), Number(row.card3)].filter(Boolean),
        })
      }
      return { charId: id, items }
    },

    async giveItem(charId, body = {}) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const [current] = await queryDb(`SELECT char_id, online FROM \`char\` WHERE char_id = ${id} LIMIT 1;`)
      if (!current) throw new AdminError(404, "Character not found.")
      if (Number(current.online) > 0 && !body.force) {
        throw new AdminError(409, "Character is currently online. Have the player log out before sending items directly to inventory.")
      }
      const itemId = parseIntInRange(body.itemId, 500, 999999, "Item ID")
      const amount = parseIntInRange(body.amount ?? 1, 1, 30000, "Amount")
      const refine = parseIntInRange(body.refine ?? 0, 0, 10, "Refine level")
      const card = key => (body[key] ? parseIntInRange(body[key], 0, 999999, key) : 0)
      const c0 = card("card0"), c1 = card("card1"), c2 = card("card2"), c3 = card("card3")
      await queryDb(`INSERT INTO inventory (char_id, nameid, amount, identify, refine, card0, card1, card2, card3) VALUES (${id}, ${itemId}, ${amount}, 1, ${refine}, ${c0}, ${c1}, ${c2}, ${c3});`)
      return { ok: true, charId: id, itemId, amount, refine }
    },

    async deleteInventoryItem(charId, rowId) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const entryId = parseIntInRange(rowId, 1, 2147483647, "Inventory row ID")
      const [current] = await queryDb(`SELECT online FROM \`char\` WHERE char_id = ${id} LIMIT 1;`)
      if (Number(current?.online ?? 0) > 0) {
        throw new AdminError(409, "Character is online. Have the player log out before removing items.")
      }
      await queryDb(`DELETE FROM inventory WHERE id = ${entryId} AND char_id = ${id};`)
      return { ok: true }
    },

    async deleteCharacter(charId) {
      const id = parseIntInRange(charId, 1, 2147483647, "Character ID")
      const statements = [
        "inventory", "cart_inventory", "skill", "hotkey", "quest", "sc_data",
        "bonus_script", "skillcooldown", "friends", "memo", "char_reg_num", "char_reg_str", "guild_member",
      ].map(table => `DELETE FROM ${table} WHERE char_id = ${id};`)
      statements.push(`DELETE FROM \`char\` WHERE char_id = ${id};`)
      await queryDb(statements.join("\n"))
      return { ok: true, charId: id }
    },

    async listGuilds() {
      // A guild led by one of Bifrost's bot founders (bifrost_guild_founders, server/bots/guilds.mjs) is a bot guild.
      // The table appears with the first founders, so a world with fewer bots has none.
      const [founders] = await queryDb(`SELECT COUNT(*) AS n FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name = 'bifrost_guild_founders';`)
      const botColumn = Number(founders?.n) ? "MAX(f.char_id IS NOT NULL)" : "0"
      const botJoin = Number(founders?.n) ? "LEFT JOIN bifrost_guild_founders f ON f.char_id = g.char_id" : ""
      const rows = await queryDb(`
        SELECT g.guild_id, g.name, g.master, g.guild_lv, g.max_member,
               COUNT(DISTINCT m.char_id) AS member_count, ${botColumn} AS bot_guild
        FROM guild g
        LEFT JOIN guild_member m ON m.guild_id = g.guild_id
        ${botJoin}
        GROUP BY g.guild_id
        ORDER BY g.guild_id ASC;
      `)
      return rows.map(row => ({
        guildId: Number(row.guild_id),
        name: row.name,
        master: row.master,
        level: Number(row.guild_lv),
        maxMembers: Number(row.max_member),
        members: Number(row.member_count),
        bot: Number(row.bot_guild) === 1,
      }))
    },

    async deleteGuild(guildId) {
      const id = parseIntInRange(guildId, 1, 2147483647, "Guild ID")
      await queryDb([
        `UPDATE \`char\` SET guild_id = 0 WHERE guild_id = ${id};`,
        `DELETE FROM guild_member WHERE guild_id = ${id};`,
        `DELETE FROM guild_position WHERE guild_id = ${id};`,
        `DELETE FROM guild_skill WHERE guild_id = ${id};`,
        `DELETE FROM guild_alliance WHERE guild_id = ${id} OR alliance_id = ${id};`,
        `DELETE FROM guild_expulsion WHERE guild_id = ${id};`,
        `DELETE FROM guild_storage WHERE guild_id = ${id};`,
        `DELETE FROM guild_castle WHERE guild_id = ${id};`,
        `DELETE FROM guild WHERE guild_id = ${id};`,
      ].join("\n"))
      return { ok: true, guildId: id }
    },

    async listParties() {
      const rows = await queryDb(`
        SELECT p.party_id, p.name, c.name AS leader_name, COUNT(m.char_id) AS member_count
        FROM party p
        LEFT JOIN \`char\` c ON c.char_id = p.leader_char
        LEFT JOIN \`char\` m ON m.party_id = p.party_id
        GROUP BY p.party_id
        ORDER BY p.party_id ASC;
      `)
      return rows.map(row => ({
        partyId: Number(row.party_id),
        name: row.name,
        leader: row.leader_name ?? "",
        members: Number(row.member_count),
      }))
    },

    async deleteParty(partyId) {
      const id = parseIntInRange(partyId, 1, 2147483647, "Party ID")
      await queryDb(`UPDATE \`char\` SET party_id = 0 WHERE party_id = ${id};\nDELETE FROM party WHERE party_id = ${id};`)
      return { ok: true, partyId: id }
    },

    searchItems: q => catalog.search(q),
  }
}

const staticTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
}

function tokenMatches(provided, expected) {
  if (typeof provided !== "string" || !expected) return false
  const a = Buffer.from(provided, "utf8")
  const b = Buffer.from(expected, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}

async function readJsonBody(request, limit = 65536) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new AdminError(413, "Request body is too large.")
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch {
    throw new AdminError(400, "Invalid JSON body.")
  }
}

function sendJson(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload))
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  })
  response.end(body)
}

/**
 * Returns the running host's tokenized admin URL from `.bifrost/host.json` if it responds locally,
 * so `npm run admin` opens the live host dashboard instead of starting a disconnected second server.
 */
export async function findRunningAdmin(root, { fetchImpl = fetch } = {}) {
  try {
    const host = JSON.parse(await readFile(path.join(root, ".bifrost", "host.json"), "utf8"))
    if (typeof host?.admin !== "string") return undefined
    const probe = new URL("/", host.admin)
    if (probe.hostname !== "127.0.0.1") return undefined
    const response = await fetchImpl(probe, { method: "HEAD", signal: AbortSignal.timeout(1000) })
    return response.ok ? host.admin : undefined
  } catch {
    return undefined
  }
}

/**
 * Starts the admin-only HTTP server on 127.0.0.1.
 * Returns { server, port, token, url, close() }.
 * @param {Record<string, any>} [options]
 */
export async function startAdmin({
  root,
  assets,
  projectDir = root,
  token = randomBytes(32).toString("hex"),
  port = 0,
  onSettings,
  backend = createAdminBackend({ root, projectDir, onSettings }),
  // The practice War of Emperium (Bifrost's own): woe(action, minutes) with "status", "start" or "stop" resolves
  // to whether one is on (server/spectate.mjs). Without it the admin page says it cannot.
  woe,
  world,
  checkUpdate,
  log = (..._) => {},
} = {}) {
  // Cache GitHub release checks for 30 minutes so the admin panel can poll without hitting API rate limits.
  let cachedUpdate
  const getUpdateStatus = async (force = false) => {
    const now = Date.now()
    if (!force && cachedUpdate && now - cachedUpdate.at < 30 * 60_000) return cachedUpdate.value
    const current = await readVersion(root).catch(() => "0.0.0")
    const status = checkUpdate
      ? await checkUpdate({ current })
      : await updateStatus({ current })
    const value = { current, ...status }
    cachedUpdate = { at: now, value }
    return value
  }
  const server = createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff")
    response.setHeader("X-Frame-Options", "DENY")
    response.setHeader("Referrer-Policy", "no-referrer")
    response.setHeader("Cache-Control", "no-store")

    // Never allow access through a reverse proxy or tunnel (e.g. Cloudflare Tunnel).
    if (request.headers["cf-connecting-ip"] || request.headers["x-forwarded-for"] || request.headers.forwarded) {
      return sendJson(response, 403, { error: "Admin dashboard is local-only and cannot be accessed through a proxy or tunnel." })
    }

    // An address such as "//" is not one URL can read. Any page the host has open can ask for it, without the
    // token, and an error thrown here would end the whole host.
    let url
    try {
      url = new URL(request.url, "http://127.0.0.1")
    } catch {
      return sendJson(response, 400, { error: "Bad address." })
    }
    const pathname = url.pathname

    try {
      if (pathname.startsWith("/api/")) {
        const auth = request.headers.authorization ?? ""
        const presented = auth.startsWith("Bearer ") ? auth.slice(7) : ""
        if (!tokenMatches(presented, token)) {
          return sendJson(response, 401, { error: "Admin token required." })
        }

        if (pathname === "/api/world/costumes/guide" && request.method === "GET") {
          const guide = assets && await costumeGuide(root, assets).catch(() => undefined)
          return sendJson(response, 200, { guide })
        }
        if (pathname === "/api/world/costumes" && world && ["GET", "POST"].includes(request.method)) {
          try {
            const input = request.method === "POST" ? await readJsonBody(request, 12000000) : undefined
            return sendJson(response, 200, await world.wardrobe.admin(input))
          } catch (error) { return sendJson(response, error.status ?? 400, { error: error.message }) }
        }
        if(pathname==="/api/world/map" && world && request.method==="GET") {
          try{return sendJson(response,200,await world.map(url.searchParams.get("name")))}catch(error){return sendJson(response,error.status??400,{error:error.message})}
        }
        if(pathname==="/api/world" && world && ["GET","POST"].includes(request.method)) {
          try{return sendJson(response,200,await world.admin(request.method,request.method==="POST"?await readJsonBody(request,1200000):{}))}catch(error){return sendJson(response,error.status??400,{error:error.message})}
        }
        if (request.method === "GET" && pathname === "/api/overview") {
          return sendJson(response, 200, await backend.overview())
        }
        if (request.method === "GET" && pathname === "/api/update") {
          return sendJson(response, 200, await getUpdateStatus(url.searchParams.get("force") === "1"))
        }
        if (request.method === "GET" && pathname === "/api/invite") {
          try {
            const host = JSON.parse(await readFile(path.join(root, ".bifrost", "host.json"), "utf8"))
            const primary = host.friends || host.invite || ""
            return sendJson(response, 200, {
              url: primary,
              local: host.invite || "",
              friends: host.friends || "",
              qrSvg: primary ? qrSvg(primary) : "",
            })
          } catch {
            return sendJson(response, 200, { url: "", local: "", friends: "", qrSvg: "" })
          }
        }
        if (request.method === "PUT" && pathname === "/api/rates") {
          return sendJson(response, 200, await backend.updateRates(await readJsonBody(request)))
        }
        if (pathname === "/api/woe" && (request.method === "GET" || request.method === "POST")) {
          if (!woe) return sendJson(response, 503, { error: "The practice War of Emperium needs the host started with npm start." })
          const { action, minutes } = request.method === "POST" ? await readJsonBody(request) ?? {} : {}
          if (request.method === "POST" && action !== "start" && action !== "stop") {
            return sendJson(response, 400, { error: "The action is start or stop." })
          }
          try {
            const on = await woe(request.method === "POST" ? action : "status", Number(minutes) || 60)
            return sendJson(response, 200, { on })
          } catch (error) {
            return sendJson(response, 503, { error: error.message })
          }
        }
        if (request.method === "POST" && pathname === "/api/server/restart") {
          const result=await backend.restartServer()
          if(world)await world.activate()
          return sendJson(response, 200, result)
        }
        if (request.method === "GET" && pathname === "/api/server/logs") {
          return sendJson(response, 200, await backend.getLogs(url.searchParams.get("lines") ?? 150))
        }
        if (request.method === "GET" && pathname === "/api/server/backup") {
          const dump = await backend.backupDatabase()
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
          const headers = {
            "Content-Type": "application/sql; charset=utf-8",
            "Content-Disposition": `attachment; filename="bifrost-backup-${stamp}.sql"`,
          }
          if (dump && typeof dump.pipe === "function") {
            response.writeHead(200, headers)
            dump.on("error", error => {
              if (!response.headersSent) sendJson(response, error.status ?? 503, { error: error.message })
              else response.destroy(error)
            })
            return dump.pipe(response)
          }
          const sql = Buffer.from(dump, "utf8")
          response.writeHead(200, { ...headers, "Content-Length": sql.length })
          return response.end(sql)
        }
        if (request.method === "POST" && pathname === "/api/server/restore") {
          return sendJson(response, 200, await backend.restoreDatabaseBackup(request))
        }
        if (request.method === "POST" && pathname === "/api/llm/test") {
          return sendJson(response, 200, await backend.testLlmChat(await readJsonBody(request)))
        }
        if (request.method === "GET" && pathname === "/api/accounts") {
          return sendJson(response, 200, { accounts: await backend.listAccounts() })
        }
        if (request.method === "POST" && pathname === "/api/accounts") {
          return sendJson(response, 201, await backend.createAccount(await readJsonBody(request)))
        }
        if (request.method === "POST" && pathname === "/api/accounts/wipe") {
          return sendJson(response, 200, await backend.wipeAllAccounts(await readJsonBody(request)))
        }
        const kpMatch = /^\/api\/accounts\/(\d+)\/kafra-points$/.exec(pathname)
        if (kpMatch && request.method === "POST") {
          return sendJson(response, 200, await backend.setKafraPoints(kpMatch[1], await readJsonBody(request)))
        }
        const storageDelMatch = /^\/api\/accounts\/(\d+)\/storage\/(storage(?:_\d+)?)\/(\d+)$/.exec(pathname)
        if (storageDelMatch && request.method === "DELETE") {
          return sendJson(response, 200, await backend.deleteStorageItem(storageDelMatch[1], storageDelMatch[2], storageDelMatch[3]))
        }
        const storageMatch = /^\/api\/accounts\/(\d+)\/storage$/.exec(pathname)
        if (storageMatch && request.method === "GET") {
          return sendJson(response, 200, await backend.listStorage(storageMatch[1]))
        }
        const accountMatch = /^\/api\/accounts\/(\d+)$/.exec(pathname)
        if (accountMatch) {
          if (request.method === "PATCH") {
            return sendJson(response, 200, await backend.updateAccount(accountMatch[1], await readJsonBody(request)))
          }
          if (request.method === "DELETE") {
            return sendJson(response, 200, await backend.deleteAccount(accountMatch[1]))
          }
        }
        if (request.method === "GET" && pathname === "/api/characters") {
          return sendJson(response, 200, { characters: await backend.listCharacters() })
        }
        const charActionMatch = /^\/api\/characters\/(\d+)\/action$/.exec(pathname)
        if (charActionMatch && request.method === "POST") {
          return sendJson(response, 200, await backend.characterAction(charActionMatch[1], await readJsonBody(request)))
        }
        const charItemDelMatch = /^\/api\/characters\/(\d+)\/items\/(\d+)$/.exec(pathname)
        if (charItemDelMatch && request.method === "DELETE") {
          return sendJson(response, 200, await backend.deleteInventoryItem(charItemDelMatch[1], charItemDelMatch[2]))
        }
        const charItemsMatch = /^\/api\/characters\/(\d+)\/items$/.exec(pathname)
        if (charItemsMatch) {
          if (request.method === "GET") {
            return sendJson(response, 200, await backend.listInventory(charItemsMatch[1]))
          }
          if (request.method === "POST") {
            return sendJson(response, 201, await backend.giveItem(charItemsMatch[1], await readJsonBody(request)))
          }
        }
        const charMatch = /^\/api\/characters\/(\d+)$/.exec(pathname)
        if (charMatch) {
          if (request.method === "PATCH") {
            return sendJson(response, 200, await backend.updateCharacter(charMatch[1], await readJsonBody(request)))
          }
          if (request.method === "DELETE") {
            return sendJson(response, 200, await backend.deleteCharacter(charMatch[1]))
          }
        }
        if (request.method === "GET" && pathname === "/api/guilds") {
          return sendJson(response, 200, { guilds: await backend.listGuilds() })
        }
        const guildMatch = /^\/api\/guilds\/(\d+)$/.exec(pathname)
        if (guildMatch && request.method === "DELETE") {
          return sendJson(response, 200, await backend.deleteGuild(guildMatch[1]))
        }
        if (request.method === "GET" && pathname === "/api/parties") {
          return sendJson(response, 200, { parties: await backend.listParties() })
        }
        const partyMatch = /^\/api\/parties\/(\d+)$/.exec(pathname)
        if (partyMatch && request.method === "DELETE") {
          return sendJson(response, 200, await backend.deleteParty(partyMatch[1]))
        }
        if (request.method === "GET" && pathname === "/api/items") {
          return sendJson(response, 200, { items: await backend.searchItems(url.searchParams.get("q") ?? "") })
        }
        return sendJson(response, 404, { error: "Not found." })
      }

      if (!["GET", "HEAD"].includes(request.method)) {
        response.writeHead(405, { Allow: "GET, HEAD" })
        return response.end()
      }

      // The tab icon, the same Bifrost mark as the game page's (server/brand-mark.mjs).
      if (pathname === "/icon-32.png") {
        adminIcon ??= drawBrandMark(32)
        response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" })
        return response.end(request.method === "HEAD" ? undefined : adminIcon)
      }
      const fileMap = { "/": "index.html", "/index.html": "index.html", "/admin.css": "admin.css", "/admin.js": "admin.js", "/world.html": "world.html", "/world.js": "world.js",
        "/costumes.html": "costumes.html", "/costumes.js": "costumes.js", "/costumes.css": "costumes.css",
        "/costume-base.mjs": "../../client/render/costume-base.mjs" }
      const target = fileMap[pathname]
      if (!target) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
        return response.end("Not found")
      }
      const fullPath = path.join(uiDir, target)
      const info = await stat(fullPath)
      const content = await readFile(fullPath)
      response.writeHead(200, {
        "Content-Type": staticTypes[path.extname(target)],
        "Content-Length": info.size,
      })
      response.end(request.method === "HEAD" ? undefined : content)
    } catch (error) {
      if (error instanceof AdminError) return sendJson(response, error.status, { error: error.message })
      log(`Admin API error: ${error.message}`)
      return sendJson(response, 500, { error: "Internal admin server error." })
    }
  })

  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", resolve)
  })
  const boundPort = server.address().port
  return {
    server,
    port: boundPort,
    token,
    url: `http://127.0.0.1:${boundPort}/#admin=${token}`,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}
