// @ts-check
// Battleground news for the host's terminal, gathered over a few seconds so that a whole team is one line.
import { queueForMap } from "./battle.mjs"

/** @param {(line: string) => void} log */
export function createBattleNews(log) {
  const battleNews = new Map()
  const reportBattle = (key, line) => {
    const entry = battleNews.get(key) ?? { names: new Set(), timer: undefined }
    battleNews.set(key, entry)
    return name => {
      entry.names.add(name)
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        const said = line(entry.names.size)
        if (said) log(said)
        entry.names.clear()
      }, 4000)
      entry.timer.unref?.()
    }
  }
  // A bot that only took another's turn in a line is not news.
  const queuedNews = new Map()
  const queuedFor = name => {
    if (!queuedNews.has(name)) queuedNews.set(name, reportBattle(`queued:${name}`, count => (count > 1 ? `${count} battleground bots are waiting in the ${name} queue.` : undefined)))
    return queuedNews.get(name)
  }
  // The score of each match, said once however many bots see it (KVM: how many of each side still stand).
  let lastScore = ""
  const scoreNews = (map, lion, eagle) => {
    const line = `${map}: Guillaume ${lion}, Croix ${eagle}.`
    if (line !== lastScore) log(line)
    lastScore = line
  }
  const enteredNews = new Map()
  const enteredFor = map => {
    if (!enteredNews.has(map)) enteredNews.set(map, reportBattle(`entered:${map}`, count => `${count} battleground bot${count === 1 ? "" : "s"} went into ${queueForMap(map)?.name ?? "the battle"} on ${map}.`))
    return enteredNews.get(map)
  }

  return { queuedFor, enteredFor, scoreNews }
}
