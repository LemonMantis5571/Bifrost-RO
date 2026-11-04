# Bifrost

> Working name. Play a Ragnarok Online server in the browser with friends, with almost nothing to set up.

The goal: one friend hosts, everyone else opens a link, picks **their own** game data, and plays. No server
rental, no port forwarding, nothing to install for the players.

```
 Browser (client)                       Host's PC
┌──────────────────────┐         ┌────────────────────────────────────────────┐
│ TypeScript client    │  wss:// │ cloudflared tunnel                         │
│ + wasm packet codec  ├────────▶│   └─▶ bifrost-host (WebSocket ⇄ TCP bridge) │
│ + the player's own   │         │         └─▶ rAthena (login/char/map) + DB   │
│   GRF files (local)  │         └────────────────────────────────────────────┘
└──────────────────────┘
```

Why a browser client: a Cloudflare Tunnel only serves raw TCP to clients that run `cloudflared` themselves.
HTTP and WebSocket traffic needs nothing installed, so the bridge turns the game's TCP into WebSocket.

## Status

| Piece | State |
| --- | --- |
| `host/` WebSocket bridge (allowlist, invite token, session cap) | written, compiles, `go vet` clean. **Tests written but not yet run.** |
| `wasm/` packet codec over Korangar's `ragnarok-packets` | written, **not yet compiled**. This is the first real test of "do those crates build for wasm". |
| `client/test/e2e-login.test.mjs` | written, **not yet run**. Client → bridge → mock login server, with real packets. |
| Real rAthena login | not started (needs a server; the e2e test uses a test double) |
| Launcher (rAthena + database + bridge + tunnel in one step) | not started |
| Browser client (GRF reading, rendering, UI) | not started |

Nothing here has been run yet. The machine this was scaffolded on blocks every newly built (unsigned) executable
and has no MSVC toolchain, so Rust and Go code cannot be built there. **GitHub Actions is the source of truth**:
`.github/workflows/ci.yml` builds the wasm, the host and runs every test on a clean Linux runner. Treat the first
green run as the real verification, and fix whatever it reports. For local work use WSL2, a Codespace or another
machine.

## Build and test

Prerequisites: Node 22+, Go 1.24+, and Rust. The wasm crate needs a **nightly** compiler: Korangar's
`ragnarok-bytes` and `ragnarok-macros` use unconditional `#![feature(...)]`, so `rust-toolchain.toml` pins the
same nightly Korangar uses (rustup installs it for you, wasm target included). You also need the bindgen CLI at
the version in `wasm/Cargo.lock` (currently 0.2.130).

```bash
rustup toolchain install   # reads rust-toolchain.toml
cargo install wasm-bindgen-cli --version 0.2.130   # keep in step with wasm/Cargo.lock

npm run build     # wasm codec + JS bindings + the host binary
npm test          # cargo tests, go tests, then the end to end test
```

Run the bridge by hand against a local rAthena (default ports 6900 / 6121 / 5121):

```bash
host/bin/bifrost-host -listen 127.0.0.1:8099
# prints: listening 127.0.0.1:8099 token <random>
```

A client connects to `ws://127.0.0.1:8099/ws?to=127.0.0.1:6900&token=<token>`. Only the allowlisted targets are
reachable and every session needs the token, so a public tunnel URL is not an open proxy. With rAthena set to
advertise `127.0.0.1` for its char and map servers, the three default ports are the whole allowlist.

## Design decisions

- **Reuse Korangar's parsing crates, not its client.** `ragnarok-bytes`, `ragnarok-formats` and
  `ragnarok-packets` are independent of the client and MIT licensed. They are pinned by commit in
  `wasm/Cargo.toml`; bump the rev deliberately and re-run the tests.
- **Don't write a server.** rAthena's value is its data and scripting. The host side is about packaging it.
- **A nightly dependency, for now.** Needing nightly is the price of reusing those crates unchanged. The way out
  is an upstream change that gates the two `#![feature]` uses, or a small patched fork; neither is done yet.
- **One packet version.** The server and client are built for a single `PACKETVER` (Korangar's crates speak
  `20220406`); anything else is refused.
- **Convert once, cache.** Legacy formats are decoded off the main thread into compact web-native packs, cached
  in the browser keyed by the GRF's hash. Planned, not built.
- **Game text comes from the server's own database,** not the client's Lua files, so Renewal and Pre-Renewal
  behave the same on the client and no Lua runtime is needed in the browser. Planned, not built.

## Roadmap

1. Prove the codec: build the wasm, pass the tests, log in through the bridge to a real rAthena.
2. Read a GRF in the browser by slices and convert one map to a cached pack.
3. Render the map, walk around.
4. See other players, chat.
5. Host launcher: rAthena + database + bridge + `cloudflared`, printing one invite link.
6. UI windows (inventory, equipment, skills).

## Legal and safety notes

This is not legal advice.

- Players bring their own game data. This repository must never contain `.grf` files or assets from the
  official client.
- rAthena is GPL licensed. If the launcher redistributes rAthena builds, comply with the GPL (ship the license,
  link the source, keep it a separate component).
- "Ragnarok Online" is Gravity's trademark: use your own project name.
- A tunnel link is public. Keep the invite token on and the allowlist tight; do not run the bridge without them
  on anything but loopback.
