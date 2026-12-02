// Town-only travel must provide a way back in every destination and obey the live NPC switch.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"

test("every town on the towns-only menu has a Warper controlled by the live mode switch", async () => {
  const script = await readFile(new URL("../../rathena/npc/bifrost_warper_towns.txt", import.meta.url), "utf8")
  const control = await readFile(new URL("../../rathena/npc/bifrost_npc_control.txt", import.meta.url), "utf8")
  const maps = [...script.match(/setarray \.@maps\$\[1\],([\s\S]*?);/)[1].matchAll(/"([a-z_]+)"/g)].map(match => match[1])
  const npcs = [...script.matchAll(/^([a-z_]+),(\d+),(\d+),\d+\s+(?:script|duplicate\(Town Warper\))\s+(Town Warper[^\t\r\n]*)\s+721/gm)]
  assert.equal(maps.length, 23)
  assert.deepEqual(npcs.map(match => match[1]).sort(), [...maps].sort())
  for (const npc of npcs) assert.ok(control.includes(`"${npc[4]}"`), `${npc[4]} changes with the Warper setting`)
  // Town destinations stay near a return Warper; the old Payon, Alberta and Juno drops were far away.
  const coordinates = axis => script.match(new RegExp(`setarray \\.@${axis}\\[1\\],([\\s\\S]*?);`))[1].match(/\d+/g).map(Number)
  const xs = coordinates("x"), ys = coordinates("y")
  for (const npc of npcs) {
    const i = maps.indexOf(npc[1])
    assert.ok(Math.max(Math.abs(xs[i] - Number(npc[2])), Math.abs(ys[i] - Number(npc[3]))) <= 20, npc[1])
  }
})
