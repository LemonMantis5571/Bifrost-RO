// Which skill may follow which in a combo. rAthena's skill_combo (skill.cpp) opens the combo window after each
// of these skills, and skill_check_condition_castbegin lets a follower through only while SC_COMBO holds the
// skill named here; the Pre-Renewal rules (Tiger Knuckle Fist after Chain Crush Combo too) are the ones kept.
// The client is told only how long the window stays open (ZC_COMBODELAY), so the skill that opened it is the
// last one the character was seen to use.

const tripleAttack = 263
const chainCombo = 272
const comboFinish = 273
const asuraStrike = 271
const tigerKnuckleFist = 370
const chainCrushCombo = 371
const doubleStrafe = 46
const beastStrafing = 499

export const comboFollowers = new Map([
  [tripleAttack, [chainCombo]],
  [chainCombo, [comboFinish]],
  [comboFinish, [tigerKnuckleFist, chainCrushCombo, asuraStrike]],
  [tigerKnuckleFist, [chainCrushCombo]],
  [chainCrushCombo, [asuraStrike, tigerKnuckleFist]],
  // A Hunter's Beast Strafing follows Double Strafe (skill_combo gives it 2 seconds).
  [doubleStrafe, [beastStrafing]],
])

/** The skills that may follow `skill` while a combo window is open; none for a skill that opens no combo. */
export function nextInCombo(skill) {
  return comboFollowers.get(skill) ?? []
}

// rAthena's ZC_COMBODELAY tells how long until the character may act again (canact_tick), and SC_COMBO lasts
// that long plus 300 ms * combo_delay_rate (status.cpp, SC_COMBO). clif_parse_UseSkillToId refuses a skill
// that arrives before canact_tick, and it says so only when display_skill_fail allows it, so a follower pressed
// early would be lost. The gate keeps such a press and sends it when the window opens.
export const comboGraceMs = 300

export function createComboGate({ now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout } = {}) {
  let followers = new Set()
  let opensAt = 0
  let timer
  return {
    /** A combo window for `skills` opens `delay` ms from now. */
    open(skills, delay) {
      cancel(timer)
      timer = undefined
      followers = new Set(skills)
      opensAt = now() + Math.max(0, delay)
    },
    /** Keeps `send` for when the window opens if `skill` follows and was pressed too early; true if kept. */
    hold(skill, send) {
      const wait = opensAt - now()
      if (!followers.has(skill) || wait <= 0) return false
      cancel(timer)
      timer = schedule(() => { timer = undefined; send() }, wait)
      return true
    },
  }
}
