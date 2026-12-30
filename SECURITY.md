# Security

Bifrost is meant for a host and the friends they invite. This page says what each link and port allows, so a host knows what they share, and how to report a problem.

## Reporting a vulnerability

Report it privately with **Report a vulnerability** on the repository's **Security** tab. Please do not open a public issue for it. Include the Bifrost commit, the steps to reproduce it, and what an attacker gains.

Problems inside rAthena itself belong to the [rAthena project](https://github.com/rathena/rathena/security); tell us too if Bifrost's setup makes one reachable.

## What a host shares

| Thing | Who can reach it | What it allows |
|---|---|---|
| **Friends** link (`--share`, `--share lan`, `--share tailscale`, `--public-url`) | Anyone who has the link and can reach the address: the internet with `--share`, the local network with `lan`, the tailnet's members with `tailscale`, and whoever the host's own tunnel lets in with `--public-url` | Loading the client and game files, and opening game sessions. It carries a random invite token that is new every launch; without the token the bridge refuses every session. Sign-up, when enabled, lets link holders create accounts. |
| **Play here** link | The host computer only | The same, on `127.0.0.1`. |
| Spectator link (`#invite=...&watch=...`) | Anyone who has the invite | Watching the game through a camera the host signs in for each viewer (up to eight). A viewer sends no game packets: it can only choose an arena or a player to follow. |
| Admin link | The host computer only | Everything the admin page does, including account changes and server restarts. Its own random token is required on every request. |

Treat the **Friends** link like a password: send it only to people you trust. Stopping the launcher (`Ctrl+C`) closes the tunnel and makes the link useless.

## How each part is limited

- **Bridge** (`host/`): listens on `127.0.0.1`, or on every interface with `--share lan`, where anyone on the network can load the sign-in page but not a game file or a session without the token. A WebSocket must present the invite token (compared in constant time), come from an allowed origin, and ask for one of the three local rAthena ports; it cannot reach any other address. Sessions are capped (1024 by default). It relays bytes and never parses packets.
- **Tunnel**: with `--share`, `cloudflared` opens a temporary public address that points only at the bridge. With `--share tailscale`, `tailscale serve` runs in the foreground and serves the bridge on the tailnet only; it ends with the launcher and leaves nothing in the host's Tailscale settings. With `--public-url`, the bridge also accepts pages from that address; the tunnel is the host's own. The admin page is never behind any of them.
- **Spectator cameras** (`server/spectate.mjs`): accounts `bifrostcam1` to `bifrostcam8` with random passwords kept in `.bifrost/cameras.json`, one level 1 character each. `npc/custom/bifrost_spectate.txt` hides them (GM hide) and moves them only for accounts marked `#BIFROST_SPECTATOR`; any other character's whisper to it is ignored. The stream and its orders need the invite token.
- **Admin page** (`server/admin.mjs`): binds to `127.0.0.1` on its own port, rejects requests that carry proxy headers (`CF-Connecting-IP`, `X-Forwarded-For`, `Forwarded`), and checks a bearer token on every API call.
- **Game server and database** (`compose.yml`): rAthena's ports are published on `127.0.0.1` only, and MariaDB is not published at all. The database password in `compose.yml` is rAthena's default and is safe only because nothing outside Docker can reach the database. Keep it that way if you change the Compose file. The three servers sign in to each other with a random password that is new at every start (`rathena/start.sh`). rAthena's own ban after failed sign-ins is off, because every player reaches it from the bridge's address and one person's mistakes would lock everyone out.
- **Downloads**: the launcher downloads the bridge from this repository's GitHub Releases and runs it only if its SHA-256 matches the release's manifest and the manifest names the same `host/` source as the checkout. The game server images come from this repository's GitHub Container Registry, tagged by the `rathena/` source. CI builds both from the tagged or pushed source. To build the bridge yourself, run `npm run build` (needs Go) before starting; the launcher then uses that build.
- **Game files**: the web server serves files from the host's install so that players' browsers can draw the game. Anyone with the **Friends** link can download those files; share the link accordingly.

## Out of scope

Hosting Bifrost on a public server for strangers is not a supported setup. It would need accounts protected against guessing, rate limits and a hardened database beyond what this project provides.
