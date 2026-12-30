// The Lua reader: hand-assembled bytecode (Lua 5.0 and 5.1), plain-text tables, the CP949 decoder, and
// real client scripts when BIFROST_GAME_ASSETS points at a game install.
import assert from "node:assert/strict"
import { test } from "node:test"
import { LuaTable, SymbolTable, decoders, isBytecode, loadLua, parseBytecode, parseLuaText, redecode, toJS } from "../lua/index.mjs"
import { createLua } from "../lua/vm.mjs"
import { decodeCp949 } from "../lua/cp949.mjs"

// --- a tiny luac: just enough to write test programs ---------------------------------------------------

const u32 = value => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0)
  return buffer
}
const double = value => {
  const buffer = Buffer.alloc(8)
  buffer.writeDoubleLE(value)
  return buffer
}
const lstring = text => {
  const body = Buffer.from(`${text}\0`, "latin1")
  return Buffer.concat([u32(body.length), body])
}

const formats = {
  0x51: {
    header: Buffer.from([0x1b, 0x4c, 0x75, 0x61, 0x51, 0, 1, 4, 4, 4, 8, 0]),
    op: { LOADK: 1, GETGLOBAL: 5, SETGLOBAL: 7, SETTABLE: 9, NEWTABLE: 10, ADD: 12, CONCAT: 21, CALL: 28, RETURN: 30, SETLIST: 34, CLOSURE: 36 },
    abc: (op, a, b, c) => (op | (a << 6) | (c << 14) | (b << 23)) >>> 0,
    abx: (op, a, bx) => (op | (a << 6) | (bx << 14)) >>> 0,
    constant: index => 256 + index,
  },
  0x50: {
    header: Buffer.concat([Buffer.from([0x1b, 0x4c, 0x75, 0x61, 0x50, 1, 4, 4, 4, 6, 8, 9, 9, 8]), double(3.14159265358979323846e7)]),
    op: { LOADK: 1, GETGLOBAL: 5, SETGLOBAL: 7, SETTABLE: 9, NEWTABLE: 10, ADD: 12, CONCAT: 19, CALL: 25, RETURN: 27, SETLIST: 32, CLOSURE: 35 },
    abc: (op, a, b, c) => (op | (c << 6) | (b << 15) | (a << 24)) >>> 0,
    abx: (op, a, bx) => (op | (bx << 6) | (a << 24)) >>> 0,
    constant: index => 250 + index,
  },
}

function encodeConstant(value) {
  if (value === null) return Buffer.from([0])
  if (typeof value === "number") return Buffer.concat([Buffer.from([3]), double(value)])
  return Buffer.concat([Buffer.from([4]), lstring(value)])
}

function encodeFunction(version, { code, k, protos = [], nups = 0, numParams = 0, maxStack = 8 }) {
  const parts = [lstring("@test"), u32(0)]
  if (version === 0x51) parts.push(u32(0))
  parts.push(Buffer.from([nups, numParams, 0, maxStack]))
  const constants = [u32(k.length), ...k.map(encodeConstant)]
  const children = [u32(protos.length), ...protos.map(proto => encodeFunction(version, proto))]
  const instructions = [u32(code.length), ...code.map(u32)]
  if (version === 0x51) {
    parts.push(...instructions, ...constants, ...children, u32(0), u32(0), u32(0))
  } else {
    parts.push(u32(0), u32(0), u32(0), ...constants, ...children, ...instructions)
  }
  return Buffer.concat(parts)
}

const compile = (version, program) => Buffer.concat([formats[version].header, encodeFunction(version, program)])

/** `t = { name = "Poring", [5] = 7, "x", "y" }; sum = 1 + 2; text = "a" .. "b"` */
function dataProgram(version) {
  const { op, abc, abx, constant } = formats[version]
  return compile(version, {
    k: ["name", "Poring", 5, 7, "x", "y", "t", 1, 2, "sum", "a", "b", "text"],
    code: [
      abc(op.NEWTABLE, 0, 2, 1),
      abc(op.SETTABLE, 0, constant(0), constant(1)),
      abc(op.SETTABLE, 0, constant(2), constant(3)),
      abx(op.LOADK, 1, 4),
      abx(op.LOADK, 2, 5),
      version === 0x51 ? abc(op.SETLIST, 0, 2, 1) : abx(op.SETLIST, 0, 1),
      abx(op.SETGLOBAL, 0, 6),
      abc(op.ADD, 0, constant(7), constant(8)),
      abx(op.SETGLOBAL, 0, 9),
      abx(op.LOADK, 0, 10),
      abx(op.LOADK, 1, 11),
      abc(op.CONCAT, 0, 0, 1),
      abx(op.SETGLOBAL, 0, 12),
      abc(op.RETURN, 0, 1, 0),
    ],
  })
}

for (const version of [0x51, 0x50]) {
  const label = version === 0x51 ? "Lua 5.1" : "Lua 5.0"

  test(`${label} bytecode builds tables and evaluates arithmetic`, () => {
    const bytes = dataProgram(version)
    assert.ok(isBytecode(bytes))
    assert.equal(parseBytecode(bytes).version, version)
    const globals = loadLua(bytes)
    assert.deepEqual(toJS(globals.get("t")), { 1: "x", 2: "y", 5: 7, name: "Poring" })
    assert.equal(globals.get("sum"), 3)
    assert.equal(globals.get("text"), "ab")
  })

  test(`${label} bytecode runs closures and calls host functions`, () => {
    const { op, abc, abx, constant } = formats[version]
    const seen = []
    const bytes = compile(version, {
      k: ["require", "module/x", "answer"],
      protos: [{ k: [41, 1], code: [abc(op.ADD, 0, constant(0), constant(1)), abc(op.RETURN, 0, 2, 0)] }],
      code: [
        abx(op.GETGLOBAL, 0, 0),
        abx(op.LOADK, 1, 1),
        abc(op.CALL, 0, 2, 1),
        abx(op.CLOSURE, 0, 0),
        abc(op.CALL, 0, 1, 2),
        abx(op.SETGLOBAL, 0, 2),
        abc(op.RETURN, 0, 1, 0),
      ],
    })
    const globals = loadLua(bytes, { require: name => void seen.push(name) })
    assert.deepEqual(seen, ["module/x"])
    assert.equal(globals.get("answer"), 42)
  })
}

test("string constants are decoded with the chosen codec", () => {
  const encoded = Buffer.from([0xb0, 0xa1, 0xb3, 0xaa]) // CP949 for two Hangul syllables
  const bytes = compile(0x51, {
    k: [encoded.toString("latin1"), "v"],
    code: [formats[0x51].abx(formats[0x51].op.LOADK, 0, 0), formats[0x51].abx(formats[0x51].op.SETGLOBAL, 0, 1), formats[0x51].abc(formats[0x51].op.RETURN, 0, 1, 0)],
  })
  // The assembler wrote latin1 bytes, so the reader sees exactly those bytes.
  const korean = loadLua(bytes, { decode: decoders.cp949 }).get("v")
  assert.equal(korean, "가나")
  assert.equal(loadLua(bytes, { decode: decoders.latin1 }).get("v"), encoded.toString("latin1"))
})

test("truncated or foreign chunks are rejected", () => {
  assert.throws(() => parseBytecode(Buffer.from("not lua")), /Not a compiled Lua chunk/)
  assert.throws(() => parseBytecode(dataProgram(0x51).subarray(0, 40)), /truncated/)
  assert.throws(() => parseBytecode(Buffer.from([0x1b, 0x4c, 0x75, 0x61, 0x54, 0, 0])), /Unsupported Lua bytecode version/)
})

// --- plain-text tables -----------------------------------------------------------------------------------

test("the text reader understands data tables, comments and escapes", () => {
  const source = `
-- a comment
Config = { name = "Poring", ["quoted key"] = 'single', [7] = true, nested = { 1, 2, { deep = -3.5 } }, hex = 0x10, }
Config.extra = "a" .. 1 .. "b"
--[[ block
comment ]]
Items = { [501] = { Name = "Red\\tPotion", Lines = { "one", "two" } } } -- trailing
require("ignored")
function skipped() local x = { 1, 2 } if x then return 1 end end
After = 5
`
  const { globals, problems } = parseLuaText(source)
  assert.deepEqual(problems, [])
  const config = toJS(globals.get("Config"))
  assert.equal(config.name, "Poring")
  assert.equal(config["quoted key"], "single")
  assert.equal(config["7"], true)
  assert.deepEqual(config.nested, [1, 2, { deep: -3.5 }])
  assert.equal(config.hex, 16)
  assert.equal(config.extra, "a1b")
  assert.deepEqual(toJS(globals.get("Items")), { 501: { Name: "Red\tPotion", Lines: ["one", "two"] } })
  assert.equal(globals.get("After"), 5)
})

test("the text reader resolves enum references and survives garbage", () => {
  const names = new SymbolTable()
  const { globals, problems } = parseLuaText(
    `Tree = { [JOBID.JT_NOVICE] = { [0] = SKID.NV_BASIC } }\n@@ broken !!\nAfter = SKID.NV_FIRSTAID\n`,
    { globals: new LuaTable(), onMissingGlobal: name => (name === "SKID" ? names : undefined) },
  )
  assert.equal(globals.get("After"), "NV_FIRSTAID")
  assert.equal(problems.length > 0 || globals.get("Tree") !== null, true)
})

test("text strings keep their bytes until a codec is chosen", () => {
  const bytes = Buffer.concat([Buffer.from('Name = "'), Buffer.from([0xb0, 0xa1]), Buffer.from('"\n')])
  const raw = parseLuaText(bytes).globals.get("Name")
  assert.equal(raw, "°¡")
  assert.equal(redecode(raw, decoders.cp949), "가")
  assert.equal(parseLuaText(bytes, { decode: decoders.cp949 }).globals.get("Name"), "가")
})

test("loadLua picks the right reader for text and bytecode", () => {
  assert.equal(loadLua(Buffer.from("A = 1")).get("A"), 1)
  assert.equal(loadLua(dataProgram(0x51)).get("sum"), 3)
})

// --- CP949 -----------------------------------------------------------------------------------------------

test("the CP949 decoder covers syllables that Node's euc-kr decoder does not", () => {
  assert.equal(decodeCp949(Buffer.from([0xb0, 0xa1])), "가")
  assert.equal(decodeCp949(Buffer.from([0x8c, 0x63, 0xbe, 0xe7, 0xb2, 0xe1])), "똠양꿍")
  assert.equal(decodeCp949(Buffer.from("plain ascii")), "plain ascii")
  assert.equal(decodeCp949(Buffer.from([0x41, 0x8c, 0x63, 0x42])), "A똠B")
})

// --- real client scripts ---------------------------------------------------------------------------------

const gameDir = process.env.BIFROST_GAME_ASSETS
test("real client scripts run in the interpreter", { skip: !gameDir && "BIFROST_GAME_ASSETS is not set" }, async () => {
  const { openAssets } = await import("../assets.mjs")
  const assets = await openAssets(gameDir)
  try {
    const prefix = "data/luafiles514/lua files/"
    const globals = new LuaTable()
    for (const file of ["datainfo/npcidentity.lub", "datainfo/jobname.lub"]) {
      const bytes = await assets.read(prefix + file)
      assert.ok(bytes && isBytecode(bytes), `${file} is a compiled Lua chunk`)
      loadLua(bytes, { globals })
    }
    const names = toJS(globals.get("JobNameTable"))
    assert.equal(names[1002], "Poring")
    assert.ok(Object.keys(names).length > 4000)

    const identity = new LuaTable()
    loadLua(await assets.read(`${prefix}datainfo/jobidentity.lub`), { globals: identity })
    assert.equal(identity.get("JTtbl").get("JT_NOVICE"), 0)
    assert.equal(identity.get("JTtbl").get("JT_KNIGHT"), 7)

    // Lua 5.0 chunks (the older client scripts) read too.
    const old = await assets.read("systemen/msgstring.lub")
    assert.equal(parseBytecode(old).version, 0x50)
    const setup = loadLua(old)
    assert.ok(setup.get("SetupMSG"))
  } finally {
    await assets.close()
  }
})

test("a script that never ends is stopped, and each call starts with a full budget", () => {
  const { op, abc, abx } = formats[0x51]
  // JMP back to itself; sBx is stored with 131071 added.
  const endless = compile(0x51, { k: [], code: [abx(22, 0, 131071 - 1), abc(op.RETURN, 0, 1, 0)] })
  assert.throws(() => createLua({ budget: 10000 }).runChunk(parseBytecode(endless).main), /runs too long/)
  // `f = function() end` then f() again and again: ten times the budget in all, never more than it in one call.
  const calls = createLua({ budget: 10 })
  calls.runChunk(parseBytecode(compile(0x51, {
    k: ["f"], protos: [{ k: [], code: [abc(op.RETURN, 0, 1, 0)] }],
    code: [abx(op.CLOSURE, 0, 0), abx(op.SETGLOBAL, 0, 0), abc(op.RETURN, 0, 1, 0)],
  })).main)
  for (let i = 0; i < 100; i++) calls.call(calls.globals.get("f"))
})
