// The table of which music track each map plays, read from the client's mp3nametable.txt.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildSound, parseMusicTable } from "../locale/music.mjs"

const slash = String.fromCharCode(92)
const table = [
  "// ==========================================",
  "// a comment line",
  "",
  `prontera.rsw#bgm${slash}${slash}08.mp3#`,
  `PRT_IN.rsw#BGM${slash}08.mp3#`,
  `izlude.rsw#bgm${slash}${slash}26.mp3#`,
  `//geffen.rsw#bgm${slash}${slash}13.mp3#`,
  `1@tower.rsw#bgm${slash}${slash}123.mp3#`,
  "broken line without a track",
  `evil.rsw#..${slash}secret.mp3#`,
].join("\r\n")

test("each map gets the track its line names, whatever the case and the slashes", () => {
  assert.deepEqual(parseMusicTable(table), {
    prontera: "bgm/08.mp3", prt_in: "bgm/08.mp3", izlude: "bgm/26.mp3", "1@tower": "bgm/123.mp3",
  })
})

test("only tracks the installation has are kept, and the sign-in music is named when it is there", async () => {
  const have = new Set(["bgm/08.mp3", "bgm/01.mp3"])
  const notes = []
  const sound = await buildSound({
    read: async name => (name === "data/mp3nametable.txt" ? Buffer.from(table, "latin1") : undefined),
    catalog: { hasAsset: name => have.has(name) }, log: note => notes.push(note),
  })
  assert.deepEqual(sound, { music: { prontera: "bgm/08.mp3", prt_in: "bgm/08.mp3" }, title: "bgm/01.mp3" })
  assert.equal(notes.length, 1)
})

test("an installation without the table or the tracks has no music", async () => {
  const sound = await buildSound({ read: async () => undefined, catalog: { hasAsset: () => false } })
  assert.deepEqual(sound, { music: {}, title: null })
})
