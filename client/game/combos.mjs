// The combo window: while it is open the skill bar marks the skills that may follow the one that opened it, and one
// pressed too soon waits for it (client/combos.mjs). rAthena's skill_attack opens the window (ZC_COMBODELAY) before it
// shows the hit of the skill, so the window waits for the hit that comes with it.
import { comboGraceMs, nextInCombo } from "../combos.mjs"

/** How long a window waits for the hit of the skill that opened it. */
const comboPairMs = 250

/** @param {Pick<import("./types.d.ts").Parts, "state" | "comboGate" | "skillbar">} parts */
export function createCombos({ state, comboGate, skillbar }) {
  // The last skill the character was seen to use: the one a combo window follows.
  let lastOwnSkill = 0
  // A combo window that arrived before the hit of the skill that opened it.
  let pendingCombo
  // The follower may be used from the end of the delay until comboGraceMs later; one pressed sooner waits for it.
  function openCombo(skills, delay) {
    comboGate.open(skills, delay)
    skillbar.showCombo(skills, delay + comboGraceMs)
  }
  function ownHit(event) {
    if (event.source !== state.accountId || !event.skill) return
    lastOwnSkill = event.skill
    if (!pendingCombo) return
    clearTimeout(pendingCombo.timer)
    openCombo(nextInCombo(event.skill), pendingCombo.delay - (performance.now() - pendingCombo.at))
    pendingCombo = undefined
  }

  return {
    attack: ownHit,
    skillEffect: ownHit,
    comboDelay(event) {
      if (event.id !== state.accountId) return
      clearTimeout(pendingCombo?.timer)
      // A hit that never comes leaves the last skill seen as the one the window follows.
      pendingCombo = {
        delay: event.delay, at: performance.now(),
        timer: setTimeout(() => { pendingCombo = undefined; openCombo(nextInCombo(lastOwnSkill), event.delay - comboPairMs) }, comboPairMs),
      }
    },
  }
}
