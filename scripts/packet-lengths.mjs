// Development tool: works out the length of every packet the rAthena map server can send for one client
// version and merges the ones Bifrost has no length for into client/skipped-packets.mjs.
//
//   node scripts/packet-lengths.mjs <folder with rAthena's src/map and src/common headers> [--write]
//
// The folder needs packets.hpp, packets_struct.hpp, mmo.hpp and map.hpp from the rAthena commit that
// rathena/Dockerfile pins (map.hpp defines MESSAGE_SIZE and TALKBOX_MESSAGE_SIZE). Without --write the script only reports what it would add.
//
// rAthena declares most newer packets as packed C structs behind preprocessor conditions on PACKETVER.
// This script evaluates those conditions, measures the structs and reads the header ids. A packet whose
// second field is its own length, or that ends in an open array with a length field, is variable (-1).
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const packetVersion = 20220406
const defines = new Map([["PACKETVER", packetVersion], ["PACKETVER_MAIN_NUM", packetVersion]])

const scalar = {
  int8: 1, uint8: 1, char: 1, bool: 1, int8_t: 1, uint8_t: 1, int16: 2, uint16: 2, int16_t: 2, uint16_t: 2, short: 2,
  int32: 4, uint32: 4, int32_t: 4, uint32_t: 4, int: 4, float: 4, int64: 8, uint64: 8, int64_t: 8, uint64_t: 8,
  t_itemid: 4, // uint32 for every client since 2018-11-21
}

// Packets that end in an open array but carry no length: the server always sends this many entries.
const fixedCounts = { packet_quest_add_header: 3 }

// Headers that live in rAthena's `enum packet_headers`, with the struct each one is sent as.
const enumStructs = {
  questAddType: "packet_quest_add_header", questUpdateType: "packet_quest_update_header",
  questListType: "packet_quest_list_header", openvendingType: "packet_openvending",
  graffiti_entryType: "packet_graffiti_entry", package_item_announceType: "packet_package_item_announce",
  partymemberinfo: "PACKET_ZC_ADD_MEMBER_TO_GROUP", partyinfo: "PACKET_ZC_GROUP_LIST", skillscale: "PACKET_ZC_SKILL_SCALE",
}

// Enum headers sent as structs that live in clif.hpp, which this script does not read: their sizes, as
// clif.cpp documents them for this client version.
const clifLengths = {
  guildLeave: 46, // 0a83 <CID>.L <reason>.40B (ZC_ACK_LEAVE_GUILD_DELNAME)
  guildExpulsion: 46, // 0a82 <CID>.L <reason>.40B (ZC_ACK_BAN_GUILD_DELNAME)
}

// Enum headers that clif.cpp never sends.
const unused = new Set(["openvendingType", "rodexmailList", "authError"])

function evaluate(expression) {
  let text = expression.replace(/[/][/].*$/, "").replace(/[/][*].*?[*][/]/g, "")
  text = text.replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (defines.has(a ?? b) ? "1" : "0"))
  text = text.replace(/[A-Za-z_]\w*/g, name => String(defines.get(name) ?? 0))
  if (!/^[\d\s()<>=!&|+*/-]+$/.test(text)) throw new Error(`Cannot evaluate "${expression}".`)
  return Function(`return (${text})`)()
}

// Keeps the lines a C preprocessor would keep and remembers simple numeric #defines.
function preprocess(source) {
  const kept = []
  const stack = []
  const active = () => stack.every(level => level.on)
  const lines = source.replace(/[/][*][^]*?[*][/]/g, "").split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.replace(/[/][/].*$/, "").trim()
    let match
    if ((match = line.match(/^#\s*if\s+(.*)$/))) {
      const on = active() && Boolean(evaluate(match[1]))
      stack.push({ on, taken: on })
    } else if ((match = line.match(/^#\s*(ifdef|ifndef)\s+(\w+)/))) {
      const on = active() && defines.has(match[2]) === (match[1] === "ifdef")
      stack.push({ on, taken: on })
    } else if ((match = line.match(/^#\s*elif\s+(.*)$/))) {
      const top = stack.pop()
      const on = active() && !top.taken && Boolean(evaluate(match[1]))
      stack.push({ on, taken: top.taken || on })
    } else if (/^#\s*else\b/.test(line)) {
      const top = stack.pop()
      stack.push({ on: active() && !top.taken, taken: true })
    } else if (/^#\s*endif\b/.test(line)) {
      stack.pop()
    } else if (active()) {
      if ((match = line.match(/^#\s*define\s+(\w+)\s+(.+)$/))) {
        try {
          const value = evaluate(match[2])
          if (Number.isFinite(value)) defines.set(match[1], value)
        } catch { /* not a number: a macro Bifrost does not need */ }
      } else if (!line.startsWith("#")) {
        kept.push(line)
      }
    }
  }
  return kept.join("\n")
}

// Reads `struct name { ... }` definitions into { name: [members] }, where a member is
// { type, name, count } and count is undefined for a plain field or "open" for `[]`.
function readStructs(text) {
  const structs = new Map()
  const opening = /\b(?:struct|union)\s+(\w+)\s*\{/g
  let match
  while ((match = opening.exec(text))) {
    const { body, end } = block(text, opening.lastIndex)
    structs.set(match[1], members(body))
    opening.lastIndex = end
  }
  return structs
}

function block(text, start) {
  let depth = 1
  let at = start
  for (; at < text.length && depth; at++) {
    if (text[at] === "{") depth++
    else if (text[at] === "}") depth--
  }
  return { body: text.slice(start, at - 1), end: at }
}

function members(body) {
  const list = []
  let at = 0
  while (at < body.length) {
    const rest = body.slice(at)
    const nested = rest.match(/^\s*(struct|union)\s*(\w+)?\s*\{/)
    if (nested) {
      const inner = block(body, at + nested[0].length)
      const tail = body.slice(inner.end).match(/^\s*(\w+)?\s*((?:\[[^\]]*\])*)\s*;/)
      list.push({ inline: members(inner.body), union: nested[1] === "union", name: tail?.[1] ?? "", count: dimension(tail?.[2]) })
      at = inner.end + (tail?.[0].length ?? 0)
      continue
    }
    const field = rest.match(/^\s*(?:const\s+)?(?:(?:struct|union|enum)\s+)?([\w:]+)\s+(\w+)\s*((?:\[[^\]]*\])*)\s*(?:__attribute__\s*\(\([^)]*\)\))?\s*;/)
    if (field) {
      list.push({ type: field[1], name: field[2], count: dimension(field[3]) })
      at += field[0].length
      continue
    }
    const skip = rest.search(/[;\n]/)
    at += skip < 0 ? rest.length : skip + 1
  }
  return list
}

function dimension(brackets) {
  if (!brackets) return undefined
  let total = 1
  for (const [, inside] of brackets.matchAll(/\[([^\]]*)\]/g)) {
    if (!inside.trim()) return "open"
    total *= evaluate(inside)
  }
  return total
}

// Size in bytes of the fixed part, plus whether the struct ends in an open array.
function measure(name, structs, trail = []) {
  if (name in scalar) return { size: scalar[name], open: false }
  const list = structs.get(name)
  if (!list) throw new Error(`unknown type ${name}`)
  if (trail.includes(name)) throw new Error(`${name} contains itself`)
  return measureMembers(list, structs, [...trail, name])
}

function measureMembers(list, structs, trail, union = false) {
  let size = 0
  let open = false
  for (const member of list) {
    const inner = member.inline ? measureMembers(member.inline, structs, trail, member.union) : measure(member.type, structs, trail)
    if (member.count === "open") { open = true; continue }
    if (inner.open) open = true
    const bytes = inner.size * (member.count ?? 1)
    size = union ? Math.max(size, bytes) : size + bytes
  }
  return { size, open }
}

const lengthField = /^(packet_?len(gth)?|len(gth)?|size|packetsize)$/i

function packetLength(structName, structs) {
  const list = structs.get(structName)
  if (!list) throw new Error(`no struct ${structName}`)
  const second = list[1]
  if (second && !second.inline && lengthField.test(second.name) && scalar[second.type] === 2) return -1
  const { size, open } = measure(structName, structs)
  if (!open) return size
  const count = fixedCounts[structName]
  if (count === undefined) throw new Error(`${structName} ends in an open array but has no length field`)
  const last = list.at(-1)
  return size + count * (last.inline ? measureMembers(last.inline, structs, [structName]).size : measure(last.type, structs).size)
}

function readHeaders(text) {
  const headers = new Map()
  for (const [, name, id] of text.matchAll(/DEFINE_PACKET_HEADER\(\s*(\w+)\s*,\s*(0x[0-9a-fA-F]+)\s*\)/g)) headers.set(name, Number(id))
  const start = text.indexOf("enum packet_headers")
  const body = start < 0 ? "" : text.slice(start, text.indexOf("};", start))
  for (const [, name, id] of body.matchAll(/^\s*(\w+)\s*=\s*(0x[0-9a-fA-F]+)\s*,?/gm)) headers.set(name, Number(id))
  return headers
}

// Packets the browser sends, or that never travel between the map server and a game client.
const notForTheClient = /^(CZ|CH|CA|HC|AC|ZH|HZ|ZI|IZ|AH|HA|ZW|WZ|CS|SC)_/

export function serverPacketLengths(folder) {
  const read = name => readFileSync(path.join(folder, name), "utf8")
  preprocess(read("mmo.hpp"))
  preprocess(read("map.hpp"))
  const text = `${preprocess(read("packets_struct.hpp"))}\n${preprocess(read("packets.hpp"))}`
  const structs = readStructs(text)
  const lengths = new Map()
  const problems = []
  for (const [name, id] of readHeaders(text)) {
    if (notForTheClient.test(name) || unused.has(name)) continue
    if (clifLengths[name]) {
      lengths.set(id, { name, length: clifLengths[name] })
      continue
    }
    const candidates = [enumStructs[name], `PACKET_${name}`, `packet_${name}`].filter(Boolean)
    const structName = candidates.find(candidate => structs.has(candidate))
    if (!structName) {
      problems.push({ id, text: `0x${hex(id)} ${name}: no struct found` })
      continue
    }
    try {
      lengths.set(id, { name, length: packetLength(structName, structs) })
    } catch (error) {
      problems.push({ id, text: `0x${hex(id)} ${name}: ${error.message}` })
    }
  }
  return { lengths, problems }
}

const hex = id => id.toString(16).padStart(4, "0")

async function main() {
  const [folder, flag] = process.argv.slice(2)
  if (!folder) {
    console.error("Usage: node scripts/packet-lengths.mjs <folder with packets.hpp, packets_struct.hpp, mmo.hpp and map.hpp> [--write]")
    process.exitCode = 1
    return
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const target = path.join(root, "client", "skipped-packets.mjs")
  const { skippedPacketLengths } = await import(pathToFileURL(target))
  const { mapPacketLengths } = await import(pathToFileURL(path.join(root, "client", "map-packets.mjs")))
  const { lengths, problems } = serverPacketLengths(folder)

  const added = []
  const changed = []
  const disagree = []
  for (const [id, { name, length }] of [...lengths].sort((a, b) => a[0] - b[0])) {
    const decoded = mapPacketLengths.get(id)
    const skipped = skippedPacketLengths.get(id)
    if (decoded !== undefined && skipped === undefined) {
      if (decoded !== length) disagree.push(`0x${hex(id)} ${name}: map-packets.mjs says ${decoded}, the struct is ${length}`)
    } else if (skipped === undefined) {
      added.push([id, length, name])
    } else if (skipped !== length) {
      changed.push([id, length, name, skipped])
    }
  }
  for (const [id, length, name] of added) console.log(`add    0x${hex(id)} ${String(length).padStart(4)}  ${name}`)
  for (const [id, length, name, old] of changed) console.log(`change 0x${hex(id)} ${old} -> ${length}  ${name}`)
  for (const line of disagree) console.log(`CHECK  ${line}`)
  // A packet the client already has a length for needs no struct.
  const unmeasured = problems.filter(problem => !mapPacketLengths.has(problem.id))
  for (const problem of unmeasured) console.log(`SKIP   ${problem.text}`)
  console.log(`${added.length} to add, ${changed.length} to change, ${disagree.length} to check, ${unmeasured.length} not measured.`)
  if (flag !== "--write") return

  for (const [id, length] of [...added, ...changed]) skippedPacketLengths.set(id, length)
  const rows = [...skippedPacketLengths].sort((a, b) => a[0] - b[0]).map(([id, length]) => `  [0x${hex(id)}, ${length}],`)
  writeFileSync(target, [
    "// Packet sizes for ids the live map server can send that Bifrost does not decode. They come from",
    `// rAthena's packet table and packet structs (PACKETVER ${packetVersion}); scripts/packet-lengths.mjs adds the`,
    "// struct ones. A packet listed here is skipped, not interpreted; a negative size means the length is",
    "// stored at offset 2.",
    "export const skippedPacketLengths = new Map([",
    ...rows,
    "])",
    "",
  ].join("\n"))
  console.log(`Wrote ${rows.length} packet lengths to ${path.relative(root, target)}.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
