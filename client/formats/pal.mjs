// PAL: a 256-colour palette used to recolour sprites (hair dye, cloth dye, ...).
//
// Two layouts exist: 1024 bytes of R, G, B, unused (what RO ships in data/palette/**), or 768 bytes of plain
// R, G, B. Both come out as a 1024-byte RGBA table in which index 0 is transparent and every other entry is
// opaque (the stored 4th byte is not alpha and is ignored). Longer files are accepted if they hold at least
// one full palette: only the first 1024 (or 768) bytes are used, because some tools append padding.
import { toBytes } from "./binary.mjs"

/** @returns {Uint8Array} 1024 bytes, RGBA */
export function parsePal(input) {
  const bytes = toBytes(input)
  const stride = bytes.length >= 1024 ? 4 : bytes.length >= 768 ? 3 : 0
  if (!stride) throw new Error(`PAL: expected 768 or 1024 bytes, got ${bytes.length}`)
  const out = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) {
    out[i * 4] = bytes[i * stride]
    out[i * 4 + 1] = bytes[i * stride + 1]
    out[i * 4 + 2] = bytes[i * stride + 2]
    out[i * 4 + 3] = i === 0 ? 0 : 255
  }
  return out
}
