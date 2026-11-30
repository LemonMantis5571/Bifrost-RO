// Prints the tag of the game server images for this checkout's rathena/ folder. CI publishes the images under
// this tag (.github/workflows/images.yml), and the launcher downloads them by it (server/images.mjs).
import path from "node:path"
import { sourceFingerprint } from "../server/images.mjs"

console.log(await sourceFingerprint(path.resolve(import.meta.dirname, "..", "rathena")))
