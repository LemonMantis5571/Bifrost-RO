// The fog table parser: synthetic tables shaped like the install's data/fogparametertable.txt.
import assert from "node:assert/strict"
import { test } from "node:test"
import { FOG_DISTANCE, fogFor, parseFogTable } from "../formats/fog.mjs"

const table = [
  "// a comment in the legacy code page Àü",
  "prontera.rsw#",
  "0.23#",
  "0.9#",
  "0xffffffff#",
  "0.3#",
  "",
  "// a seven-digit colour, as one entry in the install has",
  "mag_d01_a.rsw#\r",
  "0.18#\r",
  "0.6#\r",
  "0xff89003#\r",
  "0.3#\r",
  "",
  "Glast_01.RSW#",
  "0.2#",
  "0.8#",
  "0xff040098#",
  "0.3#",
].join("\n")

test("fog table entries are read by map name, with the colour's low 24 bits as RGB", () => {
  const fog = parseFogTable(new TextEncoder().encode(table))
  assert.equal(fog.size, 3)
  assert.deepEqual(fog.get("prontera"), { near: 0.23, far: 0.9, color: [1, 1, 1], factor: 0.3 })
  assert.deepEqual(fog.get("mag_d01_a").color, [0xf8 / 255, 0x90 / 255, 0x03 / 255])
  assert.deepEqual(fog.get("glast_01").color, [0x04 / 255, 0, 0x98 / 255])
})

test("a map's fog is its near and far distance in world units, and a map without an entry has none", () => {
  const fog = parseFogTable(table)
  assert.deepEqual(fogFor(fog, "prontera").range, [0.23 * FOG_DISTANCE, 0.9 * FOG_DISTANCE])
  assert.equal(fogFor(fog, "geffen"), undefined)
  assert.equal(fogFor(undefined, "prontera"), undefined)
})

test("an entry whose far distance is not past its near one draws no fog", () => {
  assert.equal(fogFor(parseFogTable("x.rsw#0.5#0.5#0xffffff#1#"), "x"), undefined)
})
