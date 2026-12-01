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
