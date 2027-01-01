// One host process owns world configuration; bot workers publish separate snapshots and consume commands.
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { readSettings, writeWhole } from '../files.mjs'
export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code === 'ENOENT') return fallback; throw error }
}
/**
 * One of the world's own files, which a start cannot do without: a damaged one is set aside with a warning that names
 * it (readSettings), and the world goes on from `fallback`. A start would stop on it every time otherwise.
 */
export const readOwn = async (file, fallback) => await readSettings(file, { check: value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('it holds something else')
  return value
} }) ?? fallback
export const atomicJson = (file, value) => writeWhole(file, JSON.stringify(value))
// The snapshot of every bot (616 KB for 500 of them) is written only while somebody looks at it: each look leaves
// its time on `runtime.asked`, and the bots' process writes runtime.json while the last one is this recent
// (worker.mjs). Written every five seconds whether read or not, it came to ten gigabytes a day.
export const askedForMs = 30000
export const modifiedAt = async file => (await stat(file).catch(() => undefined))?.mtimeMs ?? 0
export function worldStore(root) {
  const folder = path.join(root, '.bifrost', 'world')
  const runtime = path.join(folder, 'runtime.json')
  let askedAt = 0
  let unansweredAt = 0
  let tail = Promise.resolve()
  let sequence=0
  return {
    folder,
    read: () => readOwn(path.join(folder, 'settings.json'), { version: 1, companions: {}, mods: {}, economy: { enabled: false, customersPerHour: 3 } }),
    update(change) {
      const next = tail.catch(() => {}).then(async () => {
        const data = await this.read()
        const result = await change(data)
        await atomicJson(path.join(folder, 'settings.json'), data)
        return result
      })
      tail = next
      return next
    },
    async command(command) {
      const id = randomUUID()
      await atomicJson(path.join(folder, 'inbox', `${id}.json`), { ...command, id, at: Date.now(), sequence: ++sequence })
      return id
    },
    // What the bots are doing, a few seconds old at most. The first look after a pause finds an old copy and waits
    // for the next, which the bots write within a second or two. When none comes they are not running, and the
    // looks of the next half minute take the old copy as it is.
    async snapshot({ waitMs = 3000 } = {}) {
      if (Date.now() - askedAt > 5000) {
        askedAt = Date.now()
        await mkdir(folder, { recursive: true })
        await writeFile(path.join(folder, 'runtime.asked'), '')
      }
      const fresh = async () => Date.now() - await modifiedAt(runtime) < 10000
      let current = await fresh()
      if (!current && await modifiedAt(runtime) && Date.now() - unansweredAt > askedForMs) {
        for (const until = Date.now() + waitMs; !current && Date.now() < until; current = await fresh()) await new Promise(resolve => setTimeout(resolve, 200))
        if (!current) unansweredAt = Date.now()
      }
      const snapshot = await readJson(runtime, { at: 0, bots: [], news: [] })
      // One the bots found unchanged keeps its text and gets a new date.
      return { ...snapshot, at: Math.max(snapshot.at, Math.floor(await modifiedAt(runtime))) }
    },
  }
}
export const owns = (entry, actor) => entry?.owner?.accountId === actor.accountId && entry?.owner?.characterId === actor.characterId
export function companionSettings(value = {}) {
  const out = {}
  for (const [key, choices] of Object.entries({ stance: ['balanced', 'aggressive', 'passive'], duty: ['class', 'tank', 'support', 'attacker'], movement: ['follow', 'stay', 'roam'] })) {
    if (value[key] !== undefined) { if (!choices.includes(value[key])) throw new Error(`Invalid ${key}`); out[key] = value[key] }
  }
  for (const key of ['healAt', 'restBelow', 'restUntil']) if (value[key] !== undefined) {
    if (!Number.isInteger(value[key]) || value[key] < 0 || value[key] > 100) throw new Error(`Invalid ${key}`)
    out[key] = value[key]
  }
  if (value.disabledSkills !== undefined) {
    if (!Array.isArray(value.disabledSkills) || value.disabledSkills.length > 200 || value.disabledSkills.some(id => !Number.isInteger(id) || id < 1 || id > 10000)) throw new Error('Invalid skill selection')
    out.disabledSkills = [...new Set(value.disabledSkills)]
  }
  if ((out.restBelow ?? 30) >= (out.restUntil ?? 90)) throw new Error('Rest recovery must exceed the resting threshold')
  return out
}
