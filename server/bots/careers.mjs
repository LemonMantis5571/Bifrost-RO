// @ts-check
// Bifrost apprentices train on real monsters. Only the map server may advance a job or reset levels.
const names = new Map([[0, "Novice"], [1, "Swordsman"], [6, "Thief"], [7, "Knight"], [12, "Assassin"],
  [4001, "High Novice"], [4002, "High Swordsman"], [4007, "High Thief"], [4008, "Lord Knight"], [4013, "Assassin Cross"]])

export function careerJob(plan, id, template) {
  if (!plan.career || !names.has(id)) return template
  return { ...template, id, name: names.get(id), archetype: id === 7 || id === 4008 ? "tank" : "melee" }
}

// Bifrost's Job Master in bifrost_progression.txt sets the same job and rebirth milestones.
export function promotion(id, base, job, path) {
  if ([0, 4001].includes(id) && job >= 10) return path === "Assassin" ? "thief" : "sword"
  if ([1, 6, 4002, 4007].includes(id) && job >= 40) return "advance"
  if ([7, 12].includes(id) && base >= 99 && job >= 50) return "rebirth"
}

export function trainingGround(level, zones) {
  const target = Math.max(3, level - 6)
  return zones.filter(zone => zone.kind === "field" && zone.level <= target && /^(prt|gef|pay|moc|mjolnir|cmd|ein)_/.test(zone.map))
    .sort((a, b) => b.level - a.level)[0]
}

// Pre-Renewal costs and skill prerequisites come from db/pre-re/skill_tree.yml. The server
// confirms each spend with status and skill updates before the bot considers another.
export function train(bot, now) {
  if (!bot.plan.career || bot.dead || bot.companion?.owner || bot.companion?.pending || bot.party || bot.guildOrder ||
    bot.busyDialog || now < bot.enteredMapAt + 3000 || now < (bot.trainAt ?? 0)) return
  bot.trainAt = now + 1400
  const id = bot.job.id
  const next = promotion(id, bot.plan.level, bot.jobLevel, bot.plan.job)
  const novice = id === 0 || id === 4001
  const basicPending = novice && bot.training?.skillPoints > 0 && (bot.learnedSkills.get(1) ?? 0) < 9
  if (next && !basicPending && now >= (bot.promotionAt ?? 0)) {
    bot.promotionAt = now + 15000
    bot.session.whisper("npc:BifrostCareers", next)
    return
  }
  const weights = bot.plan.career === "agile" ? { str: 8, dex: 5, agi: 9, vit: 3 } : { str: 9, dex: 5, vit: 8, agi: 5 }
  const stats = bot.training ?? {}
  const stat = Object.keys(weights).filter(k => stats[k] > 0 && stats[k] < 99 && stats.statusPoints >= 2 + Math.floor((stats[k] - 1) / 10))
    .sort((a, b) => stats[a] / weights[a] - stats[b] / weights[b])[0]
  if (stat) bot.session.addStat(stat)
  if (stats.skillPoints > 0) {
    const tree = novice ? [[1, 9]] : bot.plan.job === "Assassin"
      ? [[48, 10], [49, 10], [50, 10], [51, 10], [52, 10], [132, 5], [133, 5], [134, 10], [136, 10]]
      : [[2, 10], [5, 10], [4, 10], [6, 10], [8, 10], [7, 10], [3, 10], [60, 10], [62, 10]]
    const skill = tree.find(([skill, level]) => (bot.learnedSkills.get(skill) ?? 0) < level)
    if (skill) bot.session.addSkillPoint(skill[0])
  }
  if (![...bot.inventory.values()].some(item => item.equipped & 2)) {
    const starter = [...bot.inventory.values()].find(item => item.id === 1201 && !item.favorite)
    if (starter) bot.session.equip(starter.index, 2)
  }
}
