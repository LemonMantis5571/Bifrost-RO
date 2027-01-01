// The English locale pipeline: audit, text clean-up, skill/item/quest builders and the whole build against
// a tiny rAthena fixture and an in-memory game install.
import assert from "node:assert/strict"
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { decodeCp949 } from "../lua/cp949.mjs"
import { auditFiles, findNonEnglish, noEnglishText, scrubNonEnglish } from "../locale/audit.mjs"
import { buildLocale, itemInfoFiles, localeIsCurrent, localeVersion, questInfoFiles } from "../locale/build.mjs"
import { buildEntities } from "../locale/jobs.mjs"
import { itemTranslations } from "../locale/item-translations.mjs"
import { buildItems, readItemInfo, readItemNames, sameItemName } from "../locale/items.mjs"
import { curatedMapNames } from "../locale/map-names.mjs"
import { buildMaps, readInstanceNames, readMapInfo, titleFromMapName } from "../locale/maps.mjs"
import { readMessageTable, readServerMessages } from "../locale/messages.mjs"
import { sentMessageIds, serverMessages } from "../locale/server-messages.mjs"
import { parseSkillDescriptions, resolveSkillTree, skillDisplayName } from "../locale/skills.mjs"
import { describeLevels, perLevel, plainText } from "../locale/util.mjs"

// The fixture's item 502 carries a Korean line the English table never translated. Without a translation the
// build would describe it from the server's data, so the fixture supplies one, like the real
// item-translations.mjs does for the real data.
itemTranslations.set(502, new Map([[0, "A potion with a tangy orange taste."]]))

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "rathena")
const scratch = []
const temp = async name => {
  const directory = await mkdtemp(path.join(os.tmpdir(), `bifrost-${name}-`))
  scratch.push(directory)
  return directory
}
after(() => Promise.all(scratch.map(directory => rm(directory, { recursive: true, force: true }))))

// CP949 bytes for a Hangul string, found by decoding every double-byte code (the test has no encoder).
const hangulBytes = new Map()
function encodeCp949(text) {
  if (!hangulBytes.size) {
    for (let lead = 0x81; lead <= 0xc8; lead++) {
      for (let trail = 0x41; trail <= 0xfe; trail++) {
        const character = decodeCp949(Buffer.from([lead, trail]))
        if (character.length === 1 && character >= "가" && character <= "힣") hangulBytes.set(character, [lead, trail])
      }
    }
  }
  return Buffer.concat([...text].map(ch => (ch.charCodeAt(0) < 0x80 ? Buffer.from(ch) : Buffer.from(hangulBytes.get(ch)))))
}

// --- audit -------------------------------------------------------------------------------------------------

test("the audit finds Korean, CJK, kana, mojibake, C1 controls and replacement characters", () => {
  const value = {
    fine: "Red Potion: heals 45-65 HP.",
    korean: "외국어",
    japanese: "テスト",
    chinese: "中文",
    mojibake: "ÀÀ±Þ Ä¡·á",
    c1: "bad\u0085",
    broken: "x�y",
    nested: [{ deep: "한글" }],
  }
  const reasons = Object.fromEntries(findNonEnglish(value).map(offender => [offender.path, offender.reason]))
  assert.deepEqual(reasons, {
    korean: "hangul",
    japanese: "kana",
    chinese: "cjk",
    mojibake: "mojibake",
    c1: "c1-control",
    broken: "replacement-character",
    "nested[0].deep": "hangul",
  })
  assert.deepEqual(findNonEnglish({ keys: { "한글": 1 } }).map(offender => offender.path), ["keys.한글 (key)"])
})

test("resource fields may name Korean files but never hold mojibake", () => {
  assert.deepEqual(findNonEnglish({ icon: "유저/item/빨간포션.bmp", bodySprite: { male: "인간족/초보자_남" } }), [])
  assert.equal(findNonEnglish({ icon: "ÀÀ±Þ.bmp" }).length, 1)
  assert.equal(findNonEnglish({ name: "유저" }).length, 1)
})

test("ascii mode reports any other character", () => {
  assert.equal(findNonEnglish({ a: "café" }).length, 0)
  assert.deepEqual(findNonEnglish({ a: "café" }, { ascii: true }).map(offender => offender.reason), ["non-ascii"])
})

test("plainText turns typography into ASCII and leaves foreign text for the audit", () => {
  assert.equal(plainText("Old King’s Crown → “new”​ Café OmegaΩ"), 'Old King\'s Crown -> "new" Cafe OmegaOmega')
  assert.equal(plainText("한글 text"), "한글 text")
  assert.equal(plainText("ÀÀ±Þ"), "ÀÀ±Þ")
})

// --- builders ----------------------------------------------------------------------------------------------

test("skill descriptions are unwrapped into plain lines", () => {
  const table = parseSkillDescriptions([
    "NV_BASIC#",
    "Basic Skill",
    "^777777Enables the use of^000000",
    "^777777Basic Interface Skills.^000000",
    "[Lv 1]: Enables Trading",
    "^777777Allows trading with ''others''.^000000",
    "#",
    "SM_SWORD#",
    "Sword Mastery",
    "Skill Form: ^000099Passive^000000",
    "Description: ^777777Increase",
    "damage with One Handed",
    "Sword Class Weapons.^000000",
    "_____",
    "[Lv 1]: ^777777Atk +4^000000",
    "#",
  ].join("\r\n"))
  assert.deepEqual(table.get("NV_BASIC").lines, [
    "Enables the use of Basic Interface Skills.",
    'Lv. 1: Enables Trading. Allows trading with "others".',
  ])
  assert.deepEqual(table.get("SM_SWORD").lines, [
    "Skill Form: Passive",
    "Increase damage with One Handed Sword Class Weapons.",
    "Lv. 1: Atk +4",
  ])
})

test("per-level numbers are described compactly", () => {
  assert.equal(describeLevels(perLevel(30, 10, "Amount")), "30")
  assert.equal(describeLevels(perLevel([{ Level: 1, Amount: 8 }, { Level: 6, Amount: 15 }], 10, "Amount")), "8 (Lv. 1-5), 15 (Lv. 6-10)")
  assert.equal(describeLevels(perLevel(Array.from({ length: 5 }, (_, i) => ({ Level: i + 1, Time: 4500 + i * 200 })), 5, "Time"), ms => `${ms / 1000} sec`), "4.5 sec (Lv. 1) to 5.3 sec (Lv. 5), +0.2 sec per level")
  // Levels beyond MaxLevel are ignored.
  assert.equal(describeLevels(perLevel([{ Level: 1, Area: 2 }, { Level: 11, Area: 3 }], 10, "Area")), "2")
})

test("skill trees inherit, exclude and remove skills", () => {
  const ids = new Map([["NV_BASIC", 1], ["NV_FIRSTAID", 142], ["SM_SWORD", 2], ["SM_BASH", 5], ["SM_MAGNUM", 7]])
  const tree = resolveSkillTree(
    [
      { Job: "Novice", Tree: [{ Name: "NV_BASIC", MaxLevel: 9 }, { Name: "NV_FIRSTAID", MaxLevel: 1, Exclude: true }] },
      { Job: "Swordman", Inherit: { Novice: true }, Tree: [{ Name: "SM_SWORD", MaxLevel: 10 }, { Name: "SM_BASH", MaxLevel: 10 }, { Name: "SM_MAGNUM", MaxLevel: 10, Requires: [{ Name: "SM_BASH", Level: 5 }] }] },
      { Job: "Knight", Inherit: { Novice: true, Swordman: true }, Tree: [{ Name: "SM_SWORD", MaxLevel: 0 }] },
    ],
    ids,
    new Map(),
  )
  const listing = job => [...tree.resolved.get(job).skills.keys()]
  assert.deepEqual(listing("Novice"), ["NV_BASIC", "NV_FIRSTAID"])
  assert.deepEqual(listing("Swordman"), ["NV_BASIC", "SM_SWORD", "SM_BASH", "SM_MAGNUM"])
  assert.deepEqual(listing("Knight"), ["NV_BASIC", "SM_BASH", "SM_MAGNUM"])
  assert.equal(tree.resolved.get("Knight").skills.get("SM_MAGNUM").requires.get("SM_BASH"), 5)
})

test("map names come from the client first and are generated otherwise", () => {
  assert.equal(titleFromMapName("prt_fild08"), "Prontera Field 08")
  assert.equal(titleFromMapName("prontera"), "Prontera")
  assert.equal(titleFromMapName("pay_dun01"), "Payon Cave 01")
  assert.equal(titleFromMapName("1@tower"), "Endless Tower (Instance)")
  // Names that only look like abbreviations are not guessed at.
  assert.equal(titleFromMapName("zzz_unknown1"), "Unnamed map (zzz_unknown1)")
  assert.equal(titleFromMapName("hero_out4"), "Unnamed map (hero_out4)")
  assert.equal(titleFromMapName("1@4cdn"), "Unnamed instance map (1@4cdn)")
  assert.equal(titleFromMapName("2009rwc_03"), "2009 Ragnarok World Championship Arena 03")
  assert.equal(titleFromMapName("2009rwc_f01"), "2009 Ragnarok World Championship Arena F01")
  assert.equal(titleFromMapName("2025arena2"), "2025 Arena 2")
  const client = readMapInfo(Buffer.from('mapTbl = { ["prontera.rsw"] = { displayName = "Prontera City" } }'))
  const instanceNames = readInstanceNames([{ Name: "Endless Tower", Enter: { Map: "1@tower" }, AdditionalMaps: { "2@tower": true } }, { Enter: { Map: "1@nameless" } }])
  assert.deepEqual([...instanceNames], [["1@tower", "Endless Tower"], ["2@tower", "Endless Tower"]])
  const { maps, generated } = buildMaps({ names: ["prontera", "prt_fild08", "2@tower", "new_zone01", "hero_out4", "job4_bio"], clientNames: client, instanceNames })
  assert.deepEqual(maps, {
    "2@tower": "Endless Tower", new_zone01: "Unnamed map (new_zone01)", hero_out4: "Lavinarium", job4_bio: "Secret Garden",
    prontera: "Prontera City", prt_fild08: "Prontera Field 08",
  })
  assert.equal(generated, 2)
})

test("client and server message tables are read as English", () => {
  assert.deepEqual(readMessageTable(Buffer.from("Do you agree?#\r\nFailed to Connect to Server.#\r\n")), ["Do you agree?", "Failed to Connect to Server."])
  // CP949 "ellipsis" bytes in an emote list become three dots.
  assert.deepEqual(readMessageTable(Buffer.from([0x2f, 0xa1, 0xa6, 0x2e, 0x23])), ["/...."])
  assert.deepEqual(readServerMessages("// c\n0: Warped.\n//27: free\n1: Map not found.\n"), { 0: "Warped.", 1: "Map not found." })
})

test("item names are compared without spacing, punctuation, plurals or common box words", () => {
  assert.ok(sameItemName("Crossbow", "Cross Bow"))
  assert.ok(sameItemName("Broad Sword", "Broadsword"))
  assert.ok(sameItemName("Baphomet Horns", "Horn of Arch Evil Model"))
  assert.ok(sameItemName("Brysinggamen Piece Box", "Brisingamen Keep Box"))
  assert.ok(sameItemName("F Inc Agi 10 Scroll", "Level 10 Increase Agility Scroll"))
  assert.ok(sameItemName("Puppet", "Puppet"))
  assert.ok(!sameItemName("PC-Room Coin Box", "Costume: Blue Christmas Cheer Box"))
  assert.ok(!sameItemName("PC_Bang_Coin_Box1", "Expanded Party Buff Scroll Box"))
  assert.ok(!sameItemName("Bronze Coin", "UGC Token"))
})

test("an English client description of another item at the same id gives way to a generated one", () => {
  // A synthetic iRO-like client: iteminfo with its display names, and an id table of internal names that is
  // English for iRO's own items and Korean (ignored) where a translated kRO client keeps kRO's names.
  const lua = Buffer.from([
    "tbl = {",
    '  [673] = { identifiedDisplayName = "UGC Token", identifiedDescriptionName = { "Received from a recent UGC Promotion." } },',
    '  [740] = { identifiedDisplayName = "Plush Doll", identifiedDescriptionName = { "A cute cotton doll." } },',
    '  [1710] = { identifiedDisplayName = "Cross Bow", identifiedDescriptionName = { "A specially made bow.", "Class: Bow" } },',
    '  [2409] = { identifiedDisplayName = "Pointed Shoes", identifiedDescriptionName = { "Striped high heeled shoes.", "Class: Shoes" } },',
    '  [585] = { identifiedDisplayName = "(null)", identifiedDescriptionName = { "A soft bread roll." } },',
    '  [7635] = { identifiedDisplayName = "Incense Bag", identifiedDescriptionName = { "A small item that wishes for good luck." } },',
    '  [12294] = { identifiedDisplayName = "Costume: Blue Christmas Cheer Box", identifiedDescriptionName = { "A costume box that contains 1 Blue Christmas Cheer." } },',
    '  [32107] = { identifiedDisplayName = "Black Circle", identifiedDescriptionName = { "A black electric guitar.", "Class: Musical Instrument" } },',
    "}",
  ].join("\n"), "latin1")
  const names = readItemNames(Buffer.concat([
    Buffer.from("673#UGC_Token#\r\n740#Puppet#\r\n12294#Costume:_Blue_Christmas_Cheer_Box#\r\n7635#"),
    encodeCp949("향주머니"),
    Buffer.from("#\r\n"),
  ]))
  assert.equal(names.has(7635), false)
  const entries = [
    { Id: 585, AegisName: "Brusti", Name: "Brusti", Type: "Healing", Weight: 10 },
    { Id: 673, AegisName: "Copper_Coin", Name: "Bronze Coin", Type: "Etc", Weight: 40 },
    { Id: 740, AegisName: "Puppet", Name: "Puppet", Type: "Etc", Weight: 100 },
    { Id: 1710, AegisName: "Crossbow", Name: "Crossbow", Type: "Weapon", SubType: "Bow", Weight: 900, Locations: { Both_Hand: true } },
    { Id: 2409, AegisName: "Spiky_Heel", Name: "High Heels", Type: "Armor", Weight: 200, Locations: { Shoes: true } },
    { Id: 7635, AegisName: "Sachet", Name: "Sachet", Type: "Etc", Weight: 0 },
    { Id: 12294, AegisName: "PC_Bang_Coin_Box1", Name: "PC-Room Coin Box", Type: "Usable", Weight: 10 },
    { Id: 32107, AegisName: "Bifrost_C_Hat", Name: "Costume Hat", Type: "Armor", Weight: 0, Locations: { Costume_Head_Top: true } },
  ]
  const messages = []
  const { items, stats, replaced } = buildItems({
    entries, itemInfo: readItemInfo(lua), names, resources: new Map(), cardArt: new Map(), catalog: { hasAsset: () => false }, log: message => messages.push(message),
  })
  assert.deepEqual([...replaced].sort((a, b) => a - b), [673, 12294, 32107])
  assert.equal(stats.replaced, 3)
  assert.deepEqual(items.get(673).description, ["Type: Miscellaneous", "Weight: 4"])
  assert.equal(items.get(12294).description[0], "Type: Usable Item")
  assert.equal(items.get(32107).description[0], "Type: Armor")
  // Spelling, an internal name that still agrees, a translator's own name, "(null)" and equipment of the same
  // kind keep the client's text.
  assert.deepEqual(items.get(1710).description, ["A specially made bow.", "Class: Bow"])
  assert.deepEqual(items.get(740).description, ["A cute cotton doll."])
  assert.deepEqual(items.get(7635).description, ["A small item that wishes for good luck."])
  assert.deepEqual(items.get(585).description, ["A soft bread roll."])
  assert.deepEqual(items.get(2409).description, ["Striped high heeled shoes.", "Class: Shoes"])
  assert.ok(messages.some(message => message.includes("3 English client descriptions describe another item") && message.includes("673, 12294, 32107")))
})

// --- the whole build -----------------------------------------------------------------------------------------

function fakeAssets(extra = {}, { rareName = false } = {}) {
  const redPotion = encodeCp949("빨간포션")
  const files = new Map()
  const put = (name, content = "") => files.set(name.toLowerCase(), Buffer.isBuffer(content) ? content : Buffer.from(content))

  put("data/skilldesctable.txt", "NV_BASIC#\r\nBasic Skill\r\n^777777Enables the use of^000000\r\n^777777Basic Interface Skills.^000000\r\n#\r\n")
  put("data/idnum2itemresnametable.txt", Buffer.concat([Buffer.from("501#"), redPotion, Buffer.from("#\r\n502#"), encodeCp949("똠양꿍"), Buffer.from("#\r\n")]))
  put("systemen/luafiles514/iteminfo.lua", Buffer.concat([
    Buffer.from('tbl = {\n[501] = { identifiedDisplayName = "Red Potion", identifiedDescriptionName = {\n"A bottle of potion made from ground Red Herbs.",\n"_______________________",\n"^0000CCType:^000000 Restorative",\n"Weight : ^777777 7^000000" } },\n'),
    // Korean text the English table never translated must not reach the output.
    Buffer.from('[502] = { identifiedDisplayName = "Orange Potion", identifiedDescriptionName = {\n"'), encodeCp949("한글 설명"), Buffer.from('" } },\n}\n'),
  ]))
  put("data/msgstringtable_.txt", "Do you agree?#\r\nFailed to Connect to Server.#\r\n")
  put("systemen/mapinfo_true.lub", 'mapTbl = { ["prontera.rsw"] = { displayName = "Prontera City, Capital of Rune Midgard" } }')
  put("systemen/ongoingquests.lub", 'QuestInfoList = { [1100] = { Title = "Soloing the Sphinx Dungeon!", Description = { "Train by hunting 20 Poring." }, Summary = "Hunt 20 Porings" } }')
  put("data/luafiles514/lua files/datainfo/npcidentity.lub", "jobtbl = {}\njobtbl.JT_PORING = 1002\njobtbl.JT_1_ETC_01 = 45\n")
  put("data/luafiles514/lua files/datainfo/jobname.lub", 'JobNameTable = {}\nJobNameTable[jobtbl.JT_PORING] = "Poring"\nJobNameTable[jobtbl.JT_1_ETC_01] = "1_ETC_01"\n')
  put("data/luafiles514/lua files/stateicon/efstids.lub", "EFST_IDs = { EFST_PROVOKE = 0, EFST_BLESSING = 10 }\n")
  put("data/luafiles514/lua files/stateicon/stateiconinfo.lub", 'StateIconList = { [EFST_IDs.EFST_BLESSING] = { descript = { { "Blessing" } } } }\n')
  put("data/luafiles514/lua files/datainfo/jobidentity.lub", "JTtbl = { JT_NOVICE = 0, JT_SWORDMAN = 1 }\n")
  put("data/luafiles514/lua files/skillinfoz/skilltreeview.lub", "SKILL_TREEVIEW_FOR_JOB = { [JOBID.JT_NOVICE] = { [0] = SKID.NV_BASIC, [7] = SKID.NV_FIRSTAID } }\n")
  put("data/texture/유저인터페이스/item/nv_basic.bmp")
  put("data/texture/유저인터페이스/item/빨간포션.bmp")
  put("data/texture/유저인터페이스/collection/빨간포션.bmp")
  put("data/sprite/아이템/빨간포션.spr")
  put("data/sprite/몬스터/poring.spr")
  put("data/sprite/npc/1_etc_01.spr")
  // The music table names two tracks; the installation only has the first.
  const track = number => `#bgm${String.fromCharCode(92, 92)}${number}.mp3#`
  put("data/mp3nametable.txt", ["// music by map", `prontera.rsw${track("08")}`, `geffen.rsw${track("13")}`, ""].join(String.fromCharCode(13, 10)))
  put("bgm/08.mp3")
  put("data/sprite/인간족/몸통/남/초보자_남.spr")
  put("data/sprite/인간족/몸통/여/초보자_여.spr")
  put("data/sprite/인간족/머리통/남/1_남.spr")
  // The way server/grf.mjs spells a file whose name uses a rare Hangul syllable (Node's euc-kr decoder).
  if (rareName) put("data/texture/유저인터페이스/item/\u008c" + "c양꿍.bmp")
  for (const [name, content] of Object.entries(extra)) put(name, content)
  return {
    names: () => files.keys(),
    read: async name => files.get(name.toLowerCase()),
  }
}

test("buildLocale writes every file, passes its own audit and describes the sample entries", async () => {
  const out = await temp("locale")
  const manifest = await buildLocale({ assets: fakeAssets({}, { rareName: true }), rathenaDir: fixtures, outDir: out, requiredMessageIds: [1923, 1574] })
  const read = async name => JSON.parse(await readFile(path.join(out, name), "utf8"))

  assert.equal(manifest.version, localeVersion)
  assert.deepEqual(manifest.counts, {
    skills: 6, skillTreeJobs: 3, items: 5, itemChunks: 3, messages: 2, jobs: manifest.counts.jobs, entities: manifest.counts.entities,
    maps: 3, music: 1, skillEffects: manifest.counts.skillEffects, warpMaps: 2, emitterMaps: 0, worldMapFields: 0, levelingSpots: 0, quests: 2, status: 2,
  })
  // The sample skills include spells, which at least get the colour of their element.
  assert.ok(manifest.counts.skillEffects >= 1)
  assert.deepEqual(await read("sound.json"), { music: { prontera: "bgm/08.mp3" }, title: null })
  // rAthena data that does not come from Bifrost's own game container says nothing of storages: one.
  assert.deepEqual(await read("server.json"), { storages: 1 })
  // No spawn scripts were copied for this server, so the leveling guide has no places.
  assert.deepEqual(await read("leveling.json"), { monsters: {}, spots: [] })
  // The portals of the scripts the server's list switches on, by map; a script it leaves off does not count.
  assert.deepEqual(await read("warps.json"), {
    prontera: [[156, 22, "prt_fild08"], [22, 203, "prt_fild05"]],
    prt_fild08: [[170, 378, "prontera"]],
  })
  assert.ok(manifest.files.includes("manifest.json") === false && manifest.files.includes("items/index.json"))
  assert.deepEqual((await auditFiles([out], { ascii: true })).offenders, [])

  const skills = await read("skills.json")
  assert.equal(skills[1].name, "Basic Skill")
  assert.equal(skills[1].icon, "유저인터페이스/item/nv_basic.bmp")
  assert.deepEqual(skills[1].description.slice(0, 2), ["Enables the use of Basic Interface Skills.", ""])
  assert.equal(skills[5].kind, "offensive")
  assert.ok(skills[5].description.includes("SP Cost: 8 (Lv. 1-5), 15 (Lv. 6-10)"))
  assert.ok(skills[5].description.includes("Range: Weapon range"))
  assert.equal(skills[5].icon, null)
  assert.ok(skills[7].description.includes("Area of Effect: 5x5 cells"))
  assert.ok(skills[7].description.includes("Requires Bash Lv. 5"))
  assert.ok(skills[34].description.includes("Item Cost: 1 x Red Gemstone"))
  assert.deepEqual(skills[142].description.slice(0, 3), ["First Aid is a supportive utility skill that is used on the caster.", "Max Level: 1", "Skill Form: Supportive"])

  const tree = await read("skilltree.json")
  assert.deepEqual(tree[0].skills.map(skill => skill.aegis), ["NV_BASIC", "NV_FIRSTAID"])
  assert.equal(tree[0].skills[0].slot, 0)
  assert.deepEqual(tree[1].skills.map(skill => skill.aegis), ["NV_BASIC", "SM_SWORD", "SM_BASH", "SM_MAGNUM"])
  assert.deepEqual(tree[1].skills[3].requires, [{ id: 5, aegis: "SM_BASH", level: 5 }])
  assert.equal(tree[1].skills[0].inheritedFrom, "Novice")
  assert.deepEqual(tree[7].skills.map(skill => skill.aegis), ["NV_BASIC", "SM_BASH", "SM_MAGNUM"])

  const items = await read("items/0.json")
  assert.equal(items[501].name, "Red Potion")
  assert.equal(items[501].price, 10)
  assert.equal(items[501].weight, 7)
  assert.equal(items[501].icon, "유저인터페이스/item/빨간포션.bmp")
  assert.equal(items[501].collection, "유저인터페이스/collection/빨간포션.bmp")
  assert.deepEqual(items[501].description, ["A bottle of potion made from ground Red Herbs.", "", "Type: Restorative", "Weight : 7"])
  // The Korean line is replaced by its translation.
  assert.equal(items[502].description[0], "A potion with a tangy orange taste.")
  // A resource name that only the archive spells differently is still found.
  assert.equal(items[502].icon, "유저인터페이스/item/\u008c" + "c양꿍.bmp")
  assert.equal(items[909].name, "Jellopy")
  assert.deepEqual(items[909].description, ["Type: Miscellaneous", "Weight: 1"])
  const weapons = await read("items/1.json")
  assert.deepEqual(weapons[1201].locations, ["Right Hand"])
  assert.equal(weapons[1201].subType, "Dagger")
  assert.ok(weapons[1201].description.includes("Attack: 17"))
  assert.equal((await read("items/1000.json"))[1000000].name, "Old King's Crown")
  const index = await read("items/index.json")
  assert.equal(index.chunkSize, 1000)
  assert.equal(index.count, 5)

  const messages = await read("messages.json")
  assert.deepEqual(messages.table, ["Do you agree?", "Failed to Connect to Server."])
  assert.equal(messages.server[1923], serverMessages.get(1923))
  assert.equal(Object.keys(messages.server).length, serverMessages.size)
  assert.equal((await read("rathena.json")).map[0], "Warped.")
  const jobs = await read("jobs.json")
  assert.equal(jobs[0].name, "Novice")
  assert.equal(jobs[0].bodySprite.male, "인간족/몸통/남/초보자_남")
  const entities = await read("entities.json")
  // A monster has its level and full health from the server's database, where the database gives them.
  assert.deepEqual(entities[1002], { kind: "monster", sprite: "몬스터/poring", name: "Poring", level: 1, hp: 60 })
  assert.deepEqual(entities[45], { kind: "npc", sprite: "npc/1_etc_01" })
  assert.equal(entities[0].kind, "player")
  assert.deepEqual(await read("maps.json"), { prontera: "Prontera City, Capital of Rune Midgard", prt_fild08: "Prontera Field 08", unknown_map: "Unnamed map (unknown_map)" })
  const quests = await read("quests.json")
  assert.deepEqual(quests[1100].summary, ["Train by hunting 20 Poring."])
  assert.equal(quests[1100].title, "Soloing the Sphinx Dungeon!")
  assert.deepEqual(quests[1100].objectives, [{ type: "kill", mob: "PORING", name: "Poring", count: 20, text: "Defeat 20 x Poring." }])
  assert.deepEqual(quests[1101].summary, ["Job Change to Archer."])
  const status = await read("status.json")
  assert.deepEqual(status[10], { id: 10, key: "EFST_BLESSING", name: "Blessing", description: ["Effect of the skill Blessing.", "Changes STR and INT."], skill: 34 })
  assert.equal(status[0].name, "Provoke")

  assert.ok((await readdir(out)).includes("manifest.json"))
})

test("an item line with no English translation gets the item a generated description, and the build goes on", async () => {
  // A player's English table can differ from the ones Bifrost translated; a start must not stop over it.
  const translation = itemTranslations.get(502)
  itemTranslations.delete(502)
  try {
    const out = await temp("locale-untranslated")
    const warned = []
    await buildLocale({ assets: fakeAssets(), rathenaDir: fixtures, outDir: out, requiredMessageIds: [], warn: (line, detail) => warned.push({ line, detail }) })
    assert.ok((await readdir(out)).includes("manifest.json"))
    const items = JSON.parse(await readFile(path.join(out, "items/0.json"), "utf8"))
    // Not the client's description with its Korean line left out, but the whole generated one.
    assert.ok(items[502].description.length > 0)
    assert.ok(items[502].description.every(line => !/tangy/.test(line)))
    assert.equal(items[502].name, "Orange Potion")
    // The player is told there is nothing to do, never to change a file; the developer gets the id and the file.
    assert.deepEqual(warned.map(w => w.line), ["1 item in your install's English item table is not fully translated, so it uses a description made from the game server's data. Nothing to do."])
    assert.match(warned[0].detail, /Item ids: 502[.]/)
    assert.match(warned[0].detail, /item-translations[.]mjs/)
  } finally {
    itemTranslations.set(502, translation)
  }
})

test("Korean text that leaks into the output is taken out, and the build says where", async () => {
  // A player's install can hold text no earlier check caught; it must neither show as garbage nor stop the start.
  const rathena = await temp("rathena")
  await cp(fixtures, rathena, { recursive: true })
  const itemFile = path.join(rathena, "db", "pre-re", "item_db_etc.yml")
  await writeFile(itemFile, (await readFile(itemFile, "utf8")).replace("Name: Jellopy", "Name: 젤로피"))
  const out = await temp("locale-leak")
  const warned = []
  await buildLocale({ assets: fakeAssets(), rathenaDir: rathena, outDir: out, requiredMessageIds: [], warn: (line, detail) => warned.push({ line, detail }) })
  assert.ok((await readdir(out)).includes("manifest.json"))
  const items = JSON.parse(await readFile(path.join(out, "items/0.json"), "utf8"))
  // rAthena's name reaches the table as the item's internal (aegis) name; the shown name comes from elsewhere.
  assert.equal(items[909].name, "Jellopy")
  assert.equal(items[909].aegis, noEnglishText)
  assert.deepEqual(warned.map(w => w.line), ["1 piece of text in your install was not English and was left out. Nothing to do."])
  assert.match(warned[0].detail, /not English, which was taken out/)
  assert.match(warned[0].detail, /909[.]aegis/)
  assert.deepEqual((await auditFiles([out], { ascii: true })).offenders, [])
})

test("scrubNonEnglish keeps the English part of a string and leaves file names alone", () => {
  const korean = "젤로피"
  const value = { name: `Jellopy ${korean}`, lines: ["Plain", korean], icon: `item/${korean}.bmp` }
  assert.deepEqual(scrubNonEnglish(value, { ascii: true }), ["name", "lines[1]"])
  assert.deepEqual(value, { name: "Jellopy", lines: ["Plain", noEnglishText], icon: `item/${korean}.bmp` })
})

test("localeIsCurrent only vouches for a finished build of the same inputs", async () => {
  const rathena = await temp("rathena-current")
  await cp(fixtures, rathena, { recursive: true })
  const out = await temp("locale-current")
  const assets = fakeAssets()
  const inputs = { assets, rathenaDir: rathena, outDir: out, requiredMessageIds: [] }
  assert.equal(await localeIsCurrent(inputs), false, "nothing built yet")

  await buildLocale(inputs)
  assert.equal(await localeIsCurrent(inputs), true)

  // A new rAthena image (or changed database) means a rebuild.
  await writeFile(path.join(rathena, ".image"), "sha256:new\n")
  assert.equal(await localeIsCurrent(inputs), false)
  await buildLocale(inputs)
  assert.equal(await localeIsCurrent(inputs), true)

  // So does a missing output file or an older manifest version.
  const manifestFile = path.join(out, "manifest.json")
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"))
  await writeFile(manifestFile, JSON.stringify({ ...manifest, version: 0 }))
  assert.equal(await localeIsCurrent(inputs), false)
  await writeFile(manifestFile, JSON.stringify(manifest))
  assert.equal(await localeIsCurrent(inputs), true)
  await rm(path.join(out, "skills.json"))
  assert.equal(await localeIsCurrent(inputs), false)
})

test("every message id that rAthena sends by number has clear, plain English", () => {
  // Every one, so that no install's table is needed for them: a Renewal client's had none of the everyday ones.
  assert.deepEqual(sentMessageIds.filter(id => !serverMessages.has(id)), [], "every id the server can send has text")
  assert.ok([...serverMessages.keys()].every(id => sentMessageIds.includes(id)), "every text belongs to an id the server can send")
  assert.equal(new Set(sentMessageIds).size, sentMessageIds.length, "no id is listed twice")
  for (const [id, text] of serverMessages) {
    assert.ok(Number.isInteger(id) && id > 0, `message id ${id}`)
    assert.match(text, /^[ -~]+$/, `message ${id} must be plain ASCII English`)
    assert.match(text, /^[A-Z[]/, `message ${id} starts with a capital letter`)
    assert.match(text, /[.!]$/, `message ${id} ends like a sentence`)
    assert.equal(text.includes("%d"), id === 1862, `only message 1862 takes a number (message ${id})`)
  }
  assert.deepEqual(findNonEnglish(Object.fromEntries(serverMessages)), [])
  // The one that a real server sent when an NPC was clicked during another conversation.
  assert.match(serverMessages.get(1923), /^Finish what you are doing/)
})

test("a message the game server can send without English text is reported, and the build goes on", async () => {
  const out = await temp("locale-messages")
  const warned = []
  // The fixture's message table has two lines. Every id rAthena sends today has Bifrost's own English, so the test
  // asks for ids a newer rAthena might send, beside one that server-messages.mjs covers.
  const requiredMessageIds = [4000, 52, 4001]
  await buildLocale({ assets: fakeAssets(), rathenaDir: fixtures, outDir: out, requiredMessageIds, warn: (line, detail) => warned.push({ line, detail }) })
  assert.ok((await readdir(out)).includes("manifest.json"))
  // The player reads a plain line that asks nothing of them; the ids and the file are for the developer.
  const messages = warned.find(w => /messages? the game server can send/.test(w.line))
  assert.match(messages.line, /^2 messages .*Nothing to do[.]$/)
  assert.doesNotMatch(messages.line, /[.]mjs/)
  assert.match(messages.detail, /can send messages 4000, 4001,/)
  assert.match(messages.detail, /server-messages[.]mjs/)
  // With the real list, nothing is reported at all, whatever the install's table holds.
  const quiet = []
  await buildLocale({ assets: fakeAssets(), rathenaDir: fixtures, outDir: await temp("locale-messages-all"), warn: (line, detail) => quiet.push({ line, detail }) })
  assert.equal(quiet.find(w => /messages? the game server can send/.test(w.line)), undefined)
})

test("the curated map names are plain English, lower case keys, and never repeat the generator's guesses", () => {
  assert.equal(curatedMapNames.size, 165)
  for (const [map, name] of curatedMapNames) {
    assert.equal(map, map.toLowerCase(), `${map} is a lower case map name`)
    assert.match(name, /^[ -~]+$/, `${map} must be plain ASCII English`)
    assert.match(name, /^[A-Z0-9]/, `${map} starts with a capital letter or digit`)
    assert.doesNotMatch(name, /^Unnamed/, `${map} must have a real name`)
  }
  assert.deepEqual(findNonEnglish(Object.fromEntries(curatedMapNames)), [])
})

test("buildEntities resolves .gr2 Guardians, Emperium and Treasure Chests to available 2D sprites", () => {
  const mon = String.fromCodePoint(0xbaac, 0xc2a4, 0xd130)
  const have = new Set([
    `data/sprite/${mon}/khalitzburg.spr`,
    `data/sprite/${mon}/raydric_archer.spr`,
    `data/sprite/${mon}/s_empel_1.spr`,
    "data/sprite/npc/4_treasure_box.spr",
    "data/sprite/npc/1_flag_lion.spr",
  ])
  const { entities } = buildEntities({
    jobs: {},
    entityNames: new Map([
      [1949, ["Kguardian90_7.gr2"]],
      [1950, ["Aguardian90_8.gr2"]],
      [1288, ["Empelium90_0.gr2"]],
      [1324, ["TREASUREBOX_2.gr2"]],
      [722, ["guildflag90_1.gr2"]],
    ]),
    mobs: new Map([[1949, "Camp Guardian"], [1950, "Camp Guardian"], [1288, "Emperium"], [1324, "Treasure Chest"]]),
    catalog: { hasAsset: name => have.has(name) },
  })
  assert.equal(entities[1949].sprite, `${mon}/khalitzburg`)
  assert.equal(entities[1950].sprite, `${mon}/raydric_archer`)
  assert.equal(entities[1288].sprite, `${mon}/s_empel_1`)
  assert.equal(entities[1324].sprite, "npc/4_treasure_box")
  assert.equal(entities[1324].kind, "monster")
  assert.deepEqual(entities[722], { kind: "npc", sprite: "npc/1_flag_lion" })
})

test("a skill's name is rAthena's description, with the mercenary skills' underscores read as spaces", () => {
  assert.equal(skillDisplayName({ Name: "MA_DOUBLE", Description: "Double_Strafe" }), "Double Strafe")
  assert.equal(skillDisplayName({ Name: "AC_DOUBLE", Description: "Double Strafe" }), "Double Strafe")
  assert.equal(skillDisplayName({ Name: "MS_BASH", Description: "MS_BASH" }), "Bash")
})

test("a client table that cannot be read is passed over with a warning, and the next one is tried", async () => {
  // Bytecode of a later Lua, which the reader does not know, and a table cut off in the middle.
  const newer = Buffer.from([0x1b, 0x4c, 0x75, 0x61, 0x53, 0, 0x19, 0x93])
  const cut = Buffer.from([0x1b, 0x4c, 0x75, 0x61, 0x51, 0, 1, 4, 4, 4, 8, 0, 9, 0, 0, 0])
  const good = fakeAssets()
  const broken = {
    [itemInfoFiles[0]]: newer,
    [itemInfoFiles[1]]: await good.read(itemInfoFiles[0]),
    [questInfoFiles[0]]: cut,
    [questInfoFiles[1]]: await good.read(questInfoFiles[0]),
    "systemen/mapinfo_true.lub": newer,
    "data/luafiles514/lua files/stateicon/stateiconinfo.lub": cut,
    "data/luafiles514/lua files/skillinfoz/skilltreeview.lub": newer,
    "data/luafiles514/lua files/datainfo/weapontable.lub": cut,
  }
  const out = await temp("locale-broken")
  const warned = []
  await buildLocale({ assets: fakeAssets(broken), rathenaDir: fixtures, outDir: out, requiredMessageIds: [], warn: (line, detail) => warned.push(`${line} ${detail}`) })
  const read = async name => JSON.parse(await readFile(path.join(out, name), "utf8"))
  assert.equal((await read("items/0.json"))[501].description[0], "A bottle of potion made from ground Red Herbs.", "the item table after the broken one is used")
  assert.equal((await read("quests.json"))[1100].title, "Soloing the Sphinx Dungeon!")
  assert.ok((await read("maps.json")).prontera)
  assert.ok(Object.keys(await read("status.json")).length)
  for (const file of [itemInfoFiles[0], questInfoFiles[0], "mapinfo_true", "stateiconinfo", "skill tree layout", "weapontable"]) {
    assert.equal(warned.filter(line => line.includes(file)).length, 1, file)
  }
  // Without any status id the build still ends, and says so.
  await buildLocale({ assets: fakeAssets({ "data/luafiles514/lua files/stateicon/efstids.lub": newer }), rathenaDir: fixtures, outDir: await temp("locale-no-status"), requiredMessageIds: [], warn: line => warned.push(line) })
  assert.ok(warned.at(-1).includes("efstids.lub"))
})
