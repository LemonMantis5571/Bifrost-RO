// A plan for spending skill points. The player marks the levels they want, sees what the plan costs and
// what it opens up, and only then applies it: nothing is sent to the server before that, and until then
// any of it can be taken back. A skill point, once spent, stays spent.
//
// The plan is the list of skill ids in the order their "+" was clicked. That is also the order the
// points are sent in, so a skill that needs another is always asked for after what it needs.
//
// `skillOf(id)` gives a skill as the tree has it: { id, max, requires: [{ id, level }] }.
// `nowOf(id)` gives it as the server has it: { level, upgradable } (upgradable: the server would raise it now).

/** How many planned levels each skill has: Map of skill id to count. */
export function plannedLevels(plan) {
  const counts = new Map()
  for (const id of plan) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}

// Whether a skill has what it needs first, counting the levels planned so far.
function needsMet(skill, counts, nowOf) {
  return (skill?.requires ?? []).every(need => nowOf(need.id).level + (counts.get(need.id) ?? 0) >= need.level)
}

/** Whether one more level of `skill` can be planned with `points` skill points to spend. */
export function canPlan(skill, plan, points, nowOf) {
  if (plan.length >= points) return false
  const counts = plannedLevels(plan)
  const now = nowOf(skill.id)
  const planned = counts.get(skill.id) ?? 0
  if (now.level + planned >= skill.max) return false
  // The server knows rules the tree does not spell out (points owed to an earlier job). A skill it would
  // raise now can be planned, and so can more levels of one already in the plan; a skill it would not
  // raise becomes plannable when the plan gives it what the tree says it needs.
  if (now.upgradable || planned > 0) return true
  return (skill.requires ?? []).length > 0 && needsMet(skill, counts, nowOf)
}

/**
 * The plan without the last planned level of a skill. First levels of other skills that only the removed
 * level made possible are taken out as well, so that what is left can still be applied in its order.
 */
export function unplan(plan, id, skillOf, nowOf) {
  const last = plan.lastIndexOf(id)
  if (last < 0) return plan
  const kept = []
  const counts = new Map()
  plan.forEach((skill, index) => {
    if (index === last) return
    const planned = counts.get(skill) ?? 0
    const now = nowOf(skill)
    // A first level the server would not give by itself stands on what the plan holds before it.
    const first = now.level + planned === 0 && !now.upgradable
    if (first && !needsMet(skillOf(skill), counts, nowOf)) return
    kept.push(skill)
    counts.set(skill, planned + 1)
  })
  return kept
}
