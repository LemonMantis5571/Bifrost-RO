// The game world on screen: loads a map from the host's game files, keeps one actor per entity and draws
// everything every frame. Also answers "what is under the pointer?" for walking and talking to NPCs.
import { GameState } from "../state.mjs"
import { buildGroundMesh, parseGnd } from "../formats/gnd.mjs"
import { isWalkable, parseGat, sampleAltitude } from "../formats/gat.mjs"
import { parseRsw } from "../formats/rsw.mjs"
import { findPath } from "../pathfinding.mjs"
import { Actor, spriteDirection } from "./actor.mjs"
import { Camera } from "./camera.mjs"
import { textureFromRgba } from "./gl.mjs"
import { SpriteRenderer, loadSheet } from "./sprites.mjs"
import { WorldMesh } from "./terrain.mjs"

// Sprite files are named with the Korean words for male and female; escapes keep this source free of Korean text.
const genderMark = { male: String.fromCodePoint(0xb0a8), female: String.fromCodePoint(0xc5ec) }

const kindOf = { 0: "player", 5: "monster", 6: "npc", 12: "monster", 13: "monster", 14: "monster", 7: "pet", 8: "homunculus" }

export class Scene {
  constructor(canvas, assets, locale, labelRoot) {
    this.canvas = canvas
    this.assets = assets
    this.locale = locale
    this.labels = labelRoot
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false })
    if (!gl) throw new Error("WebGL 2 is not available.")
    this.gl = gl
    this.camera = new Camera()
    this.world = new WorldMesh(gl)
    this.sprites = new SpriteRenderer(gl)
    this.actors = new Map()
    this.sheets = new Map()
    this.textures = new Map()
    this.pending = []
    this.map = undefined
    this.selfId = undefined
    this.frame = undefined
    this.tags = new Map()
    this.stats = { models: 0, groundTriangles: 0, modelTriangles: 0, drawn: 0 }
    this.#bindInput()
  }

  #bindInput() {
    const canvas = this.canvas
    canvas.addEventListener("wheel", event => {
      event.preventDefault()
      this.camera.zoom(event.deltaY)
    }, { passive: false })
    let dragging
    canvas.addEventListener("contextmenu", event => event.preventDefault())
    canvas.addEventListener("pointerdown", event => {
      if (event.button === 2) {
        dragging = { x: event.clientX, y: event.clientY }
        canvas.setPointerCapture(event.pointerId)
      }
    })
    canvas.addEventListener("pointermove", event => {
      if (!dragging) return
      this.camera.rotate((event.clientX - dragging.x) * -0.006, (event.clientY - dragging.y) * 0.004)
      dragging = { x: event.clientX, y: event.clientY }
    })
    canvas.addEventListener("pointerup", event => {
      if (event.button === 2) dragging = undefined
    })
  }

  async texture(path) {
    if (!this.textures.has(path)) {
      this.textures.set(path, this.assets.image(path).then(image => (image
        ? textureFromRgba(this.gl, image.rgba, image.width, image.height)
        : undefined)).catch(() => undefined))
    }
    return this.textures.get(path)
  }

  // Loads the map and puts the player's own actor at `position`.
  async enter({ map, position, character, accountId, progress = () => {} }) {
    this.stop()
    this.world.dispose()
    this.world = new WorldMesh(this.gl)
    for (const actor of this.actors.values()) this.#removeTag(actor.id)
    this.actors.clear()
    this.map = map
    this.selfId = accountId
    const base = `data/${map}`
    progress("Reading the map…")
    const [rswBytes, gndBytes, gatBytes] = await Promise.all([
      this.assets.bytes(`${base}.rsw`), this.assets.bytes(`${base}.gnd`), this.assets.bytes(`${base}.gat`),
    ])
    if (!rswBytes || !gndBytes || !gatBytes) throw new Error(`${map} is missing from the game files.`)
    this.gnd = parseGnd(gndBytes)
    this.gat = parseGat(gatBytes)
    this.rsw = parseRsw(rswBytes, this.gnd)

    const { light } = this.rsw
    if (light) {
      this.world.lighting.diffuse = light.diffuse.map(value => Math.min(1, value))
      this.world.lighting.ambient = light.ambient.map(value => Math.min(1, value))
      if (light.direction) this.world.lighting.sunDirection = light.direction
    }

    progress("Building the ground…")
    const mesh = buildGroundMesh(this.gnd)
    this.world.setLightmap(mesh.lightmap)
    const groundTextures = await Promise.all(mesh.textures.map(path => this.texture(`data/texture/${path}`)))
    for (const group of mesh.groups) {
      this.world.addBatch(group, groundTextures[group.textureIndex], { lightmapped: true })
      this.stats.groundTriangles += group.positions.length / 9
    }

    progress("Placing buildings and trees…")
    await this.#placeModels(progress)
    this.#placeSelf({ position, character, accountId })
    this.camera.target = this.#worldOf(position)
    this.start()
  }

  async #placeModels(progress) {
    const { buildModelMesh, instanceMatrix, parseRsm } = await import("../formats/rsm.mjs")
    if (!buildModelMesh) return
    const names = [...new Set(this.rsw.models.map(model => model.filename))]
    const meshes = new Map()
    let done = 0
    const queue = names.slice()
    const worker = async () => {
      while (queue.length) {
        const name = queue.pop()
        try {
          const bytes = await this.assets.bytes(`data/model/${name.replaceAll("\\", "/")}`)
          if (bytes) {
            const rsm = parseRsm(bytes)
            meshes.set(name, { rsm, mesh: buildModelMesh(rsm) })
          }
        } catch (error) {
          console.warn(`Skipped model ${name}: ${error.message}`)
        }
        if (++done % 25 === 0) progress(`Placing buildings and trees… ${done} / ${names.length}`)
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))

    // Bake every placed model into world space, merged per texture, so the map is a handful of draw calls.
    const batches = new Map()
    for (const model of this.rsw.models) {
      const entry = meshes.get(model.filename)
      if (!entry) continue
      const matrix = instanceMatrix(model, entry.mesh.bounds)
      for (const group of entry.mesh.groups) {
        const texture = entry.mesh.textures[group.textureIndex]
        const key = texture ?? ""
        const batch = batches.get(key) ?? { positions: [], normals: [], uvs: [] }
        batches.set(key, batch)
        const count = group.positions.length / 3
        for (let i = 0; i < count; i++) {
          const x = group.positions[i * 3]
          const y = group.positions[i * 3 + 1]
          const z = group.positions[i * 3 + 2]
          batch.positions.push(
            matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
            matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
            matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
          )
          const nx = group.normals[i * 3]
          const ny = group.normals[i * 3 + 1]
          const nz = group.normals[i * 3 + 2]
          batch.normals.push(
            matrix[0] * nx + matrix[4] * ny + matrix[8] * nz,
            matrix[1] * nx + matrix[5] * ny + matrix[9] * nz,
            matrix[2] * nx + matrix[6] * ny + matrix[10] * nz,
          )
          batch.uvs.push(group.uvs[i * 2], group.uvs[i * 2 + 1])
        }
      }
      this.stats.models++
    }
    for (const [texturePath, batch] of batches) {
      const texture = texturePath ? await this.texture(`data/texture/${texturePath}`) : undefined
      this.world.addBatch({
        positions: Float32Array.from(batch.positions), normals: Float32Array.from(batch.normals), uvs: Float32Array.from(batch.uvs),
      }, texture, { lightmapped: false })
      this.stats.modelTriangles += batch.positions.length / 9
    }
  }

  heightAt = (x, y) => (this.gat ? sampleAltitude(this.gat, x + 0.5, y + 0.5) : 0)

  #worldOf(cell) {
    return [cell.x + 0.5, this.heightAt(cell.x, cell.y), -(cell.y + 0.5)]
  }

  async #sheetFor(path, palettePath) {
    const key = `${path}|${palettePath ?? ""}`
    if (!this.sheets.has(key)) this.sheets.set(key, loadSheet(this.gl, this.assets, path, palettePath).catch(() => undefined))
    return this.sheets.get(key)
  }

  async #bodySheets(job, sex, hair) {
    const entry = this.locale.job(job)
    const gender = sex === "Female" || sex === 0 ? "female" : "male"
    const body = entry?.bodySprite?.[gender]
    const headFolder = entry?.headFolder?.[gender]
    const [bodySheet, headSheet] = await Promise.all([
      body ? this.#sheetFor(`data/sprite/${body}`) : undefined,
      headFolder ? this.#sheetFor(`data/sprite/${headFolder}/${hair || 1}_${genderMark[gender]}`) : undefined,
    ])
    return { body: bodySheet, head: headSheet }
  }

  async #placeSelf({ position, character, accountId }) {
    const actor = new Actor({
      id: accountId, kind: "player", name: character.name, self: true, cell: position, sex: character.sex,
    })
    this.actors.set(accountId, actor)
    actor.sheets = await this.#bodySheets(character.job, character.sex, character.hair)
    this.#tag(actor)
  }

  // ---- entities ----

  async #sheetsForEntity(event) {
    if (event.kind === 0) return this.#bodySheets(event.job, event.sex === 1 ? "Male" : "Female", event.hair)
    const entity = this.locale.entity(event.job)
    if (!entity?.sprite) return {}
    return { body: await this.#sheetFor(`data/sprite/${entity.sprite}`) }
  }

  handle(event, now = performance.now()) {
    if (!this.map) return
    switch (event.type) {
      case "entity": {
        let actor = this.actors.get(event.id)
        const kind = kindOf[event.kind] ?? "npc"
        const fresh = !actor
        if (fresh) {
          actor = new Actor({ id: event.id, kind, name: event.name, cell: event.from, speed: event.speed, sex: event.sex })
          this.actors.set(event.id, actor)
          this.#sheetsForEntity(event).then(sheets => { actor.sheets = sheets })
          this.#tag(actor)
        }
        actor.name = event.name || actor.name
        actor.speed = event.speed || actor.speed
        if (event.direction !== undefined) actor.direction = spriteDirection(event.direction)
        if (event.walking) this.#walkActor(actor, event.from, event.to, now)
        else actor.teleport(event.to, now)
        if (event.walking && !fresh) actor.cell = { ...event.from }
        break
      }
      case "vanish":
        this.actors.delete(event.id)
        this.#removeTag(event.id)
        break
      case "walk": {
        const actor = this.actors.get(event.id)
        if (actor) this.#walkActor(actor, event.from, event.position, now)
        break
      }
      case "selfWalk": {
        const actor = this.actors.get(this.selfId)
        if (actor) this.#walkActor(actor, event.from, event.position, now)
        break
      }
      case "stop": {
        const actor = this.actors.get(event.id)
        if (actor) actor.teleport(event.position, now)
        break
      }
      case "name": {
        const actor = this.actors.get(event.id)
        if (actor) {
          actor.name = event.name
          this.#tag(actor)
        }
        break
      }
      case "chat": {
        const actor = event.self ? this.actors.get(this.selfId) : this.actors.get(event.id)
        if (actor) {
          actor.speech = { text: event.text.replace(/^.*? : /, ""), until: now + 6000 }
        }
        break
      }
      default:
    }
  }

  #walkActor(actor, from, to, now) {
    const walkable = (x, y) => this.gat && isWalkable(this.gat, x, y)
    const path = (this.gat ? findPath(walkable, this.gat.width, this.gat.height, from, to) : undefined) ?? [from, to]
    actor.cell = { ...from }
    actor.walk(path, now)
  }

  // ---- picking ----

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect()
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2
    const now = performance.now()
    let best
    for (const actor of this.actors.values()) {
      if (actor.self || !actor.sheets?.body) continue
      const feet = this.camera.project(actor.anchorPoint(this.heightAt, now, 0), rect.width, rect.height)
      const head = this.camera.project(actor.anchorPoint(this.heightAt, now, 2.6), rect.width, rect.height)
      if (!feet || !head) continue
      const height = Math.max(40, feet.y - head.y)
      const x = clientX - rect.left
      const y = clientY - rect.top
      if (Math.abs(x - feet.x) < height * 0.35 && y < feet.y + 8 && y > feet.y - height * 1.2) {
        if (!best || feet.y > best.depth) best = { kind: "actor", actor, depth: feet.y }
      }
    }
    if (best) return best
    const ray = this.camera.ray(ndcX, ndcY)
    const step = 0.5
    let previous = ray.origin
    for (let distance = 0; distance < 400; distance += step) {
      const point = [ray.origin[0] + ray.direction[0] * distance, ray.origin[1] + ray.direction[1] * distance, ray.origin[2] + ray.direction[2] * distance]
      const ground = sampleAltitude(this.gat, point[0], -point[2])
      if (point[1] <= ground) {
        const x = Math.floor((previous[0] + point[0]) / 2)
        const y = Math.floor(-(previous[2] + point[2]) / 2)
        if (x >= 0 && y >= 0 && x < this.gat.width && y < this.gat.height) return { kind: "cell", x, y }
        return undefined
      }
      previous = point
    }
    return undefined
  }

  get selfCell() {
    const actor = this.actors.get(this.selfId)
    return actor ? actor.position(performance.now()) : undefined
  }

  // ---- drawing ----

  start() {
    if (this.frame !== undefined) return
    const loop = time => {
      this.frame = requestAnimationFrame(loop)
      this.#draw(time)
    }
    this.frame = requestAnimationFrame(loop)
  }

  stop() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
  }

  #resize() {
    const canvas = this.canvas
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(canvas.clientWidth * dpr)
    const height = Math.round(canvas.clientHeight * dpr)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    this.camera.resize(width, height)
  }

  #draw(now) {
    const gl = this.gl
    this.#resize()
    const self = this.actors.get(this.selfId)
    if (self) {
      const position = self.position(now)
      const target = this.#worldOf({ x: position.x, y: position.y })
      const follow = this.camera.target
      follow[0] += (target[0] - follow[0]) * 0.18
      follow[1] += (target[1] - follow[1]) * 0.18
      follow[2] += (target[2] - follow[2]) * 0.18
    }
    this.camera.update()
    const [r, g, b] = this.world.lighting.fogColor
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(r, g, b, 1)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.disable(gl.CULL_FACE) // RSM faces are often two-sided
    this.world.draw(this.camera)

    const quads = []
    const actors = [...this.actors.values()].sort((a, b) => {
      const pa = a.position(now)
      const pb = b.position(now)
      return pa.y - pb.y
    })
    for (const actor of actors) quads.push(...actor.quads(this.camera, this.heightAt, now))
    this.sprites.draw(this.camera, quads)
    this.stats.drawn = quads.length
    this.#updateTags(now)
  }

  // ---- name tags (plain DOM so text stays crisp and selectable by assistive tech) ----

  #tag(actor) {
    let tag = this.tags.get(actor.id)
    if (!tag) {
      tag = document.createElement("div")
      tag.className = `name-tag ${actor.self ? "self" : actor.kind === "npc" ? "npc" : ""}`
      this.labels.append(tag)
      this.tags.set(actor.id, tag)
    }
    tag.dataset.name = actor.name
    tag.replaceChildren()
    const label = document.createElement("span")
    label.textContent = GameState.displayName(actor.name)
    tag.append(label)
  }

  #removeTag(id) {
    this.tags.get(id)?.remove()
    this.tags.delete(id)
  }

  #updateTags(now) {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    for (const actor of this.actors.values()) {
      const tag = this.tags.get(actor.id)
      if (!tag) continue
      const point = this.camera.project(actor.anchorPoint(this.heightAt, now, actor.kind === "npc" ? 3.4 : 3.1), width, height)
      tag.hidden = !point || !actor.name || (!actor.sheets?.body && actor.kind !== "player")
      if (point) {
        tag.style.left = `${point.x}px`
        tag.style.top = `${point.y}px`
      }
      if (actor.speech && actor.speech.until > now) {
        let bubble = tag.querySelector(".bubble")
        if (!bubble) {
          bubble = document.createElement("span")
          bubble.className = "bubble"
          tag.prepend(bubble)
        }
        if (bubble.textContent !== actor.speech.text) bubble.textContent = actor.speech.text
      } else if (actor.speech) {
        tag.querySelector(".bubble")?.remove()
        actor.speech = undefined
      }
    }
  }
}

