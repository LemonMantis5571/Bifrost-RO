// Reads data tables out of Ragnarok Lua files, whether they are compiled (.lub bytecode) or plain text.
//
//   const globals = new LuaTable()
//   loadLua(bytes, { globals, decode: decoders.cp949 })   // runs the chunk, fills `globals`
//   toJS(globals.get("SKILL_INFO_LIST"))                   // plain JavaScript objects and arrays
import { isBytecode, parseBytecode, decoders } from "./bytecode.mjs"
import { LuaTable, SymbolTable, createLua, toJS, typeOf } from "./vm.mjs"
import { parseLuaText, redecode } from "./text.mjs"

export { LuaTable, SymbolTable, createLua, toJS, typeOf, isBytecode, parseBytecode, decoders, parseLuaText, redecode }

/**
 * Loads one Lua file into `globals` (a fresh LuaTable by default) and returns it.
 * Compiled chunks are executed by the built-in interpreter; text files are read by the tolerant parser.
 * Options: `decode` (string decoder, default CP949 for bytecode and latin1 byte strings for text),
 * `onMissingGlobal(name)` for engine-provided tables, `require(name)` for require/dofile calls.
 * @param {Uint8Array} bytes
 * @param {{ globals?: LuaTable, decode?: (bytes: Uint8Array) => string, onMissingGlobal?: (name: string) => any, require?: (name: string) => void }} [options]
 */
export function loadLua(bytes, { globals = new LuaTable(), decode, onMissingGlobal, require } = {}) {
  if (isBytecode(bytes)) {
    const { main } = parseBytecode(bytes, { decode: decode ?? decoders.cp949 })
    createLua({ globals, onMissingGlobal, require }).runChunk(main)
    return globals
  }
  parseLuaText(bytes, { globals, onMissingGlobal, decode })
  return globals
}
