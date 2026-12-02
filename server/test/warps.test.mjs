// The table of every map's warp portals, read from the game server's warp scripts.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { buildPortalAreas, buildWarps, listedScripts, parseWarps } from "../locale/warps.mjs"

const tab = String.fromCharCode(9)
const line = (...parts) => parts.join(tab)

test("a warp script gives a portal for every warp line and nothing for the rest", () => {
  const script = [
    "//===== rAthena Script =====",
    line("prontera,156,22,0", "warp", "prt001", "1,1,prt_fild08,170,375"),
    line("Prontera,22,203,0", "warp2", "prt002", "2,2,PRT_FILD05,367,205"),
    line("prt_in,60,140", "warp", "noface", "1,1,prontera,45,340"),
    `//${line("prontera,1,1,0", "warp", "off", "1,1,prt_in,1,1")}`,
    line("prontera,150,150,4", "script", "Someone", "120,{ end; }"),
    line("prontera,150,150,4", "warp", "broken", "1,1,nowhere"),
    "prontera,10,10,0 warp spaces 1,1,prt_in,1,1",
  ].join("\r\n")
  assert.deepEqual(parseWarps(script), [
    { map: "prontera", x: 156, y: 22, to: "prt_fild08", width: 1, height: 1 },
    { map: "prontera", x: 22, y: 203, to: "prt_fild05", width: 2, height: 2 },
    { map: "prt_in", x: 60, y: 140, to: "prontera", width: 1, height: 1 },
  ])
})

test("the server's list names the scripts it loads, without the ones switched off", () => {
  const conf = ["// warps", "npc: npc/warps/cities/prontera.txt", "  npc:   npc/warps/fields/prt_fild.txt  ", "//npc: npc/warps/cities/izlude.txt", "other: thing"].join("\n")
  assert.deepEqual(listedScripts(conf), ["npc/warps/cities/prontera.txt", "npc/warps/fields/prt_fild.txt"])
})

test("without the lists every warp script counts, and a server without scripts has no portals", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-warps-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  assert.deepEqual(await buildWarps({ rathenaDir: directory }), {})
  await mkdir(path.join(directory, "npc", "warps", "cities"), { recursive: true })
  await mkdir(path.join(directory, "npc", "pre-re", "warps"), { recursive: true })
  await writeFile(path.join(directory, "npc", "warps", "cities", "izlude.txt"), `${line("izlude,30,78,0", "warp", "izl001", "1,1,prt_fild08,367,212")}\n`)
  await writeFile(path.join(directory, "npc", "pre-re", "warps", "new.txt"), `${line("izlude,30,78,0", "warp", "again", "1,1,prt_fild08,367,212")}\n${line("izlude,100,100,0", "warp", "izl002", "1,1,izlude_in,10,10")}\n`)
  await writeFile(path.join(directory, "npc", "warps", "readme.md"), line("izlude,1,1,0", "warp", "no", "1,1,prontera,1,1"))
  // The same spot named twice is one portal.
  assert.deepEqual(await buildWarps({ rathenaDir: directory }), { izlude: [[30, 78, "prt_fild08"], [100, 100, "izlude_in"]] })
  // Bot players get the cells each portal covers, from the same scripts.
  assert.deepEqual(await buildPortalAreas({ rathenaDir: directory }), { izlude: [[30, 78, 1, 1], [100, 100, 1, 1]] })
  // A list that names a script that is not there does no harm.
  await writeFile(path.join(directory, "npc", "scripts_warps.conf"), "npc: npc/warps/cities/izlude.txt\nnpc: npc/warps/cities/gone.txt\n")
  assert.deepEqual(await buildWarps({ rathenaDir: directory }), { izlude: [[30, 78, "prt_fild08"]] })
})
