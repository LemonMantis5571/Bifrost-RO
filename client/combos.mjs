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
