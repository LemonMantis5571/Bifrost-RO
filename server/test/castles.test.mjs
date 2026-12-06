// Guild commands must stay within the issuing guild; castle travel must use directed room warps.
import assert from "node:assert/strict"
import { test } from "node:test"
import { castleWaypoint, parseCastleWarps, parseGuildOrder } from "../bots/castles.mjs"

test("guild orders validate castle names, sender formatting and bot addressing", () => {
  const parse = (text) => parseGuildOrder(text, "Aldric", ["Aldric", "Brynn"])
  assert.equal(parse("Leader : siege prtg_cas01").map, "prtg_cas01")
  assert.equal(parse("Leader : Aldric, siege PAYG_CAS05.gat").map, "payg_cas05")
  assert.equal(parse("Leader : Brynn defend prtg_cas01"), undefined)
  assert.equal(parse("Aldric : siege prtg_cas01"), undefined)
  for (const text of [
    "siege prtg_cas01",
    "Leader : siege prontera",
    "Leader : siege prtg_cas06",
    "Leader : siege",
    "Leader : retreat now",
  ])
    assert.equal(parse(text), undefined, text)
  assert.deepEqual(parse("Leader : rally prtg_cas01 198 184").point, { x: 198, y: 184 })
  assert.equal(parse("Leader : defend").action, "defend")
  assert.equal(parse("Leader : retreat").action, "retreat")
  assert.equal(parse("Leader : cancel").action, "cancel")
})

test("castle navigation follows directed gates across disconnected rooms and never uses a realm exit", () => {
  const grid = { width: 15, height: 5, cells: new Uint8Array(75).fill(1) }
  for (let y = 0; y < 5; y++) for (const x of [4, 9]) grid.cells[y * 15 + x] = 0
  const portals = parseCastleWarps(
    [
      "prtg_cas01,2,2,0\twarp\tfirst\t1,1,prtg_cas01,6,2",
      "prtg_cas01,7,2,0\twarp\tsecond\t1,1,prtg_cas01,11,2",
      "prtg_cas01,1,1,0\twarp\texit\t1,1,prt_gld,129,65",
    ].join("\n"),
  ).get("prtg_cas01")
  assert.equal(portals.length, 2)
  assert.deepEqual(castleWaypoint(grid, { x: 1, y: 2 }, { x: 13, y: 2 }, portals), { x: 2, y: 2, portal: true })
  assert.deepEqual(castleWaypoint(grid, { x: 6, y: 2 }, { x: 13, y: 2 }, portals), { x: 7, y: 2, portal: true })
  assert.deepEqual(castleWaypoint(grid, { x: 11, y: 2 }, { x: 13, y: 2 }, portals), { x: 13, y: 2 })
  assert.equal(castleWaypoint(grid, { x: 13, y: 2 }, { x: 1, y: 2 }, portals), undefined)
  assert.equal(castleWaypoint(grid, { x: 1, y: 2 }, { x: 13, y: 2 }, []), undefined)
})

test("any map's warps onto its own cells become gates, so a walk hops through the Geffen Tower", () => {
  const lines = [
    "gef_tower,5,2,0\twarp\tgeft07-1\t2,1,gef_tower,12,2",
    "gef_tower,12,4,0\twarp\tgeft05\t2,2,gef_tower,17,2",
    "gef_tower,1,1,0\twarp\tgef006\t4,1,geffen,120,110",
  ].join("\n")
  assert.equal(parseCastleWarps(lines).size, 0, "castle parsing stays on castle maps")
  const gates = parseCastleWarps(lines, { anyMap: true }).get("gef_tower")
  assert.equal(gates.length, 2, "the exit to another map is not a gate")
  const grid = { width: 20, height: 5, cells: new Uint8Array(100).fill(1) }
  for (let y = 0; y < 5; y++) for (const x of [8, 14]) grid.cells[y * 20 + x] = 0
  assert.deepEqual(castleWaypoint(grid, { x: 3, y: 2 }, { x: 18, y: 2 }, gates), { x: 5, y: 2, portal: true })
  assert.deepEqual(castleWaypoint(grid, { x: 12, y: 2 }, { x: 18, y: 2 }, gates), { x: 12, y: 4, portal: true })
  assert.deepEqual(castleWaypoint(grid, { x: 17, y: 2 }, { x: 18, y: 2 }, gates), { x: 18, y: 2 })
})

test("Aldebaran's random touch gate is replanned from its actual landing room", () => {
  const portals = parseCastleWarps(
    [
      "aldeg_cas04,132,231,0\tscript\tgate\t45,1,1,{",
      "OnTouch_:",
      'case 1: warp "aldeg_cas04",152,210; end;',
      'case 2: warp "aldeg_cas04",14,196; end;',
      "}",
    ].join("\n"),
  ).get("aldeg_cas04")
  assert.equal(portals.length, 2)
  assert.deepEqual(
    portals.map((p) => p.to),
    [
      { x: 152, y: 210 },
      { x: 14, y: 196 },
    ],
  )
})

test("a maze room left only by a script with random landings has a gate to each landing", () => {
  const text = [
    "prt_maze03,154,22,0\tscript\t#mazewarp5358\t45,1,1,{",
    "\tswitch(rand(2)) {",
    "\t\tcase 0: warp \"prt_maze03\",98,151; end;",
    "\t\tcase 1: warp \"prt_maze03\",137,128; end;",
    "\t}",
    "}",
    "prt_maze03,176,34,0\twarp\tmazewarp5359\t1,1,prt_maze03,88,56",
  ].join("\n")
  const gates = parseCastleWarps(text, { anyMap: true }).get("prt_maze03")
  assert.deepEqual(gates, [
    { x: 154, y: 22, to: { x: 98, y: 151 } },
    { x: 154, y: 22, to: { x: 137, y: 128 } },
    { x: 176, y: 34, to: { x: 88, y: 56 } },
  ])
  assert.equal(parseCastleWarps(text).size, 0, "castle parsing still reads only castle maps")
})

test("a walk takes a gate with one landing over a random one, so a squad is not split between rooms", () => {
  // Three rooms side by side; the walker's room has a random gate (to either room) and a fixed one to room 2.
  const grid = { width: 20, height: 5, cells: new Uint8Array(100).fill(1) }
  for (let y = 0; y < 5; y++) for (const x of [6, 13]) grid.cells[y * 20 + x] = 0
  const random = [
    { x: 2, y: 2, to: { x: 9, y: 2 } },
    { x: 2, y: 2, to: { x: 17, y: 2 } },
  ]
  const fixed = { x: 4, y: 1, to: { x: 10, y: 1 } }
  assert.deepEqual(castleWaypoint(grid, { x: 1, y: 3 }, { x: 10, y: 3 }, [...random, fixed]), { x: 4, y: 1, portal: true })
  // Room 3 is behind the random gate alone: it is still used then.
  assert.deepEqual(castleWaypoint(grid, { x: 1, y: 3 }, { x: 17, y: 3 }, [...random, fixed]), { x: 2, y: 2, portal: true })
})
