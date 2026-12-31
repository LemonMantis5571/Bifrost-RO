// Quests: ids, targets and drops come from rAthena (db/pre-re/quest_db.yml); titles and the written log
// text come from the English client table (ongoingquests.lub / ongoingquestinfolist_true.lub) when it has
// the quest.
import { loadLua } from "../lua/index.mjs"
import { questTranslations } from "./quest-translations.mjs"
import { clientLine, plainText, titleCase } from "./util.mjs"

// Lines that still hold Korean or Japanese cannot be shown. They are recorded in `untranslated` so that the
// build can give such a quest the server's own data instead of client text with lines missing (build.mjs), and
// so that server/test/untranslated.test.mjs can name them for a translation. Only the quests in `knownQuests`
// count when readQuestInfo is given that list: the text of any other quest never reaches a player.
export const untranslated = []
const used = new Set()
let currentQuest
let knownQuests
const cleanLine = raw => {
  const line = clientLine(raw)
  if (line === null) {
    if (!raw.trim()) return ""
    // Each quest has one such line, so a translation is used once; a second foreign line is reported.
    if (questTranslations.has(currentQuest) && !used.has(currentQuest)) {
      used.add(currentQuest)
      return questTranslations.get(currentQuest)
    }
    if (!knownQuests || knownQuests.has(currentQuest)) untranslated.push({ id: currentQuest, raw })
    return ""
  }
  return line.replace(/[ ]+/g, " ").trim()
}

/**
 * Reads QuestInfoList (plain or compiled .lub) into Map(id -> { title, description: string[], brief }).
 * `known`, when given, holds the ids of the quests the game server has; an English table also carries
 * Renewal and kRO-only quests (iRO's does), whose untranslated lines are not reported.
 * @param {Uint8Array} bytes
 * @param {{ known?: Set<number> }} [options]
 */
export function readQuestInfo(bytes, { known } = {}) {
  // The host builds the tables in its own process, more than once when the install changes: each read starts over.
  untranslated.length = 0
  used.clear()
  knownQuests = known
  const globals = loadLua(bytes, { decode: raw => Buffer.from(raw).toString("latin1") })
  const table = globals.get("QuestInfoList")
  const quests = new Map()
  if (!table) return quests
  for (const [id, entry] of table.entries()) {
    if (typeof id !== "number" || !entry?.get) continue
    currentQuest = id
    const lines = []
    const description = entry.get("Description")
    if (description?.get) {
      for (let n = 1; description.get(n) !== null; n++) {
        const line = cleanLine(description.get(n))
        if (line) lines.push(line)
      }
    } else if (typeof description === "string") {
      const line = cleanLine(description)
      if (line) lines.push(line)
    }
    const title = entry.get("Title")
    const brief = entry.get("Summary")
    quests.set(id, {
      title: typeof title === "string" ? cleanLine(title) : "",
      description: lines,
      brief: typeof brief === "string" ? cleanLine(brief) : "",
    })
  }
  return quests
}

const sentenceCase = text => (text ? text[0].toUpperCase() + text.slice(1) : text)

/**
 * @param {object} input
 * @param {any[]} input.entries rAthena quest entries
 * @param {(message: string) => void} [input.log]
 * @param {Map<number, any>} input.clientQuests from readQuestInfo
 * @param {Map<string, string>} input.mobNames mob aegis name -> English name
 * @param {Map<string|number, string>} input.itemNames
 */
export function buildQuests({ entries, clientQuests, mobNames, itemNames, log }) {
  const quests = {}
  let withClientText = 0
  let withTargets = 0
  for (const entry of entries) {
    const client = clientQuests.get(entry.Id)
    const objectives = []
    for (const target of entry.Targets ?? []) {
      if (!target.Mob) continue
      const name = mobNames.get(target.Mob) ?? titleCase(String(target.Mob))
      const objective = { type: "kill", mob: target.Mob, name, count: target.Count ?? 1 }
      if (target.Location) objective.map = target.Location
      objective.text = `Defeat ${objective.count} x ${name}${target.Location ? ` on ${target.Location}` : ""}.`
      objectives.push(objective)
    }
    for (const drop of entry.Drops ?? []) {
      if (!drop.Item) continue
      const name = itemNames.get(drop.Item) ?? titleCase(String(drop.Item))
      const count = drop.Count ?? 1
      const objective = { type: "collect", item: drop.Item, name, count }
      if (drop.Mob && drop.Mob !== 0) objective.mob = drop.Mob
      const from = drop.Mob && drop.Mob !== 0 ? mobNames.get(drop.Mob) ?? titleCase(String(drop.Mob)) : null
      objective.text = `Collect ${count} x ${name}${from ? ` from ${from}` : ""}.`
      objectives.push(objective)
    }
    const title = plainText(client?.title || String(entry.Title ?? "")).trim() || `Quest ${entry.Id}`
    let summary = client?.description ?? []
    if (summary.length) withClientText++
    else summary = objectives.length ? objectives.map(objective => objective.text) : [`${sentenceCase(title)}.`]
    if (objectives.length) withTargets++
    const record = { title, summary, objectives }
    if (client?.brief) record.brief = client.brief
    if (entry.TimeLimit) record.timeLimit = String(entry.TimeLimit)
    quests[String(entry.Id)] = record
  }
  log?.(`Quests: ${entries.length} (${withClientText} with English client text, ${withTargets} with targets or drops)`)
  return { quests, withClientText, withTargets }
}
