// A small Lua virtual machine, just large enough to run the data scripts that Ragnarok clients ship:
// table constructors, global assignments, string/number operations, closures and plain function calls.
// It executes both Lua 5.0 and Lua 5.1 bytecode (see bytecode.mjs).
//
// Lua values map to JavaScript as: nil -> null, booleans and strings as themselves, numbers as doubles,
// tables -> LuaTable, functions -> LuaClosure or a native JavaScript function that takes the Lua arguments
// and returns an array of results.

export class LuaTable {
  constructor() {
    this.map = new Map()
    this.meta = null
  }

  get(key) {
    const value = this.map.get(key)
    return value === undefined ? null : value
  }

  set(key, value) {
    if (key === null || key === undefined) throw new Error("Lua: table index is nil")
    if (typeof key === "number" && Number.isNaN(key)) throw new Error("Lua: table index is NaN")
    if (value === null || value === undefined) this.map.delete(key)
    else this.map.set(key, value)
  }

  /** The border `#t` for a sequence that starts at 1. */
  length() {
    let count = 0
    while (this.map.has(count + 1)) count++
    return count
  }

  entries() {
    return this.map.entries()
  }
}

/** A table that answers every lookup with the key itself, standing in for enum tables like SKID. */
export class SymbolTable extends LuaTable {
  get(key) {
    return typeof key === "string" ? key : super.get(key)
  }
}

export class LuaClosure {
  constructor(proto, upvalues) {
    this.proto = proto
    this.upvalues = upvalues
  }
}

class Upvalue {
  constructor(registers, index) {
    this.registers = registers
    this.index = index
    this.closed = false
    this.value = null
  }

  get() {
    return this.closed ? this.value : this.registers[this.index]
  }

  set(value) {
    if (this.closed) this.value = value
    else this.registers[this.index] = value
  }

  close() {
    this.value = this.registers[this.index]
    this.closed = true
    this.registers = null
  }
}

// Canonical opcodes shared by both bytecode generations.
const Op = Object.freeze(Object.fromEntries([
  "MOVE", "LOADK", "LOADBOOL", "LOADNIL", "GETUPVAL", "GETGLOBAL", "GETTABLE", "SETGLOBAL", "SETUPVAL",
  "SETTABLE", "NEWTABLE", "SELF", "ADD", "SUB", "MUL", "DIV", "MOD", "POW", "UNM", "NOT", "LEN", "CONCAT",
  "JMP", "EQ", "LT", "LE", "TEST", "TESTSET", "CALL", "TAILCALL", "RETURN", "FORLOOP", "FORPREP", "TFORLOOP",
  "TFORPREP", "SETLIST", "SETLISTO", "CLOSE", "CLOSURE", "VARARG",
].map((name, index) => [name, index])))

const lua51 = [
  "MOVE", "LOADK", "LOADBOOL", "LOADNIL", "GETUPVAL", "GETGLOBAL", "GETTABLE", "SETGLOBAL", "SETUPVAL",
  "SETTABLE", "NEWTABLE", "SELF", "ADD", "SUB", "MUL", "DIV", "MOD", "POW", "UNM", "NOT", "LEN", "CONCAT",
  "JMP", "EQ", "LT", "LE", "TEST", "TESTSET", "CALL", "TAILCALL", "RETURN", "FORLOOP", "FORPREP", "TFORLOOP",
  "SETLIST", "CLOSE", "CLOSURE", "VARARG",
].map(name => Op[name])

const lua50 = [
  "MOVE", "LOADK", "LOADBOOL", "LOADNIL", "GETUPVAL", "GETGLOBAL", "GETTABLE", "SETGLOBAL", "SETUPVAL",
  "SETTABLE", "NEWTABLE", "SELF", "ADD", "SUB", "MUL", "DIV", "POW", "UNM", "NOT", "CONCAT", "JMP", "EQ",
  "LT", "LE", "TEST", "CALL", "TAILCALL", "RETURN", "FORLOOP", "FORPREP", "TFORLOOP", "TFORPREP", "SETLIST",
  "SETLISTO", "CLOSE", "CLOSURE",
].map(name => Op[name])

const maxCallDepth = 150
// How many instructions one chunk, or one call into it, may run before it counts as a script that never ends, which
// would hang the start of the host. The biggest table of an install that was measured runs 62,000, and an iteminfo of
// 30,000 items would run some ten million, by estimate. This many take a second or two.
const defaultBudget = 100_000_000
const lua50ConstantBase = 250
const flushSize = { 0x50: 32, 0x51: 50 }

export const typeOf = value => {
  if (value === null || value === undefined) return "nil"
  if (value instanceof LuaTable) return "table"
  if (value instanceof LuaClosure || typeof value === "function") return "function"
  return typeof value
}

const isFalse = value => value === null || value === undefined || value === false

export function numberToString(value) {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value)
  if (!Number.isFinite(value)) return Number.isNaN(value) ? "nan" : value > 0 ? "inf" : "-inf"
  return String(Number(value.toPrecision(14)))
}

export function toNumber(value) {
  if (typeof value === "number") return value
  if (typeof value === "string") {
    const text = value.trim()
    if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(text) || /^[-+]?0[xX][0-9a-fA-F]+$/.test(text)) return Number(text)
  }
  return null
}

const toStringValue = value => (typeof value === "number" ? numberToString(value) : typeof value === "string" ? value : null)

function lookup(vm, container, key) {
  for (let depth = 0; depth < 100; depth++) {
    if (container instanceof LuaTable) {
      const value = container.get(key)
      if (value !== null || !container.meta) return value
      const handler = container.meta.get("__index")
      if (handler === null) return null
      if (handler instanceof LuaTable) { container = handler; continue }
      return call(vm, handler, [container, key])[0] ?? null
    }
    if (typeof container === "string") return vm.stringLibrary.get(key)
    if (vm.lenient) return null
    throw new Error(`Lua: attempt to index a ${typeOf(container)} value (key ${String(key)})`)
  }
  throw new Error("Lua: __index chain is too deep")
}

function arithmetic(vm, op, left, right) {
  const a = toNumber(left)
  const b = toNumber(right)
  if (a === null || b === null) {
    if (vm.lenient) return null
    throw new Error(`Lua: attempt to perform arithmetic on a ${typeOf(a === null ? left : right)} value`)
  }
  switch (op) {
    case Op.ADD: return a + b
    case Op.SUB: return a - b
    case Op.MUL: return a * b
    case Op.DIV: return a / b
    case Op.MOD: return a - Math.floor(a / b) * b
    default: return a ** b
  }
}

function lessThan(left, right, orEqual) {
  if (typeof left === "number" && typeof right === "number") return orEqual ? left <= right : left < right
  if (typeof left === "string" && typeof right === "string") return orEqual ? left <= right : left < right
  throw new Error(`Lua: attempt to compare ${typeOf(left)} with ${typeOf(right)}`)
}

function call(vm, fn, args) {
  if (typeof fn === "function") {
    const result = fn(...args)
    return Array.isArray(result) ? result : result === undefined ? [] : [result]
  }
  if (fn instanceof LuaClosure) return execute(vm, fn, args)
  if (fn instanceof LuaTable && fn.meta?.get("__call")) return call(vm, fn.meta.get("__call"), [fn, ...args])
  if (vm.lenient) return []
  throw new Error(`Lua: attempt to call a ${typeOf(fn)} value`)
}

function execute(vm, closure, args) {
  if (++vm.depth > maxCallDepth) {
    vm.depth--
    throw new Error("Lua: stack overflow")
  }
  try {
    return run(vm, closure, args)
  } finally {
    vm.depth--
  }
}

function run(vm, closure, args) {
  const proto = closure.proto
  const v50 = proto.version === 0x50
  const opcodes = v50 ? lua50 : lua51
  const code = proto.code
  const K = proto.k
  const R = new Array(Math.max(proto.maxStack, 2) + 4).fill(null)
  for (let i = 0; i < proto.numParams; i++) R[i] = args[i] ?? null
  let varargs = []
  if (proto.isVararg) {
    varargs = args.slice(proto.numParams)
    if (v50) {
      // Lua 5.0 hands the extra arguments over in a table called `arg`.
      const table = new LuaTable()
      varargs.forEach((value, index) => table.set(index + 1, value))
      table.set("n", varargs.length)
      R[proto.numParams] = table
    }
  }
  const open = []
  const findUpvalue = index => {
    let found = open.find(upvalue => upvalue.index === index)
    if (!found) {
      found = new Upvalue(R, index)
      open.push(found)
    }
    return found
  }
  const closeFrom = from => {
    for (let i = open.length - 1; i >= 0; i--) {
      if (open[i].index >= from) open.splice(i, 1)[0].close()
    }
  }
  const rk = v50
    ? x => (x >= lua50ConstantBase ? K[x - lua50ConstantBase] : R[x])
    : x => (x & 256 ? K[x & 255] : R[x])

  let pc = 0
  let top = 0
  for (;;) {
    if (--vm.budget < 0) throw new Error("Lua: the script runs too long")
    const i = code[pc++]
    const op = opcodes[i & 63]
    let A, B, C, Bx
    if (v50) {
      C = (i >>> 6) & 511
      B = (i >>> 15) & 511
      A = i >>> 24
      Bx = (i >>> 6) & 0x3ffff
    } else {
      A = (i >>> 6) & 255
      C = (i >>> 14) & 511
      B = i >>> 23
      Bx = i >>> 14
    }
    const sBx = Bx - 131071

    switch (op) {
      case Op.MOVE: R[A] = R[B]; break
      case Op.LOADK: R[A] = K[Bx]; break
      case Op.LOADBOOL:
        R[A] = B !== 0
        if (C) pc++
        break
      case Op.LOADNIL:
        for (let r = A; r <= B; r++) R[r] = null
        break
      case Op.GETUPVAL: R[A] = closure.upvalues[B].get(); break
      case Op.SETUPVAL: closure.upvalues[B].set(R[A]); break
      case Op.GETGLOBAL: {
        const name = K[Bx]
        const value = lookup(vm, vm.globals, name)
        R[A] = value === null && vm.onMissingGlobal ? vm.onMissingGlobal(name) ?? null : value
        break
      }
      case Op.SETGLOBAL: vm.globals.set(K[Bx], R[A]); break
      case Op.GETTABLE: R[A] = lookup(vm, R[B], rk(C)); break
      case Op.SETTABLE: {
        const target = R[A]
        if (target instanceof LuaTable) {
          const key = rk(B)
          if (key !== null || !vm.lenient) target.set(key, rk(C))
        }
        else if (!vm.lenient) throw new Error(`Lua: attempt to index a ${typeOf(target)} value`)
        break
      }
      case Op.NEWTABLE: R[A] = new LuaTable(); break
      case Op.SELF: {
        const object = R[B]
        R[A + 1] = object
        R[A] = lookup(vm, object, rk(C))
        break
      }
      case Op.ADD: case Op.SUB: case Op.MUL: case Op.DIV: case Op.MOD: case Op.POW:
        R[A] = arithmetic(vm, op, rk(B), rk(C))
        break
      case Op.UNM: {
        const value = toNumber(R[B])
        if (value === null && !vm.lenient) throw new Error(`Lua: attempt to perform arithmetic on a ${typeOf(R[B])} value`)
        R[A] = value === null ? null : -value
        break
      }
      case Op.NOT: R[A] = isFalse(R[B]); break
      case Op.LEN: {
        const value = R[B]
        R[A] = typeof value === "string" ? value.length : value instanceof LuaTable ? value.length() : null
        break
      }
      case Op.CONCAT: {
        let text = ""
        for (let r = B; r <= C; r++) {
          const part = toStringValue(R[r])
          if (part === null) {
            if (vm.lenient) { text = null; break }
            throw new Error(`Lua: attempt to concatenate a ${typeOf(R[r])} value`)
          }
          text += part
        }
        R[A] = text
        break
      }
      case Op.JMP: pc += sBx; break
      case Op.EQ: {
        const equal = rk(B) === rk(C)
        if (equal !== (A !== 0)) pc++
        break
      }
      case Op.LT:
      case Op.LE: {
        const result = lessThan(rk(B), rk(C), op === Op.LE)
        if (result !== (A !== 0)) pc++
        break
      }
      case Op.TEST:
        if (v50) {
          // Lua 5.0: if (R(B) <=> C) then R(A) := R(B) else skip the jump that follows.
          if (!isFalse(R[B]) === (C !== 0)) {
            if (A !== 255) R[A] = R[B]
          } else pc++
        } else if (!isFalse(R[A]) !== (C !== 0)) pc++
        break
      case Op.TESTSET:
        if (!isFalse(R[B]) === (C !== 0)) R[A] = R[B]
        else pc++
        break
      case Op.CALL:
      case Op.TAILCALL: {
        const count = B ? B - 1 : top - A - 1
        const results = call(vm, R[A], R.slice(A + 1, A + 1 + count))
        if (op === Op.TAILCALL) {
          closeFrom(0)
          return results
        }
        if (C === 0) {
          for (let r = 0; r < results.length; r++) R[A + r] = results[r] ?? null
          top = A + results.length
        } else {
          for (let r = 0; r < C - 1; r++) R[A + r] = results[r] ?? null
        }
        break
      }
      case Op.RETURN: {
        const count = B ? B - 1 : top - A
        const results = R.slice(A, A + count)
        closeFrom(0)
        return results
      }
      case Op.FORPREP:
        R[A] = arithmetic(vm, Op.SUB, R[A], R[A + 2])
        pc += sBx
        break
      case Op.FORLOOP: {
        const step = R[A + 2]
        const index = R[A] + step
        if (step > 0 ? index <= R[A + 1] : index >= R[A + 1]) {
          pc += sBx
          R[A] = index
          if (!v50) R[A + 3] = index
        }
        break
      }
      case Op.TFORLOOP: {
        if (v50) throw new Error("Lua: generic for loops are not supported in Lua 5.0 chunks")
        const results = call(vm, R[A], [R[A + 1], R[A + 2]])
        for (let r = 0; r < C; r++) R[A + 3 + r] = results[r] ?? null
        if (R[A + 3] !== null) R[A + 2] = R[A + 3]
        else pc++
        break
      }
      case Op.TFORPREP: throw new Error("Lua: generic for loops are not supported in Lua 5.0 chunks")
      case Op.SETLIST:
      case Op.SETLISTO: {
        const table = R[A]
        let count
        let base
        if (v50) {
          count = op === Op.SETLIST ? (Bx % flushSize[0x50]) + 1 : top - A - 1
          base = Bx - (Bx % flushSize[0x50])
        } else {
          count = B === 0 ? top - A - 1 : B
          let batch = C
          if (batch === 0) batch = code[pc++]
          base = (batch - 1) * flushSize[0x51]
        }
        for (let n = 1; n <= count; n++) table.set(base + n, R[A + n])
        break
      }
      case Op.CLOSE: closeFrom(A); break
      case Op.CLOSURE: {
        const child = proto.p[Bx]
        const upvalues = []
        for (let n = 0; n < child.nups; n++) {
          const pseudo = code[pc++]
          const pseudoOp = opcodes[pseudo & 63]
          const source = v50 ? (pseudo >>> 15) & 511 : pseudo >>> 23
          upvalues.push(pseudoOp === Op.MOVE ? findUpvalue(source) : closure.upvalues[source])
        }
        R[A] = new LuaClosure(child, upvalues)
        break
      }
      case Op.VARARG: {
        const count = B === 0 ? varargs.length : B - 1
        for (let n = 0; n < count; n++) R[A + n] = varargs[n] ?? null
        if (B === 0) top = A + count
        break
      }
      default:
        throw new Error(`Lua: unsupported opcode ${i & 63} (${v50 ? "5.0" : "5.1"})`)
    }
  }
}

function buildStringLibrary() {
  const string = new LuaTable()
  const fn = (name, impl) => string.set(name, impl)
  fn("len", s => [String(s).length])
  fn("sub", (s, from, to) => {
    s = String(s)
    const length = s.length
    let start = Math.trunc(from ?? 1)
    let end = Math.trunc(to ?? -1)
    if (start < 0) start = Math.max(length + start + 1, 1)
    else if (start === 0) start = 1
    if (end < 0) end = length + end + 1
    else if (end > length) end = length
    return [start > end ? "" : s.slice(start - 1, end)]
  })
  fn("lower", s => [String(s).toLowerCase()])
  fn("upper", s => [String(s).toUpperCase()])
  fn("rep", (s, n) => [String(s).repeat(Math.max(0, Math.trunc(n)))])
  fn("format", (pattern, ...values) => {
    let index = 0
    return [String(pattern).replace(/%(-?\d*)(?:\.(\d+))?([dioxXsfgc%])/g, (match, width, precision, kind) => {
      if (kind === "%") return "%"
      const value = values[index++]
      let text
      switch (kind) {
        case "d": case "i": text = String(Math.trunc(toNumber(value) ?? 0)); break
        case "x": text = Math.trunc(toNumber(value) ?? 0).toString(16); break
        case "X": text = Math.trunc(toNumber(value) ?? 0).toString(16).toUpperCase(); break
        case "o": text = Math.trunc(toNumber(value) ?? 0).toString(8); break
        case "f": text = (toNumber(value) ?? 0).toFixed(precision === undefined ? 6 : Number(precision)); break
        case "g": text = numberToString(toNumber(value) ?? 0); break
        case "c": text = String.fromCharCode(toNumber(value) ?? 0); break
        default: text = toStringValue(value) ?? String(value)
      }
      if (kind === "s" && precision !== undefined) text = text.slice(0, Number(precision))
      const pad = Number(width.replace("-", "")) || 0
      return width.startsWith("-") ? text.padEnd(pad) : text.padStart(pad)
    })]
  })
  return string
}

/**
 * Creates an interpreter. Options:
 *  - globals: LuaTable of globals to start with (default: a fresh table with the basic library)
 *  - lenient: indexing nil or calling an undefined function yields nil instead of an error; this suits
 *    client scripts that call into engine functions (`JobSkillTab(...)`) that do not exist here
 *  - onMissingGlobal(name): value to use for globals that are not defined, e.g. a SymbolTable
 *  - require(name): handler for require/dofile/loadfile style calls, returns nothing
 *  - budget: how many instructions one runChunk or call may run before it throws
 * @param {{ globals?: any, lenient?: boolean, onMissingGlobal?: (name: string) => any, require?: (name: string) => void, budget?: number }} [options]
 */
export function createLua({ globals, lenient = true, onMissingGlobal, require, budget = defaultBudget } = {}) {
  const vm = {
    globals: globals ?? new LuaTable(),
    lenient,
    onMissingGlobal,
    depth: 0,
    budget,
    stringLibrary: buildStringLibrary(),
  }
  const g = vm.globals
  const define = (name, impl) => { if (g.get(name) === null) g.set(name, impl) }
  define("type", value => [typeOf(value)])
  define("tostring", value => [value === null ? "nil" : toStringValue(value) ?? (typeof value === "boolean" ? String(value) : typeOf(value))])
  define("tonumber", value => [toNumber(value)])
  define("rawget", (table, key) => [table instanceof LuaTable ? table.get(key) : null])
  define("rawset", (table, key, value) => { if (table instanceof LuaTable) table.set(key, value); return [table] })
  define("setmetatable", (table, meta) => { if (table instanceof LuaTable) table.meta = meta; return [table] })
  define("getmetatable", table => [table instanceof LuaTable ? table.meta : null])
  define("select", (index, ...rest) => (index === "#" ? [rest.length] : rest.slice(Math.max(0, index - 1))))
  define("unpack", table => (table instanceof LuaTable ? Array.from({ length: table.length() }, (_, n) => table.get(n + 1)) : []))
  define("next", (table, key) => {
    if (!(table instanceof LuaTable)) return [null]
    const keys = [...table.map.keys()]
    const at = key === null ? 0 : keys.indexOf(key) + 1
    return at < keys.length ? [keys[at], table.get(keys[at])] : [null]
  })
  define("pairs", table => [g.get("next"), table, null])
  define("ipairs", table => [(t, n) => (!(t instanceof LuaTable) || t.get(n + 1) === null ? [null] : [n + 1, t.get(n + 1)]), table, 0])
  define("print", () => [])
  for (const name of ["require", "dofile", "loadfile"]) define(name, file => (require ? require(file) : undefined))
  if (g.get("string") === null) g.set("string", vm.stringLibrary)
  if (g.get("math") === null) {
    const math = new LuaTable()
    for (const name of ["floor", "ceil", "abs", "sqrt", "max", "min"]) math.set(name, (...args) => [Math[name](...args)])
    math.set("mod", (a, b) => [a - Math.floor(a / b) * b])
    math.set("pi", Math.PI)
    g.set("math", math)
  }
  if (g.get("table") === null) {
    const table = new LuaTable()
    table.set("getn", t => [t instanceof LuaTable ? t.length() : 0])
    table.set("insert", (t, a, b) => { if (!(t instanceof LuaTable)) return; if (b === undefined) t.set(t.length() + 1, a); else { for (let n = t.length(); n >= a; n--) t.set(n + 1, t.get(n)); t.set(a, b) } })
    g.set("table", table)
  }
  return {
    globals: g,
    /** Runs a parsed chunk (the `main` of parseBytecode) and returns its results. */
    runChunk(main, args = []) {
      vm.budget = budget
      return execute(vm, new LuaClosure(main, []), args)
    },
    call(fn, ...args) {
      vm.budget = budget
      return call(vm, fn, args)
    },
  }
}

/**
 * Converts a Lua value into plain JavaScript. Sequences 1..n become arrays; any other table becomes an
 * object with stringified keys. Native and Lua functions become null.
 */
export function toJS(value, seen = new Map()) {
  if (value instanceof LuaTable) {
    if (seen.has(value)) return seen.get(value)
    const length = value.length()
    if (length > 0 && length === value.map.size) {
      const array = []
      seen.set(value, array)
      for (let n = 1; n <= length; n++) array.push(toJS(value.get(n), seen))
      return array
    }
    const object = {}
    seen.set(value, object)
    for (const [key, item] of value.entries()) object[typeof key === "number" ? numberToString(key) : String(key)] = toJS(item, seen)
    return object
  }
  if (value instanceof LuaClosure || typeof value === "function") return null
  return value ?? null
}
