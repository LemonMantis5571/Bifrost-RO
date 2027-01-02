// The pointer that is drawn to what it comes near (/snap and its like), in the controls and in the scene that measures how near.
import assert from "node:assert/strict"
import { test } from "node:test"
import { controlled } from "./support/controls.mjs"

const poring = { id: 9, kind: "monster", name: "Poring", cell: { x: 11, y: 10 }, path: undefined, position: () => poring.cell }
const ground = /** @type {any} */ ({ kind: "cell", x: 12, y: 12 })

// A world where the pointer is on the ground, a little beside a Poring.
async function beside(t, on) {
  const made = await controlled(t, { snaps: what => on.includes(what) })
  const asked = []
  made.scene.actors.set(9, poring)
  Object.assign(made.scene, {
    pick: () => ground,
    nearActor: (x, y, reach, wanted) => { asked.push(reach); return wanted(poring) && !wanted(made.bob) ? { kind: "actor", actor: poring } : undefined },
  })
  Object.assign(made.session, { attack: id => made.sent.push(["attack", id]) })
  return { ...made, asked }
}

test("with /snap a click beside a foe attacks it, and without it walks there", async t => {
  const on = []
  const { sent, asked, press, controls } = await beside(t, on)
  press("click")
  assert.deepEqual(sent.filter(([what]) => what === "move"), [["move", 12, 12]])
  on.push("snap")
  press("click")
  assert.deepEqual(sent.at(-1), ["attack", 9])
  controls.reset()
  const before = sent.length
  press("click", { shiftKey: true })
  assert.deepEqual(sent.slice(before).map(([what]) => what), ["turn"], "Shift turns the character where it stands, whoever is near")
  assert.deepEqual([...new Set(asked)], [36])
})

test("what the pointer is really on comes first", async t => {
  const { scene, sent, asked, press } = await beside(t, ["snap"])
  scene.pick = () => /** @type {any} */ ({ kind: "item", item: { id: 4, x: 10, y: 10 } })
  press("click")
  assert.deepEqual(asked, [])
  assert.ok(!sent.some(([what]) => what === "attack"))
})

test("with /itemsnap a click beside an item picks it up, unless /snap finds a foe there", async t => {
  const on = ["itemsnap"]
  const { scene, session, sent, press } = await beside(t, on)
  const item = { id: 4, x: 10, y: 10 }
  scene.groundItems.set(4, item)
  scene.nearItem = () => /** @type {any} */ ({ kind: "item", item })
  session.pickUp = id => sent.push(["take", id])
  press("click")
  assert.deepEqual(sent.at(-1), ["take", 4])
  on.push("snap")
  press("click")
  assert.deepEqual(sent.at(-1), ["attack", 9])
})

test("with /skillsnap a skill goes to whom it is for, and one for the ground to the ground", async t => {
  const on = ["snap"]
  const { controls, scene, session, sent, bob, press } = await beside(t, on)
  const near = [poring, bob]
  scene.nearActor = (x, y, reach, wanted) => { const actor = near.find(wanted); return actor && { kind: "actor", actor } }
  Object.assign(session, { useSkill: (...what) => sent.push(["skill", ...what]), useSkillAt: (...what) => sent.push(["skillAt", ...what]) })
  Object.assign(bob, { cell: { x: 12, y: 10 } })
  const cast = skill => { controls.aim({ name: "Skill", level: 1, range: 9, sp: 0, ...skill }); press("click"); return sent.at(-1) }
  const bolt = { id: 19, kind: 1 }, heal = { id: 28, kind: 16 }, storm = { id: 89, kind: 2 }
  const before = sent.length
  cast(bolt)
  assert.equal(sent.length, before, "/snap alone is not for skills")
  controls.cancelAim()
  on.push("skillsnap")
  assert.deepEqual(cast(bolt), ["skill", 19, 1, 9])
  assert.deepEqual(cast(heal), ["skill", 28, 1, 7])
  assert.deepEqual(cast(storm), ["skillAt", 89, 1, 12, 12])
})
