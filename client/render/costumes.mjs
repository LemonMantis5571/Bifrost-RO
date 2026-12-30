// Bifrost costume layers share the normal sprite batch and follow the body ACT attachment point.
// No look ids are reserved. The server's actual gear stays in place even when its artwork is covered.
import { SpriteSheet } from "./sprites.mjs"

export function costumeOrder(parts, costume, facing) {
  if (!costume) return parts
  const rear = facing >= 3 && facing <= 5
  const result = []
  const append = slot => {
    for (const layer of costume.layers) if (layer.slot === slot) result.push(layer)
  }
  append("feet")
  if (!rear) append("back")
  for (const part of parts) {
    if (costume.hideHeadgear && ["headTop","headMid","headBottom"].includes(part)) continue
    if (costume.hideRobe && part === "robe") continue
    if (costume.base === "outfit" && part === "body") continue
    if (part === "head") append("body")
    result.push(part)
  }
  if (rear) append("back")
  append("head")
  append("crown")
  append("front")
  return result
}

export function costumeLayer(layer, anchor, facing, now, pose = 0, count = 1, outfit) {
  const column = outfit && layer.slot === "body" && layer.frames === 16 ? outfit.column :
    layer.interval ? Math.floor(now / layer.interval) % layer.frames :
    Math.min(layer.frames - 1, Math.floor(pose * layer.frames / count))
  const row = layer.directions === 8 ? facing : 0
  const point = layer.slot === "feet" ? undefined : layer.slot === "body" && outfit ? outfit : anchor
  const fallen = column === 15 && layer.slot === "body" && outfit?.column === 15
  return { sprType:0, sprIndex:row * layer.frames + column,
    x:fallen ? layer.x : (point?.x ?? 0) + layer.x, y:fallen ? 0 : (point?.y ?? 0) + layer.y,
    scaleX:layer.scale / 100, scaleY:layer.scale / 100 }
}

async function decode(gl, url, layer) {
  const response = await fetch(url)
  if (!response.ok) throw Error("Costume image unavailable")
  const image = await createImageBitmap(await response.blob())
  try {
    const width = image.width / layer.frames, height = image.height / layer.directions
    const canvas = document.createElement("canvas")
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext("2d", { willReadFrequently:true })
    ctx.drawImage(image,0,0)
    const frames = []
    for (let row = 0; row < layer.directions; row++) for (let col = 0; col < layer.frames; col++) {
      const rgba = ctx.getImageData(col * width, row * height, width, height).data
      frames.push({ width, height, rgba })
    }
    const spr = { frames, indexedCount:frames.length }
    const sheet = new SpriteSheet(gl, spr)
    sheet.spr = spr
    return sheet
  } finally { image.close() }
}

// A version check carries no images. Decode a sheet only when someone wears or previews it.
// Cached sheets are shared by every wearer and by the equipment and wardrobe portraits.
export function createCostumes(gl, api, invite, load = decode) {
  const cache = new Map()
  let version, timer, revision = 0, worn = {}, packs = new Map()
  const key = layer => [layer.image,layer.frames,layer.directions].join("/")
  function release(k, entry) {
    cache.delete(k)
    if (entry.sheet) gl.deleteTexture(entry.sheet.texture)
  }
  function install(snapshot) {
    if (!snapshot.packs) return
    version = snapshot.version
    worn = snapshot.worn
    // A change of wearer leaves every unchanged pack ready for the next frame.
    packs = new Map(snapshot.packs.map(p => {
      const signature = JSON.stringify(p)
      const previous = packs.get(p.id)
      return [p.id, previous?.signature === signature ? previous : { ...p, signature }]
    }))
    const used = new Set(snapshot.packs.flatMap(p => p.layers.map(key)))
    for (const [k,entry] of cache) if (!used.has(k)) release(k,entry)
  }
  function prepare(pack) {
    if (!pack || pack.ready || pack.pending || pack.retry > Date.now()) return pack?.pending
    pack.pending = Promise.all(pack.layers.map(async layer => {
      const k = key(layer)
      let entry = cache.get(k)
      if (!entry) {
        entry = {}
        cache.set(k,entry)
        entry.promise = load(gl, "/world/" + invite + "/costumes/" + layer.image, layer).then(sheet => {
          if (cache.get(k) !== entry) gl.deleteTexture(sheet.texture)
          else entry.sheet = sheet
          return sheet
        }).catch(error => {
          if (cache.get(k) === entry) cache.delete(k)
          throw error
        })
      }
      layer.sheet = await entry.promise
    })).then(() => { pack.ready = true }).catch(() => { pack.retry = Date.now() + 30000 })
      .finally(() => { pack.pending = undefined })
    return pack.pending
  }
  async function sync() {
    const token = ++revision
    const value = await api.request("costumes" + (version ? "?v=" + version : ""))
    if (token === revision) install(value)
  }
  return {
    start() {
      if (timer) return
      const poll = () => sync().catch(() => {})
      poll()
      timer = setInterval(poll, 12000)
    },
    stop() {
      clearInterval(timer)
      timer = version = undefined
      revision++
      for (const [k,entry] of cache) release(k,entry)
      packs.clear()
      worn = {}
    },
    // Builds the sheets again after the browser lost and restored the graphics card.
    restore() {
      for (const { promise } of cache.values()) promise.then(sheet => { if (!gl.isTexture(sheet.texture)) sheet.build(sheet.spr) }).catch(() => {})
    },
    sync,
    list: () => [...packs.values()],
    selected: character => worn[character],
    current(character) {
      const pack = packs.get(worn[character])
      if (pack?.ready) return pack
      if (pack) prepare(pack)
    },
    async preview(id) {
      const pack = packs.get(id)
      if (pack) await prepare(pack)
      return pack?.ready && packs.get(id) === pack ? pack : undefined
    },
    async wear(id) {
      const session = timer
      const value = await api.request("costumes", { id })
      if (!session || timer !== session) return
      revision++
      install(value)
    },
  }
}
