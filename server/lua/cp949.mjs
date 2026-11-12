// A complete CP949 (Windows code page 949, "UHC") decoder.
//
// Node's TextDecoder("euc-kr") only knows the 2350 syllables of KS X 1001; the other 8822 Hangul syllables
// that CP949 adds (for example the first letter of 똠양꿍) come out as garbage. Those extension syllables
// are laid out in Unicode order across the code space, so the table is rebuilt here instead of shipped.
//
//   decodeCp949(Buffer.from([0x8c, 0x63]))  // -> the single syllable U+B620
const eucKr = new TextDecoder("euc-kr")

const extension = new Map() // (lead << 8 | trail) -> character

function buildExtension() {
  // The syllables that KS X 1001 already covers sit at lead 0xB0-0xC8, trail 0xA1-0xFE.
  const standard = new Set()
  for (let lead = 0xb0; lead <= 0xc8; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      const text = eucKr.decode(Uint8Array.of(lead, trail))
      if (text.length === 1 && text.charCodeAt(0) >= 0xac00 && text.charCodeAt(0) <= 0xd7a3) standard.add(text)
    }
  }
  const remaining = []
  for (let code = 0xac00; code <= 0xd7a3; code++) {
    const character = String.fromCharCode(code)
    if (!standard.has(character)) remaining.push(character)
  }
  let next = 0
  const place = (lead, trail) => {
    if (next < remaining.length) extension.set((lead << 8) | trail, remaining[next++])
  }
  for (let lead = 0x81; lead <= 0xc6; lead++) {
    const lastTrail = lead < 0xa1 ? 0xfe : 0xa0
    for (let trail = 0x41; trail <= lastTrail; trail++) {
      const valid = (trail >= 0x41 && trail <= 0x5a) || (trail >= 0x61 && trail <= 0x7a) || trail >= 0x81
      if (!valid) continue
      if (lead === 0xc6 && trail > 0x52) continue
      place(lead, trail)
    }
  }
}

let ready = false

export function decodeCp949(bytes) {
  if (!ready) {
    buildExtension()
    ready = true
  }
  // Fast path: nothing that Node cannot handle by itself.
  let needsExtension = false
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]
    if (byte < 0x80) continue
    if (byte >= 0x81 && byte <= 0xc6 && i + 1 < bytes.length && extension.has((byte << 8) | bytes[i + 1])) {
      needsExtension = true
      break
    }
    if (byte >= 0x81 && byte <= 0xfe) i++
  }
  if (!needsExtension) return eucKr.decode(bytes)

  let out = ""
  let start = 0
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]
    if (byte < 0x80) continue
    if (byte >= 0x81 && byte <= 0xc6 && i + 1 < bytes.length) {
      const character = extension.get((byte << 8) | bytes[i + 1])
      if (character) {
        out += eucKr.decode(bytes.subarray(start, i)) + character
        i++
        start = i + 1
        continue
      }
    }
    if (byte >= 0x81 && byte <= 0xfe) i++
  }
  return out + eucKr.decode(bytes.subarray(start))
}

export const decodeEucKr = bytes => eucKr.decode(bytes)
