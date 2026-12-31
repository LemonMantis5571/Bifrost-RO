// @ts-check
// A bot's turn for its guild: on its way to a castle, in the War of Emperium, and its first days in a new guild.
import { decideAction, decideSurvival } from "../combat.mjs"
import { distance } from "../navigation.mjs"
import { emperiumId } from "../siege.mjs"
import { combatContext, executeAction, tickHomunculus } from "./actions.mjs"
import { travelStep } from "./travelling.mjs"
import { walkToward } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function resetGuild(bot) {
  bot.guildId = 0
  bot.guildMaster = false
  bot.guildRivals = undefined
  bot.guildSize = undefined
  bot.guildPoints = undefined
  bot.guildRefresh = 0
  bot.approved = false
  bot.guildOrder = undefined
  bot.guildAllies = new Set()
  bot.guildName = undefined
  bot.guildEmblem = undefined
  bot.knownRelations = undefined
  bot.lastCampaign = undefined
}

/**
 * Guild orders take priority over party following, and survive a respawn until cancelled or dismissed.
 * @param {Bot} bot
 */
export async function guildTick(bot) {
  const now = Date.now(), order = bot.guildOrder
  if (order.automatic && (bot.companion?.owner || bot.companion?.pending || bot.party)) {
    bot.campaignOrder(undefined)
    return
  }
  if (order.automatic && bot.dead) {
    if (now - bot.deadSince >= 4000) bot.session.respawn()
    return bot.pause(1000)
  }
  if (!bot.position) return bot.pause(500)
  const traveling = bot.map !== order.map || order.action === "retreat"
  const context = combatContext(bot, now, bot.position)
  if (order.action === "retreat") context.stance = "passive"
  const survival = decideSurvival({ ...context, traveling })
  if (survival) {
    executeAction(bot, survival, now)
    return bot.pause(500)
  }
  if (bot.dead || now < bot.castingUntil) return bot.pause(500)
  if (bot.map !== order.map) {
    const going = await travelStep(bot, order.map, now)
    // Niflheim without a Butterfly Wing, for one: no way leads out, and the bot stood still for the whole war.
    // It goes on with its own life there instead, until it is on another map (guilds.mjs).
    if (!going && order.automatic && bot.route && !bot.route.step) {
      bot.stranded = bot.map
      bot.campaignOrder(undefined)
    }
    return bot.pause(650)
  }
  // Fight in the current room before moving onward. Retreat skips attacks, while rally and defend
  // keep combat near the ordered point instead of chasing enemies around the castle.
  const atGoal = distance(bot.position, order.point) <= 6
  if (order.action !== "retreat" && (order.action === "siege" || atGoal)) {
    tickHomunculus(bot, now, order.point)
    const view = combatContext(bot, now, order.point)
    if (order.action !== "siege") {
      view.units = new Map([...view.units].filter(([, unit]) => unit.job !== emperiumId
        && (unit.kind !== 5 || (unit.position && distance(unit.position, order.point) <= 10))))
    }
    const action = decideAction(view)
    if (action) {
      executeAction(bot, action, now)
      return bot.pause(450)
    }
  }
  if (!atGoal) walkToward(bot, order.point)
  return bot.pause(650)
}
