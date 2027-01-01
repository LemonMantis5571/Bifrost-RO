// Making a character on the screen after signing in (client/ui/screens.mjs): the choices of Bifrost's own form and of
// the Original look's make window, and what becomes of them when the server refuses the name.
import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { Node } from "./support/page.mjs"
import { turn } from "./support/parts.mjs"
import { createScreens } from "../ui/screens.mjs"
import { ui } from "../strings.mjs"

const words = ui.characters
const veteran = { slot: 0, name: "Veteran", sex: "Male", job: 7, level: 90, jobLevel: 40, hp: 1, maxHp: 1, sp: 1, maxSp: 1, map: "prontera.gat" }

beforeEach(() => { document.documentElement.dataset = /** @type {any} */ ({}) })

/** @param {{ portrait?: (...args: any[]) => any }} [more] */
function open({ portrait = (..._) => {} } = {}) {
  const made = []
  const root = new Node("div")
  const screens = createScreens(/** @type {any} */ (root), {
    onLogin() {}, onRegister() {}, onSelect() {}, onDisconnect() {}, onCreate: (name, look) => made.push([name, look]), portrait,
  })
  const all = tag => root.querySelectorAll(tag)
  // The card's buttons stand before the make window's on the page, so a label they share is the card's.
  const button = label => all("button").find(node => node.textContent === label || node.attributes["aria-label"] === label)
  const form = all("form").find(node => node.className === "character-create")
  const makeWindow = all("form").find(node => node.className === "make-window")
  const name = form.querySelector("input")
  const submit = (node = form) => node.listeners.submit[0]({ preventDefault() {} })
  const heading = all("h2").find(node => node.attributes.id === "characters-title" || node.id === "characters-title")
  const status = all("p").filter(node => /^status-line/.test(node.className))[1]
  const press = label => button(label).click()
  const style = () => all("output")[0].textContent
  return { screens, made, form, makeWindow, name, submit, heading, status, button, press, style }
}

test("an account without characters gets the form at once, with its own gender and the first look", () => {
  const { screens, form, heading, button, name, submit, made, style } = open()
  screens.showCharacters([], true, "", 9, "Female")
  assert.equal(form.hidden, false)
  assert.equal(heading.textContent, words.another)
  assert.equal(button(words.back).hidden, true, "there is nothing to go back to")
  assert.equal(button(words.female).attributes["aria-pressed"], "true")
  assert.equal(style(), words.styleOf(1, 23))
  name.value = " Rosita "
  submit()
  assert.deepEqual(made, [["Rosita", { sex: "Female", hair: 1, hairColor: 0 }]])
})

test("gender, hair style and hair colour are chosen, and the styles go round", () => {
  const { screens, press, submit, made, name, style, button } = open()
  screens.showCharacters([], true, "", 9, "Male")
  press(words.female)
  assert.equal(button(words.male).attributes["aria-pressed"], "false")
  press(words.previousStyle)
  assert.equal(style(), words.styleOf(23, 23))
  press(words.nextStyle)
  press(words.nextStyle)
  press(words.color(9))
  assert.equal(button(words.color(9)).attributes["aria-checked"], "true")
  assert.equal(button(words.color(1)).attributes["aria-checked"], "false")
  name.value = "Rosita"
  submit()
  assert.deepEqual(made, [["Rosita", { sex: "Female", hair: 2, hairColor: 8 }]])
})

test("with characters there, the form takes the place of the list when asked for, and gives it back", () => {
  const { screens, form, heading, press, button } = open()
  screens.showCharacters([veteran], true, "", 9)
  assert.deepEqual([form.hidden, heading.textContent, button(words.another).hidden], [true, words.title, false])
  press(words.another)
  assert.deepEqual([form.hidden, heading.textContent, button(words.back).hidden, button(words.manage).hidden], [false, words.another, false, true])
  press(words.back)
  assert.deepEqual([form.hidden, heading.textContent, button(words.manage).hidden], [true, words.title, false])
  // An account that is full has no button to make another.
  screens.showCharacters([veteran], false, "", 1)
  assert.equal(button(words.another).hidden, true)
})

test("a refused name leaves the name and the look as they were, and says why", () => {
  const { screens, form, press, submit, name, status, style, made } = open()
  screens.showCharacters([veteran], true, "", 9)
  press(words.another)
  press(words.nextStyle)
  name.value = "Veteran"
  submit()
  screens.showCharacters([veteran], true, "Taken.", 9)
  assert.deepEqual([form.hidden, name.value, style()], [false, "Veteran", words.styleOf(2, 23)])
  assert.deepEqual([status.textContent, status.classList.contains("error")], ["Taken.", true])
  name.value = "Rookie"
  submit()
  assert.equal(made.length, 2)
  screens.showCharacters([veteran, { ...veteran, slot: 1, name: "Rookie" }], true, "", 9)
  assert.deepEqual([form.hidden, status.textContent], [true, ""], "the new character is in the list")
  // A message that answers something else, such as a deletion, opens nothing.
  screens.showCharacters([veteran], true, words.deleted, 9)
  assert.equal(form.hidden, true)
})

test("the next account to sign in starts with a look of its own", () => {
  const { screens, press, button, style } = open()
  screens.showCharacters([], true, "", 9, "Male")
  press(words.nextStyle)
  screens.showLogin()
  screens.showCharacters([], true, "", 9, "Female")
  assert.equal(style(), words.styleOf(1, 23))
  assert.equal(button(words.female).attributes["aria-pressed"], "true")
})

test("the Original look makes a character in its own window, which a refusal leaves open too", () => {
  Object.assign(document.documentElement.dataset, { skin: "on", skinSelectScreen: "on", skinMakeScreen: "on" })
  const { screens, form, makeWindow, press, submit, made } = open()
  screens.showCharacters([], true, "", 9, "Female")
  assert.deepEqual([form.hidden, makeWindow.hidden], [true, true], "the select window comes first, as in the game")
  press(words.make)
  assert.deepEqual([form.hidden, makeWindow.hidden], [true, false])
  const name = makeWindow.querySelector("input")
  name.value = "Veteran"
  submit(makeWindow)
  assert.deepEqual(made, [["Veteran", { sex: "Female", hair: 1, hairColor: 0 }]])
  screens.showCharacters([], true, "Taken.", 9, "Female")
  assert.deepEqual([makeWindow.hidden, name.value], [false, "Veteran"])
})

test("a hair style that arrives late is not painted over the one chosen after it", async () => {
  const drawn = []
  let arrive = () => {}
  const { screens, press } = open({
    portrait: (canvas, { hair }) => {
      if (!/^portrait/.test(canvas.className)) return undefined
      drawn.push(hair)
      return new Promise(resolve => { arrive = () => resolve(undefined) })
    },
  })
  screens.showCharacters([], true, "", 9)
  await turn()
  for (let step = 0; step < 3; step++) press(words.nextStyle)
  await turn()
  assert.deepEqual(drawn, [1], "the next one waits for the first")
  arrive()
  await turn()
  assert.deepEqual(drawn, [1, 4], "the styles passed by are left out")
})
