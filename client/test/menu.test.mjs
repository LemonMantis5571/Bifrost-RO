// The small questions the windows ask (client/ui/menu.mjs): the right-click menu, "how many?", a line of text, and
// the request that waits at the edge of the screen for an answer.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node, tell } from "./support/page.mjs"

// The menus are kept on the screen by their size.
Node.prototype.getBoundingClientRect = () => ({ width: 120, height: 90 })

// The windows hear a key before the questions do, as in the game, where they are loaded first.
const { createWindow } = await import("../ui/window.mjs")
const { ask, askAmount, askText, openMenu } = await import("../ui/menu.mjs")
const { el } = await import("../ui/dom.mjs")
const { ui } = await import("../strings.mjs")

const page = document.body
const press = text => page.querySelectorAll("button").find(node => node.textContent === text).click()
const send = (node, type, event = {}) => { for (const handler of node.listeners[type]) handler({ preventDefault() {}, stopPropagation() {}, ...event }) }
const form = () => page.querySelector("form")
const shown = text => page.querySelectorAll("button").some(node => node.textContent === text)

test("a line of the right-click menu closes it and does what it says; Esc or a click elsewhere only closes it", () => {
  const done = []
  const open = (x = 10, y = 20) => openMenu(x, y, [{ label: "Use", action: () => done.push("use", shown("Use")) }, false, { label: "Drop", action: () => done.push("drop") }])
  open()
  press("Use")
  assert.deepEqual(done, ["use", false], "the menu is gone before its action begins")
  open()
  tell("keydown", { key: "Escape" })
  assert.equal(shown("Drop"), false)
  open(1275, 795)
  const menu = page.children.at(-1)
  assert.deepEqual([menu.style.left, menu.style.top], ["1156px", "706px"], "a menu opened in the corner stays on the screen")
  tell("pointerdown", { target: menu.children[0] })
  assert.ok(shown("Drop"), "a press on the menu itself leaves it open")
  tell("pointerdown", { target: page })
  assert.equal(shown("Drop"), false)
  assert.equal(done.length, 2)
})

test("how many: never more than there are, All takes the whole stack, and nothing or Esc is no answer", async () => {
  const answer = async act => {
    const asked = askAmount("How many?", 30, { initial: 1 })
    act(form().querySelector("input"))
    if (form()) send(form(), "submit")
    assert.equal(form(), undefined, "the question leaves the screen")
    return asked
  }
  assert.equal(await answer(() => {}), 1)
  assert.equal(await answer(number => { number.value = "12" }), 12)
  assert.equal(await answer(number => { number.value = "99" }), 30)
  assert.equal(await answer(() => press(`${ui.dialog.all} (30)`)), 30)
  assert.equal(await answer(number => { number.value = "0" }), undefined)
  assert.equal(await answer(() => press(ui.dialog.cancel)), undefined)
  assert.equal(await answer(() => tell("keydown", { key: "Escape" })), undefined)
  const single = askAmount("How many?", 1)
  assert.equal(form(), undefined, "a single item needs no question")
  assert.equal(await single, 1)
})

test("Esc closes the question or the menu on top, never the window under it, wherever the cursor is", async () => {
  const win = createWindow({ name: "bag", title: "Bag", content: el("p", {}, "Things") })
  win.open()
  const first = askAmount("How many?", 30)
  const second = askText("What name?")
  // A press on "All" leaves the cursor on that button, which no longer counts as typing (window.mjs).
  const escape = () => tell("keydown", { key: "Escape", target: form().querySelector("button") })
  escape()
  assert.equal(await second, undefined)
  assert.ok(form(), "the older question still waits")
  escape()
  assert.equal(await first, undefined)
  openMenu(10, 20, [{ label: "Drop", action() {} }])
  tell("keydown", { key: "Escape" })
  assert.equal(shown("Drop"), false)
  assert.ok(win.isOpen)
  tell("keydown", { key: "Escape" })
  assert.equal(win.isOpen, false, "with nothing over it the window closes again")
})

test("a name that is needed cannot be left empty, and spaces around it are dropped", async () => {
  const asked = askText("What name?", { required: true })
  const input = form().querySelector("input")
  input.value = "   "
  send(form(), "submit")
  assert.ok(form(), "the question still waits")
  input.value = "  Lif "
  send(form(), "submit")
  assert.equal(await asked, "Lif")
})

test("a request takes one answer, and turns itself down when its time is over", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const heardBack = []
  const invite = () => ask("Join the party?", {
    accept: "Join", decline: "No", seconds: 10, onAccept: () => heardBack.push("yes"), onDecline: () => heardBack.push("no"),
  })
  invite()
  press("Join")
  t.mock.timers.tick(20000)
  assert.deepEqual(heardBack, ["yes"])
  invite()
  t.mock.timers.tick(9999)
  assert.ok(shown("Join"))
  t.mock.timers.tick(1)
  assert.deepEqual(heardBack, ["yes", "no"])
  assert.equal(shown("Join"), false)
  // The one who asked took it back: nobody is told anything.
  invite().dismiss()
  t.mock.timers.tick(20000)
  assert.equal(shown("Join"), false)
  assert.equal(heardBack.length, 2)
})
