// The Docker checklist the desktop app shows (server/docker-doctor.mjs): what each state of a computer reports,
// in order, with the fix its button offers, and the small readers behind it (WSL's version in any language,
// UTF-16 output, the PATH an app started from the desktop needs, another Bifrost running from elsewhere).
import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import {
  decodeOutput, dockerChecklist, dockerDesktopRunning, otherBifrost, otherBifrostStopArgs, parseWslVersion, readOtherHostLinks, withDockerOnPath, wslVersionOk,
} from "../docker-doctor.mjs"

const utf16 = text => Buffer.from(text, "utf16le")

// A stand-in for every command the checklist runs, answering from a description of the computer.
function computer({ wsl = "WSL version: 2.7.12.0\n", osType = "linux", composeList = "[]", desktopUp = false, hypervisor = true, firmware = true } = {}) {
  return (command, args) => {
    if (command === "wsl.exe") return wsl === null ? { status: 1, stdout: utf16("Usage: wsl.exe") } : { status: 0, stdout: utf16(wsl) }
    if (command === "powershell.exe") return { status: 0, stdout: Buffer.from(`${hypervisor ? "True" : "False"} ${firmware ? "True" : "False"}\r\n`) }
    if (command === "tasklist.exe") return { status: 0, stdout: Buffer.from(desktopUp ? "\"Docker Desktop.exe\",\"1234\"" : "INFO: No tasks") }
    if (command === "docker" && args[0] === "info") return { status: 0, stdout: Buffer.from(`${osType}\n`) }
    if (command === "docker" && args[0] === "compose") return { status: 0, stdout: Buffer.from(composeList) }
    return { status: 1, stdout: Buffer.alloc(0) }
  }
}

const ids = rows => rows.map(row => `${row.id}:${row.ok ? "ok" : row.waiting ? "waiting" : row.fix ?? "fail"}`)

test("a Windows computer without Docker Desktop is told to download it, and what else Docker Desktop will need", () => {
  const rows = dockerChecklist({
    platform: "win32", env: {}, run: computer({ wsl: null, hypervisor: false, firmware: false }),
    has: () => false, exists: () => false, running: () => false,
  })
  assert.deepEqual(ids(rows), ["installed:download", "wsl:install-wsl", "virtualization:virtualization-help"])
  assert.match(rows[0].problem, /Docker Desktop is not installed/)
  assert.match(rows[2].problem, /BIOS or UEFI/)
})

test("a Windows computer with Docker Desktop closed is told to open it, and one starting is told to wait", () => {
  const closed = dockerChecklist({ platform: "win32", env: {}, run: computer(), has: () => true, running: () => false })
  assert.deepEqual(ids(closed), ["installed:ok", "wsl:ok", "virtualization:ok", "running:open-docker"])
  const starting = dockerChecklist({ platform: "win32", env: {}, run: computer({ desktopUp: true }), has: () => true, running: () => false })
  assert.deepEqual(ids(starting), ["installed:ok", "wsl:ok", "virtualization:ok", "running:waiting"])
  assert.match(starting.at(-1).problem, /accept them/)
})

test("an old WSL is updated, and a firmware that allows virtualization with no hypervisor needs WSL installed", () => {
  const rows = dockerChecklist({ platform: "win32", env: {}, run: computer({ wsl: "WSL version: 1.2.5.0\n", hypervisor: false }), has: () => true, running: () => false })
  assert.deepEqual(ids(rows).slice(1, 3), ["wsl:update-wsl", "virtualization:install-wsl"])
  assert.match(rows[1].problem, /1\.2\.5 is too old/)
})

test("a running Docker in Windows containers mode is switched to Linux containers", () => {
  const rows = dockerChecklist({ platform: "win32", env: {}, run: computer({ osType: "windows" }), has: () => true, running: () => true })
  assert.deepEqual(ids(rows), ["installed:ok", "running:ok", "linux-containers:linux-containers", "compose:ok"])
})

test("Linux says how to start Docker or join the docker group, and macOS how to open Docker Desktop", () => {
  const stopped = dockerChecklist({ platform: "linux", env: {}, run: computer(), has: () => true, running: () => false, denied: () => false })
  assert.match(stopped.at(-1).problem, /sudo systemctl start docker/)
  const refused = dockerChecklist({ platform: "linux", env: {}, run: computer(), has: () => true, running: () => false, denied: () => true })
  assert.match(refused.at(-1).problem, /docker group/)
  const mac = dockerChecklist({ platform: "darwin", env: {}, run: computer(), has: () => false, exists: file => file === "/Applications/Docker.app", running: () => false, desktopRunning: () => false })
  assert.deepEqual(ids(mac), ["installed:ok", "running:open-docker"])
  const ready = dockerChecklist({ platform: "linux", env: {}, run: computer(), has: () => true, running: () => true })
  assert.ok(ready.every(row => row.ok))
})

test("another Bifrost's game server running from another folder stops this one from starting", () => {
  const root = path.resolve("/games/bifrost-app")
  const elsewhere = JSON.stringify([{ Name: "bifrost", Status: "running(2)", ConfigFiles: path.resolve("/code/Bifrost/compose.yml") }])
  const rows = dockerChecklist({ platform: "linux", env: {}, root, run: computer({ composeList: elsewhere }), has: () => true, running: () => true })
  assert.equal(rows.at(-1).id, "other-bifrost")
  assert.equal(rows.at(-1).fix, "stop-other-bifrost")
  assert.equal(rows.at(-1).folder, path.dirname(path.resolve("/code/Bifrost/compose.yml")))
  assert.match(rows.at(-1).problem, /already running from .*Bifrost/)
  assert.deepEqual(otherBifrostStopArgs({ configFile: path.resolve("/code/Bifrost/compose.yml") }), ["compose", "-f", path.resolve("/code/Bifrost/compose.yml"), "stop", "--timeout", "30"])
  // The same folder, a stopped project, or another project name are all fine.
  const here = JSON.stringify([{ Name: "bifrost", Status: "running(2)", ConfigFiles: path.join(root, "compose.yml") }])
  assert.equal(otherBifrost({ root, run: computer({ composeList: here }) }), undefined)
  assert.equal(otherBifrost({ root, run: computer({ composeList: elsewhere.replace("running(2)", "exited(2)") }) }), undefined)
  assert.equal(otherBifrost({ root, project: "bifrost-test", run: computer({ composeList: elsewhere }) }), undefined)
})

test("readOtherHostLinks returns only reachable local invite and admin links", async () => {
  const sample = JSON.stringify({
    invite: "http://127.0.0.1:8099/#invite=abc",
    admin: "http://127.0.0.1:8100/#admin=xyz",
  })
  const live = await readOtherHostLinks("/code/Bifrost", {
    read: () => sample,
    fetchImpl: async url => ({ ok: String(url).startsWith("http://127.0.0.1:8099/") }),
  })
  assert.deepEqual(live, { gameUrl: "http://127.0.0.1:8099/#invite=abc" })
  const remote = await readOtherHostLinks("/code/Bifrost", {
    read: () => JSON.stringify({ invite: "https://example.com/#invite=abc" }),
    fetchImpl: async () => ({ ok: true }),
  })
  assert.equal(remote, undefined)
})

test("WSL's version is read in any language, and Docker Desktop's minimum is enforced", () => {
  assert.deepEqual(parseWslVersion("WSL version: 2.7.12.0\nKernel version: 6.6"), [2, 7, 12])
  assert.deepEqual(parseWslVersion("Versión de WSL: 2.1.5.0\r\n"), [2, 1, 5])
  assert.equal(parseWslVersion(""), undefined)
  assert.equal(wslVersionOk([2, 1, 5]), true)
  assert.equal(wslVersionOk([2, 1, 4]), false)
  assert.equal(wslVersionOk([3, 0, 0]), true)
  assert.equal(wslVersionOk(undefined), false)
})

test("UTF-16 output from wsl.exe and UTF-8 from everything else read the same", () => {
  assert.equal(decodeOutput(utf16("\uFEFFVersión de WSL: 2.7.12.0")), "Versión de WSL: 2.7.12.0")
  assert.equal(decodeOutput(Buffer.from("linux\n")), "linux\n")
  assert.equal(decodeOutput(undefined), "")
})

test("Docker's folders join the PATH of an app started from the desktop, once and only where they exist", () => {
  const env = { Path: "C:\\Windows\\system32" }
  const dockerBin = "C:\\Program Files\\Docker\\Docker\\resources\\bin"
  const next = withDockerOnPath(env, { platform: "win32", exists: dir => dir === dockerBin })
  assert.equal(next.Path, `C:\\Windows\\system32;${dockerBin}`)
  assert.equal(withDockerOnPath(next, { platform: "win32", exists: () => true }).Path, next.Path)
  const mac = withDockerOnPath({ PATH: "/usr/bin:/bin" }, { platform: "darwin", exists: dir => dir === "/usr/local/bin", home: "/Users/me" })
  assert.equal(mac.PATH, "/usr/bin:/bin:/usr/local/bin")
})

test("Docker Desktop's own program is looked for by its name", () => {
  assert.equal(dockerDesktopRunning({ platform: "win32", run: computer({ desktopUp: true }) }), true)
  assert.equal(dockerDesktopRunning({ platform: "win32", run: computer() }), false)
  assert.equal(dockerDesktopRunning({ platform: "linux", run: computer() }), false)
})
