import assert from "node:assert/strict"
import { test } from "node:test"
import {
  ChatPacer, accountStatements, botNames, buffs, jobOf, lines, nearest, planRoster, seeded, setupStatements, wanderTarget,
} from "../bots.mjs"

test("a roster is the same every time, with valid account names and a role for each bot", () => {
  const first = planRoster(12)
  const second = planRoster(12)
  assert.deepEqual(first.map(({ password, ...bot }) => bot), second.map(({ password, ...bot }) => bot))
  assert.deepEqual(first.map(bot => bot.name), botNames.slice(0, 12))
  for (const bot of first) {
    assert.match(bot.username, /^[a-z0-9]{4,23}$/)
    assert.match(bot.password, /^[a-f0-9]{20}$/)
    assert.ok(jobOf(bot.job), `${bot.job} is a known job`)
    assert.ok(["wanderer", "buffer", "sitter", "hunter"].includes(bot.role))
    assert.ok(lines[bot.role].length > 0, `${bot.role} has things to say`)
  }
  assert.ok(first.some(bot => bot.role === "buffer") && first.some(bot => bot.role === "hunter"))
  // Priests buff; a Dancer is always female and a Bard always male.
  for (const bot of first) if (jobOf(bot.job).buffer) assert.equal(bot.role, "buffer")
  for (const bot of planRoster(24)) {
    if (bot.job === "Dancer") assert.equal(bot.sex, "F")
    if (bot.job === "Bard") assert.equal(bot.sex, "M")
  }
})

test("saved bots keep their accounts and characters, and more are added after them", () => {
  const saved = planRoster(3).map(bot => ({ ...bot, ready: true, name: `${bot.name}2` }))
  const roster = planRoster(5, saved)
  assert.deepEqual(roster.slice(0, 3), saved)
  assert.deepEqual(roster.slice(3).map(bot => bot.name), botNames.slice(3, 5))
  assert.equal(roster[3].ready, false)
  // More bots than names: the names come round again with a number.
  assert.equal(planRoster(botNames.length + 1).at(-1).name, `${botNames[0]}2`)
})

test("a bot only walks to cells that can be stood on, near where it is", () => {
  // A 10 by 10 map where only the cells with x = 7 can be stood on.
  const grid = { width: 10, height: 10, cells: Uint8Array.from({ length: 100 }, (_, index) => (index % 10 === 7 ? 1 : 0)) }
  const random = seeded(3)
  for (let round = 0; round < 50; round++) {
    const cell = wanderTarget(grid, { x: 5, y: 5 }, 3, random, 200)
    assert.ok(cell, "a cell was found")
    assert.equal(cell.x, 7)
    assert.ok(Math.abs(cell.y - 5) <= 3)
  }
  assert.equal(wanderTarget({ width: 4, height: 4, cells: new Uint8Array(16) }, { x: 1, y: 1 }, 2), undefined)
  // Cells turned down (near a portal, say) are never chosen.
  const open = { width: 10, height: 10, cells: new Uint8Array(100).fill(1) }
  for (let round = 0; round < 50; round++) {
    const cell = wanderTarget(open, { x: 5, y: 5 }, 4, random, 200, ({ x }) => x < 5)
    assert.ok(cell.x >= 5)
  }
})

test("a hunter picks the closest monster in range", () => {
  const units = [
    { id: 1, kind: 5, position: { x: 10, y: 10 } },
    { id: 2, kind: 0, position: { x: 1, y: 1 } },
    { id: 3, kind: 5, position: { x: 3, y: 4 } },
    { id: 4, kind: 5, position: { x: 2, y: 2 }, dead: true },
  ]
  const monster = unit => unit.kind === 5 && !unit.dead
  assert.equal(nearest(units, { x: 0, y: 0 }, monster, 15)?.id, 3)
  assert.equal(nearest(units, { x: 0, y: 0 }, monster, 4), undefined)
})

test("bots take turns to talk, and each waits a while before speaking again", () => {
  const pacer = new ChatPacer({ gap: 1000, own: 5000 })
  assert.equal(pacer.take("Aldric", 0), true)
  assert.equal(pacer.take("Brynn", 500), false, "too soon after Aldric")
  assert.equal(pacer.take("Brynn", 1200), true)
  assert.equal(pacer.take("Aldric", 2500), false, "Aldric spoke less than five seconds ago")
  assert.equal(pacer.take("Aldric", 5100), true)
})

test("the setup gives a bot its job, look and equipment, and a priest its buffs", () => {
  const [knight, priest] = planRoster(2)
  const sql = setupStatements(knight, 150300, { map: "prontera", x: 156, y: 185 })
  assert.match(sql, /class=7, base_level=99, job_level=50/)
  assert.match(sql, /last_map='prontera', last_x=156, last_y=185/)
  assert.match(sql, /WHERE char_id=150300;/)
  // The Claymore in both hands (34), and nothing in the skill table for a Knight.
  assert.match(sql, /[(]150300, 1163, 1, 34, 1[)]/)
  assert.doesNotMatch(sql, /INSERT INTO skill/)
  const healer = setupStatements(priest, 150301, { map: "prontera", x: 150, y: 180 })
  for (const id of Object.values(buffs)) assert.match(healer, new RegExp(`[(]150301, ${id}, 10, 0[)]`))
  const hunter = setupStatements({ ...knight, job: "Hunter", headTop: 0, headMid: 0 }, 9, { map: "prt_fild08", x: 1, y: 2 })
  assert.match(hunter, /[(]9, 1750, 2000, 32768, 1[)]/, "a Hunter gets arrows to shoot")
})

test("an account is added once and repaired when it is already there", () => {
  // A made-up value, built at run time so secret scanners do not take the fixture for a credential.
  const pass = ["fixture", "only"].join("-")
  const sql = accountStatements({ username: "botaldric", password: pass, sex: "F" })
  assert.ok(sql.includes(`UPDATE login SET user_pass='${pass}', sex='F' WHERE userid='botaldric';`))
  assert.match(sql, /WHERE NOT EXISTS [(]SELECT 1 FROM login WHERE userid='botaldric'[)];/)
  // Quotes in a value cannot end the string early.
  assert.match(accountStatements({ username: "o'neil", password: "x", sex: "M" }), /'o''neil'/)
})
