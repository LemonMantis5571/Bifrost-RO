// How friends reach a host: the --share and --public-url options, the addresses a LAN share offers, Tailscale's
// answers, and the QR code shown for phones.
import assert from "node:assert/strict"
import { test } from "node:test"
import { qrLines, qrModules, qrSvg } from "../qr.mjs"
import { lanAddresses, shareFrom, tailscaleName, tailscaleServeArgs } from "../sharing.mjs"

test("--share alone is still the Cloudflare link, and lan, tailscale and --public-url sit beside it", () => {
  assert.deepEqual(shareFrom([]), { mode: undefined, publicUrl: undefined })
  assert.equal(shareFrom(["--share"]).mode, "cloudflare")
  assert.equal(shareFrom(["--share", "--no-open"]).mode, "cloudflare")
  assert.equal(shareFrom(["--share", "LAN"]).mode, "lan")
  assert.equal(shareFrom(["--share", "tailscale"]).mode, "tailscale")
  assert.match(shareFrom(["--share", "ngrok"]).problem, /lan or tailscale/)
  assert.equal(shareFrom(["--public-url", "https://play.example.com/some/path"]).publicUrl, "https://play.example.com")
  assert.match(shareFrom(["--public-url", "play.example.com"]).problem, /--public-url takes/)
  assert.match(shareFrom(["--public-url", "ftp://x"]).problem, /--public-url takes/)
  assert.match(shareFrom(["--share", "--public-url", "https://a.example"]).problem, /not both/)
})

test("a LAN share offers the computer's private addresses, home networks first, and not Docker's or a VPN's", () => {
  const interfaces = {
    lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    docker0: [{ family: "IPv4", address: "172.17.0.1", internal: false }],
    "br-1a2b": [{ family: "IPv4", address: "172.18.0.1", internal: false }],
    tailscale0: [{ family: "IPv4", address: "100.101.102.103", internal: false }],
    enp3s0: [{ family: "IPv4", address: "10.0.0.5", internal: false }, { family: "IPv6", address: "fe80::1", internal: false }],
    wlan0: [{ family: "IPv4", address: "192.168.1.23", internal: false }],
    eth1: [{ family: 4, address: "203.0.113.9", internal: false }],
  }
  assert.deepEqual(lanAddresses(interfaces), ["192.168.1.23", "10.0.0.5"])
  assert.deepEqual(lanAddresses({}), [])
})

test("a LAN share puts a virtual machine's network card after the real one, as Windows names them", () => {
  const interfaces = {
    "Ethernet 5": [{ family: "IPv4", address: "192.168.56.1", internal: false, mac: "0a:00:27:00:00:16" }],
    "vEthernet (Default Switch)": [{ family: "IPv4", address: "172.23.240.1", internal: false, mac: "00:15:5d:38:01:00" }],
    "Wi-Fi 2": [{ family: "IPv4", address: "192.168.10.92", internal: false, mac: "4c:5f:70:70:1c:14" }],
    Ethernet: [{ family: "IPv4", address: "10.1.2.3", internal: false, mac: "a8:5e:45:00:00:01" }],
  }
  assert.deepEqual(lanAddresses(interfaces), ["192.168.10.92", "10.1.2.3", "192.168.56.1"])
})

test("Tailscale's status gives the tailnet name, or says what to fix", () => {
  const answer = (json, status = 0) => () => ({ status, stdout: typeof json === "string" ? json : JSON.stringify(json) })
  assert.deepEqual(tailscaleName({ run: answer({ BackendState: "Running", Self: { DNSName: "my-pc.tail1234.ts.net." } }) }), { name: "my-pc.tail1234.ts.net" })
  assert.match(tailscaleName({ run: () => ({ error: new Error("ENOENT"), status: null }) }).problem, /needs Tailscale/)
  assert.match(tailscaleName({ run: answer({ BackendState: "NeedsLogin" }, 1) }).problem, /tailscale up/)
  assert.match(tailscaleName({ run: answer({ BackendState: "Running", Self: {} }) }).problem, /MagicDNS/)
  assert.match(tailscaleName({ run: answer("not json") }).problem, /did not answer/)
  assert.deepEqual(tailscaleServeArgs(8099), ["serve", "--https=443", "http://127.0.0.1:8099"])
})

test("the QR code is square, sized to its version, and has its three finder patterns", () => {
  const link = "http://192.168.1.23:8099/#invite=0123456789abcdef0123456789abcdef"
  const modules = qrModules(link)
  const size = modules.length
  assert.ok(modules.every(row => row.length === size))
  assert.equal((size - 17) % 4, 0)
  assert.equal(size, 37) // 65 bytes need version 5 at level M
  const finderAt = (x, y) => [0, 1, 2, 3, 4, 5, 6].every(i => modules[y][x + i] && modules[y + 6][x + i] && modules[y + i][x] && modules[y + i][x + 6]) && modules[y + 3][x + 3]
  assert.ok(finderAt(0, 0))
  assert.ok(finderAt(size - 7, 0))
  assert.ok(finderAt(0, size - 7))
  assert.equal(qrModules("x".repeat(150)).length, 4 * 8 + 17)
  assert.throws(() => qrModules("x".repeat(300)), /Too long/)
  // Two rows per terminal line, plus the quiet zone.
  assert.equal(qrLines(link).length, Math.ceil((size + 4) / 2))
  const svg = qrSvg(link)
  assert.match(svg, /^<svg[^>]+viewBox="0 0 41 41"/)
  assert.match(svg, /<rect x=/)
})
