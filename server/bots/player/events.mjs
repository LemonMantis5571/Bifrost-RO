// @ts-check
// What a bot makes of each event of its session (client/map-events.mjs decodes them): it keeps what it was told and
// wakes when there is something to do at once. The kinds of event are in hears/; what they all go through is here, and
// the dialogues of NPCs.
import { between } from "../random.mjs"
import { readableChat } from "../social.mjs"
import { traceEvent } from "./trace.mjs"
import { battleground } from "./hears/battleground.mjs"
import { belongings } from "./hears/belongings.mjs"
import { company } from "./hears/company.mjs"
import { fight } from "./hears/fight.mjs"
import { own } from "./hears/own.mjs"
import { surroundings } from "./hears/surroundings.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** What a bot makes of each kind of event, by the event's name. @type {import("../bot.mjs").Hears} */
const heard = { ...own, ...surroundings, ...fight, ...belongings, ...company, ...battleground }

/** @param {Bot} bot */
export function hear(bot, event) {
  const { crew } = bot
  const now = Date.now()
  if (crew.telemetry && crew.activeHunt) traceEvent(bot, event, now)
  if (event.text?.includes?.("<ITEML>")) event = { ...event, text: readableChat(event.text, crew.combatData?.equipment?.items) }
  heard[event.type]?.(bot, event, now)
  if (bot.busyDialog && (event.type === "npcSay" || event.type === "npcNext" || event.type === "npcMenu" || event.type === "npcInput" || event.type === "npcClose" || event.type === "map" || event.type === "changeMap")) {
    bot.npcQueue.push(event)
    bot.npcWake?.()
  } else if (!bot.busyDialog && event.type === "npcClose" && bot.touchedNpc !== event.id) {
    // A close with no dialogue before it: rAthena's script end command sends one to the attached player
    // (script.cpp BUILDIN_FUNC(end)), so every kill that runs Bifrost's OnNPCKillEvent scripts (Rested EXP,
    // the Bounty Board) sends two. No window is open, so there is nothing to answer.
  } else if (!bot.busyDialog && (event.type === "npcSay" || event.type === "npcNext" || event.type === "npcMenu" || event.type === "npcClose")) {
    // A dialogue the bot did not open: an NPC that speaks to whoever walks by (an OnTouch area). rAthena
    // refuses every walk while it is open (pc_cant_act checks npc_id), and Geffen's Continental Messenger
    // (128,90, three cells around) held one bot after another for a minute on the way north. Read it through
    // and close it, as a player clicks past it.
    if (bot.touchedNpc !== event.id) {
      bot.touchedNpc = event.id
      if (crew.activeHunt) crew.trace("npc.touch", bot.plan.name, { map: bot.map, npc: bot.units.get(event.id)?.name ?? event.id })
    }
    const id = event.id
    if (event.type === "npcSay") {
      // Only marks the dialogue as open; its next, menu or close answer it.
    } else if (event.type === "npcNext") crew.later(() => bot.session.npcContinue(id), between(250, 600, bot.random))
    else if (event.type === "npcMenu") {
      bot.session.npcSelect(id, 255)
      bot.touchedNpc = undefined
    } else {
      bot.session.npcCancel(id)
      bot.touchedNpc = undefined
    }
  }
  if (crew.guilds && (event.type.startsWith("guild") || event.type === "message")) crew.guilds.onEvent(bot, event)
  for (const waiter of [...bot.waiters]) waiter(event)
}
