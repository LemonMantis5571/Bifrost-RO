// Makes sharper map textures with Real-ESRGAN, an image upscaler you install yourself. Bifrost keeps
// them in .bifrost/hd and gives them to players who have "Sharper map textures" switched on.
//
//   npm run upscale -- --maps prontera,izlude
//   npm run upscale -- --all                    every map among the game files (a long job)
//   npm run upscale -- --maps prontera --tool C:\tools\realesrgan\realesrgan-ncnn-vulkan.exe
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { openAssets } from "../server/assets.mjs"
import { findOnPath, hdFolder, mapNames, mapTextures, realEsrgan, upscaleTextures } from "../server/hd.mjs"
import { checkGameFolder, readConfig } from "../server/launcher.mjs"

const root = path.resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const program = "realesrgan-ncnn-vulkan"

const usage = `Usage: npm run upscale -- --maps <map,map,...> [options]

  --maps <names>     the maps to make sharper textures for, by their file names (prontera,izlude,prt_fild08)
  --all              every map among the game files; that is a great many textures
  --scale <2|4>      how many times larger the textures become (default: 2)
  --tool <file>      the ${program} program (default: the one on the PATH, or BIFROST_UPSCALER)
  --model <name>     the Real-ESRGAN model (default: realesrgan-x4plus)
  --assets <folder>  your Ragnarok Online folder (default: the one Bifrost remembers)
  --force            make again what was already made

Real-ESRGAN is not part of Bifrost. Get ${program} from https://github.com/xinntao/Real-ESRGAN/releases,
unpack it anywhere, and name its program with --tool. It needs a graphics card with Vulkan.
Start Bifrost again afterwards; players switch the textures on and off in Options.`

async function main() {
  if (args.includes("--help") || args.includes("-h") || (!flag("--maps") && !args.includes("--all"))) {
    console.log(usage)
    return
  }
  const scale = Number(flag("--scale") ?? 2)
  if (scale !== 2 && scale !== 4) throw new Error("--scale is 2 or 4.")
  const tool = flag("--tool") ?? process.env.BIFROST_UPSCALER ?? findOnPath(program)
  if (!tool) {
    throw new Error(`${program} was not found. Get it from https://github.com/xinntao/Real-ESRGAN/releases, unpack it, and run this again with --tool <the program's file>.`)
  }
  const folder = flag("--assets") ?? process.env.BIFROST_GAME_ASSETS ?? (await readConfig(root)).assets
  if (!folder) throw new Error("Tell Bifrost where Ragnarok Online is: --assets <folder> (or start Bifrost once, which remembers it).")
  const checked = await checkGameFolder(path.resolve(folder))
  if (!checked.ok) throw new Error(checked.problem)

  const assets = await openAssets(path.resolve(folder))
  try {
    const maps = args.includes("--all") ? mapNames(assets) : flag("--maps").split(",").map(name => name.trim().toLowerCase()).filter(Boolean)
    const names = new Set()
    for (const map of maps) {
      try {
        for (const name of await mapTextures(assets, map)) names.add(name)
      } catch (error) {
        console.warn(`  ${map}: ${error.message}`)
      }
    }
    if (!names.size) throw new Error("No textures were found for those maps.")
    console.log(`${names.size} textures on ${maps.length} ${maps.length === 1 ? "map" : "maps"}.`)

    const hdDir = hdFolder(root)
    const workDir = path.join(root, ".bifrost", "hd-work")
    await Promise.all([mkdir(hdDir, { recursive: true }), mkdir(workDir, { recursive: true })])
    const result = await upscaleTextures({
      assets, names: [...names], hdDir, workDir, scale, force: args.includes("--force"),
      upscale: realEsrgan(tool, { model: flag("--model") }), log: message => console.log(`  ${message}`),
    })
    console.log(`\nMade ${result.made} sharper textures; ${result.kept} were there already.`)
    if (result.skipped.length) {
      console.log(`Left as they are: ${result.skipped.length}.`)
      for (const { name, why } of result.skipped.slice(0, 12)) console.log(`  ${name}: ${why}`)
      if (result.skipped.length > 12) console.log(`  … and ${result.skipped.length - 12} more`)
    }
    if (result.made) console.log("\nStart Bifrost again to use them.")
  } finally {
    await assets.close()
  }
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
