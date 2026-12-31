// The two looks a player takes at somebody else (client/ui/inspect.mjs): View Equipment of another player, and the
// monster card of the Wizard's Sense.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { equipSlots, GameState } = await import("../state.mjs")
const { createEquipInspect, createSense } = await import("../ui/inspect.mjs")

// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
const gear = (id, equipped, over = {}) => ({ index: id, id, count: 1, kind: 5, identified: true, equipped, cards: [0, 0, 0, 0], ...over })

function inspecting(prepareItems = async () => {}) {
  const state = new GameState()
  const looked = []
  const locale = { prepareItems, item: id => ({ id, name: `Item ${id}` }), jobName: job => `Job ${job}` }
  const win = createEquipInspect({ state, locale, assets: undefined, onInspect: (info, item) => looked.push(item) })
  const show = (name, ...items) => state.apply({ type: "inspectEquip", name, job: 7, items })
  // What the window lists by place: the item's number, or undefined for an empty place.
  const places = () => win.root.querySelectorAll("div").filter(node => node.className === "inspect-slot").map(node => node.children[1].dataset.itemId)
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  return { win, looked, show, places, texts }
}

test("another player's gear is shown by place, a two-handed weapon in both hands and a costume only when worn", async () => {
  const { win, looked, show, places, texts } = inspecting()
  show("Bob", gear(1116, equipSlots.weapon | equipSlots.shield), gear(2301, equipSlots.armor))
  await drawn()
  assert.ok(win.isOpen)
  assert.ok(texts("strong").includes("Bob"))
  assert.ok(texts("span").includes("Job 7"))
  const none = undefined
  assert.deepEqual(places(), [none, none, none, 1116, 1116, 2301, none, none, none, none])
  show("Bob", gear(19500, equipSlots.costumeTop))
  await drawn()
  assert.deepEqual(places(), [none, none, none, none, none, none, none, none, none, none, 19500])

  const slot = win.root.querySelectorAll("div").find(node => node.dataset.itemId === 19500)
  for (const handler of slot.listeners.contextmenu) handler({ preventDefault() {} })
  assert.deepEqual(looked.map(item => item.id), [19500], "a right click looks closer at the item")
})

test("the player looked at last stays on show when the names of another's gear come late", async () => {
  const waiting = []
  const { win, show, texts } = inspecting(() => new Promise(resolve => waiting.push(resolve)))
  show("Bob", gear(1116, equipSlots.weapon))
  show("Eve", gear(1201, equipSlots.weapon))
  assert.equal(win.isOpen, false, "nothing is shown without its names")
  waiting[1]()
  await drawn()
  waiting[0]()
  await drawn()
  assert.deepEqual(texts("strong"), ["Eve"])
})

test("Sense tells a monster's health, its defenses and what each element does to it, and then the next monster's", () => {
  const state = new GameState()
  const win = createSense({ state, locale: { entity: job => (job === 1002 ? { name: "Poring" } : undefined) } })
  const table = { water: 25, earth: 150, fire: 90, wind: 175, poison: 125, holy: 101, dark: 102, ghost: 103, undead: 104 }
  const facts = () => win.root.querySelectorAll("span").map(node => node.textContent).join(" ")
  const shares = () => win.root.querySelectorAll("strong").map(node => node.textContent)
  state.apply({ type: "monsterInfo", job: 1002, level: 1, size: 1, hp: 12345, def: 7, race: 3, mdef: 5, element: 1, table })
  assert.ok(win.isOpen)
  assert.equal(win.root.querySelectorAll("div").find(node => node.className === "sense-title").textContent, "Poring (Lv. 1)")
  for (const fact of [/\b12,345\b/, /\b7\b/, /\b5\b/]) assert.match(facts(), fact)
  const element = win.root.querySelectorAll("div").find(node => node.className === "sense-meta").children.at(-1)
  assert.equal(element.textContent, "Water", "the server does not say of which level")
  assert.deepEqual(shares(), Object.values(table).map(share => `${share}%`))

  state.apply({ type: "monsterInfo", job: 1113, level: 9, size: 1, hp: 888, def: 0, race: 3, mdef: 0, element: 1, table: { ...table, wind: 200 } })
  assert.match(facts(), /\b888\b/)
  assert.doesNotMatch(facts(), /12,345/)
  assert.equal(shares()[3], "200%")
})
