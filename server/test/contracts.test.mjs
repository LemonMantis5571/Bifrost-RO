// Runtime & static contract tests that prevent silent JS/protocol/rAthena mismatches:
//   - Decodes real client/map-events.mjs packets so field renames (drop.item vs drop.nameId, npcInput) fail loudly
//   - Verifies every emotes.*, skills.*, consumables.*, and efst.* reference across server/bots* exists
//   - Audits useSkill vs useSkillAt against rAthena's db/pre-re/skill_db.yml TargetType
//   - Ensures bot.party.members (a Map) is never treated as an Array and all squad errand kinds disband cleanly
//   - Ensures rathena/Dockerfile builds with --enable-epoll so 1,000+ bots never hit select()'s 1,024-FD limit.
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
  ...readdirSync(path.join(root, "server", "bots"))
    .filter(f => f.endsWith(".mjs"))
    .map(f => path.join(root, "server", "bots", f)),
]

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

test("server/bots.mjs never calls Array methods directly on party.members Map and cleanly disbands all squad errand kinds", () => {
  const src = readFileSync(path.join(root, "server", "bots.mjs"), "utf8")
  const badMemberCalls = [...src.matchAll(/party\??\.members\??\.(some|filter|map|find|forEach|includes)\(/g)]
    .map(m => m[0])
  assert.deepEqual(badMemberCalls, [], `party.members is a Map; iterate .values() instead of: ${badMemberCalls.join(", ")}`)

  const squadKinds = ["party", "mvp", "biolab", "hocus", "branch"]
  const endErrandMatch = /#endErrand\(\)\s*\{[\s\S]*?\n    \}/.exec(src)
  assert.ok(endErrandMatch, "#endErrand exists")
  for (const kind of squadKinds) {
    assert.ok(endErrandMatch[0].includes(`"${kind}"`), `#endErrand handles squad kind "${kind}"`)
  }
  const memberTickMatch = /async #memberTick\(now\)\s*\{[\s\S]*?\n    \}/.exec(src)
  assert.ok(memberTickMatch, "#memberTick exists")
  for (const kind of squadKinds) {
    assert.ok(memberTickMatch[0].includes(`"${kind}"`), `#memberTick handles squad kind "${kind}"`)
  }
})

test("rathena/Dockerfile enables epoll so map-server scales beyond select()'s 1,024-FD cap for 1,000 bots", () => {
  const dockerfile = readFileSync(path.join(root, "rathena", "Dockerfile"), "utf8")
  assert.match(dockerfile, /--enable-epoll\b/, "rathena/Dockerfile must configure rAthena with --enable-epoll")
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
