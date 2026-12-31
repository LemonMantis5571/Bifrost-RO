// RSM: static and lightly animated 3D models (buildings, trees, props) placed on maps by the RSW.
//
// Layout of RSM 1.x (the only family Prontera uses: 1.4; 1.5 also occurs in the install), little-endian:
//   "GRSM", u8 major, u8 minor, i32 animLength (ms-ish ticks), i32 shadeType (0 none, 1 flat, 2 smooth),
//   v1.4+: u8 alpha (255 = opaque), 16 reserved bytes, i32 textureCount, textureCount * 40-byte CP949 paths
//   (relative to data/texture/), 40-byte main node name, i32 nodeCount, then the nodes:
//     name[40], parentName[40], i32 textureCount + i32 textureIndex each (indexes the header list),
//     f32 offsetMatrix[9] (a 3x3 stored column by column), f32 offset[3], f32 position[3],
//     f32 rotationAngle (radians), f32 rotationAxis[3], f32 scale[3],
//     i32 vertexCount + f32 xyz each, i32 texCoordCount + (v1.2+: u8 argb colour, always ignored here)
//     + f32 u, f32 v each, i32 faceCount + faces: u16 vertex[3], u16 texCoord[3], u16 textureSlot,
//     u16 padding, i32 twoSided, (v1.2+) i32 smoothGroup (a 24-byte record; 20 bytes before v1.2),
//     (v1.6+) i32 count + scale keyframes {i32 frame, f32 scale[3], f32 unused},
//     i32 count + rotation keyframes {i32 frame, f32 quaternion x, y, z, w}
//   after the nodes: (v < 1.6) i32 count + position keyframes {i32 frame, f32 xyz, f32 unused} for the
//   main node; then i32 count of volume boxes {f32 size[3], f32 position[3], f32 rotation[3], (v1.3+) i32 flag}.
//   1.5 files end with one more zero i32 whose meaning is unknown (it is ignored; 6601 of 6601 v1.4 files and
//   490 of 491 v1.5 files in the install parse with exactly 0 / 4 bytes left; the odd one is a 39-byte stub).
//
// RSM 2.2 and 2.3 (.rsm2 files; 2.0/2.1 would reuse the 1.x layout, untested) keep the same parts in a
// newer layout (after Korangar's ragnarok-formats, which reads the same files):
//   "GRSM", u8 major, u8 minor, i32 animLength, i32 shadeType, u8 alpha, f32 framesPerSecond,
//   (2.2 only) i32 textureCount + texture names, i32 rootNodeCount + root node names, i32 nodeCount, nodes.
//   Every name is an i32 length followed by that many bytes. A node is:
//     name, parentName, (2.2) i32 count + i32 texture indexes / (2.3) i32 count + texture names of its own,
//     f32 offsetMatrix[9], f32 position[3], vertices and texture coordinates as in 1.x,
//     i32 faceCount + faces: i32 length, then the 24 bytes of a 1.x face and (length - 24) / 4 more
//     smoothing groups; scale and rotation keyframes as in 1.x, i32 count + position keyframes
//     {i32 frame, f32 xyz, f32 unused}, (2.3) i32 count + texture animations {i32 texture, i32 count +
//     {i32 kind, i32 count + {i32 frame, f32 value}}}.
//   A node's position and offset matrix place it in the model outright, not relative to its parent, and the
//   model is not recentred on its footprint: `layout: 2` tells buildModelMesh and instanceMatrix so.
//   Animations (a windmill's sails, moving textures) are not played; such models stand in their rest pose.
//
// Coordinates inside a file are RO units in Ragnarok's frame (Y down, Z north); buildModelMesh bakes the node
// hierarchy, divides by 5 and rewrites vertices into the Bifrost axes (x, -y, -z); instanceMatrix then recentres
// the model on its footprint, applies the RSW rotation/scale and places it (see both functions below).
import { Reader, assetPath } from "./binary.mjs"
import { RO_UNITS_PER_WORLD_UNIT } from "./coords.mjs"

const maxNodes = 1 << 12
const maxVertices = 1 << 20
const maxFaces = 1 << 20

/**
 * @typedef {object} RsmNode
 * @property {string} name
 * @property {string} parentName
 * @property {number[]} textureIds indexes into rsm.textures, one per face texture slot
 * @property {number[]} offsetMatrix 9 floats, column by column
 * @property {number[]} offset
 * @property {number[]} position
 * @property {number} rotationAngle radians
 * @property {number[]} rotationAxis
 * @property {number[]} scale
 * @property {Float32Array} vertices xyz per vertex (RO units, RO axes)
 * @property {Float32Array} texCoords uv per texture coordinate
 * @property {{vertex:Uint16Array,texCoord:Uint16Array,textureSlot:Uint16Array,twoSided:Uint8Array,smoothGroup:Int32Array,count:number}} faces
 * @property {{frame:number,q:number[]}[]} rotationKeyframes
 * @property {{frame:number,scale:number[]}[]} scaleKeyframes
 */

/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 */
export function parseRsm(bytes) {
  const reader = new Reader(bytes, "RSM")
  const tag = reader.tag(4)
  if (tag !== "GRSM" && tag !== "GRSX") reader.fail(`bad magic "${tag}", expected "GRSM"`)
  const major = reader.u8()
  const minor = reader.u8()
  const version = major + minor / 10
  const animationLength = reader.i32()
  const shadeType = reader.i32()
  const alpha = version >= 1.4 ? reader.u8() / 255 : 1

  if (major !== 1 && major !== 2) reader.fail(`unsupported version ${major}.${minor}`)
  // 2.2 and later use a length-prefixed layout; 2.0/2.1 still use the 1.x layout (none exist in the install).
  if (major === 2 && minor >= 2) {
    const frameRate = reader.f32()
    const textures = []
    if (version < 2.3) {
      const textureCount = reader.count(reader.i32(), 4, "texture")
      for (let i = 0; i < textureCount; i++) textures.push(assetPath(prefixedString(reader)))
    }
    const rootCount = reader.count(reader.i32(), 4, "root node")
    const rootNodes = []
    for (let i = 0; i < rootCount; i++) rootNodes.push(prefixedString(reader))
    const nodeCount = reader.i32()
    if (nodeCount < 1 || nodeCount > maxNodes) reader.fail(`implausible node count ${nodeCount}`)
    const nodes = []
    for (let n = 0; n < nodeCount; n++) nodes.push(readNode2(reader, version, textures))
    return {
      version: `${major}.${minor}`, supported: true, layout: 2, animationLength, shadeType, alpha, frameRate, textures,
      mainNode: rootNodes[0] ?? "", rootNodes, nodes, volumeBoxes: [], trailingBytes: reader.remaining,
    }
  }

  reader.skip(16)
  const textureCount = reader.count(reader.i32(), 40, "texture")
  const textures = []
  for (let i = 0; i < textureCount; i++) textures.push(assetPath(reader.string(40)))
  const mainNode = reader.string(40)
  const nodeCount = reader.i32()
  if (nodeCount < 1 || nodeCount > maxNodes) reader.fail(`implausible node count ${nodeCount}`)

  const nodes = []
  for (let n = 0; n < nodeCount; n++) nodes.push(readNode(reader, version))

  if (version < 1.6) {
    // Position keyframes of the whole model; unused for a static pose.
    reader.skip(reader.count(reader.i32(), 20, "position keyframe") * 20)
  }

  const volumeBoxes = []
  if (reader.remaining >= 4) {
    const boxSize = version >= 1.3 ? 40 : 36
    const boxCount = reader.count(reader.i32(), boxSize, "volume box")
    for (let i = 0; i < boxCount; i++) {
      volumeBoxes.push({
        size: reader.f32s(3),
        position: reader.f32s(3),
        rotation: reader.f32s(3),
        flag: version >= 1.3 ? reader.i32() : 0,
      })
    }
  }

  return {
    version: `${major}.${minor}`,
    supported: true,
    animationLength,
    shadeType,
    alpha,
    textures,
    mainNode,
    nodes,
    volumeBoxes,
    trailingBytes: reader.remaining,
  }
}

// A name stored as its length and then its bytes (RSM 2.2+).
function prefixedString(reader) {
  const length = reader.i32()
  if (length < 0 || length > 4096) reader.fail(`implausible name length ${length}`)
  return reader.string(reader.count(length, 1, "name byte"))
}

// A node of RSM 2.2 / 2.3. `textures` is the model's texture list; a 2.3 node names its own textures,
// which are added to that list.
function readNode2(reader, version, textures) {
  const name = prefixedString(reader)
  const parentName = prefixedString(reader)
  const slotCount = reader.count(reader.i32(), 4, "texture slot")
  const textureIds = []
  for (let i = 0; i < slotCount; i++) {
    if (version < 2.3) {
      textureIds.push(reader.i32())
      continue
    }
    const texture = assetPath(prefixedString(reader))
    let id = textures.indexOf(texture)
    if (id < 0) id = textures.push(texture) - 1
    textureIds.push(id)
  }
  const offsetMatrix = reader.f32s(9)
  const position = reader.f32s(3)

  const vertexCount = reader.i32()
  if (vertexCount < 0 || vertexCount > maxVertices) reader.fail(`node "${name}" has implausible vertex count ${vertexCount}`)
  const vertices = reader.float32Array(reader.count(vertexCount, 12, "vertex") * 3)

  const texCoordCount = reader.i32()
  if (texCoordCount < 0 || texCoordCount > maxVertices) reader.fail(`node "${name}" has implausible texture coordinate count ${texCoordCount}`)
  reader.count(texCoordCount, 12, "texture coordinate")
  const texCoords = new Float32Array(texCoordCount * 2)
  for (let i = 0; i < texCoordCount; i++) {
    reader.skip(4)
    texCoords[i * 2] = reader.f32()
    texCoords[i * 2 + 1] = reader.f32()
  }

  const faceCount = reader.i32()
  if (faceCount < 0 || faceCount > maxFaces) reader.fail(`node "${name}" has implausible face count ${faceCount}`)
  reader.count(faceCount, 28, "face")
  const faces = {
    count: faceCount,
    vertex: new Uint16Array(faceCount * 3),
    texCoord: new Uint16Array(faceCount * 3),
    textureSlot: new Uint16Array(faceCount),
    twoSided: new Uint8Array(faceCount),
    smoothGroup: new Int32Array(faceCount),
  }
  for (let i = 0; i < faceCount; i++) {
    const length = reader.i32()
    if (length < 24 || length > 4096) reader.fail(`node "${name}" has a face of implausible length ${length}`)
    for (let k = 0; k < 3; k++) faces.vertex[i * 3 + k] = reader.u16()
    for (let k = 0; k < 3; k++) faces.texCoord[i * 3 + k] = reader.u16()
    faces.textureSlot[i] = reader.u16()
    reader.u16()
    faces.twoSided[i] = reader.i32() ? 1 : 0
    faces.smoothGroup[i] = reader.i32()
    reader.skip(length - 24) // further smoothing groups
  }

  const scaleKeyframes = []
  const scaleCount = reader.count(reader.i32(), 20, "scale keyframe")
  for (let i = 0; i < scaleCount; i++) {
    const frame = reader.i32()
    scaleKeyframes.push({ frame, scale: reader.f32s(3) })
    reader.f32()
  }
  const rotationCount = reader.count(reader.i32(), 20, "rotation keyframe")
  const rotationKeyframes = []
  for (let i = 0; i < rotationCount; i++) rotationKeyframes.push({ frame: reader.i32(), q: reader.f32s(4) })
  // Position keyframes and texture animations are read past: the model is shown in its rest pose.
  reader.skip(reader.count(reader.i32(), 20, "position keyframe") * 20)
  if (version >= 2.3) {
    const animated = reader.count(reader.i32(), 8, "texture animation")
    for (let i = 0; i < animated; i++) {
      reader.i32()
      const kinds = reader.count(reader.i32(), 8, "texture animation kind")
      for (let k = 0; k < kinds; k++) {
        reader.i32()
        reader.skip(reader.count(reader.i32(), 8, "texture animation frame") * 8)
      }
    }
  }

  return {
    name, parentName, textureIds, offsetMatrix, offset: [0, 0, 0], position, rotationAngle: 0, rotationAxis: [0, 0, 0], scale: [1, 1, 1],
    vertices, texCoords, faces, rotationKeyframes, scaleKeyframes,
  }
}

function readNode(reader, version) {
  const name = reader.string(40)
  const parentName = reader.string(40)
  const slotCount = reader.count(reader.i32(), 4, "texture slot")
  const textureIds = []
  for (let i = 0; i < slotCount; i++) textureIds.push(reader.i32())
  const offsetMatrix = reader.f32s(9)
  const offset = reader.f32s(3)
  const position = reader.f32s(3)
  const rotationAngle = reader.f32()
  const rotationAxis = reader.f32s(3)
  const scale = reader.f32s(3)

  const vertexCount = reader.i32()
  if (vertexCount < 0 || vertexCount > maxVertices) reader.fail(`node "${name}" has implausible vertex count ${vertexCount}`)
  const vertices = reader.float32Array(reader.count(vertexCount, 12, "vertex") * 3)

  const texCoordCount = reader.i32()
  if (texCoordCount < 0 || texCoordCount > maxVertices) reader.fail(`node "${name}" has implausible texture coordinate count ${texCoordCount}`)
  const texCoordSize = version >= 1.2 ? 12 : 8
  reader.count(texCoordCount, texCoordSize, "texture coordinate")
  const texCoords = new Float32Array(texCoordCount * 2)
  for (let i = 0; i < texCoordCount; i++) {
    if (version >= 1.2) reader.skip(4)
    texCoords[i * 2] = reader.f32()
    texCoords[i * 2 + 1] = reader.f32()
  }

  const faceCount = reader.i32()
  if (faceCount < 0 || faceCount > maxFaces) reader.fail(`node "${name}" has implausible face count ${faceCount}`)
  reader.count(faceCount, version >= 1.2 ? 24 : 20, "face")
  const faces = {
    count: faceCount,
    vertex: new Uint16Array(faceCount * 3),
    texCoord: new Uint16Array(faceCount * 3),
    textureSlot: new Uint16Array(faceCount),
    twoSided: new Uint8Array(faceCount),
    smoothGroup: new Int32Array(faceCount),
  }
  for (let i = 0; i < faceCount; i++) {
    for (let k = 0; k < 3; k++) faces.vertex[i * 3 + k] = reader.u16()
    for (let k = 0; k < 3; k++) faces.texCoord[i * 3 + k] = reader.u16()
    faces.textureSlot[i] = reader.u16()
    reader.u16()
    faces.twoSided[i] = reader.i32() ? 1 : 0
    if (version >= 1.2) faces.smoothGroup[i] = reader.i32()
  }

  const scaleKeyframes = []
  if (version >= 1.6) {
    const count = reader.count(reader.i32(), 20, "scale keyframe")
    for (let i = 0; i < count; i++) {
      const frame = reader.i32()
      scaleKeyframes.push({ frame, scale: reader.f32s(3) })
      reader.f32()
    }
  }
  const rotationCount = reader.count(reader.i32(), 20, "rotation keyframe")
  const rotationKeyframes = []
  for (let i = 0; i < rotationCount; i++) rotationKeyframes.push({ frame: reader.i32(), q: reader.f32s(4) })

  return {
    name, parentName, textureIds, offsetMatrix, offset, position, rotationAngle, rotationAxis, scale,
    vertices, texCoords, faces, rotationKeyframes, scaleKeyframes,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Static pose
//
// Each node has a local transform  T(position) * R * S  where R is the first rotation keyframe's quaternion when the
// node has keyframes (the pose at the start of the animation) and otherwise the axis/angle pair, and S is the
// stored scale. A child's transform is its parent's (without the parent's offset) times its own. The vertices
// of a node are placed by  node * T(offset) * M3  where M3 is the offset matrix; T(offset) is skipped for
// single-node models. This is the layout the original client uses for RSM 1.x.
//
// The baked vertices are then divided by 5 (RO units -> world units) and rewritten from RO axes to Bifrost axes
// (x, y, z) -> (x, -y, -z): the model is Y up, its base at minimum Y. Triangles keep their file winding
// (verified against real models, see formats.test.mjs) so front faces are counter-clockwise.

const identity = () => {
  const m = new Float64Array(16)
  m[0] = m[5] = m[10] = m[15] = 1
  return m
}

// a * b for column-major 4x4 matrices.
function multiply(a, b) {
  const out = new Float64Array(16)
  return multiplyInto(a, b, out)
}

function multiplyInto(a, b, out) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3]
  const a4 = a[4], a5 = a[5], a6 = a[6], a7 = a[7]
  const a8 = a[8], a9 = a[9], a10 = a[10], a11 = a[11]
  const a12 = a[12], a13 = a[13], a14 = a[14], a15 = a[15]
  for (let column = 0; column < 4; column++) {
    const c = column * 4
    const b0 = b[c], b1 = b[c + 1], b2 = b[c + 2], b3 = b[c + 3]
    out[c] = a0 * b0 + a4 * b1 + a8 * b2 + a12 * b3
    out[c + 1] = a1 * b0 + a5 * b1 + a9 * b2 + a13 * b3
    out[c + 2] = a2 * b0 + a6 * b1 + a10 * b2 + a14 * b3
    out[c + 3] = a3 * b0 + a7 * b1 + a11 * b2 + a15 * b3
  }
  return out
}

const translation = (x, y, z) => {
  const m = identity()
  m[12] = x
  m[13] = y
  m[14] = z
  return m
}

const scaling = (x, y, z) => {
  const m = identity()
  m[0] = x
  m[5] = y
  m[10] = z
  return m
}

// Rotation about the given axis (need not be normalised) by angle radians.
function axisAngle(axis, angle) {
  const length = Math.hypot(axis[0], axis[1], axis[2])
  if (!(length > 1e-6) || !angle) return identity()
  const x = axis[0] / length, y = axis[1] / length, z = axis[2] / length
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c
  const m = identity()
  m[0] = t * x * x + c; m[1] = t * x * y + s * z; m[2] = t * x * z - s * y
  m[4] = t * x * y - s * z; m[5] = t * y * y + c; m[6] = t * y * z + s * x
  m[8] = t * x * z + s * y; m[9] = t * y * z - s * x; m[10] = t * z * z + c
  return m
}

// Rotation from a quaternion (x, y, z, w).
function fromQuaternion(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3])
  if (!(length > 1e-6)) return identity()
  const x = q[0] / length, y = q[1] / length, z = q[2] / length, w = q[3] / length
  const m = identity()
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + z * w); m[2] = 2 * (x * z - y * w)
  m[4] = 2 * (x * y - z * w); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + x * w)
  m[8] = 2 * (x * z + y * w); m[9] = 2 * (y * z - x * w); m[10] = 1 - 2 * (x * x + y * y)
  return m
}

// The 3x3 offset matrix is stored column by column.
function fromColumns3(values) {
  const m = identity()
  for (let column = 0; column < 3; column++) {
    for (let row = 0; row < 3; row++) m[column * 4 + row] = values[column * 3 + row]
  }
  return m
}

// Spherical linear interpolation between two quaternions [x, y, z, w].
function slerp(a, b, t) {
  let ax = a[0], ay = a[1], az = a[2], aw = a[3]
  let bx = b[0], by = b[1], bz = b[2], bw = b[3]
  let dot = ax * bx + ay * by + az * bz + aw * bw
  if (dot < 0) {
    dot = -dot
    bx = -bx; by = -by; bz = -bz; bw = -bw
  }
  if (dot > 0.9995) {
    const x = ax + (bx - ax) * t
    const y = ay + (by - ay) * t
    const z = az + (bz - az) * t
    const w = aw + (bw - aw) * t
    const len = Math.hypot(x, y, z, w) || 1
    return [x / len, y / len, z / len, w / len]
  }
  const theta0 = Math.acos(Math.min(1, dot))
  const theta = theta0 * t
  const sin0 = Math.sin(theta0)
  const w0 = Math.sin(theta0 - theta) / sin0
  const w1 = Math.sin(theta) / sin0
  return [ax * w0 + bx * w1, ay * w0 + by * w1, az * w0 + bz * w1, aw * w0 + bw * w1]
}

function sampleRotation(keyframes, frame) {
  if (keyframes.length === 1 || frame <= keyframes[0].frame) return keyframes[0].q
  const last = keyframes[keyframes.length - 1]
  if (frame >= last.frame) return last.q
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i]
    const b = keyframes[i + 1]
    if (frame >= a.frame && frame <= b.frame) {
      const span = b.frame - a.frame
      return span > 0 ? slerp(a.q, b.q, (frame - a.frame) / span) : a.q
    }
  }
  return keyframes[0].q
}

function sampleScale(keyframes, frame) {
  if (keyframes.length === 1 || frame <= keyframes[0].frame) return keyframes[0].scale
  const last = keyframes[keyframes.length - 1]
  if (frame >= last.frame) return last.scale
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i]
    const b = keyframes[i + 1]
    if (frame >= a.frame && frame <= b.frame) {
      const span = b.frame - a.frame
      const t = span > 0 ? (frame - a.frame) / span : 0
      return [
        a.scale[0] + (b.scale[0] - a.scale[0]) * t,
        a.scale[1] + (b.scale[1] - a.scale[1]) * t,
        a.scale[2] + (b.scale[2] - a.scale[2]) * t,
      ]
    }
  }
  return keyframes[0].scale
}

/** True when a parsed RSM model carries rotation or scale keyframe animation. */
export function isAnimatedRsm(rsm) {
  return Boolean(rsm?.animationLength > 0 && rsm.nodes?.some(node => node.rotationKeyframes.length > 1 || node.scaleKeyframes.length > 1))
}

/** Node indices affected by rotation/scale keyframes (including descendants of animated parents). */
export function animatedNodeIndices(rsm) {
  if (!isAnimatedRsm(rsm)) return []
  const byName = new Map()
  for (const node of rsm.nodes) if (node.name && !byName.has(node.name)) byName.set(node.name, node)
  const animated = new Set()
  const isNodeAnimated = (node, depth = 0) => {
    if (!node || depth > rsm.nodes.length) return false
    if (node.rotationKeyframes.length > 1 || node.scaleKeyframes.length > 1) return true
    if (rsm.layout !== 2 && node.parentName && node.parentName !== node.name) {
      return isNodeAnimated(byName.get(node.parentName), depth + 1)
    }
    return false
  }
  rsm.nodes.forEach((node, index) => {
    if (isNodeAnimated(node)) animated.add(index)
  })
  return [...animated]
}

/** Number of texture-grouped draw calls needed if `animNodes` are split into animated parts (no baking). */
export function animatedNodeBatchCount(rsm, animNodes) {
  let total = 0
  const texCount = rsm.textures.length
  for (const nodeIndex of animNodes) {
    const node = rsm.nodes[nodeIndex]
    if (!node) continue
    const seen = new Set()
    const { textureSlot, count } = node.faces
    for (let f = 0; f < count; f++) {
      const id = node.textureIds[textureSlot[f]]
      if (id >= 0 && id < texCount) seen.add(id)
    }
    total += seen.size
  }
  return total
}

function nodeTransforms(rsm, frame) {
  const { nodes } = rsm
  // RSM 2.2+: every node says outright where it is in the model.
  if (rsm.layout === 2) {
    return nodes.map(node => {
      let m = translation(node.position[0], node.position[1], node.position[2])
      if (frame !== undefined && node.rotationKeyframes.length > 1) {
        m = multiply(m, fromQuaternion(sampleRotation(node.rotationKeyframes, frame)))
      }
      if (frame !== undefined && node.scaleKeyframes.length > 1) {
        const sc = sampleScale(node.scaleKeyframes, frame)
        m = multiply(m, scaling(sc[0], sc[1], sc[2]))
      }
      return multiply(m, fromColumns3(node.offsetMatrix))
    })
  }
  const byName = new Map()
  for (const node of nodes) if (!byName.has(node.name)) byName.set(node.name, node)
  const local = new Map()
  const chain = new Map()
  const localOf = node => {
    let m = local.get(node)
    if (!m) {
      m = translation(node.position[0], node.position[1], node.position[2])
      const q = node.rotationKeyframes.length
        ? (frame === undefined ? node.rotationKeyframes[0].q : sampleRotation(node.rotationKeyframes, frame))
        : undefined
      m = multiply(m, q ? fromQuaternion(q) : axisAngle(node.rotationAxis, node.rotationAngle))
      const sc = node.scaleKeyframes.length && frame !== undefined
        ? sampleScale(node.scaleKeyframes, frame)
        : node.scale
      m = multiply(m, scaling(sc[0], sc[1], sc[2]))
      local.set(node, m)
    }
    return m
  }
  const chainOf = (node, depth = 0) => {
    let m = chain.get(node)
    if (m) return m
    const parent = node.parentName && node.parentName !== node.name ? byName.get(node.parentName) : undefined
    m = parent && depth < nodes.length ? multiply(chainOf(parent, depth + 1), localOf(node)) : localOf(node)
    chain.set(node, m)
    return m
  }
  return nodes.map(node => {
    let m = chainOf(node)
    if (nodes.length > 1) m = multiply(m, translation(node.offset[0], node.offset[1], node.offset[2]))
    return multiply(m, fromColumns3(node.offsetMatrix))
  })
}

/**
 * Bakes a parsed RSM 1.x into static, textured triangles.
 *
 * Returns { groups: [{ textureIndex, positions, normals, uvs }], textures, bounds, alpha, shadeType }:
 * positions are world-scale (RO units / 5) in Bifrost axes with the model's base at minimum Y; uvs are the
 * file's (u, v) with v = 0 at the top of the top-down texture image; textureIndex indexes `textures`
 * (paths under data/texture/). Faces flagged two-sided are emitted twice, the second copy with reversed
 * winding and negated normals, so the renderer can leave face culling on. Normals follow the model's shade
 * type: none = straight up, flat = per face, smooth = averaged per vertex over faces of the same smoothing
 * group. `bounds` is { min:[x,y,z], max:[x,y,z] } of the baked vertices (what instanceMatrix needs).
 *
 * Works for RSM 2.2 / 2.3 too (in their rest pose).
 * @param {any} rsm
 * @param {{ includeNode?: (index: number) => boolean }} [options]
 */
export function buildModelMesh(rsm, { includeNode } = {}) {
  const transforms = nodeTransforms(rsm)
  const k = 1 / RO_UNITS_PER_WORLD_UNIT
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]

  // Bake matching nodes' vertices (when `includeNode` is supplied, only matching nodes are baked and bounded).
  const baked = rsm.nodes.map((node, index) => {
    if (includeNode && !includeNode(index)) return null
    const m = transforms[index]
    const count = node.vertices.length / 3
    const out = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const x = node.vertices[i * 3], y = node.vertices[i * 3 + 1], z = node.vertices[i * 3 + 2]
      const px = (m[0] * x + m[4] * y + m[8] * z + m[12]) * k
      const py = -(m[1] * x + m[5] * y + m[9] * z + m[13]) * k
      const pz = -(m[2] * x + m[6] * y + m[10] * z + m[14]) * k
      out[i * 3] = px
      out[i * 3 + 1] = py
      out[i * 3 + 2] = pz
      if (px < min[0]) min[0] = px
      if (px > max[0]) max[0] = px
      if (py < min[1]) min[1] = py
      if (py > max[1]) max[1] = py
      if (pz < min[2]) min[2] = pz
      if (pz > max[2]) max[2] = pz
    }
    return out
  })
  if (min[0] === Infinity) { min.fill(0); max.fill(0) }

  const textureOf = (node, slot) => {
    const id = node.textureIds[slot]
    return id >= 0 && id < rsm.textures.length ? id : -1
  }
  const validFace = (node, f, vertexCount) => {
    const faces = node.faces
    if (textureOf(node, faces.textureSlot[f]) < 0) return false
    for (let i = 0; i < 3; i++) if (faces.vertex[f * 3 + i] >= vertexCount) return false
    return true
  }

  // Pass 1: size every texture group.
  const counts = new Int32Array(Math.max(rsm.textures.length, 1))
  rsm.nodes.forEach((node, n) => {
    if (includeNode && !includeNode(n)) return
    const vertexCount = baked[n].length / 3
    for (let f = 0; f < node.faces.count; f++) {
      if (validFace(node, f, vertexCount)) counts[textureOf(node, node.faces.textureSlot[f])] += node.faces.twoSided[f] ? 6 : 3
    }
  })
  const groups = []
  const groupOf = new Int32Array(counts.length).fill(-1)
  const fill = new Int32Array(counts.length)
  counts.forEach((count, t) => {
    if (!count) return
    groupOf[t] = groups.length
    groups.push({ textureIndex: t, positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), uvs: new Float32Array(count * 2) })
  })

  // Pass 2: triangles and normals.
  rsm.nodes.forEach((node, n) => {
    if (includeNode && !includeNode(n)) return
    const vertices = baked[n]
    const vertexCount = vertices.length / 3
    const faces = node.faces
    const texCoordCount = node.texCoords.length / 2

    // Face normals: (v2 - v1) x (v0 - v1), the formula the original client lights with.
    const faceNormals = new Float32Array(faces.count * 3)
    for (let f = 0; f < faces.count; f++) {
      const a = faces.vertex[f * 3] * 3, b = faces.vertex[f * 3 + 1] * 3, c = faces.vertex[f * 3 + 2] * 3
      if (a >= vertices.length || b >= vertices.length || c >= vertices.length) continue
      const ux = vertices[c] - vertices[b], uy = vertices[c + 1] - vertices[b + 1], uz = vertices[c + 2] - vertices[b + 2]
      const vx = vertices[a] - vertices[b], vy = vertices[a + 1] - vertices[b + 1], vz = vertices[a + 2] - vertices[b + 2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const length = Math.hypot(nx, ny, nz)
      if (length > 0) {
        faceNormals[f * 3] = nx / length
        faceNormals[f * 3 + 1] = ny / length
        faceNormals[f * 3 + 2] = nz / length
      }
    }

    // Smooth shading: sum face normals per (vertex, smoothing group).
    let smooth = null
    if (rsm.shadeType === 2) {
      smooth = new Map()
      for (let f = 0; f < faces.count; f++) {
        if (!validFace(node, f, vertexCount)) continue
        const group = (faces.smoothGroup[f] >>> 0) % 1048576
        for (let i = 0; i < 3; i++) {
          const key = faces.vertex[f * 3 + i] + group * 65536
          let sum = smooth.get(key)
          if (!sum) smooth.set(key, (sum = [0, 0, 0]))
          sum[0] += faceNormals[f * 3]
          sum[1] += faceNormals[f * 3 + 1]
          sum[2] += faceNormals[f * 3 + 2]
        }
      }
    }

    for (let f = 0; f < faces.count; f++) {
      if (!validFace(node, f, vertexCount)) continue
      const texture = textureOf(node, faces.textureSlot[f])
      const group = groups[groupOf[texture]]
      const copies = faces.twoSided[f] ? 2 : 1
      const groupId = (faces.smoothGroup[f] >>> 0) % 1048576
      for (let copy = 0; copy < copies; copy++) {
        const sign = copy ? -1 : 1
        for (let corner = 0; corner < 3; corner++) {
          // The back copy reverses winding: corners 0, 2, 1.
          const slot = copy ? (corner === 0 ? 0 : 3 - corner) : corner
          const vertex = faces.vertex[f * 3 + slot]
          const at = fill[texture]++
          group.positions[at * 3] = vertices[vertex * 3]
          group.positions[at * 3 + 1] = vertices[vertex * 3 + 1]
          group.positions[at * 3 + 2] = vertices[vertex * 3 + 2]
          let nx = 0, ny = 1, nz = 0
          if (rsm.shadeType === 1) {
            nx = faceNormals[f * 3]; ny = faceNormals[f * 3 + 1]; nz = faceNormals[f * 3 + 2]
          } else if (smooth) {
            const sum = smooth.get(vertex + groupId * 65536)
            const length = Math.hypot(sum[0], sum[1], sum[2])
            if (length > 0) { nx = sum[0] / length; ny = sum[1] / length; nz = sum[2] / length }
          }
          group.normals[at * 3] = nx * sign
          group.normals[at * 3 + 1] = ny * sign
          group.normals[at * 3 + 2] = nz * sign
          const texCoord = faces.texCoord[f * 3 + slot]
          if (texCoord < texCoordCount) {
            group.uvs[at * 2] = node.texCoords[texCoord * 2]
            group.uvs[at * 2 + 1] = node.texCoords[texCoord * 2 + 1]
          }
        }
      }
    }
  })

  return {
    groups,
    textures: rsm.textures.slice(),
    bounds: { min, max },
    // RSM 2.2+ models are placed by their own origin; older ones by the middle of their footprint.
    recentre: rsm.layout !== 2,
    alpha: rsm.alpha,
    shadeType: rsm.shadeType,
  }
}

/**
 * The 4x4 column-major matrix (Float32Array(16)) that places one RSW model entry in the world.
 *
 * `entry` is a model from parseRsw (`position` already in world units, `rotation` in degrees as stored, `scale`
 * as stored) and `bounds` is buildModelMesh's `bounds`. In Ragnarok's frame the matrix is
 *   T(position) * Rz(rotZ) * Rx(rotX) * Ry(rotY) * Scale(scale) * T(-centreX, -bottomY, -centreZ)
 * where the recentring moves the middle of the model's footprint to the origin and its lowest point to y = 0
 * (RO model origins are arbitrary; the RSW position is where the model's base sits). Conjugating by the RO ->
 * Bifrost axis flip (x, -y, -z) turns the rotations about Z and Y into rotations by the opposite angle, which
 * is what this does:
 *   T(position) * Rz(-rotZ) * Rx(rotX) * Ry(-rotY) * Scale(scale) * T(-cx, -minY, -cz)
 * A negative scale component mirrors the model and flips triangle winding; see isMirrored().
 * RSM 2.2+ models are not recentred (`recentre` false, buildModelMesh's `recentre`): their own origin is the
 * point the RSW position names.
 */
export function instanceMatrix(entry, bounds, recentre = true) {
  const rad = Math.PI / 180
  const cx = (bounds.min[0] + bounds.max[0]) / 2
  const cz = (bounds.min[2] + bounds.max[2]) / 2
  let m = translation(entry.position[0], entry.position[1], entry.position[2])
  m = multiply(m, axisAngle([0, 0, 1], -entry.rotation[2] * rad))
  m = multiply(m, axisAngle([1, 0, 0], entry.rotation[0] * rad))
  m = multiply(m, axisAngle([0, 1, 0], -entry.rotation[1] * rad))
  m = multiply(m, scaling(entry.scale[0], entry.scale[1], entry.scale[2]))
  if (recentre) m = multiply(m, translation(-cx, -bounds.min[1], -cz))
  return Float32Array.from(m)
}

/** True when the matrix mirrors geometry (negative determinant), so triangle winding is reversed. */
export function isMirrored(matrix) {
  const determinant =
    matrix[0] * (matrix[5] * matrix[10] - matrix[9] * matrix[6]) -
    matrix[4] * (matrix[1] * matrix[10] - matrix[9] * matrix[2]) +
    matrix[8] * (matrix[1] * matrix[6] - matrix[5] * matrix[2])
  return determinant < 0
}

// Inverts an affine 4x4 column-major matrix (rigid/scaled transform with last row [0, 0, 0, 1]).
function invertAffine(m) {
  const a00 = m[0], a01 = m[4], a02 = m[8]
  const a10 = m[1], a11 = m[5], a12 = m[9]
  const a20 = m[2], a21 = m[6], a22 = m[10]
  const b01 = a22 * a11 - a12 * a21
  const b11 = -a22 * a10 + a12 * a20
  const b21 = a21 * a10 - a11 * a20
  const det = a00 * b01 + a01 * b11 + a02 * b21
  if (Math.abs(det) < 1e-12) return identity()
  const inv = 1 / det
  const out = identity()
  out[0] = b01 * inv
  out[1] = b11 * inv
  out[2] = b21 * inv
  out[4] = (-a22 * a01 + a02 * a21) * inv
  out[5] = (a22 * a00 - a02 * a20) * inv
  out[6] = (-a21 * a00 + a01 * a20) * inv
  out[8] = (a12 * a01 - a02 * a11) * inv
  out[9] = (-a12 * a00 + a02 * a10) * inv
  out[10] = (a11 * a00 - a01 * a10) * inv
  const tx = m[12], ty = m[13], tz = m[14]
  out[12] = -(out[0] * tx + out[4] * ty + out[8] * tz)
  out[13] = -(out[1] * tx + out[5] * ty + out[9] * tz)
  out[14] = -(out[2] * tx + out[6] * ty + out[10] * tz)
  return out
}

// Cache rest-pose transforms, inverse rest matrices, and the most recent animated frame per parsed RSM so
// repeated instances and nodes never rebuild the node hierarchy or invert rest matrices every frame.
const rsmAnimCache = new WeakMap()

function buildAnimCache(rsm) {
  const { nodes } = rsm
  const n = nodes.length
  const rest = nodeTransforms(rsm)
  const invRest = rest.map(invertAffine)
  const parentIndex = new Int32Array(n).fill(-1)
  const byName = new Map()
  for (let i = 0; i < n; i++) if (!byName.has(nodes[i].name)) byName.set(nodes[i].name, i)
  if (rsm.layout !== 2) {
    for (let i = 0; i < n; i++) {
      const node = nodes[i]
      if (node.parentName && node.parentName !== node.name && byName.has(node.parentName)) {
        parentIndex[i] = byName.get(node.parentName)
      }
    }
  }
  const posMat = nodes.map(node => translation(node.position[0], node.position[1], node.position[2]))
  const offsetMat = nodes.map(node => fromColumns3(node.offsetMatrix))
  const nodeOffsetMat = n > 1 && rsm.layout !== 2 ? nodes.map(node => translation(node.offset[0], node.offset[1], node.offset[2])) : null
  const staticLocal = nodes.map((node, i) => {
    if (node.rotationKeyframes.length > 1 || node.scaleKeyframes.length > 1) return null
    if (rsm.layout === 2) return posMat[i]
    let m = translation(node.position[0], node.position[1], node.position[2])
    const q = node.rotationKeyframes.length ? node.rotationKeyframes[0].q : undefined
    m = multiply(m, q ? fromQuaternion(q) : axisAngle(node.rotationAxis, node.rotationAngle))
    const sc = node.scaleKeyframes.length ? node.scaleKeyframes[0].scale : node.scale
    return multiply(m, scaling(sc[0], sc[1], sc[2]))
  })
  // Reusable buffers keep per-frame animation allocation-free.
  const local = nodes.map(() => new Float64Array(16))
  const chain = nodes.map(() => new Float64Array(16))
  const chainReady = new Uint8Array(n)
  const live = nodes.map(() => new Float64Array(16))
  const scratchA = new Float64Array(16)
  const scratchB = new Float64Array(16)
  const deltas = nodes.map(() => new Float32Array(16))
  const deltaReady = new Uint8Array(n)
  return {
    rest, invRest, parentIndex, posMat, offsetMat, nodeOffsetMat, staticLocal,
    local, chain, chainReady, live, scratchA, scratchB, deltas, deltaReady,
    lastFrame: Number.NaN,
  }
}

function getRestTransforms(rsm) {
  let entry = rsmAnimCache.get(rsm)
  if (!entry) {
    entry = buildAnimCache(rsm)
    rsmAnimCache.set(rsm, entry)
  }
  return entry
}

function updateLiveTransforms(rsm, cache, frame) {
  const { nodes } = rsm
  const n = nodes.length
  const { parentIndex, posMat, offsetMat, nodeOffsetMat, staticLocal, local, chain, chainReady, live, scratchA, scratchB } = cache
  if (rsm.layout === 2) {
    for (let i = 0; i < n; i++) {
      const node = nodes[i]
      if (staticLocal[i]) {
        multiplyInto(posMat[i], offsetMat[i], live[i])
        continue
      }
      let cur = posMat[i]
      if (node.rotationKeyframes.length > 1) {
        multiplyInto(cur, fromQuaternion(sampleRotation(node.rotationKeyframes, frame)), scratchA)
        cur = scratchA
      }
      if (node.scaleKeyframes.length > 1) {
        const sc = sampleScale(node.scaleKeyframes, frame)
        multiplyInto(cur, scaling(sc[0], sc[1], sc[2]), cur === scratchA ? scratchB : scratchA)
        cur = cur === scratchA ? scratchB : scratchA
      }
      multiplyInto(cur, offsetMat[i], live[i])
    }
    return
  }
  chainReady.fill(0)
  for (let i = 0; i < n; i++) {
    if (staticLocal[i]) {
      local[i].set(staticLocal[i])
      continue
    }
    const node = nodes[i]
    const q = node.rotationKeyframes.length ? sampleRotation(node.rotationKeyframes, frame) : undefined
    const rot = q ? fromQuaternion(q) : axisAngle(node.rotationAxis, node.rotationAngle)
    multiplyInto(posMat[i], rot, scratchA)
    const sc = node.scaleKeyframes.length ? sampleScale(node.scaleKeyframes, frame) : node.scale
    multiplyInto(scratchA, scaling(sc[0], sc[1], sc[2]), local[i])
  }
  const chainOf = (index, depth = 0) => {
    if (chainReady[index]) return chain[index]
    const p = parentIndex[index]
    if (p >= 0 && depth < n) {
      multiplyInto(chainOf(p, depth + 1), local[index], chain[index])
    } else {
      chain[index].set(local[index])
    }
    chainReady[index] = 1
    return chain[index]
  }
  for (let i = 0; i < n; i++) {
    const c = chainOf(i)
    if (nodeOffsetMat) {
      multiplyInto(c, nodeOffsetMat[i], scratchA)
      multiplyInto(scratchA, offsetMat[i], live[i])
    } else {
      multiplyInto(c, offsetMat[i], live[i])
    }
  }
}

/**
 * Computes the Bifrost-axis delta transform (Float32Array(16)) moving a baked RSM node
 * from its rest pose (frame 0) to the pose at `timeMs`. Equals identity at `timeMs === 0`.
 */
export function animatedNodeDelta(rsm, nodeIndex, timeMs, out = new Float32Array(16)) {
  const length = rsm.animationLength || 1
  const fps = rsm.frameRate > 0 ? rsm.frameRate : 1000
  const rawFrame = rsm.layout === 2 ? (timeMs * 0.001 * fps) % length : timeMs % length
  const frame = rawFrame < 0 ? rawFrame + length : rawFrame
  const cache = getRestTransforms(rsm)
  // Reuse the same frame across all nodes/instances rendered at the same timestamp.
  if (cache.lastFrame !== frame) {
    cache.lastFrame = frame
    updateLiveTransforms(rsm, cache, frame)
    cache.deltaReady.fill(0)
  }
  const cached = cache.deltas[nodeIndex]
  if (!cache.deltaReady[nodeIndex]) {
    const d = multiplyInto(cache.live[nodeIndex], cache.invRest[nodeIndex], cache.scratchA)
    const k = 1 / RO_UNITS_PER_WORLD_UNIT
    cached[0] = d[0]; cached[1] = -d[1]; cached[2] = -d[2]; cached[3] = 0
    cached[4] = -d[4]; cached[5] = d[5]; cached[6] = d[6]; cached[7] = 0
    cached[8] = -d[8]; cached[9] = d[9]; cached[10] = d[10]; cached[11] = 0
    cached[12] = d[12] * k; cached[13] = -d[13] * k; cached[14] = -d[14] * k; cached[15] = 1
    cache.deltaReady[nodeIndex] = 1
  }
  out.set(cached)
  return out
}

/** Multiplies two column-major 4x4 matrices into `out` (`a * b`). */
export function multiplyMatrices(a, b, out = new Float32Array(16)) {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] = a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1] + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3]
    }
  }
  return out
}
