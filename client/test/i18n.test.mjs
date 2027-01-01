import assert from "node:assert/strict"
import { test } from "node:test"
import { Locale, shortMap } from "../i18n.mjs"

const files = {
  skills: { 1: { id: 1, name: "Basic Skill", maxLevel: 9, description: ["Enables basic skills."], icon: "ui/item/nv_basic.bmp" } },
  skilltree: {
    0: { id: 0, key: "Novice", name: "Novice", skills: [
      { id: 1, maxLevel: 9, requires: [], slot: 0 },
      { id: 142, maxLevel: 1, requires: [], slot: 7 },
    ] },
    // A second job, and the transcendent job that grew from it: its one skill sits in a gap of the grid.
    7: { id: 7, key: "Knight", name: "Knight", skills: [
      { id: 1, maxLevel: 9, requires: [], inheritedFrom: "Novice" },
      { id: 55, maxLevel: 10, requires: [], slot: 0 },
      { id: 56, maxLevel: 10, requires: [], slot: 2 },
    ] },
    4008: { id: 4008, key: "Lord_Knight", name: "Lord Knight", skills: [
      { id: 1, maxLevel: 9, requires: [], inheritedFrom: "Novice" },
      { id: 55, maxLevel: 10, requires: [], inheritedFrom: "Knight" },
      { id: 56, maxLevel: 10, requires: [], inheritedFrom: "Knight" },
      { id: 355, maxLevel: 5, requires: [], slot: 1 },
    ] },
    4054: { id: 4054, key: "Rune_Knight", name: "Rune Knight", skills: [
      { id: 55, maxLevel: 10, requires: [], inheritedFrom: "Knight" },
      { id: 2001, maxLevel: 5, requires: [], slot: 0 },
      { id: 2002, maxLevel: 5, requires: [] },
    ] },
    1: { id: 1, key: "Swordman", name: "Swordman", skills: [
      { id: 1, maxLevel: 9, requires: [], inheritedFrom: "Novice" },
      { id: 2, maxLevel: 10, requires: [] },
    ] },
  },
  jobs: {
    1: {
      id: 1, name: "Swordman", bodySprite: { male: "a/b", female: "a/c" },
      equipmentSprite: { male: { weapon: "human/sword/sword_m", shield: "shield/sword/sword_m", robe: "m/sword_m" }, female: null },
    },
  },
  appearance: {
    hairStyles: {},
    equipment: {
      weapons: { 1: "_dagger", 2: "_sword", 31: "_1207" }, weaponBase: { 31: 1 }, shields: { 1: "_guard" }, numberedShield: "_shield",
      accessories: { 17: "_ribbon" }, accessoryFolder: { male: "acc/m/m", female: "acc/f/f" }, robes: { 1: "angelwings" }, robeFolder: "robe",
    },
  },
  entities: { 1002: { kind: "monster", sprite: "m/poring" } },
  maps: { prontera: "Prontera City" },
  sound: { music: { prontera: "bgm/08.mp3" }, title: "bgm/01.mp3" },
  status: { 10: { id: 10, key: "EFST_BLESSING", name: "Blessing", description: ["Effect of the skill Blessing."], icon: "effect/blessing.tga" }, 35: { id: 35, key: "EFST_WEIGHTOVER50", name: "Weight Over 50", description: [] } },
  server: { storages: 9 },
  warps: { prontera: [[156, 22, "prt_fild08"], [22, 203, "prt_fild05"]] },
  skillfx: { 5372: { ground: "conflagration/conflagration", sound: "effect/em_conflagration", element: "fire" } },
  messages: { table: ["Do you agree?", "usable only when card is put on", ""], server: { 1: "This is only available while a cart is mounted.", 1862: "You must wait %d more seconds before you can use this." } },
  quests: { 1100: { title: "Soloing the Sphinx Dungeon!", summary: ["Hunt 20 Zerom."] } },
  "items/index": { chunkSize: 1000, chunks: { 0: 1, 1: 1, 2: 1 } },
  "items/0": { 501: { id: 501, name: "Red Potion", description: ["Heals HP."], icon: "ui/item/red.bmp" } },
  "items/1": { 1201: { id: 1201, name: "Knife", view: 1 }, 1219: { id: 1219, name: "Gladius", view: 31 } },
  "items/2": { 2101: { id: 2101, name: "Guard", view: 1 } },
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
  assert.equal(locale.mapName("prt_fild08"), "Unnamed map (prt_fild08)")
  assert.equal(locale.message(0), "Do you agree?")
  assert.match(locale.message(5000), /no English text/)
  assert.equal(locale.quest(1100).title, "Soloing the Sphinx Dungeon!")
  assert.equal(locale.quest(7).title, "Quest #7")
})

test("server messages beat the client table, fill in their number and never come back empty", async t => {
  const { locale } = await load(t)
  assert.equal(locale.message(1), "This is only available while a cart is mounted.")
  assert.equal(locale.message(1862, 7), "You must wait 7 more seconds before you can use this.")
  assert.equal(locale.message(1862), "You must wait %d more seconds before you can use this.")
  assert.match(locale.message(2), /number 2\b.*no English text/)
  assert.match(locale.message(1923), /number 1923\b.*no English text/)
})

test("the skill tree is grouped by the job a skill is inherited from, Novice first", async t => {
  const { locale } = await load(t)
  const tabs = locale.skillTree(1, [1, 77])
  assert.deepEqual(tabs.map(tab => tab.name), ["Novice", "Swordman", "Other"])
  assert.deepEqual(tabs[1].skills.map(skill => skill.id), [2])
  assert.deepEqual(tabs[2].skills.map(skill => skill.id), [77])
})

test("a skill of an earlier job keeps the place that job's own tree gives it", async t => {
  const { locale } = await load(t)
  const [novice, swordman] = locale.skillTree(1, [])
  assert.deepEqual(novice.skills.map(skill => [skill.id, skill.slot]), [[1, 0]])
  assert.equal(swordman.skills[0].slot, undefined)
  // The Novice's own tree has both its skills in their places.
  assert.deepEqual(locale.skillTree(0, [])[0].skills.map(skill => skill.slot), [0, 7])
})

test("a transcendent job shares its tab with the job it grew from", async t => {
  const { locale } = await load(t)
  // The Lord Knight's skill has its place in a gap of the Knight's grid: one tab, named after the later job.
  const lord = locale.skillTree(4008, [])
  assert.deepEqual(lord.map(tab => tab.name), ["Novice", "Lord Knight"])
  assert.deepEqual(lord[1].skills.map(skill => [skill.id, skill.slot]), [[55, 0], [56, 2], [355, 1]])
  // A third job has a grid of its own (its places are the Knight's over again), and a job whose skills
  // have no places at all keeps to itself too.
  assert.deepEqual(locale.skillTree(4054, []).map(tab => [tab.name, tab.skills.length]), [["Knight", 1], ["Rune Knight", 2]])
  assert.deepEqual(locale.skillTree(7, []).map(tab => tab.name), ["Novice", "Knight"])
  // Skills the server names that the tree lacks stay apart.
  assert.deepEqual(locale.skillTree(4008, [77]).map(tab => tab.name), ["Novice", "Lord Knight", "Other"])
})

test("the portals of a map come from the host's table", async t => {
  const { locale } = await load(t)
  assert.deepEqual(locale.warps("prontera"), [[156, 22, "prt_fild08"], [22, 203, "prt_fild05"]])
  assert.deepEqual(locale.warps("nowhere"), [])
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

// A file that failed once was never asked for again: its items stayed unknown, and could not be dropped or stored, until
// the page was loaded anew.
test("an item file that could not be fetched is asked for again a little later", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { locale } = await load(t)
  const working = globalThis.fetch
  let tries = 0
  for (const failure of [async () => { throw new TypeError("Failed to fetch") }, async () => ({ ok: false, status: 503 })]) {
    globalThis.fetch = async () => { tries++; return failure() }
    await locale.prepareItems([501])
    await locale.prepareItems([501])
    t.mock.timers.tick(60000)
  }
  assert.equal(tries, 2)
  assert.equal(locale.item(501).name, "Unknown Item #501")
  globalThis.fetch = working
  await locale.prepareItems([501])
  assert.equal(locale.item(501).name, "Red Potion")
})

test("what a player wears is found by view id, with the plain weapon of its kind as a fallback", async t => {
  const { locale } = await load(t)
  const look = { job: 1, weapon: 31, shield: 28945, headTop: 17, headMid: 0, headBottom: 999, robe: 1 }
  assert.deepEqual(locale.equipmentSprites(look, "male"), {
    weapon: ["human/sword/sword_m_1207", "human/sword/sword_m_dagger"],
    shield: ["shield/sword/sword_m_28945_shield"],
    headTop: ["acc/m/m_ribbon"],
    robe: ["robe/angelwings/m/sword_m"],
  })
  assert.deepEqual(locale.equipmentSprites({ ...look, shield: 1, weapon: 2 }, "male").shield, ["shield/sword/sword_m_guard"])
  // The map server names weapons and shields by item id.
  await locale.prepareItems([1201, 1219, 2101])
  const byItem = locale.equipmentSprites({ ...look, weapon: 1219, shield: 2101 }, "male")
  assert.deepEqual([byItem.weapon, byItem.shield], [["human/sword/sword_m_1207", "human/sword/sword_m_dagger"], ["shield/sword/sword_m_guard"]])
  assert.deepEqual(locale.equipmentSprites({ ...look, weapon: 1201 }, "male").weapon, ["human/sword/sword_m_dagger"])
  // A job without sprites for this gender, or an unknown job, wears nothing rather than failing.
  assert.deepEqual(locale.equipmentSprites(look, "female"), {})
  assert.deepEqual(locale.equipmentSprites({ ...look, job: 77 }, "male"), {})
})

test("a map names its music, and a weapon's kind is found from its item or view id", async t => {
  const { locale } = await load(t)
  assert.equal(locale.music("prontera.gat"), "bgm/08.mp3")
  assert.equal(locale.music("Prontera"), "bgm/08.mp3")
  assert.equal(locale.music("prt_fild08"), undefined)
  assert.equal(locale.titleMusic, "bgm/01.mp3")
  await locale.prepareItems([1201, 1219])
  assert.equal(locale.weaponKind(1201), 1) // a Knife is a dagger
  assert.equal(locale.weaponKind(1219), 1) // a Gladius has its own sprite, and is still a dagger
  assert.equal(locale.weaponKind(2), 2) // a view id as it is
  assert.equal(locale.weaponKind(0), 0)
  assert.equal(locale.weaponKind(undefined), 0)
})

test("a status has a name and, when the game has one, a picture; the server says how many storages there are", async t => {
  const { locale } = await load(t)
  assert.deepEqual(locale.status(10), { id: 10, key: "EFST_BLESSING", name: "Blessing", short: "Bless", debuff: false, description: ["Effect of the skill Blessing."], icon: "data/texture/effect/blessing.tga" })
  assert.equal(locale.status(35).icon, undefined)
  assert.equal(locale.status(4242).name, "Status 4242")
  assert.equal(locale.storages, 9)
  assert.deepEqual(locale.skillEffects[5372], { ground: "conflagration/conflagration", sound: "effect/em_conflagration", element: "fire" })
})

test("a map's short name drops what follows the comma", () => {
  assert.equal(shortMap("Prontera City, Capital of Rune-Midgard"), "Prontera City")
  assert.equal(shortMap("Payon Cave"), "Payon Cave")
  assert.equal(shortMap(undefined), "")
})

test("entities whose original models are .gr2 (Flavius Guardians, Emperium, Treasure Chests) get 2D sprite fallbacks", async t => {
  files.entities[1949] = { kind: "monster", sprite: null, name: "Camp Guardian", level: 90, hp: 50000 }
  files.entities[1950] = { kind: "monster", sprite: null, name: "Camp Guardian", level: 90, hp: 50000 }
  files.entities[1288] = { kind: "monster", sprite: null, name: "Emperium", level: 90, hp: 68430 }
  t.after(() => { delete files.entities[1949]; delete files.entities[1950]; delete files.entities[1288] })
  const { locale } = await load(t)
  const mon = String.fromCodePoint(0xbaac, 0xc2a4, 0xd130)
  assert.equal(locale.entity(1949).sprite, `${mon}/khalitzburg`)
  assert.equal(locale.entity(1949).hp, 50000)
  assert.equal(locale.entity(1950).sprite, `${mon}/raydric_archer`)
  assert.equal(locale.entity(1288).sprite, `${mon}/s_empel_1`)
  assert.equal(locale.entity(1324).sprite, "npc/4_treasure_box")
  // The castles' flags (JT_GUILD_FLAG), which owners click to go back to their castle.
  assert.deepEqual(locale.entity(722), { kind: "npc", sprite: "npc/1_flag_lion" })
  // An explicit sprite from entities.json is always respected over the fallback.
  assert.equal(locale.entity(1002).sprite, "m/poring")
})

test("the emitters of a map are fetched by its name, and a map without them has none", async t => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  const asked = []
  globalThis.fetch = /** @type {any} */ (async url => {
    asked.push(url)
    return { ok: url.includes("tower"), status: 404, json: async () => ({ styles: [], emitters: [null] }) }
  })
  const { Locale } = await import("../i18n.mjs")
  const locale = new Locale("/locale/t/en/", {}, {}, "?v=1")
  assert.deepEqual(await locale.emitters("1@tower"), { styles: [], emitters: [null] })
  assert.deepEqual(await locale.emitters("geffen"), {})
  assert.deepEqual(asked, ["/locale/t/en/emitters/1%40tower.json?v=1", "/locale/t/en/emitters/geffen.json?v=1"])
})
