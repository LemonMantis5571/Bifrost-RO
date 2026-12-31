// When the next part of the Skill Tree opens.
//
// The game server lets a character learn the skills of its job only after the points of the jobs before
// it have been spent: nine on the Novice's Basic Skill, then as many as the first job gave (the job level
// at which the character took its second job, less one), and so on for each job after that. Until then it
// does not list the later skills at all, and the tabs they are on stay closed.
//
// The levels at which a character changed job are known only to the server. Bifrost's own server tells
// them on request (rathena/npc/bifrost_skills.txt) in a line of this form:
//
//   bifrost:gates <novice> <second> <third> <fourth>
//
// <novice> is the number of points owed to the Novice's skills (0 for a job that never was a Novice). Each
// of the others is the job level at which the character took its second, third or fourth job, or "-" when
// its job has no such step. "bifrost:gates off" says the server holds no skills back.

export const gatesQuestion = { to: "npc:BifrostSkills", text: "gates" }
const prefix = "bifrost:gates"
const stepNames = ["second", "third", "fourth"]

/**
 * The gates in a line from the server, in the order they open: [{ opens, points }], where `opens` is
 * "first", "second", "third" or "fourth" (the job whose skills the gate holds back) and `points` is how
 * many have to be spent to pass it. Undefined when the line is not an answer about gates.
 */
export function parseGates(text) {
  const words = String(text).trim().split(/ +/)
  if (words[0] !== prefix) return undefined
  if (words[1] === "off") return []
  const gates = []
  if (Number(words[1]) > 0) gates.push({ opens: "first", points: Number(words[1]) })
  stepNames.forEach((opens, index) => {
    const level = words[2 + index]
    if (level === undefined || level === "-" || !Number.isFinite(Number(level))) return
    // A level the server does not know yet is 0 there, and it counts it as it counts any other: a gate of
    // "minus one" points, which holds nothing back.
    gates.push({ opens, points: Number(level) - 1 })
  })
  return gates
}

/**
 * The gate that is still closed after `spent` points: { opens, owed }, where `owed` is how many more
 * points have to be spent to pass it. Undefined when every gate is open.
 */
export function pointsOwed(gates, spent) {
  let left = spent
  for (const gate of gates) {
    if (left < gate.points) return { opens: gate.opens, owed: gate.points - left }
    left -= gate.points
  }
  return undefined
}

/**
 * The points a character has spent: the levels of its skills, leaving out the skills that cost no point
 * (those a quest gives). `skills` is what the server lists: [{ id, level }].
 */
export function pointsSpent(skills, isFree = (..._) => false) {
  let spent = 0
  for (const skill of skills) if (skill.level > 0 && !isFree(skill.id)) spent += skill.level
  return spent
}
