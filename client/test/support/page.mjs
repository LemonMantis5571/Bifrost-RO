// A small stand-in for the DOM, for tests of the windows: enough for el(), createWindow() and what they draw. A test
// imports it before the window it opens. What listens on the page itself is heard through tell().

// What the browser makes of a child: anything that is no node becomes its text, so a null is the word "null".
const child = (parent, node) => {
  if (!(node instanceof Node)) return String(node)
  node.parentNode = parent
  return node
}

export class Node {
  #value
  constructor(tag) {
    Object.assign(this, {
      tag, children: [], textContent: "", className: "", dataset: {}, attributes: {}, listeners: {}, hidden: false, disabled: false, checked: false, selected: false,
      offsetWidth: 100, offsetHeight: 100, offsetLeft: 0, offsetTop: 0,
    })
    this.style = { setProperty() {} }
  }
  // Its classes one by one; `className` always names them all.
  get classList() {
    const names = () => new Set(this.className.split(" ").filter(Boolean))
    const put = set => { this.className = [...set].join(" ") }
    const toggle = (name, on = !names().has(name)) => {
      const set = names()
      if (on) set.add(name)
      else set.delete(name)
      put(set)
      return on
    }
    return { contains: name => names().has(name), toggle, add: (...list) => list.forEach(name => toggle(name, true)), remove: (...list) => list.forEach(name => toggle(name, false)) }
  }
  // What a field holds. A list that was not set has its chosen option's, or the first one's.
  get value() {
    if (this.#value !== undefined || this.tag !== "select") return this.#value ?? ""
    const options = this.querySelectorAll("option")
    return (options.find(option => option.selected) ?? options[0])?.value ?? ""
  }
  set value(value) { this.#value = String(value ?? "") }
  get options() { return this.tag === "select" ? this.querySelectorAll("option") : undefined }
  get childElementCount() { return this.children.length }
  get firstElementChild() { return this.children.find(node => node instanceof Node) ?? null }
  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
  removeEventListener(type, handler) { this.listeners[type] = (this.listeners[type] ?? []).filter(other => other !== handler) }
  append(...nodes) { this.children.push(...nodes.map(node => child(this, node))) }
  prepend(...nodes) { this.children.unshift(...nodes.map(node => child(this, node))) }
  replaceChildren(...nodes) { this.children = nodes.map(node => child(this, node)) }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this) }
  contains(node) { return node === this || this.children.some(inner => inner instanceof Node && inner.contains(node)) }
  querySelectorAll(tag) { return this.children.flatMap(node => (node instanceof Node ? [...(node.tag === tag ? [node] : []), ...node.querySelectorAll(tag)] : [])) }
  querySelector(tag) { return this.querySelectorAll(tag)[0] }
  closest() { return null }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 } }
  scrollIntoView() {}
  select() {}
  focus() { document.activeElement = this }
  blur() { if (document.activeElement === this) document.activeElement = document.body }
  // A button that is off takes no click.
  click() {
    if (this.disabled) return
    const event = { target: this, preventDefault() {}, stopPropagation() {} }
    for (const handler of this.listeners.click ?? []) handler(event)
    this.onclick?.(event)
  }
}
globalThis.HTMLInputElement = class {}
globalThis.HTMLTextAreaElement = class {}
globalThis.HTMLSelectElement = class {}
// A screen that no question about it fits: neither small nor touched with a finger.
globalThis.matchMedia = /** @type {any} */ (() => ({ matches: false, addEventListener() {} }))
globalThis.innerWidth = 1280
globalThis.innerHeight = 800
globalThis.document = {
  createElement: tag => new Node(tag), createDocumentFragment: () => new Node("fragment"), getElementById: () => null,
  addEventListener() {}, body: new Node("body"), documentElement: new Node("html"),
}
document.activeElement = document.body

const heard = {}
globalThis.addEventListener = (type, handler) => { (heard[type] ??= []).push(handler) }
globalThis.removeEventListener = (type, handler) => { heard[type] = (heard[type] ?? []).filter(other => other !== handler) }

/** Something that happens on the page itself, such as a key: told to what listens there until one of them stops it. */
export function tell(type, event = {}) {
  let stopped = false
  for (const handler of [...(heard[type] ?? [])]) if (!stopped) handler({ target: document.body, preventDefault() {}, stopPropagation() {}, ...event, stopImmediatePropagation() { stopped = true; event.stopImmediatePropagation?.() } })
}
