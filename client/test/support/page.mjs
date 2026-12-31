// A small stand-in for the DOM, for tests of the windows: enough for el(), createWindow() and what they draw. A test
// imports it before the window it opens.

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
    this.classList = { add() {}, remove() {}, toggle() {} }
  }
  // What a field holds. A list that was not set has its chosen option's, or the first one's.
  get value() {
    if (this.#value !== undefined || this.tag !== "select") return this.#value ?? ""
    const options = this.querySelectorAll("option")
    return (options.find(option => option.selected) ?? options[0])?.value ?? ""
  }
  set value(value) { this.#value = String(value ?? "") }
  get childElementCount() { return this.children.length }
  setAttribute(name, value) { this.attributes[name] = value }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
  append(...nodes) { this.children.push(...nodes.map(node => child(this, node))) }
  replaceChildren(...nodes) { this.children = nodes.map(node => child(this, node)) }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this) }
  contains(node) { return node === this || this.children.some(inner => inner instanceof Node && inner.contains(node)) }
  querySelectorAll(tag) { return this.children.flatMap(node => (node instanceof Node ? [...(node.tag === tag ? [node] : []), ...node.querySelectorAll(tag)] : [])) }
  querySelector(tag) { return this.querySelectorAll(tag)[0] }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 } }
  scrollIntoView() {}
  focus() {}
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
globalThis.innerWidth = 1280
globalThis.innerHeight = 800
globalThis.document = {
  createElement: tag => new Node(tag), createDocumentFragment: () => new Node("fragment"), getElementById: () => null,
  addEventListener() {}, body: new Node("body"), documentElement: new Node("html"),
}
globalThis.addEventListener = () => {}
