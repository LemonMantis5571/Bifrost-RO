// Native rAthena dialogue runs one exchange at a time. Never select a menu item the bot did not recognize.
import { setTimeout as sleep } from "node:timers/promises"

const between = (low, high, random) => low + random() * (high - low)

/** Talks to an NPC through Next/Menu/Input/Close steps using regex matchers and scripted inputs. */
export async function talkNpc(bot, stopped, npcId, matchers = [], { repeatLast = false, readDelay = false, inputs = [] } = {}) {
  if (bot.busyDialog) return { ok: false, text: "" }
  bot.busyDialog = true
  bot.npcQueue = []
  let transcript = ""
  let matcherIdx = 0
  let inputIdx = 0
  const nextEvent = (ms = 3500) => {
    if (bot.npcQueue.length) return Promise.resolve(bot.npcQueue.shift())
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        bot.npcWake = undefined
        resolve(undefined)
      }, ms)
      bot.npcWake = () => {
        clearTimeout(timer)
        bot.npcWake = undefined
        resolve(bot.npcQueue.shift())
      }
    })
  }
  try {
    bot.session.talkToNpc(npcId)
    // Only answers count towards the limit: a long story (Captain Janssen's runs to a dozen pages of
    // several lines each) sends far more lines of text than it asks for clicks.
    for (let step = 0, events = 0; step < (readDelay ? 120 : 40) && events < (readDelay ? 1200 : 400) && !stopped(); events++) {
      const event = await nextEvent(3500)
      if (!event) {
        bot.session.npcCancel(npcId)
        return { ok: false, text: transcript }
      }
      if (event.type === "npcSay") {
        transcript += ` ${event.text}`
        continue
      }
      step++
      if (event.type === "map" || event.type === "changeMap") return { ok: true, warped: true, text: transcript }
      if (event.type === "npcNext") {
        if (readDelay) await sleep(between(700, 1500, bot.random))
        if (stopped()) return { ok: false, text: transcript }
        bot.session.npcContinue(event.id)
        continue
      }
      if (event.type === "npcClose") {
        bot.session.npcCancel(event.id)
        return { ok: true, warped: false, text: transcript }
      }
      if (event.type === "npcInput") {
        const value = inputs[inputIdx++]
        if (value === undefined) {
          bot.session.npcCancel(event.id)
          return { ok: false, text: transcript }
        }
        if (readDelay) await sleep(between(300, 700, bot.random))
        if (stopped()) return { ok: false, text: transcript }
        bot.session.npcInput(event.id, event.kind, value)
        continue
      }
      if (event.type === "npcMenu") {
        const pattern = matchers[repeatLast ? Math.min(matcherIdx++, matchers.length - 1) : matcherIdx++]
        // rAthena select() counts only visible choices on the wire. The rudder has a leading blank.
        const choice = pattern ? event.options.filter(Boolean).findIndex(opt => pattern.test(opt)) : -1
        if (choice < 0) {
          bot.session.npcSelect(event.id, 255)
          return { ok: false, text: transcript }
        }
        bot.session.npcSelect(event.id, choice + 1)
      }
    }
    // Given up part way: close the dialogue, or the server keeps the bot in it.
    bot.session.npcCancel(npcId)
    return { ok: false, text: transcript }
  } finally {
    bot.busyDialog = false
    bot.npcWake = undefined
    bot.npcQueue = []
  }
}
