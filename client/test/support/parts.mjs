// The parts of a running game for tests of client/game/: a real GameState of the character "Me", and stand-ins that
// write down what is sent to the server, told in the chat and opened.
import { Node } from "./page.mjs"
import { GameState } from "../../state.mjs"
import { ui } from "../../strings.mjs"

export const me = 2000001
/** Lets what waits for a promise go on. */
export const turn = () => new Promise(resolve => setImmediate(resolve))

/** @param {Record<string, any>} [more] what a module takes besides */
export function parts(more = {}) {
  const state = new GameState()
  state.reset(me)
  state.chooseCharacter({ name: "Me", sex: "Male", job: 0, level: 1, hair: 1, hairColor: 0 })
  const sent = [], told = [], opened = [], sounds = []
  /** Anything may be called on it; each call is written down as [name, ...arguments]. */
  const recorder = calls => new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]) } })
  const made = {
    state, session: recorder(sent), tell: text => told.push(text), nameOf: id => `Item ${id}`,
    locale: {
      prepareItems: async () => {}, storages: 1, mapName: map => `Map ${map}`, item: id => ({ id, name: `Item ${id}` }), skill: id => ({ id, name: `Skill ${id}` }),
      quest: id => ({ id, title: `Quest ${id}` }), message: (id, value) => `Message ${id} ${value}`,
    },
    windows: new Proxy({}, { get: (_, window) => new Proxy({}, { get: (_, name) => (...args) => { opened.push([window, name, ...args]) } }) }),
    audio: { play: name => sounds.push(name) }, game: { tidying: undefined, lastBlocked: "", controls: undefined, hud: undefined }, requests: [],
    ...more,
  }
  return { parts: /** @type {any} */ (made), state, sent, told, opened, sounds }
}

/** The question on screen: what it asks, its buttons by what they say, and `answer` to choose or type and accept. */
export async function question() {
  await turn()
  const shown = document.body.children.at(-1)
  if (!(shown instanceof Node)) return undefined
  const form = shown.tag === "form" ? shown : shown.querySelector("form")
  if (!form) return undefined
  const field = form.querySelector("select") ?? form.querySelector("input")
  return {
    text: form.querySelector("h3")?.textContent, options: form.querySelectorAll("option").map(option => option.textContent),
    async answer(value) {
      if (value !== undefined) field.value = value
      for (const handler of form.listeners.submit) handler({ preventDefault() {} })
      await turn()
    },
    async cancel() {
      form.querySelectorAll("button").find(button => button.textContent === ui.dialog.cancel).click()
      await turn()
    },
  }
}
