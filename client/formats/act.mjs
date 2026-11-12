// ACT: sprite animations. An ACT file describes, for one SPR file, a list of actions (stand, walk, attack,
// ... each repeated for 8 directions), each action a list of frames, each frame a stack of layers that
// draw SPR images at offsets.
//
// Layout (little-endian): "AC", u8 minor, u8 major (bytes 05 02 mean version 2.5), u16 actionCount,
// 10 reserved bytes, then per action: u32 frameCount, then per frame
//     32 bytes of attack-range boxes (ignored), u32 layerCount, the layers, then
//     v2.0+: i32 eventId (index into `events`, -1 = none)
//     v2.3+: i32 anchorCount, then 16 bytes each: 4 unknown, i32 x, i32 y, 4 unknown (attach points,
//            e.g. where a headgear sits relative to the head)
//   a layer is: i32 x, i32 y, i32 sprIndex (-1 = nothing), i32 mirrored (0/1) and, v2.0+: u8 r, g, b, a,
//     f32 scaleX, (v2.4+: f32 scaleY, otherwise scaleY = scaleX), i32 rotation (degrees), i32 sprType
//     (0 = indexed frame, 1 = RGBA frame; see spr.mjs for how sprIndex counts them),
//     (v2.5+: i32 width, i32 height of the image)
//   v2.1+: i32 eventCount, then that many 40-byte CP949 names (usually sound files like "atk.wav")
//   v2.2+: one f32 delay per action
//
// Timing: the per-action delay is in units of 24 ms (the original client's tick), so `interval` is
// `delay * 24` milliseconds per frame. roBrowser uses 25 instead; the difference is 4%. Files older than
// v2.2 carry no delay and get DEFAULT_INTERVAL_MS. The action count is not necessarily a multiple of 8.
import { Reader } from "./binary.mjs"

/** Milliseconds per frame used when the file has no per-action delay (ACT before 2.2). */
export const DEFAULT_INTERVAL_MS = 150
/** Milliseconds represented by one delay unit in the file. */
export const ACT_DELAY_UNIT_MS = 24

const maxActions = 1 << 16
const maxFrames = 1 << 14
const maxLayers = 1 << 12
const maxEvents = 1 << 14

/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 * @returns {{version:string,
 *   actions:{frames:{layers:{x:number,y:number,sprIndex:number,mirrored:boolean,color:number[],scaleX:number,
 *     scaleY:number,rotation:number,sprType:number,width:number,height:number}[],eventId:number,
 *     anchors:{x:number,y:number}[]}[],interval:number}[],events:string[]}}
 */
export function parseAct(bytes) {
  const reader = new Reader(bytes, "ACT")
  const tag = reader.tag(2)
  if (tag !== "AC") reader.fail(`bad magic "${tag}", expected "AC"`)
  const minor = reader.u8()
  const major = reader.u8()
  const version = major + minor / 10
  if (major !== 2 || minor > 5) reader.fail(`unsupported version ${major}.${minor}`)

  const actionCount = reader.u16()
  if (actionCount > maxActions) reader.fail(`implausible action count ${actionCount}`)
  reader.skip(10)

  const actions = []
  for (let a = 0; a < actionCount; a++) {
    const frameCount = reader.u32()
    if (frameCount > maxFrames) reader.fail(`action ${a} has implausible frame count ${frameCount}`)
    reader.count(frameCount, 36, "frame")
    const frames = []
    for (let f = 0; f < frameCount; f++) {
      reader.skip(32)
      const layerCount = reader.u32()
      if (layerCount > maxLayers) reader.fail(`frame ${a}/${f} has implausible layer count ${layerCount}`)
      reader.count(layerCount, 16, "layer")
      const layers = []
      for (let l = 0; l < layerCount; l++) {
        const layer = {
          x: reader.i32(),
          y: reader.i32(),
          sprIndex: reader.i32(),
          mirrored: reader.i32() !== 0,
          color: [255, 255, 255, 255],
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          sprType: 0,
          width: 0,
          height: 0,
        }
        if (version >= 2.0) {
          layer.color = [reader.u8(), reader.u8(), reader.u8(), reader.u8()]
          layer.scaleX = reader.f32()
          layer.scaleY = version >= 2.4 ? reader.f32() : layer.scaleX
          layer.rotation = reader.i32()
          layer.sprType = reader.i32()
          if (version >= 2.5) {
            layer.width = reader.i32()
            layer.height = reader.i32()
          }
        }
        layers.push(layer)
      }
      const eventId = version >= 2.0 ? reader.i32() : -1
      const anchors = []
      if (version >= 2.3) {
        const anchorCount = reader.count(reader.i32(), 16, "anchor")
        for (let n = 0; n < anchorCount; n++) {
          reader.skip(4)
          anchors.push({ x: reader.i32(), y: reader.i32() })
          reader.skip(4)
        }
      }
      frames.push({ layers, eventId, anchors })
    }
    actions.push({ frames, interval: DEFAULT_INTERVAL_MS })
  }

  const events = []
  if (version >= 2.1) {
    const eventCount = reader.count(reader.i32(), 40, "event")
    if (eventCount > maxEvents) reader.fail(`implausible event count ${eventCount}`)
    for (let i = 0; i < eventCount; i++) events.push(reader.string(40))
    if (version >= 2.2) {
      reader.count(actionCount, 4, "action delay")
      for (const action of actions) action.interval = reader.f32() * ACT_DELAY_UNIT_MS
    }
  }

  return { version: `${major}.${minor}`, actions, events, trailingBytes: reader.remaining }
}
