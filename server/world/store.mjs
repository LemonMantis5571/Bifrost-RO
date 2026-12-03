// One host process owns world configuration; bot workers publish separate snapshots and consume commands.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code === 'ENOENT') return fallback; throw error }
}
export async function atomicJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 })
  await rename(temporary, file)
}
export function worldStore(root) {
  const folder = path.join(root, '.bifrost', 'world')
  let tail = Promise.resolve()
  let sequence=0
  return {
    folder,
    read: () => readJson(path.join(folder, 'settings.json'), { version: 1, companions: {}, mods: {}, economy: { enabled: false, customersPerHour: 3 } }),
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
    snapshot: () => readJson(path.join(folder, 'runtime.json'), { at: 0, bots: [], news: [] }),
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
