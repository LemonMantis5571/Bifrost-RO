// Building quest markers must preserve the NPC's original script bytes, including mixed source encodings.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"
const run = promisify(execFile)

const script = new URL("../../rathena/quest-markers.py", import.meta.url).pathname

test("quest marker injection preserves native dialogue, nested braces and non-UTF-8 bytes and is idempotent", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-quest-marks-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(path.join(root, "npc"))
  const original = Buffer.from('town,1,2,3\tscript\tScholar#test\t100,{\n\tmes "Caf\xe9 {story}"; // }\n\tif (BaseLevel > 10) { mes "Welcome"; }\n\tclose;\n}\n', "latin1")
  const file = path.join(root, "npc", "story.txt")
  await writeFile(file, original)
  const manifest = path.join(root, "markers.json")
  await writeFile(manifest, JSON.stringify([{ file: "npc/story.txt", name: "Scholar", marks: [
    { effect: "QTYPE_QUEST", color: "QMARK_YELLOW", when: "BaseLevel >= 10" },
  ] }]))
  await run("python3", [script, root, manifest])
  const marked = await readFile(file)
  assert.ok(marked.includes(original.subarray(0, original.lastIndexOf(Buffer.from("}")))))
  assert.match(marked.toString("latin1"), /OnInit:[\s\S]*questinfo QTYPE_QUEST, QMARK_YELLOW, "BaseLevel >= 10";/)
  await run("python3", [script, root, manifest])
  assert.deepEqual(await readFile(file), marked)
})
