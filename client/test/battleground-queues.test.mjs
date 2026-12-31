// The battlegrounds a character can queue for (client/battlegrounds.mjs): who may join which, and that the queue
// packet, Bifrost's team sizes and its bots all mean the same ones.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import YAML from "yaml"
import { battlegroundQueues } from "../../server/bots/battle.mjs"
import { battlegroundNamed, battlegrounds, isBattlegroundMap, levelAllows } from "../battlegrounds.mjs"
import { battlegroundApply, stringAt } from "../protocol.mjs"

const open = level => battlegrounds.filter(bg => levelAllows(bg, level)).map(bg => bg.map)

test("every level fits exactly one KVM, and only level 80 and up the two camps", () => {
  for (let level = 1; level <= 99; level++) assert.equal(open(level).filter(map => map.startsWith("bat_c")).length, 1, `level ${level}`)
  assert.deepEqual([59, 60, 79].map(open), [["bat_c03"], ["bat_c02"], ["bat_c02"]])
  assert.deepEqual(open(80), ["bat_c01", "bat_a01", "bat_b01"])
})

test("a battleground's name fits the queue packet whole, because rAthena looks the queue up by it", () => {
  // The name's field is the packet's last 24 bytes, one of them the zero that ends it.
  for (const { name } of battlegrounds) {
    const field = battlegroundApply(name).subarray(-24)
    assert.equal(stringAt(field, 0, 24), name)
    assert.equal(field.at(-1), 0, name)
  }
})

test("the window's team sizes are the server's, and the bots queue under the same names", () => {
  // The numbers of rAthena's db/battleground_db.yml: 1 and 2 are the camps, 3 to 5 the three brackets of KVM.
  const ids = { "Tierra Gorge": 1, Flavius: 2 }
  const { Body } = YAML.parse(readFileSync(new URL("../../rathena/db/bifrost_battleground_db.yml", import.meta.url), "utf8"))
  const allowed = new Map(Body.map(entry => [entry.Id, entry.MaxPlayers]))
  for (const bg of battlegrounds) assert.equal(bg.teamSize, allowed.get(ids[bg.name] ?? 3), bg.name)
  for (const queue of battlegroundQueues) {
    const bg = battlegroundNamed(queue.name)
    assert.ok(bg && queue.maps.includes(bg.map), queue.name)
    assert.equal(bg.teamSize, queue.teamSize, queue.name)
  }
})

test("a character counts as in a battleground on its maps, and not in the lobby", () => {
  for (const { map } of battlegrounds) assert.ok(isBattlegroundMap(map) && isBattlegroundMap(`${map}.gat`), map)
  for (const map of ["bat_room", "prontera", "", undefined]) assert.equal(isBattlegroundMap(map), false, String(map))
})
