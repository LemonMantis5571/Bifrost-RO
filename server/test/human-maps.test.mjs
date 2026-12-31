// Which maps have a person on them (server/bots/human-maps.mjs): there the bots act at full speed.
import assert from "node:assert/strict"
import { test } from "node:test"
import { findHumanMaps } from "../bots/human-maps.mjs"

const names = new Set(["Bot A", "Bot B"])
const bot = (map, { units = [], members, idle = false } = {}) => /** @type {any} */ ({
  accountId: 1, map, session: { idle }, party: members && { members: new Map(members.map((name, id) => [id, { name }])) }, units: new Map(units.map(unit => [unit.id, unit])),
})

test("a person in sight or in a bot's party makes the map a person's; bots, NPCs and names not told yet do not", () => {
  const found = new Set(["old_map"])
  findHumanMaps([
    bot("prontera", { units: [{ id: 5, kind: 0, name: "Maria" }] }),
    bot("geffen", { units: [{ id: 6, kind: 0, name: "Bot B" }, { id: 7, kind: 6, name: "Kafra" }, { id: 8, kind: 0, name: "" }, { id: 1, kind: 0, name: "Me" }] }),
    bot("payon", { members: ["Bot A", "Maria"] }),
    bot("alberta", { members: ["Bot A", "Bot B"] }),
    bot("izlude", { units: [{ id: 5, kind: 0, name: "Maria" }], idle: true }),
  ], names, found)
  assert.deepEqual([...found].sort(), ["payon", "prontera"])
})
