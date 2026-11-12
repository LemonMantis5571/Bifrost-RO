// A tolerant reader for plain-text Lua data files (`NAME = { ... }` style tables such as iteminfo.lua
// or skillinfolist.lua). It understands assignments to globals (including `a.b.c = ...` paths), table
// constructors, strings, numbers, booleans, `..` and arithmetic on constants, and references to names
// that were defined earlier. It does not run code: function definitions and bare calls such as
// `require("x")` are skipped, and anything it cannot evaluate becomes nil.
//
// Game files mix encodings, so by default the parser keeps every string as a "byte string" (one JavaScript
// character per source byte, i.e. latin1). Pass `decode` to convert each string literal while parsing, or
// call `redecode` later on the fields whose encoding you know.

import { LuaTable, SymbolTable } from "./vm.mjs"
import { decoders } from "./bytecode.mjs"

/** Re-reads a byte string (as produced by the parser without `decode`) with the given decoder. */
export const redecode = (byteString, decode = decoders.cp949) => decode(Buffer.from(byteString, "latin1"))

const keywords = new Set(["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while"])
const blockOpeners = new Set(["function", "if", "do"]) // `for`/`while` own a `do`, so they are not counted here.

class ParseError extends Error {}

// A UTF-8 byte order mark as it looks after the file was read byte by byte.
const utf8Bom = String.fromCharCode(0xef, 0xbb, 0xbf)

const isSpace = code => code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11
const isNameStart = code => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
const isNameChar = code => isNameStart(code) || (code >= 48 && code <= 57)
const isDigit = code => code >= 48 && code <= 57

class Parser {
  constructor(text, { globals, onMissingGlobal, decode }) {
    this.text = text
    this.at = 0
    this.globals = globals
    this.onMissingGlobal = onMissingGlobal
    this.decode = decode
    this.locals = new Map()
  }

  fail(message) {
    throw new ParseError(`${message} at offset ${this.at}`)
  }

  skipSpace() {
    const { text } = this
    for (;;) {
      while (this.at < text.length && isSpace(text.charCodeAt(this.at))) this.at++
      if (text.startsWith("--", this.at)) {
        const long = /^--\[(=*)\[/.exec(text.slice(this.at, this.at + 40))
        if (long) {
          const end = text.indexOf(`]${long[1]}]`, this.at + long[0].length)
          this.at = end === -1 ? text.length : end + long[1].length + 2
        } else {
          const end = text.indexOf("\n", this.at)
          this.at = end === -1 ? text.length : end + 1
        }
      } else if (text.charCodeAt(this.at) === 0xef && text.startsWith(utf8Bom, this.at)) {
        this.at += 3
      } else {
        return
      }
    }
  }

  peek() {
    this.skipSpace()
    return this.text[this.at]
  }

  eat(token) {
    this.skipSpace()
    if (this.text.startsWith(token, this.at)) {
      // Do not split `..` or `==` when looking for a single character token.
      if (token === "." && this.text[this.at + 1] === ".") return false
      if (token === "=" && this.text[this.at + 1] === "=") return false
      this.at += token.length
      return true
    }
    return false
  }

  expect(token) {
    if (!this.eat(token)) this.fail(`Expected "${token}"`)
  }

  name() {
    this.skipSpace()
    const start = this.at
    if (!isNameStart(this.text.charCodeAt(start))) return null
    let end = start + 1
    while (end < this.text.length && isNameChar(this.text.charCodeAt(end))) end++
    this.at = end
    return this.text.slice(start, end)
  }

  peekName() {
    const saved = this.at
    const name = this.name()
    this.at = saved
    return name
  }

  stringLiteral() {
    this.skipSpace()
    const { text } = this
    const quote = text[this.at]
    let bytes
    if (quote === '"' || quote === "'") {
      let at = this.at + 1
      const parts = []
      let start = at
      for (;;) {
        if (at >= text.length) this.fail("Unterminated string")
        const ch = text[at]
        if (ch === quote) break
        if (ch === "\n") this.fail("Unterminated string")
        if (ch === "\\") {
          parts.push(text.slice(start, at))
          const next = text[at + 1]
          at += 2
          if (next >= "0" && next <= "9") {
            let digits = next
            while (digits.length < 3 && text[at] >= "0" && text[at] <= "9") digits += text[at++]
            parts.push(String.fromCharCode(Number(digits) & 255))
          } else if (next === "\r" || next === "\n") {
            parts.push("\n")
            if (next === "\r" && text[at] === "\n") at++
          } else {
            const map = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v" }
            parts.push(map[next] ?? next)
          }
          start = at
        } else {
          at++
        }
      }
      parts.push(text.slice(start, at))
      this.at = at + 1
      bytes = parts.join("")
    } else {
      const long = /^\[(=*)\[/.exec(text.slice(this.at, this.at + 40))
      if (!long) this.fail("Expected a string")
      const close = `]${long[1]}]`
      const from = this.at + long[0].length
      const end = text.indexOf(close, from)
      if (end === -1) this.fail("Unterminated long string")
      bytes = text.slice(from, end).replace(/^\r?\n/, "")
      this.at = end + close.length
    }
    return this.decode ? this.decode(Buffer.from(bytes, "latin1")) : bytes
  }

  numberLiteral() {
    this.skipSpace()
    const match = /^(0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/.exec(this.text.slice(this.at, this.at + 48))
    if (!match) this.fail("Expected a number")
    this.at += match[0].length
    return Number(match[0])
  }

  // expression := unary (binop unary)*  (constants only; precedence: .. right assoc, then + -, then * / %)
  expression() {
    return this.concatenation()
  }

  concatenation() {
    const left = this.additive()
    this.skipSpace()
    if (this.text.startsWith("..", this.at) && this.text[this.at + 2] !== ".") {
      this.at += 2
      const right = this.concatenation()
      const a = typeof left === "number" ? String(left) : left
      const b = typeof right === "number" ? String(right) : right
      return typeof a === "string" && typeof b === "string" ? a + b : null
    }
    return left
  }

  additive() {
    let left = this.multiplicative()
    for (;;) {
      this.skipSpace()
      const ch = this.text[this.at]
      if ((ch === "+" || ch === "-") && !this.text.startsWith("--", this.at)) {
        this.at++
        const right = this.multiplicative()
        left = typeof left === "number" && typeof right === "number" ? (ch === "+" ? left + right : left - right) : null
      } else {
        return left
      }
    }
  }

  multiplicative() {
    let left = this.unary()
    for (;;) {
      this.skipSpace()
      const ch = this.text[this.at]
      if (ch === "*" || ch === "/" || ch === "%") {
        this.at++
        const right = this.unary()
        if (typeof left === "number" && typeof right === "number") {
          left = ch === "*" ? left * right : ch === "/" ? left / right : left - Math.floor(left / right) * right
        } else left = null
      } else {
        return left
      }
    }
  }

  unary() {
    this.skipSpace()
    if (this.text[this.at] === "-" && this.text[this.at + 1] !== "-") {
      this.at++
      const value = this.unary()
      return typeof value === "number" ? -value : null
    }
    if (this.peekName() === "not") {
      this.name()
      const value = this.unary()
      return value === null || value === false
    }
    return this.suffixed()
  }

  suffixed() {
    let value = this.primary()
    for (;;) {
      this.skipSpace()
      const ch = this.text[this.at]
      if (ch === "." && this.text[this.at + 1] !== ".") {
        this.at++
        const key = this.name()
        if (key === null) this.fail("Expected a field name")
        value = this.index(value, key)
      } else if (ch === "[" && !/^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) {
        this.at++
        const key = this.expression()
        this.expect("]")
        value = this.index(value, key)
      } else if (ch === "(" || ch === '"' || ch === "'" || ch === "{") {
        // A call is not evaluated: swallow its arguments and yield nil.
        if (ch === "(") this.skipBalanced("(", ")")
        else if (ch === "{") this.tableConstructor()
        else this.stringLiteral()
        value = null
      } else if (ch === ":") {
        this.at++
        this.name()
        value = null
      } else {
        return value
      }
    }
  }

  index(container, key) {
    if (container instanceof LuaTable) return container.get(key)
    return null
  }

  skipBalanced(open, close) {
    let depth = 0
    const { text } = this
    for (;;) {
      this.skipSpace()
      if (this.at >= text.length) this.fail("Unbalanced brackets")
      const ch = text[this.at]
      if (ch === '"' || ch === "'") { this.stringLiteral(); continue }
      if (ch === open) depth++
      else if (ch === close && --depth === 0) { this.at++; return }
      this.at++
    }
  }

  primary() {
    this.skipSpace()
    const ch = this.text[this.at]
    if (ch === "{") return this.tableConstructor()
    if (ch === '"' || ch === "'") return this.stringLiteral()
    if (ch === "[" && /^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) return this.stringLiteral()
    if (ch === "(") {
      this.at++
      const value = this.expression()
      this.expect(")")
      return value
    }
    if (isDigit(this.text.charCodeAt(this.at)) || (ch === "." && isDigit(this.text.charCodeAt(this.at + 1)))) return this.numberLiteral()
    const name = this.name()
    if (name === null) this.fail("Unexpected character")
    switch (name) {
      case "true": return true
      case "false": return false
      case "nil": return null
      case "function": this.skipFunctionBody(); return null
      default: return this.variable(name)
    }
  }

  variable(name) {
    if (this.locals.has(name)) return this.locals.get(name)
    const value = this.globals.get(name)
    if (value !== null) return value
    return this.onMissingGlobal ? this.onMissingGlobal(name) ?? null : null
  }

  tableConstructor() {
    this.expect("{")
    const table = new LuaTable()
    let position = 1
    for (;;) {
      this.skipSpace()
      if (this.eat("}")) return table
      if (this.text[this.at] === "[" && !/^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) {
        this.at++
        const key = this.expression()
        this.expect("]")
        this.expect("=")
        const value = this.expression()
        if (key !== null) table.set(key, value)
      } else {
        const saved = this.at
        const name = this.name()
        if (name !== null && !keywords.has(name) && this.eat("=")) {
          table.set(name, this.expression())
        } else {
          this.at = saved
          const value = this.expression()
          table.set(position++, value)
        }
      }
      if (!this.eat(",") && !this.eat(";")) {
        this.skipSpace()
        if (this.text[this.at] !== "}") this.fail("Expected \",\" or \"}\"")
      }
    }
  }

  // Skips `(params) body end` after the `function` keyword.
  skipFunctionBody() {
    let depth = 1
    this.skipBalanced("(", ")")
    while (depth > 0) {
      this.skipSpace()
      if (this.at >= this.text.length) this.fail("Unterminated function")
      const ch = this.text[this.at]
      if (ch === '"' || ch === "'") { this.stringLiteral(); continue }
      if (ch === "[" && /^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) { this.stringLiteral(); continue }
      const word = this.name()
      if (word === null) { this.at++; continue }
      if (blockOpeners.has(word)) depth++
      else if (word === "while" || word === "for") { /* their `do` is counted separately */ }
      else if (word === "repeat") depth++
      else if (word === "until") depth--
      else if (word === "end") depth--
    }
  }

  // Assigns `value` at the path (`a`, `a.b`, `a[1].c`) rooted in the globals table.
  assign(root, path, value) {
    let container = null
    if (path.length === 0) {
      if (this.locals.has(root.name)) this.locals.set(root.name, value)
      else this.globals.set(root.name, value)
      return
    }
    container = this.variable(root.name)
    for (let i = 0; i < path.length - 1; i++) container = this.index(container, path[i])
    if (container instanceof LuaTable) container.set(path[path.length - 1], value)
  }

  statement() {
    this.skipSpace()
    const start = this.at
    const first = this.name()
    if (first === null) {
      this.at++
      return
    }
    if (first === "local") {
      if (this.peekName() === "function") { this.name(); this.name(); this.skipFunctionBody(); return }
      const name = this.name()
      if (name !== null && this.eat("=")) this.locals.set(name, this.expression())
      else if (name !== null) this.locals.set(name, null)
      return
    }
    if (first === "function") {
      this.name()
      this.skipFunctionBody()
      return
    }
    if (keywords.has(first)) {
      // Control flow at the top level is not evaluated; step over its keyword and carry on.
      return
    }
    const path = []
    for (;;) {
      this.skipSpace()
      const ch = this.text[this.at]
      if (ch === "." && this.text[this.at + 1] !== ".") {
        this.at++
        path.push(this.name())
      } else if (ch === "[" && !/^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) {
        this.at++
        path.push(this.expression())
        this.expect("]")
      } else {
        break
      }
    }
    if (this.eat("=")) {
      const value = this.expression()
      this.assign({ name: first }, path, value)
      return
    }
    // A call statement such as require("x") or dofile("y").
    this.at = start
    this.name()
    for (;;) {
      this.skipSpace()
      const ch = this.text[this.at]
      if (ch === "(") this.skipBalanced("(", ")")
      else if (ch === '"' || ch === "'") this.stringLiteral()
      else if (ch === "{") this.tableConstructor()
      else if (ch === "." || ch === ":") { this.at++; this.name() }
      else if (ch === "[" && !/^\[=*\[/.test(this.text.slice(this.at, this.at + 40))) this.skipBalanced("[", "]")
      else return
    }
  }

  recover() {
    // Resume at the next line that looks like the start of a global assignment.
    const rest = /\n[ \t]*[A-Za-z_][\w.]*[ \t]*=[^=]/g
    rest.lastIndex = this.at
    const found = rest.exec(this.text)
    this.at = found ? found.index + 1 : this.text.length
  }

  run() {
    const problems = []
    while (this.skipSpace(), this.at < this.text.length) {
      const before = this.at
      try {
        this.statement()
      } catch (error) {
        if (!(error instanceof ParseError)) throw error
        problems.push(error.message)
        this.recover()
      }
      if (this.at === before) this.at++
    }
    return problems
  }
}

/**
 * Evaluates the data assignments in a plain-text Lua file.
 * @param {string|Buffer} input Lua source; a Buffer is read as latin1 so that every byte survives.
 * @param {{globals?: LuaTable, onMissingGlobal?: (name: string) => unknown, decode?: (bytes: Buffer) => string}} options
 * @returns {{globals: LuaTable, problems: string[]}} the global table plus recoverable parse problems
 */
export function parseLuaText(input, { globals = new LuaTable(), onMissingGlobal, decode } = {}) {
  const text = typeof input === "string" ? input : input.toString("latin1")
  const parser = new Parser(text, { globals, onMissingGlobal, decode })
  const problems = parser.run()
  return { globals, problems }
}

export { SymbolTable }
