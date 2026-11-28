// Where the warp portals of every map are, for the red dots on the client's map.
//
// The game server only tells a player about the portals near them. Where all of them are is in its warp
// scripts, one portal a line, with tabs between the four parts:
//
//   alberta,35,241,0	warp	alb001	1,1,pay_fild03,388,63
//   <map>,<x>,<y>,<facing>   warp or warp2   <name>   <width>,<height>,<map it leads to>,<x>,<y>
//
// npc/scripts_warps.conf and npc/pre-re/scripts_warps.conf list the script files the server loads; a line
// that starts with // is switched off. Portals that other scripts make (a quest's, an instance's) are not
// in these files and get no dot.
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"

const tab = String.fromCharCode(9)
const portalLine = new RegExp(`^([A-Za-z0-9_@-]+),(\\d+),(\\d+)(?:,\\d+)?${tab}+warp2?(?:\\([^)]*\\))?${tab}+[^${tab}]+${tab}+\\d+,\\d+,([A-Za-z0-9_@-]+),\\d+,\\d+`)

/** The portals a warp script makes: [{ map, x, y, to }]. */
export function parseWarps(text) {
  const portals = []
  for (const line of text.split(/\r?\n/)) {
    const match = portalLine.exec(line)
    if (match) portals.push({ map: match[1].toLowerCase(), x: Number(match[2]), y: Number(match[3]), to: match[4].toLowerCase() })
  }
  return portals
}

/** The script files a list such as npc/scripts_warps.conf switches on. */
export function listedScripts(conf) {
  return [...conf.matchAll(/^[ \t]*npc:[ \t]*(\S+)/gm)].map(match => match[1])
}

async function scriptsUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const files = []
  for (const entry of entries) {
    const location = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await scriptsUnder(location))
    else if (entry.isFile() && entry.name.endsWith(".txt")) files.push(location)
  }
  return files
}

/**
 * { "<map>": [[x, y, "<map it leads to>"], ...] } from the warp scripts copied out of the game server
 * (rathena-data.mjs). A server whose scripts were not copied gives an empty table.
 */
export async function buildWarps({ rathenaDir }) {
  const read = file => readFile(file, "utf8").catch(() => undefined)
  const lists = (await Promise.all(["npc/scripts_warps.conf", "npc/pre-re/scripts_warps.conf"].map(file => read(path.join(rathenaDir, file))))).filter(text => text !== undefined)
  // Without the lists, every script in the two folders counts.
  const files = lists.length
    ? lists.flatMap(listedScripts).map(file => path.join(rathenaDir, file))
    : [...await scriptsUnder(path.join(rathenaDir, "npc", "warps")), ...await scriptsUnder(path.join(rathenaDir, "npc", "pre-re", "warps"))]
  const warps = {}
  const seen = new Set()
  for (const file of files) {
    const text = await read(file)
    if (text === undefined) continue
    for (const { map, x, y, to } of parseWarps(text)) {
      const key = `${map},${x},${y}`
      if (seen.has(key)) continue
      seen.add(key)
      ;(warps[map] ??= []).push([x, y, to])
    }
  }
  return warps
}
