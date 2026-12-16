// How friends reach a host (`npm start -- --share ...`), each a different trade-off:
//   --share                  a temporary public link through Cloudflare's quick tunnels (cloudflared)
//   --share lan              the same Wi-Fi or wired network: the bridge listens there too, and the terminal shows
//                            the link with a QR code for phones
//   --share tailscale        a private link that stays the same, for the people in the host's tailnet only
//                            (`tailscale serve` in the foreground, so it is gone when Bifrost stops)
//   --public-url <url>       a tunnel or reverse proxy the host runs itself (playit.gg, ngrok, Caddy, a VPS):
//                            Bifrost lets pages from that address in and prints the link
// In every mode the invite token is what lets someone play: the bridge refuses sessions without it and the web
// server serves no game file without it. The admin page stays on 127.0.0.1 whatever the mode.
import { spawnSync } from "node:child_process"
import os from "node:os"

export const shareModes = Object.freeze(["cloudflare", "lan", "tailscale"])

/**
 * The sharing asked for on the command line: { mode, publicUrl } or { problem }. `--share` alone is the
 * Cloudflare quick tunnel, as it has always been.
 */
export function shareFrom(args) {
  const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  const raw = args.includes("--share") ? flag("--share") : undefined
  const mode = !args.includes("--share") ? undefined : !raw || raw.startsWith("--") ? "cloudflare" : raw.toLowerCase()
  if (mode && !shareModes.includes(mode)) {
    return { problem: `--share takes lan or tailscale, or nothing for a Cloudflare link: npm start -- --share lan` }
  }
  let publicUrl
  if (args.includes("--public-url")) {
    const value = flag("--public-url")
    try {
      const url = new URL(value)
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error()
      publicUrl = url.origin
    } catch {
      return { problem: "--public-url takes the address friends open, for example: --public-url https://play.example.com" }
    }
    if (mode) return { problem: "Use --share or --public-url, not both: --public-url is for a tunnel you run yourself." }
  }
  return { mode, publicUrl }
}

const privateV4 = address => /^10\./.test(address) || /^192\.168\./.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address)

// Virtual machines' network cards by their makers' address prefixes (VirtualBox, Hyper-V, VMware, Parallels,
// Docker). Windows names a VirtualBox host-only card "Ethernet 5", so its name does not tell.
const virtualMac = /^(0a:00:27|08:00:27|00:15:5d|00:50:56|00:0c:29|00:05:69|00:1c:14|00:1c:42|02:42)/i

/**
 * The addresses other machines on the local network can reach this one at: private IPv4 addresses of real
 * interfaces, leaving out Docker's bridges and the virtual ones of VPNs and virtual machines where their names
 * say so. A card known as virtual only by its address prefix comes last rather than not at all, since a bridged
 * virtual card can be the one the network sees.
 */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const skip = /^(docker|br-|veth|virbr|vboxnet|vmnet|tailscale|zt|wg|tun|tap|utun|lo)/i
  const found = []
  for (const [name, entries] of Object.entries(interfaces)) {
    if (skip.test(name)) continue
    for (const entry of entries ?? []) {
      const v4 = entry.family === "IPv4" || entry.family === 4
      if (v4 && !entry.internal && privateV4(entry.address)) {
        found.push({ address: entry.address, virtual: virtualMac.test(entry.mac ?? "") })
      }
    }
  }
  // A real card before a virtual one; then a home network's 192.168 address, the likeliest one friends share.
  const rank = ({ address, virtual }) => Number(virtual) * 2 + Number(!address.startsWith("192.168."))
  return [...new Set(found.sort((a, b) => rank(a) - rank(b)).map(entry => entry.address))]
}

/**
 * This machine's HTTPS name in its tailnet (MagicDNS), from `tailscale status --json`, or { problem } saying
 * what to fix: Tailscale missing, signed out, or without MagicDNS.
 */
export function tailscaleName({ run = spawnSync } = {}) {
  const result = run("tailscale", ["status", "--json"], { encoding: "utf8" })
  if (result.error || result.status === null) {
    return { problem: "--share tailscale needs Tailscale. Install it from https://tailscale.com/download, sign in, and start Bifrost again." }
  }
  let status
  try {
    status = JSON.parse(result.stdout)
  } catch {
    return { problem: "Tailscale did not answer. Check that it runs (tailscale status) and start Bifrost again." }
  }
  if (status.BackendState !== "Running") {
    return { problem: "Tailscale is not connected. Run tailscale up, then start Bifrost again." }
  }
  const name = String(status.Self?.DNSName ?? "").replace(/\.$/, "")
  if (!name) {
    return { problem: "This tailnet has no MagicDNS name for this computer. Turn on MagicDNS and HTTPS certificates in the Tailscale admin console (DNS page), then start Bifrost again." }
  }
  return { name }
}

/** The arguments that put the bridge behind `tailscale serve` on HTTPS, in the foreground. */
export const tailscaleServeArgs = port => ["serve", "--https=443", `http://127.0.0.1:${port}`]
