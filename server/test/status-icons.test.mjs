// Where a status effect's picture comes from: the client's icon table for the newer statuses, and the
// Korean name of the skill behind it for the classic ones. Also how many storages the game server has.
import assert from "node:assert/strict"
import { test } from "node:test"
import { storageCount } from "../locale/rathena-data.mjs"
import { attachClassicIcons, attachStatusIcons, readKoreanSkillNames, readStatusIcons } from "../locale/status.mjs"

const lua = text => Buffer.from(text)

test("the icon table is read whichever group a status is in, and only files that exist are used", () => {
  const icons = readStatusIcons({
    efstBytes: lua("EFST_IDs = { EFST_BLESSING = 10, EFST_NEWER = 900, EFST_GONE = 901 }"),
    imageBytes: lua('StateIconImgList = { [0] = { [EFST_IDs.EFST_NEWER] = "NEWER.tga" }, [1] = { [EFST_IDs.EFST_GONE] = "gone.tga" } }'),
  })
  assert.deepEqual([...icons], [[900, "NEWER.tga"], [901, "gone.tga"]])
  const status = { 10: { id: 10 }, 900: { id: 900 }, 901: { id: 901 } }
  const attached = attachStatusIcons(status, icons, { hasAsset: name => name === "data/texture/effect/newer.tga" })
  assert.equal(attached, 1)
  assert.deepEqual(status, { 10: { id: 10 }, 900: { id: 900, icon: "effect/newer.tga" }, 901: { id: 901 } })
})

test("the client's skill table gives each skill its own-language name", () => {
  const names = readKoreanSkillNames({
    skillIdBytes: lua("SKID = { AL_BLESSING = 34, AL_INCAGI = 29 }"),
    skillInfoBytes: lua('SKILL_INFO_LIST = { [SKID.AL_BLESSING] = { SkillName = "Bles Sing" }, [SKID.AL_INCAGI] = { MaxLv = 10 } }'),
  })
  assert.deepEqual([...names], [[34, "Bles Sing"]])
})

test("a classic status gets the picture named after its skill", () => {
  // Stand-ins for the Korean names: what matters is how loosely the two spellings may differ.
  const koreanNames = new Map([[34, "Bles Sing"], [29, "Quick Feet"], [10019, "Hurry"], [234, "Guard (Weapon)"], [60, "Twohand"], [7, "Bash"], [8, "Bask"]])
  const skillDb = [
    { Id: 34, Name: "AL_BLESSING", Status: "Blessing" }, { Id: 29, Name: "AL_INCAGI", Status: "Increaseagi" },
    { Id: 10019, Name: "GD_EMERGENCY", Status: "Increaseagi" }, { Id: 234, Name: "AM_CP_WEAPON", Status: "Cp_Weapon" },
    { Id: 60, Name: "KN_TWOHAND", Status: "Twohandquicken" }, { Id: 7, Name: "SM_MAGNUM", Status: "Magnum" },
  ]
  const statusDb = [
    { Status: "Blessing", Icon: "EFST_BLESSING" }, { Status: "Increaseagi", Icon: "EFST_INC_AGI", DurationLookup: "GD_EMERGENCY" },
    { Status: "Cp_Weapon", Icon: "EFST_PROTECTWEAPON" }, { Status: "Twohandquicken", Icon: "EFST_TWOHANDQUICKEN" },
    { Status: "Magnum", Icon: "EFST_MAGNUM" }, { Status: "Newer", Icon: "EFST_NEWER" }, { Status: "Weight50", Icon: "EFST_WEIGHTOVER50" },
  ]
  const status = {
    10: { id: 10, key: "EFST_BLESSING" }, 12: { id: 12, key: "EFST_INC_AGI" }, 54: { id: 54, key: "EFST_PROTECTWEAPON" },
    2: { id: 2, key: "EFST_TWOHANDQUICKEN" }, 99: { id: 99, key: "EFST_MAGNUM" }, 900: { id: 900, key: "EFST_NEWER", icon: "effect/newer.tga" },
    35: { id: 35, key: "EFST_WEIGHTOVER50" },
  }
  const files = ["blessing", "quickfeet", "hurry", "guard[weapen]", "two_hand", "basx", "basy"]
  const attached = attachClassicIcons({ status, statusDb, skillDb, koreanNames, files })
  assert.equal(attached, 4)
  assert.equal(status[10].icon, "effect/blessing.tga", "spaces and case do not matter")
  assert.equal(status[12].icon, "effect/quickfeet.tga", "the skill that first had the status names the picture")
  assert.equal(status[54].icon, "effect/guard[weapen].tga", "brackets are alike and one letter may differ")
  assert.equal(status[2].icon, "effect/two_hand.tga")
  assert.equal(status[99].icon, undefined, "two pictures equally close: neither is taken")
  assert.equal(status[900].icon, "effect/newer.tga", "a status that has a picture keeps it")
  assert.equal(status[35].icon, undefined, "a status with no skill behind it has no name to look for")

  // Classic client hardcoded icon filenames (Assumptio, Weight Over 50/90, EDP, etc.) attach when the install has them.
  const assumptioFile = "\uc131\uccb4\uac15\ubcf5"
  const weight50File = "\ubb34\uac8c50\uc774\uc0c1"
  const classicStatus = {
    110: { id: 110, key: "EFST_ASSUMPTIO" },
    35: { id: 35, key: "EFST_WEIGHTOVER50" },
    114: { id: 114, key: "EFST_EDP" },
  }
  const extra = attachClassicIcons({
    status: classicStatus, statusDb: [], skillDb: [], koreanNames: new Map(),
    files: [assumptioFile, weight50File, "i_\uce58\ub3c5"],
  })
  assert.equal(extra, 3)
  assert.equal(classicStatus[110].icon, `effect/${assumptioFile}.tga`)
  assert.equal(classicStatus[35].icon, `effect/${weight50File}.tga`)
  assert.equal(classicStatus[114].icon, "effect/i_\uce58\ub3c5.tga")
})

test("the number of storages is read from what the game container was started with", () => {
  assert.equal(storageCount("PATH=/usr/bin\nBIFROST_STORAGES=9\nHOME=/root"), 9)
  assert.equal(storageCount("PATH=/usr/bin\r\nBIFROST_STORAGES=3\r\n"), 3)
  assert.equal(storageCount("PATH=/usr/bin"), 1)
  assert.equal(storageCount("BIFROST_STORAGES=many"), 1)
  assert.equal(storageCount("BIFROST_STORAGES=0"), 1)
  assert.equal(storageCount("BIFROST_STORAGES=500"), 1)
})
