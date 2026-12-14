// Persistent motives and observed memories give bots continuity without generating dialogue on every tick.
// A bounded utility decision runs every few minutes; combat continues to use the existing native rules.
const hash = text => [...text].reduce((n, c) => (Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0), 2166136261)
const aspirations = ['explore', 'collect', 'help', 'prosper', 'hunt']
export function createLife(name, saved = {}) {
  const seed = hash(name)
  return { temperament: ['patient', 'curious', 'bold', 'sociable'][seed % 4], aspiration: aspirations[(seed >>> 3) % aspirations.length],
    energy: 0.6 + (seed % 30) / 100, confidence: 0.5, goal: 'settle', goalUntil: 0, memories: [], relationships: {}, visits: {}, ...saved }
}
export function remember(life, event, now = Date.now()) {
  if (!event || !['helped', 'rescued', 'party', 'died', 'quest', 'discovery', 'trade', 'boss', 'rival', 'expedition'].includes(event.kind)) return
  const last = life.memories.at(-1)
  if (last?.kind === event.kind && last?.who === (event.who ?? '') && now - last.at < 30000) return
  life.memories.push({ kind: event.kind, who: String(event.who ?? '').slice(0, 24), map: String(event.map ?? '').slice(0, 24), at: now })
  life.memories = life.memories.slice(-32)
  if (event.who) {
    const key = String(event.who).slice(0, 24)
    const prior = life.relationships[key]
    const delta = ({ rescued: 3, expedition: 2, rival: -3 })[event.kind] ?? 1
    const trust = Math.max(-10, Math.min(10, (prior?.trust ?? 0) + delta))
    if (key === "__proto__") return
    life.relationships[key] = { trust, seen: now, bond: trust <= -3 ? "rival" : trust >= 8 ? "loyal" : trust >= 4 ? "friend" : "acquaintance" }
    const ranked = Object.entries(life.relationships).sort((a,b) => b[1].seen-a[1].seen).slice(0,24)
    life.relationships = Object.fromEntries(ranked)
  }
  if (event.kind === 'died') life.confidence = Math.max(0.1, life.confidence - 0.15)
  if (event.kind === 'quest' || event.kind === 'boss') life.confidence = Math.min(1, life.confidence + 0.1)
}
export function chooseLifeGoal(life, context, now = Date.now()) {
  if (life.goalUntil > now) return life.goal
  const hour = new Date(now).getUTCHours()
  const phase = (hash(context.name) % 7 + hour) % 12
  life.energy = Math.max(0, Math.min(1, life.energy + (context.resting ? 0.16 : -0.035)))
  const scores = { hunt: 0.4 + life.confidence * 0.3, help: context.inTown ? 0.25 : 0.05,
    explore: 0.2, rest: (1-life.energy)*0.8 + (phase === 0 ? 0.3 : 0), market: context.bagFull ? 1 : 0.2,
    story: context.canQuest ? 0.55 : -1 }
  const preferred = { explore: 'explore', collect: 'story', help: 'help', prosper: 'market', hunt: 'hunt' }[life.aspiration]
  scores[preferred] += 0.4
  if(scores[life.goal]!==undefined&&!context.bagFull)scores[life.goal]-=0.45
  life.goal = Object.keys(scores).sort((a,b) => scores[b]-scores[a])[0]
  life.goalUntil = now + 90000 + hash(context.name + String(Math.floor(now/120000))) % 180000
  return life.goal
}
export function memoryGreeting(life, name) {
  const bond = life.relationships[name]?.bond
  if (bond === "rival") return `${name}, I remember our last fight. Ready for a rematch?`
  const journey = life.memories.findLast(m => m.who === name && m.kind === "expedition")
  if (journey && (bond === "friend" || bond === "loyal")) return `${name}! Remember our run in ${journey.map}? Count me in.`
  const memory = life.memories.findLast(item => item.who === name && ['rescued','quest','party','trade'].includes(item.kind))
  if (!memory) return undefined
  if (memory.kind === 'rescued') return `${name}, good to see you. I remember that rescue in ${memory.map}.`
  if (memory.kind === 'trade') return `${name}! Thanks again for the supplies.`
  return `${name}, shall we travel together again?`
}
