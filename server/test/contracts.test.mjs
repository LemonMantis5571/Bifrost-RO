// Runtime & static contract tests that prevent silent JS/protocol/rAthena mismatches:
//   - Decodes real client/map-events.mjs packets so field renames (drop.item vs drop.nameId, npcInput) fail loudly
//   - Verifies every emotes.*, skills.*, consumables.*, and efst.* reference across server/bots* exists
//   - Audits useSkill vs useSkillAt against rAthena's db/pre-re/skill_db.yml TargetType
//   - Ensures bot.party.members (a Map) is never treated as an Array and all squad errand kinds disband cleanly
//   - Ensures rAthena is built with epoll and a MAXCONN above 1,024, and that the game container's open-file limit
//     allows it, so 1,000+ bots never fill the map server.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import YAML from "yaml"
import { decodeMapPacket } from "../../client/map-events.mjs"
import { consumables, efst, emotes, skills } from "../bots/builds.mjs"

const root = path.resolve(import.meta.dirname, "../..")
const rathena = path.join(root, ".bifrost", "rathena")
const hasSkillDb = existsSync(path.join(rathena, "db", "pre-re", "skill_db.yml"))

const botSources = [
  path.join(root, "server", "bots.mjs"),
  ...readdirSync(path.join(root, "server", "bots"), { recursive: true })
    .filter(f => String(f).endsWith(".mjs"))
    .map(f => path.join(root, "server", "bots", String(f))),
]

// The text of one of the bots' functions, wherever it is.
function botFunction(name) {
  const start = new RegExp(`^( *)(?:export )?(?:async )?(?:function )?${name}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\1\\}`, "m")
  const found = botSources.map(file => start.exec(readFileSync(file, "utf8"))?.[0]).filter(Boolean)
  assert.equal(found.length, 1, `${name} exists once`)
  return found[0]
}

test("decoded map-events packets expose the exact fields bots consume (groundItem.item, npcInput.kind)", () => {
  // 0x0add ZC_ITEM_FALL_ENTRY: 24 bytes -> id(4), item(4), type(2), identified(1), x(2), y(2), subx(1), suby(1), count(2)
  const dropPacket = new Uint8Array(24)
  const dv = new DataView(dropPacket.buffer)
  dv.setUint16(0, 0x0add, true)
  dv.setUint32(2, 99001, true) // ground object id
  dv.setUint32(6, 4140, true)  // Abysmal Knight Card item id
  dv.setUint16(10, 6, true)    // type
  dropPacket[12] = 1           // identified
  dv.setUint16(13, 156, true)  // x
  dv.setUint16(15, 185, true)  // y
  dv.setUint16(19, 1, true)    // count
  const decodedDrop = decodeMapPacket(0x0add, dropPacket)
  assert.equal(decodedDrop?.type, "groundItem")
  assert.equal(decodedDrop?.item, 4140, "groundItem exposes item ID on `.item`")
  assert.equal(decodedDrop?.x, 156)
  assert.equal(decodedDrop?.y, 185)
  assert.equal("nameId" in decodedDrop, false, "groundItem does not use `.nameId`")

  // 0x0142 numeric input & 0x01d4 text input
  const numBuf = new Uint8Array(6)
  new DataView(numBuf.buffer).setUint16(0, 0x0142, true)
  new DataView(numBuf.buffer).setUint32(2, 1100042, true)
  const numEv = decodeMapPacket(0x0142, numBuf)
  assert.deepEqual(numEv, { type: "npcInput", id: 1100042, kind: "number" })

  const strBuf = new Uint8Array(6)
  new DataView(strBuf.buffer).setUint16(0, 0x01d4, true)
  new DataView(strBuf.buffer).setUint32(2, 1100043, true)
  const strEv = decodeMapPacket(0x01d4, strBuf)
  assert.deepEqual(strEv, { type: "npcInput", id: 1100043, kind: "text" })
})

test("every emotes.*, skills.*, consumables.*, and efst.* reference across server/bots* exists in builds.mjs", () => {
  const tables = { emotes, skills, consumables, efst }
  const missing = []
  for (const file of botSources) {
    const src = readFileSync(file, "utf8")
    const rel = path.relative(root, file)
    for (const [tableName, tableObj] of Object.entries(tables)) {
      const re = new RegExp(`(?<!\\.)\\b${tableName}\\.([A-Za-z0-9_]+)\\b`, "g")
      for (const match of src.matchAll(re)) {
        const key = match[1]
        if (!(key in tableObj)) missing.push(`${rel}: ${tableName}.${key}`)
      }
    }
  }
  assert.deepEqual(missing, [], `undefined table references found:\n${missing.join("\n")}`)
})

test("every useSkill vs useSkillAt action matches rAthena skill_db.yml TargetType", { skip: !hasSkillDb }, () => {
  const db = YAML.parse(readFileSync(path.join(rathena, "db", "pre-re", "skill_db.yml"), "utf8")).Body
  const targetById = new Map(db.map(s => [s.Id, s.TargetType ?? "Passive"]))
  const mismatches = []
  for (const file of botSources) {
    const src = readFileSync(file, "utf8")
    const rel = path.relative(root, file)
    for (const match of src.matchAll(/type:\s*"(useSkillAt|useSkill)"\s*,\s*skill:\s*skills\.([A-Za-z0-9_]+)/g)) {
      const [, actionType, skillKey] = match
      const id = skills[skillKey]
      const targetType = targetById.get(id)
      if (!targetType) continue
      const expectsGround = targetType === "Ground"
      if (actionType === "useSkillAt" && !expectsGround) {
        mismatches.push(`${rel}: useSkillAt used for non-Ground skill ${skillKey} (${id}, TargetType=${targetType})`)
      }
      if (actionType === "useSkill" && expectsGround) {
        mismatches.push(`${rel}: useSkill used for Ground skill ${skillKey} (${id}, TargetType=${targetType})`)
      }
    }
  }
  assert.deepEqual(mismatches, [], `skill TargetType mismatches:\n${mismatches.join("\n")}`)
})

test("the bots never call Array methods directly on party.members Map and cleanly disband all squad errand kinds", () => {
  const src = botSources.map(file => readFileSync(file, "utf8")).join("\n")
  const badMemberCalls = [...src.matchAll(/party\??\.members\??\.(some|filter|map|find|forEach|includes)\(/g)]
    .map(m => m[0])
  assert.deepEqual(badMemberCalls, [], `party.members is a Map; iterate .values() instead of: ${badMemberCalls.join(", ")}`)

  const squadKinds = ["party", "mvp", "biolab", "hocus", "branch"]
  for (const name of ["endErrand", "memberTick"]) {
    const text = botFunction(name)
    for (const kind of squadKinds) assert.ok(text.includes(`"${kind}"`), `${name} handles squad kind "${kind}"`)
  }
})

test("rAthena takes more than 1,024 connections, so 1,000 bots leave room for players to sign in", () => {
  const dockerfile = readFileSync(path.join(root, "rathena", "Dockerfile"), "utf8")
  assert.match(dockerfile, /--enable-epoll\b/, "rathena/Dockerfile must configure rAthena with --enable-epoll")
  // Epoll alone is not enough: socket.hpp caps every server at MAXCONN, which is FD_SETSIZE (1024) unless set.
  const maxconn = Number(/--with-maxconn=(\d+)/.exec(dockerfile)?.[1])
  assert.ok(maxconn >= 4096, "rathena/Dockerfile must configure rAthena with --with-maxconn of 4096 or more")
  // socket_init sets the open-file limit to MAXCONN, which fails past the container's hard limit.
  const compose = YAML.parse(readFileSync(path.join(root, "compose.yml"), "utf8"))
  const nofile = compose.services.game.ulimits?.nofile
  assert.ok(nofile?.hard >= maxconn, "compose.yml must give the game container a hard open-file limit of MAXCONN or more")
})

test("every town with a Town Warper also has a walkable Healer & Buffer toggled by bifrost_npc_control.txt", () => {
  const warpers = readFileSync(path.join(root, "rathena", "npc", "bifrost_warper_towns.txt"), "utf8")
  const services = readFileSync(path.join(root, "rathena", "npc", "bifrost_services.txt"), "utf8")
  const control = readFileSync(path.join(root, "rathena", "npc", "bifrost_npc_control.txt"), "utf8")
  const tags = [...warpers.matchAll(/Town Warper#([a-z]+)/g)].map(m => m[1])
  assert.equal(tags.length, 22, "22 non-Prontera town warpers")
  for (const tag of tags) {
    assert.ok(services.includes(`Healer & Buffer#${tag}\t909`), `bifrost_services.txt spawns Healer & Buffer#${tag}`)
    assert.ok(control.includes(`"Healer & Buffer#${tag}"`), `bifrost_npc_control.txt toggles Healer & Buffer#${tag}`)
  }
})

test("Old Purple Boxes hold a Bloody Branch 1 time in 20 without losing any of rAthena's items", t => {
  const dockerfile = readFileSync(path.join(root, "rathena", "Dockerfile"), "utf8")
  assert.match(dockerfile, /^COPY db\/bifrost_item_group_db\.yml \/rathena\/db\/import\/item_group_db\.yml$/m)
  const imported = YAML.parse(readFileSync(path.join(root, "rathena", "db", "bifrost_item_group_db.yml"), "utf8"))
  assert.equal(imported.Header.Type, "ITEM_GROUP_DB")
  const box = imported.Body.find(group => group.Group === "VIOLETBOX")
  const list = box?.SubGroups.find(sub => sub.SubGroup === 1)?.List ?? []
  const branch = list.find(entry => entry.Item === "Bloody_Dead_Branch")
  assert.ok(branch, "the import adds Bloody_Dead_Branch to VIOLETBOX's SubGroup 1")
  // rAthena merges by SubGroup and Index; leaving Algorithm out keeps the box's Random algorithm.
  assert.equal(box.SubGroups[0].Algorithm, undefined, "the import must not change the box's algorithm")
  const groups = path.join(rathena, "db", "pre-re", "item_group_db.yml")
  if (!existsSync(groups)) return t.skip("no cached rAthena db (.bifrost/rathena)")
  const original = YAML.parse(readFileSync(groups, "utf8")).Body.find(group => group.Group === "VIOLETBOX")
  const entries = original.SubGroups.find(sub => sub.SubGroup === 1).List
  assert.ok(!entries.some(entry => entry.Index === branch.Index), "the import's Index must not replace one of rAthena's items")
  const total = entries.reduce((sum, entry) => sum + (entry.Rate ?? 0), 0) + branch.Rate
  assert.ok(Math.abs(branch.Rate / total - 1 / 20) < 0.0005, `1 box in 20, not 1 in ${(total / branch.Rate).toFixed(1)}`)
})

test("every client/test/*.test.mjs file is wired into package.json test:client, test:e2e, or test:rathena", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
  const scripts = [pkg.scripts["test:client"], pkg.scripts["test:e2e"], pkg.scripts["test:rathena"]].join(" ")
  const files = readdirSync(path.join(root, "client", "test"))
    .filter(name => name.endsWith(".test.mjs"))
    .sort()
  const missing = files.filter(name => !scripts.includes(`client/test/${name}`))
  assert.deepEqual(missing, [], `client test files missing from package.json scripts: ${missing.join(", ")}`)
})
