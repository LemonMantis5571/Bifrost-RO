// The item tooltip shows each fact once: from the game's own description when it has the line, otherwise
// from the item's data.
import assert from "node:assert/strict"
import { test } from "node:test"

// A very small stand-in for the DOM, enough for the el() helper and the tooltip.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.textContent = ""; this.className = "" }
  setAttribute() {}
  addEventListener() {}
  append(...nodes) { this.children.push(...nodes) }
  get text() { return [this.textContent, ...this.children.map(child => child.text)].join(" ").trim() }
}
globalThis.document = { createElement: tag => new Node(tag), addEventListener() {}, body: new Node("body") }

const { itemTooltip } = await import("../ui/inventory.mjs")
const lines = tooltip => tooltip.children.map(child => child.text.replace(/ +/g, " "))

test("a described item does not repeat its weight, type or attack", () => {
  const knife = { name: "Knife", type: "Weapon", weight: 40, atk: 17, def: 0, slots: 3, requiredLevel: 0, description: ["A simple knife.", "", "Type: Dagger", "Attack: 17", "Weight: 40", "Weapon Level: 1"] }
  const shown = lines(itemTooltip(knife, { identified: true }))
  assert.equal(shown[0], "Knife")
  assert.equal(shown.filter(line => /^Weight/.test(line)).length, 1)
  assert.equal(shown.filter(line => /^Type/.test(line)).length, 1)
  assert.equal(shown.filter(line => /^Attack/.test(line)).length, 1)
  assert.ok(shown.some(line => line === "Slots 3"), "Slots is not in the text, so the data supplies it")
})

test("an item without its own lines shows the facts from its data", () => {
  const potion = { name: "Red Potion", type: "Healing Item", weight: 7, atk: 0, def: 0, slots: 0, requiredLevel: 0, description: ["Restores 45-65 HP."] }
  const shown = lines(itemTooltip(potion, { identified: true }))
  assert.deepEqual(shown, ["Red Potion", "Type Healing Item", "Weight 7", "Restores 45-65 HP."])
})

test("the spaced form 'Weight : 3' counts as stated, and an unidentified item hides its name", () => {
  const cake = { name: "Cake", type: "Etc", weight: 3, description: ["Weight : 3"] }
  assert.equal(lines(itemTooltip(cake, { identified: false })).join("|"), "Unidentified item|Type Etc|Weight : 3")
})
