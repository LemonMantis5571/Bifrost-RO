// Sharper map textures. Ragnarok's ground and building textures are small (mostly 256 pixels a side), and
// a modern screen shows every one of those pixels several times over. The host can have an image
// upscaler it has installed (Real-ESRGAN) redraw them larger, once, into .bifrost/hd; the web server
// then gives those to players who ask for them, in place of the game's own.
//
// Bifrost does the parts that are about the game and leaves only the redrawing to the tool:
//   - which textures a map uses (its ground and every model placed on it);
//   - the holes of cut-out textures (leaves, fences). The tool is given a picture without holes, with the
//     colour of each edge carried on into the hole, and the holes are put back afterwards, enlarged
//     smoothly. A tool that sees the game's black or pink hole colour draws a dark rim round every leaf;
//   - repeating: ground textures are laid side by side, so the tool is given each picture with a border
//     that continues it from its opposite side, and the border is cut off again. Without it every
//     texture gets a faint seam along its edges;
//   - the size: the tool makes pictures four times as large, which is more than a graphics card should
//     carry for a whole town, so they are brought down to the size asked for (twice, by default).
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { spreadEdgeColour } from "../client/formats/edges.mjs"
import { parseGnd } from "../client/formats/gnd.mjs"
import { decodeBmp, decodeTga } from "../client/formats/image.mjs"
import { parseRsm } from "../client/formats/rsm.mjs"
import { parseRsw } from "../client/formats/rsw.mjs"
import { normalizeName } from "./grf.mjs"
import { decodePng, encodePng } from "./png.mjs"

export const hdFolder = root => path.join(root, ".bifrost", "hd")

const texturePrefix = "data/texture/"
// The border given to the tool round every picture, continued from the picture's opposite side.
const border = 8
// How many pictures the tool is given at a time.
const batchSize = 120

/** Where the sharper picture of a map texture is kept, or undefined for a name that is not one. */
export function hdFile(hdDir, name) {
  const normal = normalizeName(name)
  const parts = normal.split("/")
  if (!normal.startsWith(texturePrefix) || parts.some(part => !part || part === "." || part === "..")) return undefined
  return path.join(hdDir, ...parts.slice(0, -1), `${parts.at(-1)}.png`)
}

/**
 * The sharper textures the host has made: `has(name)` and `read(name)`. They are listed once, when the
 * host starts.
 */
export async function openHd(hdDir) {
  const names = new Set()
  async function walk(directory, prefix) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), `${prefix}${entry.name}/`)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".png")) names.add(normalizeName(`${prefix}${entry.name.slice(0, -4)}`))
    }
  }
  await walk(hdDir, "")
  return {
    count: names.size,
    has: name => names.has(normalizeName(name)),
    async read(name) {
      if (!names.has(normalizeName(name))) return undefined
      const file = hdFile(hdDir, name)
      return file ? readFile(file).catch(() => undefined) : undefined
    },
  }
}

/** The textures a map is drawn with: its ground's and those of every model placed on it. */
export async function mapTextures(assets, map) {
  const [gndBytes, rswBytes] = await Promise.all([assets.read(`data/${map}.gnd`), assets.read(`data/${map}.rsw`)])
  if (!gndBytes || !rswBytes) throw new Error(`${map} is not among the game files.`)
  const gnd = parseGnd(gndBytes)
  const names = new Set(gnd.textures.filter(Boolean).map(name => normalizeName(texturePrefix + name)))
  const rsw = parseRsw(rswBytes, gnd)
  for (const model of new Set(rsw.models.map(placed => placed.filename))) {
    try {
      const bytes = await assets.read(`data/model/${model}`)
      if (!bytes) continue
      for (const texture of parseRsm(bytes).textures) if (texture) names.add(normalizeName(texturePrefix + texture))
    } catch {
      // A model that cannot be read is not drawn either, so its textures are not needed.
    }
  }
  return [...names]
}

/** Every map among the game files, by name. */
export function mapNames(assets) {
  const maps = []
  for (const name of assets.names()) {
    const match = /^data\/([^/]+)\.rsw$/.exec(name)
    if (match) maps.push(match[1])
  }
  return maps.sort()
}

function pictureKind(name, bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg"
  return name.slice(name.lastIndexOf(".") + 1)
}

// The size of a JPEG, from the frame header among its segments.
function jpegSize(bytes) {
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) return undefined
    const marker = bytes[at + 1]
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
    }
    at += 2 + length
  }
  return undefined
}

// The picture without its opacity, with `border` more pixels on every side that continue it from the
// opposite side.
function bordered({ width, height, rgba }) {
  const wide = width + border * 2
  const high = height + border * 2
  const out = new Uint8Array(wide * high * 4)
  for (let y = 0; y < high; y++) {
    const sy = (((y - border) % height) + height) % height
    for (let x = 0; x < wide; x++) {
      const sx = (((x - border) % width) + width) % width
      const from = (sy * width + sx) * 4
      const to = (y * wide + x) * 4
      out[to] = rgba[from]
      out[to + 1] = rgba[from + 1]
      out[to + 2] = rgba[from + 2]
      out[to + 3] = 255
    }
  }
  return { width: wide, height: high, rgba: out }
}

function cropped({ width, height, rgba }, edge) {
  const wide = width - edge * 2
  const high = height - edge * 2
  const out = new Uint8Array(wide * high * 4)
  for (let y = 0; y < high; y++) {
    out.set(rgba.subarray(((y + edge) * width + edge) * 4, ((y + edge) * width + edge + wide) * 4), y * wide * 4)
  }
  return { width: wide, height: high, rgba: out }
}

// The picture `by` times smaller, every pixel the average of the `by` by `by` it stands for.
function reduced({ width, height, rgba }, by) {
  const wide = width / by
  const high = height / by
  const out = new Uint8Array(wide * high * 4)
  const area = by * by
  for (let y = 0; y < high; y++) {
    for (let x = 0; x < wide; x++) {
      let red = 0
      let green = 0
      let blue = 0
      for (let dy = 0; dy < by; dy++) {
        for (let dx = 0; dx < by; dx++) {
          const from = ((y * by + dy) * width + x * by + dx) * 4
          red += rgba[from]
          green += rgba[from + 1]
          blue += rgba[from + 2]
        }
      }
      const to = (y * wide + x) * 4
      out[to] = Math.round(red / area)
      out[to + 1] = Math.round(green / area)
      out[to + 2] = Math.round(blue / area)
      out[to + 3] = 255
    }
  }
  return { width: wide, height: high, rgba: out }
}

// Writes the opacity of the game's picture into the larger one, enlarged smoothly (and repeating at the
// sides, as the texture does), so that a hole's edge becomes a slope the renderer can cut cleanly.
function restoreHoles(picture, alpha, width, height) {
  const times = picture.width / width
  for (let y = 0; y < picture.height; y++) {
    const sy = (y + 0.5) / times - 0.5
    const y0 = Math.floor(sy)
    const ty = sy - y0
    const rowA = ((y0 % height) + height) % height
    const rowB = (rowA + 1) % height
    for (let x = 0; x < picture.width; x++) {
      const sx = (x + 0.5) / times - 0.5
      const x0 = Math.floor(sx)
      const tx = sx - x0
      const colA = ((x0 % width) + width) % width
      const colB = (colA + 1) % width
      const top = alpha[rowA * width + colA] * (1 - tx) + alpha[rowA * width + colB] * tx
      const bottom = alpha[rowB * width + colA] * (1 - tx) + alpha[rowB * width + colB] * tx
      picture.rgba[(y * picture.width + x) * 4 + 3] = Math.round(top * (1 - ty) + bottom * ty)
    }
  }
}

/**
 * Makes the sharper pictures of `names` (map textures, as mapTextures() gives them) into `hdDir`.
 *
 * `upscale(inDir, outDir)` is the tool: it must write, for every picture in `inDir`, a PNG of the same
 * name into `outDir`, a whole number of times larger (realEsrgan() below makes one from the program).
 * `scale` is how many times larger the finished pictures are to be. Pictures already made are left
 * alone unless `force` is set.
 *
 * @returns {Promise<{made:number,kept:number,skipped:{name:string,why:string}[]}>}
 */
export async function upscaleTextures({ assets, names, hdDir, workDir, upscale, scale = 2, maxSide = 2048, force = false, log = (..._) => {} }) {
  const result = { made: 0, kept: 0, skipped: [] }
  const skip = (name, why) => result.skipped.push({ name, why })
  const wanted = []
  for (const name of new Set(names.map(normalizeName))) {
    const file = hdFile(hdDir, name)
    if (!file) skip(name, "not a map texture")
    else if (!force && existsSync(file)) result.kept++
    else wanted.push({ name, file })
  }

  for (let start = 0; start < wanted.length; start += batchSize) {
    const batch = wanted.slice(start, start + batchSize)
    const work = await mkdtemp(path.join(workDir, "batch-"))
    const inDir = path.join(work, "in")
    const outDir = path.join(work, "out")
    await Promise.all([mkdir(inDir), mkdir(outDir)])
    try {
      // 1. What the tool is given.
      const staged = []
      for (const [index, entry] of batch.entries()) {
        try {
          const bytes = await assets.read(entry.name)
          if (!bytes) {
            skip(entry.name, "not among the game files")
            continue
          }
          const id = String(start + index).padStart(6, "0")
          const kind = pictureKind(entry.name, bytes)
          if (kind === "jpg" || kind === "jpeg") {
            // Node cannot read a JPEG, so the tool gets the file as it is; a JPEG has no holes.
            const size = jpegSize(bytes)
            if (!size) throw new Error("its size could not be read")
            if (Math.max(size.width, size.height) * scale > maxSide) throw new Error("it is large enough as it is")
            await writeFile(path.join(inDir, `${id}.jpg`), bytes)
            staged.push({ ...entry, id, width: size.width, height: size.height, edge: 0 })
            continue
          }
          const image = kind === "bmp" ? decodeBmp(bytes) : kind === "tga" ? decodeTga(bytes) : kind === "png" ? decodePng(bytes) : undefined
          if (!image) throw new Error(`a .${kind} picture cannot be read here`)
          if (Math.max(image.width, image.height) * scale > maxSide) throw new Error("it is large enough as it is")
          if (image.width < 16 || image.height < 16) throw new Error("it is too small to gain anything")
          let alpha
          for (let i = 3; i < image.rgba.length; i += 4) {
            if (image.rgba[i] !== 255) {
              alpha = new Uint8Array(image.width * image.height)
              for (let pixel = 0; pixel < alpha.length; pixel++) alpha[pixel] = image.rgba[pixel * 4 + 3]
              break
            }
          }
          if (alpha) spreadEdgeColour(image.rgba, image.width, image.height, { reach: border })
          await writeFile(path.join(inDir, `${id}.png`), encodePng(bordered(image)))
          staged.push({ ...entry, id, width: image.width, height: image.height, edge: border, alpha })
        } catch (error) {
          skip(entry.name, error.message)
        }
      }
      if (!staged.length) continue

      // 2. The tool.
      log(`Redrawing ${staged.length} textures (${Math.min(start + batch.length, wanted.length)} of ${wanted.length})…`)
      await upscale(inDir, outDir)

      // 3. What Bifrost keeps of it.
      for (const entry of staged) {
        try {
          const bytes = await readFile(path.join(outDir, `${entry.id}.png`)).catch(() => undefined)
          if (!bytes) throw new Error("the upscaler made no picture of it")
          let picture = decodePng(bytes)
          const given = entry.width + entry.edge * 2
          const times = picture.width / given
          if (!Number.isInteger(times) || times < 1 || picture.height !== (entry.height + entry.edge * 2) * times) {
            throw new Error(`the upscaler made it ${picture.width}x${picture.height}, which is no whole number of times its size`)
          }
          if (entry.edge) picture = cropped(picture, entry.edge * times)
          if (times > scale && times % scale === 0) picture = reduced(picture, times / scale)
          if (entry.alpha) restoreHoles(picture, entry.alpha, entry.width, entry.height)
          else for (let i = 3; i < picture.rgba.length; i += 4) picture.rgba[i] = 255
          await mkdir(path.dirname(entry.file), { recursive: true })
          await writeFile(entry.file, encodePng(picture))
          result.made++
        } catch (error) {
          skip(entry.name, error.message)
        }
      }
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  }
  return result
}

/** The program named `name` on the PATH, or undefined. */
export function findOnPath(name, { env = process.env, platform = process.platform } = {}) {
  const endings = platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""]
  for (const directory of (env.PATH ?? env.Path ?? "").split(path.delimiter)) {
    if (!directory) continue
    for (const ending of endings) {
      const candidate = path.join(directory, name + ending)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

/**
 * Real-ESRGAN (the realesrgan-ncnn-vulkan program) as the `upscale` of upscaleTextures(). It is run from
 * its own folder, where it keeps its models, and makes every picture four times as large.
 */
export function realEsrgan(tool, { model = "realesrgan-x4plus" } = {}) {
  const home = path.dirname(path.resolve(tool))
  return (inDir, outDir) => new Promise((resolve, reject) => {
    const args = ["-i", inDir, "-o", outDir, "-n", model, "-s", "4", "-f", "png"]
    if (existsSync(path.join(home, "models"))) args.push("-m", path.join(home, "models"))
    const child = spawn(path.resolve(tool), args, { cwd: home, stdio: ["ignore", "ignore", "pipe"], windowsHide: true })
    // The program reports its progress on its error output; only the end of it is kept, for when it fails.
    let said = ""
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", text => { said = (said + text).slice(-2000) })
    child.on("error", error => reject(new Error(`Could not start ${tool}: ${error.message}`)))
    child.on("exit", code => {
      if (code === 0) return resolve(undefined)
      const last = said.split(/\r?\n/).filter(line => line.trim() && !/^\s*\d+(\.\d+)?%\s*$/.test(line)).slice(-4).join("\n")
      reject(new Error(`${path.basename(tool)} ended with status ${code}.${last ? `\n${last}` : ""}`))
    })
  })
}
