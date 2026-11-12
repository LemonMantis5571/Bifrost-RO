// Binary reading helpers shared by every Ragnarok format parser in this folder.
//
// Everything in Ragnarok Online is little-endian. Fixed-width text fields hold CP949 (Korean) bytes,
// are padded with NUL and often carry uninitialised garbage after the first NUL, so a string is cut
// at the first NUL *before* it is decoded.
//
// This module must run unchanged in browsers and Node: it only uses ArrayBuffer, Uint8Array,
// DataView and TextDecoder (the "euc-kr" label is the WHATWG name for CP949 / windows-949).

const cp949 = new TextDecoder("euc-kr")

/** Largest element count any parser accepts from a header before it assumes the file is corrupt. */
export const MAX_COUNT = 1 << 24

/** Turns an ArrayBuffer, typed array or DataView into a Uint8Array view without copying. */
export function toBytes(input) {
  if (input instanceof Uint8Array) return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  if (typeof SharedArrayBuffer !== "undefined" && input instanceof SharedArrayBuffer) return new Uint8Array(input)
  throw new TypeError("Expected an ArrayBuffer or a typed array.")
}

/** Decodes CP949 bytes, with a fast path for plain ASCII. */
export function decodeCp949(bytes) {
  let ascii = true
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] > 0x7f) { ascii = false; break }
  }
  if (ascii) {
    let text = ""
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096))
    return text
  }
  return cp949.decode(bytes)
}

/** Normalises an in-file asset path: forward slashes, lowercase, no leading slash. */
export function assetPath(name) {
  return name.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase()
}

export class Reader {
  #bytes
  #view
  #end
  #pos = 0
  #label

  /**
   * @param {ArrayBuffer|ArrayBufferView} input
   * @param {string} [label] short file kind used in error messages, e.g. "GND"
   */
  constructor(input, label = "file") {
    const bytes = toBytes(input)
    this.#bytes = bytes
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.#end = bytes.byteLength
    this.#label = label
  }

  get length() { return this.#end }
  get position() { return this.#pos }
  get remaining() { return this.#end - this.#pos }

  /** Throws a labelled error; parsers use it for format violations. */
  fail(message) {
    throw new Error(`${this.#label}: ${message}`)
  }

  #need(count) {
    if (!Number.isInteger(count) || count < 0 || this.#pos + count > this.#end) {
      this.fail(`unexpected end of data (need ${count} byte(s) at offset ${this.#pos}, file is ${this.#end})`)
    }
  }

  /** Validates an element count read from a header against the bytes that are left. */
  count(value, elementSize = 1, what = "entries") {
    if (value < 0 || value > MAX_COUNT) this.fail(`implausible ${what} count ${value}`)
    if (elementSize > 0 && value * elementSize > this.remaining) {
      this.fail(`${value} ${what} of ${elementSize} byte(s) do not fit in the ${this.remaining} byte(s) left`)
    }
    return value
  }

  skip(count) {
    this.#need(count)
    this.#pos += count
    return this
  }

  seek(position) {
    if (!Number.isInteger(position) || position < 0 || position > this.#end) this.fail(`cannot seek to ${position}`)
    this.#pos = position
    return this
  }

  u8() { this.#need(1); return this.#view.getUint8(this.#pos++) }
  i8() { this.#need(1); return this.#view.getInt8(this.#pos++) }
  u16() { this.#need(2); const v = this.#view.getUint16(this.#pos, true); this.#pos += 2; return v }
  i16() { this.#need(2); const v = this.#view.getInt16(this.#pos, true); this.#pos += 2; return v }
  u32() { this.#need(4); const v = this.#view.getUint32(this.#pos, true); this.#pos += 4; return v }
  i32() { this.#need(4); const v = this.#view.getInt32(this.#pos, true); this.#pos += 4; return v }
  f32() { this.#need(4); const v = this.#view.getFloat32(this.#pos, true); this.#pos += 4; return v }

  /** Reads `count` floats into a plain array. */
  f32s(count) {
    this.#need(count * 4)
    const out = new Array(count)
    for (let i = 0; i < count; i++, this.#pos += 4) out[i] = this.#view.getFloat32(this.#pos, true)
    return out
  }

  /** A zero-copy view of the next `count` bytes. */
  bytes(count) {
    this.#need(count)
    const view = this.#bytes.subarray(this.#pos, this.#pos + count)
    this.#pos += count
    return view
  }

  /** `count` little-endian floats copied into a Float32Array (works for unaligned offsets). */
  float32Array(count) {
    this.#need(count * 4)
    const out = new Float32Array(count)
    const view = this.#view
    for (let i = 0, p = this.#pos; i < count; i++, p += 4) out[i] = view.getFloat32(p, true)
    this.#pos += count * 4
    return out
  }

  /** ASCII tag such as "GRGN"; no CP949 decoding. */
  tag(count = 4) {
    const raw = this.bytes(count)
    let text = ""
    for (let i = 0; i < raw.length; i++) text += String.fromCharCode(raw[i])
    return text
  }

  /** Fixed-width CP949 string, cut at the first NUL. */
  string(width) {
    const raw = this.bytes(width)
    let end = raw.indexOf(0)
    if (end < 0) end = raw.length
    return decodeCp949(raw.subarray(0, end))
  }

  /** A u32-length-prefixed string (RSM 2.x). */
  prefixedString() {
    const length = this.count(this.u32(), 1, "string byte")
    return this.string(length)
  }
}
