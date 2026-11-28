// STR: the game's 2D effect animations (level up, Fire Wall, Storm Gust, ...). An effect is a stack of
// layers; each layer shows one texture at a time on a quad that keyframes move, turn, stretch and fade.
//
// Layout (little-endian): "STRM", u32 version (0x94), u32 fps, u32 maxKey (the last frame), u32 layerCount,
// 16 reserved bytes, then per layer:
//   u32 textureCount, textureCount * 128-byte CP949 file names (relative to the STR file's folder),
//   u32 keyCount, then keyCount keys of 124 bytes:
//     i32 frame, u32 type (0 = a state, 1 = a change per frame applied after the last state),
//     f32 x, y (centre; the effect's own origin is at 320, 320), f32 uv[8] (unused by the game),
//     f32 xy[8] (corner offsets: four x values, then four y values, clockwise from the top left),
//     f32 aniframe (texture index), u32 anitype (how the texture index moves), f32 delay (texture steps
//     per frame), f32 angle (in 1/1024 of a turn), f32 color[4] (RGBA, 0 to 255),
//     u32 srcalpha, u32 destalpha (Direct3D blend factors), u32 mtpreset (unused)
import { Reader } from "./binary.mjs"

const keySize = 124
const maxLayers = 1 << 10
const maxKeys = 1 << 14
const maxTextures = 1 << 10

/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 * @returns {{ fps: number, maxKey: number, layers: { textures: string[], keys: object[] }[] }}
 */
export function parseStr(bytes) {
  const reader = new Reader(bytes, "STR")
  const tag = reader.tag(4)
  if (tag !== "STRM") reader.fail(`bad magic "${tag}", expected "STRM"`)
  const version = reader.u32()
  if (version !== 0x94) reader.fail(`unsupported version 0x${version.toString(16)}`)
  const fps = reader.u32()
  const maxKey = reader.u32()
  const layerCount = reader.u32()
  if (layerCount > maxLayers) reader.fail(`implausible layer count ${layerCount}`)
  reader.skip(16)
  const layers = []
  for (let l = 0; l < layerCount; l++) {
    const textureCount = reader.u32()
    if (textureCount > maxTextures) reader.fail(`layer ${l} has implausible texture count ${textureCount}`)
    reader.count(textureCount, 128, "texture name")
    const textures = []
    for (let t = 0; t < textureCount; t++) textures.push(reader.string(128))
    const keyCount = reader.u32()
    if (keyCount > maxKeys) reader.fail(`layer ${l} has implausible key count ${keyCount}`)
    reader.count(keyCount, keySize, "key")
    const keys = []
    for (let k = 0; k < keyCount; k++) {
      const key = {
        frame: reader.i32(), type: reader.u32(), position: reader.f32s(2),
      }
      reader.skip(32) // uv
      key.xy = reader.f32s(8)
      key.aniframe = reader.f32()
      key.anitype = reader.u32()
      key.delay = reader.f32()
      key.angle = reader.f32()
      key.color = reader.f32s(4)
      key.srcBlend = reader.u32()
      key.dstBlend = reader.u32()
      reader.skip(4) // mtpreset
      keys.push(key)
    }
    layers.push({ textures, keys })
  }
  return { fps: fps || 60, maxKey, layers }
}

/**
 * What one layer shows at frame `frame` (may be fractional for smooth 60–144Hz interpolation), or undefined
 * when the layer is inactive. Mirrors the official RO client / StrEffect keyframe rules: a `type 0` key
 * starts a segment and an immediately following `type 1` key at the same frame supplies its per-frame delta.
 */
export function layerState(layer, frame) {
  let from = -1
  let to = -1
  let lastFrame = 0
  let lastSource = 0
  for (let index = 0; index < layer.keys.length; index++) {
    const key = layer.keys[index]
    if (key.frame <= frame) {
      if (key.type === 0) from = index
      else if (key.type === 1) to = index
    }
    lastFrame = Math.max(lastFrame, key.frame)
    if (key.type === 0) lastSource = Math.max(lastSource, key.frame)
  }
  if (from < 0 || (to < 0 && lastFrame < frame)) return undefined
  const base = layer.keys[from]
  const change = to >= 0 ? layer.keys[to] : undefined
  const out = {
    position: [...base.position], xy: [...base.xy], color: [...base.color], angle: base.angle, aniframe: base.aniframe,
    srcBlend: base.srcBlend, dstBlend: base.dstBlend,
  }
  const count = Math.max(1, layer.textures.length)
  if (!change || to !== from + 1 || change.frame !== base.frame) {
    // Past the last state key with no paired morph: layer finished earlier in the effect.
    if (change && lastSource <= base.frame) return undefined
    out.aniframe = Math.max(0, Math.min(count - 1, Math.floor(out.aniframe)))
    return out
  }
  const steps = frame - base.frame
  for (let i = 0; i < 2; i++) out.position[i] += change.position[i] * steps
  for (let i = 0; i < 8; i++) out.xy[i] += change.xy[i] * steps
  for (let i = 0; i < 4; i++) out.color[i] += change.color[i] * steps
  out.angle += change.angle * steps
  switch (change.anitype) {
    case 1: out.aniframe = base.aniframe + change.aniframe * steps; break
    case 2: out.aniframe = Math.min(base.aniframe + change.delay * steps, count - 1); break
    case 3: out.aniframe = (base.aniframe + change.delay * steps) % count; break
    case 4: out.aniframe = (((base.aniframe - change.delay * steps) % count) + count) % count; break
    default: out.aniframe = 0; break
  }
  out.aniframe = Math.max(0, Math.min(count - 1, Math.floor(out.aniframe)))
  return out
}
