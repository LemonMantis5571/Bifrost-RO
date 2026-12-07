// The World Map table: fields and dungeon floors placed on the install's picture from the client's
// worldviewdata tables. The tables here are written by hand in the shape the client's own have.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildWorldMap } from "../locale/worldmap.mjs"

const folder = "data/luafiles514/lua files/worldviewdata/"
const files = {
  "worldviewdata_list.lub": 'World_List = { { "Midgard", "worldtable_main", "worldtable_main_Dun", "worldmap.jpg" } }',
  "worldviewdata_table.lub": [
    "worldtable_main = {",
    '  { 108, "prontera.rsw", 812, 587, 870, 643, "x", "" },',
    '  { 108, "prt_fild08.rsw", 812, 644, 870, 701, "x", "1" },',
    '  { 10, "mjo_dun01.rsw", 495, 413, 560, 447, "x", "40" },',
    '  { 10, "mjo_dun02.rsw", 495, 413, 560, 447, "x", "45" },',
    '  { 109, "nowhere.rsw", 1, 1, 2, 2, "x", "" },',
    "}",
    'worldtable_main_Dun = { { 10, 647, 413, 667, 433, "x", "40~50" }, { 11, 1, 1, 2, 2, "x", "1" } }',
  ].join("\n"),
}
const read = async name => (name.startsWith(folder) && files[name.slice(folder.length)] ? Buffer.from(files[name.slice(folder.length)]) : undefined)

test("fields keep their own box and a dungeon's floors gather under its marker", async () => {
  const known = new Set(["prontera", "prt_fild08", "mjo_dun01", "mjo_dun02"])
  const world = await buildWorldMap({ read, known })
  assert.equal(world.image, "worldmap.jpg")
  assert.deepEqual(world.fields, [
    { map: "prontera", box: [812, 587, 870, 643], levels: "" },
    { map: "prt_fild08", box: [812, 644, 870, 701], levels: "1" },
  ])
  // A marker whose floors the server lacks is left off; so is a field it lacks.
  assert.deepEqual(world.dungeons, [{ box: [647, 413, 667, 433], levels: "40~50", maps: [{ map: "mjo_dun01", levels: "40" }, { map: "mjo_dun02", levels: "45" }] }])
})

test("an install without the tables has no World Map", async () => {
  assert.equal(await buildWorldMap({ read: async () => undefined }), undefined)
})
