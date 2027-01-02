// The notice of an item the character just got (client/ui/item-obtained.mjs): its picture and name, for five seconds.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { createItemObtained } = await import("../ui/item-obtained.mjs")
const { ui } = await import("../strings.mjs")

test("the notice names the item and how many, and goes after five seconds", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { root, show } = createItemObtained({ assets: {} })
  const node = /** @type {any} */ (root)
  assert.equal(node.hidden, true)
  show({ name: "Jellopy", count: 3, picture: undefined })
  assert.equal(node.hidden, false)
  assert.equal(node.querySelector("span").textContent, ui.combat.obtained("Jellopy", 3))
  assert.ok(node.querySelector("canvas") instanceof Node)
  t.mock.timers.tick(4000)
  show({ name: "Apple", count: 1, picture: undefined })
  t.mock.timers.tick(4000)
  assert.equal(node.hidden, false, "the next item has its own five seconds")
  assert.equal(node.querySelectorAll("span").length, 1, "and takes the place of the one before")
  t.mock.timers.tick(1000)
  assert.equal(node.hidden, true)
})
