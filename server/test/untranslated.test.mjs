// Untranslated client text: how a Korean or Japanese line is told from English, that every translation is plain
// English, and, with BIFROST_GAME_ASSETS set, that the install's English item and quest tables need no more.
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { openAssets } from "../assets.mjs"
import { itemInfoFiles, questInfoFiles } from "../locale/build.mjs"
import { itemTranslations } from "../locale/item-translations.mjs"
import { cleanItemLine, loadItemDatabase, readItemInfo } from "../locale/items.mjs"
import { questTranslations } from "../locale/quest-translations.mjs"
import { readQuestInfo, untranslated } from "../locale/quests.mjs"
import { clientLine, readDatabase } from "../locale/util.mjs"

const bytes = (...values) => Buffer.from(values).toString("latin1")
const korean = Buffer.from([0xb0, 0xed, 0xb4, 0xeb]).toString("latin1") // two Hangul syllables in CP949

test("single symbol bytes in front of English are dropped, not mistaken for Hangul", () => {
  assert.equal(clientLine(`${bytes(0x95)}Prevents ^663399Confusion^000000 status.`), "*Prevents Confusion status.")
  // 0x81 is undefined in Windows-1252 and used to turn the next letter into a Hangul syllable.
  assert.equal(clientLine(`${bytes(0x81)}Prevents ^663399Confusion^000000 status.`), "Prevents Confusion status.")
  assert.equal(clientLine(`The elephant${bytes(0x92)}s nose is long`), "The elephant's nose is long")
})

test("punctuation pairs and UTF-8 ellipses survive", () => {
  assert.equal(clientLine(`Once upon a time${bytes(0xa1, 0xa6)}`), "Once upon a time...")
  assert.equal(clientLine(`Once upon a time${bytes(0xe2, 0x80, 0xa6)}`), "Once upon a time...")
})

test("real Korean text is still refused so that a translation has to be supplied", () => {
  assert.equal(clientLine(korean), null)
  assert.equal(clientLine(`Shadowdecon 50${bytes(0xb0, 0xb3)}`), null)
})

test("every translation is plain English", () => {
  const lines = [...itemTranslations.values()].flatMap(map => [...map.values()]).filter(Boolean)
  lines.push(...questTranslations.values())
  assert.ok(lines.length > 100)
  for (const line of lines) assert.match(line, /^[\x20-\x7e]+$/, line)
})

// Synthetic client tables in the plain Lua form of iteminfo.lua and ongoingquests.lub; the strings are byte
// strings, as the game's own files are.
const luaBytes = source => Buffer.from(source, "latin1")
const itemTable = entries => luaBytes(`tbl = {\n${Object.entries(entries)
  .map(([id, lines]) => `  [${id}] = { identifiedDescriptionName = { ${lines.map(line => `"${line}"`).join(", ")} } },`)
  .join("\n")}\n}\n`)
const questTable = entries => luaBytes(`QuestInfoList = {\n${Object.entries(entries)
  .map(([id, { title, lines, summary }]) => `  [${id}] = { Title = "${title}", Description = { ${lines.map(line => `"${line}"`).join(", ")} }, Summary = "${summary}" },`)
  .join("\n")}\n}\n`)

test("a translation fills only a line the install cannot show", () => {
  // iRO's table has English of its own where ROenglishRE's had Korean (5566 line 0), and Korean where
  // ROenglishRE's had English (13202 line 4).
  const items = readItemInfo(itemTable({
    5566: ["Mask of Tiger Arhet."],
    13202: ["A bloody red bullet.", "Bleeds.", "No Ammo Case.", "Class : Bullet", `Weight : 0.2 Property : ${korean}`],
  }))
  assert.deepEqual(items.get(5566).description, ["Mask of Tiger Arhet."])
  assert.equal(items.get(13202).description.at(-1), "Weight : 0.2 Property : Neutral")
  assert.deepEqual(items.dropped.ids, [])
})

test("only items the game server has can be reported as untranslated", () => {
  const table = itemTable({ 5566: ["Mask of Tiger Arhet."], 999999: [`${korean} ${korean}`] })
  assert.deepEqual(readItemInfo(table).dropped.ids, [999999])
  assert.deepEqual(readItemInfo(table, { known: new Set([5566]) }).dropped, { lines: 0, items: 0, ids: [] })
})

test("a navigation link with mixed-up tags needs a translation", () => {
  assert.equal(cleanItemLine("<NAVI>[Mage]<INFO>geffen_in,164,124,0,100,0,0</INFO></NAVI>"), "[Mage]")
  assert.equal(cleanItemLine("<NAVI>[Ninja<INFO]>alberta.gat,168,138,0,100,0,0</INFO></NAVI>"), null)
})

test("quest lines are checked only for the server's quests, and every read applies its translations again", () => {
  const table = questTable({
    8217: { title: `Dequ'ee${korean} Message`, lines: ["So Shurank is asking."], summary: "Deliver the message." },
    999998: { title: korean, lines: ["Wait."], summary: "Reset at 04:00" },
  })
  for (let read = 0; read < 2; read++) {
    const quests = readQuestInfo(table, { known: new Set([8217]) })
    assert.equal(quests.get(8217).title, "Dequ'ee's Message")
    assert.deepEqual(untranslated, [])
  }
  readQuestInfo(table)
  assert.deepEqual(untranslated.map(line => line.id), [999998])
})

// A player's start no longer stops on an untranslated line (the item or quest falls back to the server's data),
// so this is where one is caught: it names the ids to add to item-translations.mjs or quest-translations.mjs.
test("the installed client tables have no untranslated item or quest line left", { skip: !process.env.BIFROST_GAME_ASSETS }, async t => {
  const assets = await openAssets(process.env.BIFROST_GAME_ASSETS)
  t.after(() => assets.close())
  const readFirst = async names => {
    for (const name of names) {
      const found = await assets.read(name).catch(() => undefined)
      if (found) return found
    }
  }
  // Like the build, only the items and quests the game server has are checked, when its data is cached here; an
  // English table also describes Renewal and other servers' items (iRO's holds hundreds).
  const rathenaDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ".bifrost", "rathena")
  const cached = existsSync(path.join(rathenaDir, "db"))
  const knownItems = cached ? new Set((await loadItemDatabase(rathenaDir)).map(entry => entry.Id)) : undefined
  const knownQuests = cached ? new Set((await readDatabase(rathenaDir, "quest_db.yml")).map(entry => entry.Id)) : undefined
  const itemTable = await readFirst(itemInfoFiles)
  if (itemTable) assert.deepEqual(readItemInfo(itemTable, { known: knownItems }).dropped.ids, [])
  const questTable = await readFirst(questInfoFiles)
  if (questTable) {
    readQuestInfo(questTable, { known: knownQuests })
    assert.deepEqual([...new Set(untranslated.map(line => line.id))], [])
  }
})
