// @ts-check
// Which maps a person is on, or a bot in a person's party: there the bots act at full speed, elsewhere they stay calm.

/**
 * Fills `humanMaps` anew. `names` are the bots' own names: whoever has another name is a person.
 * @param {import("./bot.mjs").Bot[]} bots
 * @param {Set<string>} names
 * @param {Set<string>} humanMaps
 */
export function findHumanMaps(bots, names, humanMaps) {
  humanMaps.clear()
  for (const bot of bots) {
    if (!bot.map || humanMaps.has(bot.map) || bot.session.idle) continue
    const members = bot.party?.members
    if (members) {
      let hasHumanMember = false
      for (const m of members instanceof Map ? members.values() : members) {
        if (m?.name && !names.has(m.name)) {
          hasHumanMember = true
          break
        }
      }
      if (hasHumanMember) {
        humanMaps.add(bot.map)
        continue
      }
    }
    for (const unit of bot.units.values()) {
      if (unit.kind === 0 && unit.id !== bot.accountId && unit.name && !names.has(unit.name)) {
        humanMaps.add(bot.map)
        break
      }
    }
  }
}
