// The Skill Tree window (client/ui/skills.mjs): points are planned first and spent only on Apply, a learned skill is
// used from its cell, and a tab the server has not opened yet says why.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { createSkills } = await import("../ui/skills.mjs")
const { ui } = await import("../strings.mjs")

const basic = 1, bash = 5, provoke = 6, magnum = 7, parry = 55
const names = { [basic]: "Basic Skill", [bash]: "Bash", [provoke]: "Provoke", [magnum]: "Magnum Break", [parry]: "Parrying" }
const tree = [
  { name: "Novice", skills: [{ id: basic, maxLevel: 9 }] },
  { name: "Swordman", skills: [{ id: bash, maxLevel: 10 }, { id: provoke, maxLevel: 10 }, { id: magnum, maxLevel: 10, requires: [{ id: bash, level: 5 }] }] },
  { name: "Knight", skills: [{ id: parry, maxLevel: 10 }] },
]
const known = (id, level, over = {}) => ({ id, level, kind: 1, sp: 8, range: 1, upgradable: true, ...over })

// The window sends a plan a point at a time and asks about the tabs a moment later, so each test holds the clock.
function open(t, { points = 6, skills = [] } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "parameter", values: { skillPoints: points, baseLevel: 50, jobLevel: 40 } })
  state.apply({ type: "skills", replace: true, skills: [known(basic, 9, { kind: 0, upgradable: false }), known(bash, 3), known(provoke, 0), ...skills] })
  const spent = [], used = [], placed = []
  const win = createSkills({
    state, assets: undefined, session: { addSkillPoint: (...args) => { spent.push(args) } },
    locale: { skillTree: () => tree, skill: id => ({ id, name: names[id], maxLevel: 10, description: [] }) },
    onUse: skill => used.push(skill), onShortcut: skill => placed.push(skill),
  })
  win.open()
  const nodes = (tag, kind) => win.root.querySelectorAll(tag).filter(node => node.className.split(" ").includes(kind))
  const cell = id => nodes("div", "skill-cell").find(node => node.dataset.skill === id)
  const sign = (id, kind) => cell(id).querySelectorAll("button").find(node => node.className === kind)
  const plus = id => sign(id, "skill-plus")
  const minus = id => sign(id, "skill-minus")
  const level = id => cell(id).querySelectorAll("span").find(node => node.className === "skill-level").textContent
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const tab = name => win.root.querySelectorAll("button").find(node => node.children[0] === name).click()
  const left = () => nodes("span", "skill-points")[0].textContent
  const note = () => nodes("p", "skill-note")[0]
  // Lets the points of a plan go out one after the other.
  const send = async () => { for (let i = 0; i < 10; i++) { t.mock.timers.tick(40); await new Promise(resolve => setImmediate(resolve)) } }
  tab("Swordman")
  return { state, win, spent, used, placed, cell, plus, minus, level, button, tab, left, note, send }
}

test("planned points are spent only on Apply, what a skill needs before the skill, and the server's answer is shown", async t => {
  const { state, spent, plus, level, button, left, send } = open(t)
  // Magnum Break needs Bash at level 5, and Bash is at 3.
  plus(magnum).click()
  assert.deepEqual([level(bash), level(magnum)], ["5/10", "1/10"])
  assert.equal(left(), ui.skills.pointsPlanned(3, 3))
  assert.deepEqual(spent, [])
  button(ui.skills.apply).click()
  await send()
  assert.deepEqual(spent, [[bash], [bash], [magnum]])
  state.apply({ type: "parameter", values: { skillPoints: 3 } })
  state.apply({ type: "skills", skills: [known(bash, 5), known(magnum, 1)] })
  assert.deepEqual([level(bash), level(magnum)], ["5/10", "1/10"])
  assert.equal(left(), ui.skills.pointsLeft(3))
})

test("a skill's level does not run past the plan while its points go out one by one", async t => {
  const { state, plus, level, button, send } = open(t)
  for (let i = 0; i < 4; i++) plus(bash).click()
  assert.equal(level(bash), "7/10")
  button(ui.skills.apply).click()
  for (let raised = 4; raised <= 7; raised++) {
    state.apply({ type: "parameter", values: { skillPoints: 9 - raised } })
    state.apply({ type: "skills", skills: [known(bash, raised)] })
    assert.equal(level(bash), "7/10")
  }
  await send()
  assert.equal(level(bash), "7/10")
})

test("a planned level can be taken back, with what it made possible, and Reset spends nothing", async t => {
  const { spent, plus, minus, level, button, left, send } = open(t)
  plus(magnum).click()
  minus(bash).click()
  assert.deepEqual([level(bash), level(magnum)], ["4/10", ""], "Magnum Break stood on the level taken back")
  button(ui.skills.reset).click()
  assert.equal(level(bash), "3/10")
  assert.equal(left(), ui.skills.pointsLeft(6))
  button(ui.skills.apply).click()
  await send()
  assert.deepEqual(spent, [])
})

test("no skill offers a level that the points do not reach or that is above its highest", t => {
  const { state, plus } = open(t, { points: 2 })
  assert.ok(plus(bash))
  assert.equal(plus(magnum), undefined, "it takes three points with what it needs")
  plus(bash).click()
  plus(provoke).click()
  assert.deepEqual([plus(bash), plus(provoke)], [undefined, undefined])
  state.apply({ type: "parameter", values: { skillPoints: 9 } })
  state.apply({ type: "skills", skills: [known(bash, 10, { upgradable: false })] })
  assert.equal(plus(bash), undefined)
  assert.ok(plus(provoke))
})

test("a double click uses a learned skill, and the skill bar is offered the one shown or pointed at", t => {
  const { win, used, placed, cell, button, tab } = open(t)
  const on = (id, type) => { for (const handler of cell(id).listeners[type]) handler({}) }
  on(provoke, "dblclick")
  assert.deepEqual(used, [], "a skill without a level cannot be used")
  on(bash, "dblclick")
  assert.deepEqual(used, [{ id: bash, level: 3, kind: 1, range: 1, name: "Bash" }])
  cell(bash).click()
  button(ui.skills.toBar).click()
  assert.deepEqual(placed, [{ id: bash, level: 3, name: "Bash" }])
  on(bash, "pointerenter")
  assert.deepEqual(win.pointedSkill(), { id: bash, level: 3, name: "Bash" })
  win.close()
  assert.equal(win.pointedSkill(), undefined, "a closed window has nothing under the pointer")
  win.open()
  tab("Novice")
  on(basic, "dblclick")
  assert.equal(used.length, 1, "a passive skill is not used")
})

test("a tab the server holds back says how many points still have to be spent, and opens with its skills", t => {
  const { state, plus, tab, note, cell } = open(t)
  // The answer of Bifrost's server: nine points on the Novice, and a second job taken at job level 9.
  state.apply({ type: "message", text: "bifrost:gates 9 9 - -" })
  tab("Knight")
  assert.equal(note().textContent, ui.skills.owed(5, 0))
  tab("Swordman")
  plus(bash).click()
  tab("Knight")
  assert.equal(note().textContent, ui.skills.owed(4, 1), "a planned point counts")
  state.apply({ type: "skills", skills: [known(bash, 8), known(parry, 0)] })
  assert.equal(note().hidden, true)
  assert.ok(cell(parry))
})
