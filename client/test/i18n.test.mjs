import assert from "node:assert/strict"
import { test } from "node:test"
import { Locale } from "../i18n.mjs"

const files = {
  skills: { 1: { id: 1, name: "Basic Skill", maxLevel: 9, description: ["Enables basic skills."], icon: "ui/item/nv_basic.bmp" } },
  skilltree: {
    1: { id: 1, name: "Swordman", skills: [
      { id: 1, maxLevel: 9, requires: [], inheritedFrom: "Novice" },
      { id: 2, maxLevel: 10, requires: [] },
    ] },
  },
  jobs: { 1: { id: 1, name: "Swordman", bodySprite: { male: "a/b", female: "a/c" } } },
  entities: { 1002: { kind: "monster", sprite: "m/poring" } },
  maps: { prontera: "Prontera City" },
  messages: { table: ["Do you agree?"] },
  quests: { 1100: { title: "Soloing the Sphinx Dungeon!", summary: ["Hunt 20 Zerom."] } },
  "items/index": { chunkSize: 1000, chunks: { 0: 1 } },
  "items/0": { 501: { id: 501, name: "Red Potion", description: ["Heals HP."], icon: "ui/item/red.bmp" } },
}

async function load(t) {
  const requested = []
  const original = globalThis.fetch
  globalThis.fetch = async url => {
    const name = String(url).replace("/locale/token/en/", "").replace(/\.json$/, "")
    requested.push(name)
    return name in files ? { ok: true, json: async () => files[name] } : { ok: false }
  }
  t.after(() => { globalThis.fetch = original })
  return { locale: await Locale.load("token"), requested }
}

test("skills, jobs, maps and messages come from the English tables", async t => {
  const { locale } = await load(t)
  assert.equal(locale.skill(1).name, "Basic Skill")
  assert.equal(locale.skill(1).icon, "data/texture/ui/item/nv_basic.bmp")
  assert.equal(locale.skill(99999).name, "Skill 99999")
  assert.equal(locale.jobName(1), "Swordman")
  assert.equal(locale.jobName(5), "Job 5")
  assert.equal(locale.mapName("prontera.gat"), "Prontera City")
  assert.equal(locale.mapName("prt_fild08"), "Prt Fild08")
  assert.equal(locale.message(0), "Do you agree?")
  assert.match(locale.message(5000), /no English text/)
  assert.equal(locale.quest(1100).title, "Soloing the Sphinx Dungeon!")
  assert.equal(locale.quest(7).title, "Quest #7")
})

test("the skill tree is grouped by the job a skill is inherited from, Novice first", async t => {
  const { locale } = await load(t)
  const tabs = locale.skillTree(1, [1, 77])
  assert.deepEqual(tabs.map(tab => tab.name), ["Novice", "Swordman", "Other"])
  assert.deepEqual(tabs[1].skills.map(skill => skill.id), [2])
  assert.deepEqual(tabs[2].skills.map(skill => skill.id), [77])
})

test("items are fetched one chunk at a time and unknown ids stay readable", async t => {
  const { locale, requested } = await load(t)
  await locale.prepareItems([501, 502])
  await locale.prepareItems([501])
  assert.equal(requested.filter(name => name === "items/0").length, 1)
  assert.equal(locale.item(501).name, "Red Potion")
  assert.equal(locale.item(501).icon, "data/texture/ui/item/red.bmp")
  assert.equal(locale.item(31000).name, "Unknown Item #31000")
})
