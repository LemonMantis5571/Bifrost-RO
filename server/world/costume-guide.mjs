// The local editor borrows a sample head from the install. Exported packs contain only custom layers.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { parseAct } from "../../client/formats/act.mjs"
import { parseSpr } from "../../client/formats/spr.mjs"
import { encodePng } from "../png.mjs"

export async function costumeGuide(root, assets) {
  const jobs = JSON.parse(await readFile(path.join(root, ".bifrost", "locale", "en", "jobs.json"), "utf8"))
  const novice = jobs[0]
  const name = "data/sprite/" + novice.headFolder.female + "/1_" + novice.bodySprite.female.slice(-1)
  const spr = parseSpr(await assets.read(name + ".spr"))
  const act = parseAct(await assets.read(name + ".act"))
  return act.actions.slice(0,8).map(action => {
    const layer = action.frames[0].layers.find(l => l.sprIndex >= 0)
    const image = spr.frames[layer.sprIndex + (layer.sprType ? spr.indexedCount : 0)]
    return { mirrored:layer.mirrored, w:image.width * layer.scaleX, h:image.height * layer.scaleY,
      png:encodePng(image).toString("base64") }
  })
}
