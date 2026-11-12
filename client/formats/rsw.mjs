// RSW: the "resource world" of a map: which ground/altitude files it uses, the sun, water and every
// placed object (models, lights, sounds, effect emitters).
//
// Layout (little-endian): "GRSW", u8 major, u8 minor, then
//   v2.5+: i32 build number           v2.2+: u8 (unknown flag)
//   ini[40], gnd[40], gat[40], (v1.4+) src[40]      CP949, NUL padded; ini/src are usually empty junk
//   water (only v < 2.6; newer files keep it in the GND):
//     v1.3+: f32 level;  v1.8+: i32 type, f32 waveHeight, f32 waveSpeed, f32 wavePitch;  v1.9+: i32 animSpeed
//   light (v1.5+): i32 longitude, i32 latitude, f32 diffuse[3], f32 ambient[3]; v1.7+: f32 opacity
//   ground (v1.6+): i32 top, bottom, left, right (frustum culling box; unused here)
//   v2.7 and build >= 221 only: i32 n, then n * 4 unknown bytes
//   i32 object count, then per object an i32 type followed by
//     1 model : (v1.3+) name[40], i32 animType, f32 animSpeed, i32 blockType; (v2.6+ and build >= 186) u8;
//               (v2.7+) i32; filename[80], nodename[80], f32 position[3], f32 rotation[3], f32 scale[3]
//     2 light : name[80], f32 position[3], f32 colour[3] (0..1), f32 range
//     3 sound : name[80], file[80], f32 position[3], f32 volume, i32 width, i32 height, f32 range,
//               (v2.0+) f32 cycle
//     4 effect: name[80], f32 position[3], i32 id, f32 delay (raw; roBrowser multiplies by 10), f32 param[4]
//   followed by a quadtree that is ignored.
//
// Positions are stored relative to the map centre, in RO units, in Ragnarok's own frame (Y down, Z north).
// They are converted to the Bifrost world frame (see coords.mjs): world = (x/5 + gnd.width,
// -y/5, -(z/5 + gnd.height)), where gnd.width/height are the GND cube counts (the map is 2*width units
// wide). The cube counts are not in the RSW, so pass the parsed GND as the second argument; without it
// the objects stay relative to the map centre (`recentered: false`).
//
// Model rotations are kept in degrees exactly as stored (RO frame) and scales as stored (a multiplier,
// usually 1, negative values mirror); instanceMatrix() in rsm.mjs converts both. Block type values are
// whatever the editor wrote and mean nothing for rendering.
import { Reader, assetPath } from "./binary.mjs"
import { RO_UNITS_PER_WORLD_UNIT, roHeightToWorld } from "./coords.mjs"

const maxObjects = 1 << 20


/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 * @param {{width:number,height:number}} [gnd] a parsed GND (only width/height in cubes are used)
 */
export function parseRsw(bytes, gnd) {
  const reader = new Reader(bytes, "RSW")
  const tag = reader.tag(4)
  if (tag !== "GRSW") reader.fail(`bad magic "${tag}", expected "GRSW"`)
  const major = reader.u8()
  const minor = reader.u8()
  const version = major + minor / 10
  if (major < 1 || major > 2 || (major === 2 && minor > 9)) reader.fail(`unsupported version ${major}.${minor}`)

  const build = version >= 2.5 ? reader.i32() : null
  if (version >= 2.2) reader.u8()

  const files = {
    ini: assetPath(reader.string(40)),
    gnd: assetPath(reader.string(40)),
    gat: assetPath(reader.string(40)),
    src: version >= 1.4 ? assetPath(reader.string(40)) : "",
  }

  // Water. Level and wave height are RO heights (negative = up), so they convert like altitudes.
  let water = null
  if (version < 2.6) {
    water = { level: 0, type: 0, waveHeight: 1 / RO_UNITS_PER_WORLD_UNIT, waveSpeed: 2, wavePitch: 50, animSpeed: 3 }
    if (version >= 1.3) water.level = roHeightToWorld(reader.f32())
    if (version >= 1.8) {
      water.type = reader.i32()
      water.waveHeight = reader.f32() / RO_UNITS_PER_WORLD_UNIT
      water.waveSpeed = reader.f32()
      water.wavePitch = reader.f32()
    }
    if (version >= 1.9) water.animSpeed = reader.i32()
  }

  // Light. longitude/latitude are degrees; `direction` points from the ground towards the sun, in world
  // axes: latitude is measured from straight up, longitude rotates about the vertical.
  const light = {
    longitude: 45,
    latitude: 45,
    diffuse: [1, 1, 1],
    ambient: [0.3, 0.3, 0.3],
    opacity: 1,
    direction: [0, 1, 0],
  }
  if (version >= 1.5) {
    light.longitude = reader.i32()
    light.latitude = reader.i32()
    light.diffuse = reader.f32s(3)
    light.ambient = reader.f32s(3)
    if (version >= 1.7) light.opacity = reader.f32()
  }
  const longitude = (light.longitude * Math.PI) / 180
  const latitude = (light.latitude * Math.PI) / 180
  light.direction = [
    -Math.sin(latitude) * Math.sin(longitude),
    Math.cos(latitude),
    Math.sin(latitude) * Math.cos(longitude),
  ]

  const ground = { top: -500, bottom: 500, left: -500, right: 500 }
  if (version >= 1.6) {
    ground.top = reader.i32()
    ground.bottom = reader.i32()
    ground.left = reader.i32()
    ground.right = reader.i32()
  }

  if (version >= 2.7 && build >= 221) {
    const skipped = reader.count(reader.i32(), 4, "unknown block")
    reader.skip(skipped * 4)
  }

  const offsetX = gnd ? gnd.width : 0
  const offsetZ = gnd ? gnd.height : 0
  // Some real maps contain NaN or garbage in light/effect positions; those become 0 and are counted.
  let invalidPositions = 0
  const finite = value => {
    if (Number.isFinite(value) && Math.abs(value) < 1e7) return value
    invalidPositions++
    return 0
  }
  // RO position (centre-relative, Y down, Z north) -> world.
  const place = (x, y, z) => [
    finite(x) / RO_UNITS_PER_WORLD_UNIT + offsetX,
    -finite(y) / RO_UNITS_PER_WORLD_UNIT,
    -(finite(z) / RO_UNITS_PER_WORLD_UNIT + offsetZ),
  ]
  const readPlace = () => place(reader.f32(), reader.f32(), reader.f32())

  const objectCount = reader.i32()
  if (objectCount < 0 || objectCount > maxObjects) reader.fail(`implausible object count ${objectCount}`)
  const models = []
  const lights = []
  const sounds = []
  const effects = []
  for (let i = 0; i < objectCount; i++) {
    const type = reader.i32()
    if (type === 1) {
      const model = { name: "", animType: 0, animSpeed: 1, blockType: 0 }
      if (version >= 1.3) {
        model.name = reader.string(40)
        model.animType = reader.i32()
        model.animSpeed = reader.f32()
        model.blockType = reader.i32()
      }
      if (version >= 2.6 && build >= 186) reader.u8()
      if (version >= 2.7) reader.i32()
      model.filename = assetPath(reader.string(80))
      model.nodename = reader.string(80)
      model.position = readPlace()
      model.rotation = reader.f32s(3)
      model.scale = reader.f32s(3)
      models.push(model)
    } else if (type === 2) {
      lights.push({
        name: reader.string(80),
        position: readPlace(),
        color: reader.f32s(3),
        range: reader.f32(),
      })
    } else if (type === 3) {
      sounds.push({
        name: reader.string(80),
        file: assetPath(reader.string(80)),
        position: readPlace(),
        volume: reader.f32(),
        width: reader.i32(),
        height: reader.i32(),
        range: reader.f32(),
        cycle: version >= 2.0 ? reader.f32() : 0,
      })
    } else if (type === 4) {
      effects.push({
        name: reader.string(80),
        position: readPlace(),
        id: reader.i32(),
        delay: reader.f32(),
        params: reader.f32s(4),
      })
    } else {
      reader.fail(`unknown object type ${type} (object ${i} of ${objectCount}, offset ${reader.position - 4})`)
    }
  }

  return {
    version: `${major}.${minor}`,
    build,
    files,
    water,
    light,
    ground,
    models,
    lights,
    sounds,
    effects,
    recentered: Boolean(gnd),
    invalidPositions,
    // Bytes left after the object list (the ignored quadtree); a sanity check for the layout.
    trailingBytes: reader.remaining,
  }
}
