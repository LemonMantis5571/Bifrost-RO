// The controls of the world (client/controls.mjs) for tests: a page, a scene with one player in it, and what was sent to the
// server and told to the player.

// The controls with a page and a world of their own; `tick` runs what they do many times a second.
export async function controlled(t, more = {}) {
  const { createControls } = await import("../../controls.mjs")
  const before = [globalThis.document, globalThis.addEventListener]
  const clock = { now: 1000 }, keys = {}, listeners = {}, sent = [], told = [], menus = []
  /** @type {() => void} */
  let tick = () => {}
  t.mock.method(performance, "now", () => clock.now)
  t.mock.method(globalThis, "setInterval", run => { tick = run; return {} })
  globalThis.document = /** @type {any} */ ({ documentElement: { dataset: {} } })
  globalThis.addEventListener = /** @type {any} */ ((type, run) => { keys[type] = run })
  globalThis.HTMLInputElement ??= /** @type {any} */ (class {})
  globalThis.HTMLTextAreaElement ??= /** @type {any} */ (class {})
  t.after(() => { [globalThis.document, globalThis.addEventListener] = before })
  const bob = { id: 7, kind: "player", name: "Bob", cell: { x: 20, y: 10 }, path: undefined, position: () => bob.cell }
  const scene = {
    map: "prontera", actors: new Map(/** @type {[number, any][]} */ ([[7, bob]])), selfCell: { x: 10, y: 10 }, selfStanding: { x: 10, y: 10 }, groundItems: new Map(),
    pick: () => ({ kind: "actor", actor: bob }), nearActor: () => undefined, nearItem: () => undefined, markCell: cell => sent.push(["mark", cell.x, cell.y]), destinationFor: goal => goal,
    turnSelfTowards: () => ({ direction: 6, headDirection: 0 }), setTarget() {}, setHover() {}, setCursorCell() {}, setAim() {}, camera: {},
  }
  const state = { accountId: 42, self: { dead: false, sitting: false }, attackRange: 1, items: new Map() }
  /** @type {any} */
  const session = { move: (x, y) => sent.push(["move", x, y]), turn: (...way) => sent.push(["turn", ...way]), sit() {} }
  const canvas = { dataset: {}, addEventListener: (type, run) => { (listeners[type] ??= []).push(run) } }
  const controls = createControls(/** @type {any} */ ({ canvas, scene, session, state, onNotice: text => told.push(text), onContext: target => menus.push(target), ...more }))
  const press = (type, more = {}) => { for (const run of listeners[type] ?? []) run({ clientX: 5, clientY: 5, button: 0, shiftKey: false, ...more }) }
  const rightClick = (shiftKey = false) => { for (const type of ["pointerdown", "pointerup"]) press(type, { button: 2, shiftKey }) }
  const after = ms => { clock.now += ms; tick() }
  return { controls, scene, session, state, sent, told, menus, bob, press, rightClick, after, key: key => keys.keydown({ key, target: {}, preventDefault() {} }) }
}
