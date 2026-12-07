// The install's data/fogparametertable.txt: the fog the original client draws each map with.
//
//   lines starting with // are comments; the rest is split on '#' into groups of five:
//   map.rsw # near # far # colour # factor #
//
// near and far are fractions of 240 world units (Bifrost's world unit is 5 RO units, see coords.mjs). The
// colour is hex and only its low 24 bits count, as 0xRRGGBB: the table's top byte varies (0xff, 0x22, 0x44)
// and means nothing for the colour, and some entries have seven digits (0xff89003), which parse the same
// way. The factor is kept but not drawn with. A map with no entry has no fog.

/** How many world units a near or far value of 1 stands for. */
export const FOG_DISTANCE = 240

/**
 * @param {Uint8Array|string} source the table's bytes or text
 * @returns {Map<string, {near:number, far:number, color:number[], factor:number}>} keyed by map name, without ".rsw"
 */
export function parseFogTable(source) {
  // Its comments are Korean in the legacy code page; only the map names and numbers matter, and those are ASCII.
  const text = typeof source === "string" ? source : new TextDecoder("latin1").decode(source)
  const tokens = text.split(/\r?\n/).filter(line => !line.trim().startsWith("//")).join("\n")
    .split("#").map(token => token.trim()).filter(token => token !== "")
  const table = new Map()
  for (let i = 0; i + 4 < tokens.length; i += 5) {
    const [name, near, far, colour, factor] = tokens.slice(i, i + 5)
    const value = parseInt(colour, 16)
    const entry = { near: parseFloat(near), far: parseFloat(far), color: [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(channel => channel / 255), factor: parseFloat(factor) }
    // A group that does not hold numbers where they belong means the table has slipped out of step.
    if (!/\.rsw$/i.test(name) || !Number.isFinite(entry.near) || !Number.isFinite(entry.far) || Number.isNaN(value)) continue
    table.set(name.replace(/\.rsw$/i, "").toLowerCase(), entry)
  }
  return table
}

/** The fog colour and the world-unit distances it starts and is complete at, or undefined for none. */
export function fogFor(table, map) {
  const entry = table?.get(String(map).toLowerCase())
  if (!entry || !(entry.far > entry.near)) return undefined
  return { color: entry.color, range: [entry.near * FOG_DISTANCE, entry.far * FOG_DISTANCE] }
}
