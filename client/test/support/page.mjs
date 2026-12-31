// A small stand-in for the DOM, for tests of the windows: enough for el(), createWindow() and what they draw. A test
// imports it before the window it opens.
export class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", className: "", dataset: {}, attributes: {}, listeners: {}, hidden: false, offsetWidth: 100, offsetHeight: 100, offsetLeft: 0, offsetTop: 0 })
    this.style = { setProperty() {} }
    this.classList = { add() {}, remove() {}, toggle() {} }
  }
  get childElementCount() { return this.children.length }
  setAttribute(name, value) { this.attributes[name] = value }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
  append(...nodes) { this.children.push(...nodes.flat().filter(Boolean)) }
  replaceChildren(...nodes) { this.children = nodes.filter(Boolean) }
  querySelectorAll(tag) { return this.children.flatMap(child => (child instanceof Node ? [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)] : [])) }
  querySelector(tag) { return this.querySelectorAll(tag)[0] }
  scrollIntoView() {}
  focus() {}
  click() { for (const handler of this.listeners.click ?? []) handler({ target: this, preventDefault() {}, stopPropagation() {} }) }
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
