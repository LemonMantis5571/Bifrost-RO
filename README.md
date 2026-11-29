# Bifrost

[![CI](https://github.com/LemonMantis5571/Bifrost/actions/workflows/ci.yml/badge.svg)](https://github.com/LemonMantis5571/Bifrost/actions/workflows/ci.yml)
![Engine](https://img.shields.io/badge/Client-WebGL2%20%2B%20Plain%20JS-blue)
![Bridge](https://img.shields.io/badge/Bridge-Go%201.24%2B-00ADD8)
![Server](https://img.shields.io/badge/Server-rAthena%20Pre--Renewal-orange)

**Pre-Renewal Ragnarok Online in the browser — self-hosted from one machine, zero client installation for friends.**

Bifrost combines a custom-built WebGL 2 browser client, a Go WebSocket-to-TCP bridge, a local Admin Dashboard, and a containerized Pre-Renewal [rAthena](https://github.com/rathena/rathena) stack. One host starts Bifrost with a single command; friends open a private invite link in any modern browser, create an account on the sign-in screen, and play immediately.

All maps, sprites, animations, effects, music, and sounds are streamed directly from the host's own Ragnarok Online installation. **This repository ships zero copyrighted game assets.**

---

## Table of Contents

- [Highlights](#highlights)
- [Prerequisites](#prerequisites)
- [Installation & First Launch](#installation--first-launch)
- [Sharing with Friends](#sharing--playing-with-friends)
- [Host Admin Dashboard](#host-admin-dashboard)
- [Pre-Renewal Prontera Hub (Helpers)](#pre-renewal-prontera-hub)
- [Bot Players & Showcase Videos](#bot-players--showcase-videos)
- [Controls & Gameplay Guide](#controls--gameplay-guide)
- [Display, Audio & HD Upscaling](#display-audio--hd-upscaling)
- [Architecture](#architecture)
- [Development & Testing](#development--testing)
- [CLI & Environment Reference](#cli--environment-reference)
- [Known Limits](#known-limits)
- [Credits & Legal](#credits--legal)

---

## Highlights

### Authentic Pre-Renewal World & Rendering
- **Native WebGL 2 Engine**: Loads `.gnd`, `.gat`, `.rsw`, `.rsm` (1.x / 2.2 / 2.3), `.spr`, `.act`, and `.str` files directly from unencrypted GRF 2.0/3.0 archives (zlib & LZMA) or loose `data/` folders — no build step, no WASM, no roBrowser dependency.
- **Classic RO Visual Fidelity**: Continuous sub-frame STR effect interpolation, baked ground lighting, animated water surfaces, crisp nearest-neighbor or Scale2x/4x sprite smoothing, subtle bloom, character shadows, and optional Real-ESRGAN HD map textures.
- **Spatial Audio**: Map BGM, positional ambient sounds, weapon swing/hit audio, monster vocalizations, and skill sound effects with stereo panning and distance falloff.
- **100% English Interface & Tables**: Automatically compiles clean English item, skill, job, map, quest, and server-message tables from rAthena and your client files, audited to prevent Korean/mojibake leaks.

### Combat, MVP Hunting & Quality of Life
- **Server-Exact Movement**: Uses rAthena's own walk grid (`map_cache.dat`) and exact pathfinding limits so characters never rubber-band.
- **Casting as the Original Client Shows It**: The light of the spell's element rises round the caster, a skill cast at someone puts the lock-on mark on them, and a skill cast on the ground lays the game's turning `magic_target` circle at that skill's fixed size. Ground marks and shadows follow the slope instead of being cut by it.
- **Full Pre-Renewal Skill & MVP Effects**: Authentic class skill animations and effects (including Monk/Champion combo frames, Zen, Fury, Asura Strike kanji wall, instant Snap/Body Relocation), full Pre-Renewal MVP/monster skill visuals (Earthquake, Pulse Strike, Hell's Judgement, Elemental Breaths, Grand Cross/Darkness, Wide Status AoEs, Power Up), and the classic **MVP kill banner (`mvp.str`) + fanfare (`st_mvp.wav`)**.
- **MVP Boss HUD & Radar**:
  - Wide **MVP Boss Health Bar** at the top of the screen with live **Your Damage** tracking across all 51 Pre-Renewal MVPs.
  - **Convex Mirror Minimap Radar** (`ZC_BOSS_INFO`) with a pulsing golden-crimson beacon, coordinates, and respawn window countdowns in System chat.
  - **Death recap**: a plain window (and a line in System chat) with who killed you and with what, the last hits taken, and the damage you dealt.
- **Status Effects & Ailments**: Live buff/debuff icons with remaining timers, sprite tints/freeze states, and overhead callouts for Curse, Poison, Silence, Blind, Stun, Freeze, Stone Curse, Sleep, Bleeding, and Deadly Poison.
- **Pre-Renewal Refine Transparency**: Exact weapon ATK + over-upgrade random range and armor DEF refine bonuses shown in tooltips, Equipment, Inspect, and Status windows.
- **Modern UI with Classic Skins**: Switch between **Classic**, **Original** (built pixel-for-pixel from your RO installation's interface skin), and **Night** themes; customizable keybindings; 4×9 movable skill bar; a compact Party window like the game's (leader first, each member's job, map and HP); 9 Kafra storages with **Tidy All** auto-packing; interactive Skill Tree planner; card compounding & inspection.

---

## Prerequisites

Install the following on the **host machine only** (friends only need a web browser):

| Requirement | Version | Purpose |
|---|---|---|
| **Ragnarok Online client** | Any unencrypted install with `data.grf` | Game maps, sprites, effects, icons, music, and audio |
| **[Node.js](https://nodejs.org)** | `22.12+` | Launcher, asset/locale server, and Admin Dashboard |
| **[Docker](https://www.docker.com/products/docker-desktop)** | Docker Desktop (Win/Mac) or Docker Engine + Compose (Linux) | Runs the Pre-Renewal rAthena game server & MariaDB database |
| **[Go](https://go.dev/dl)** | `1.24+` | Compiles the WebSocket-to-TCP bridge (once) |

**Optional (Host Only):**
- **[`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)** — required only when sharing over the internet via `--share`.
- **[Real-ESRGAN (`realesrgan-ncnn-vulkan`)](https://github.com/xinntao/Real-ESRGAN/releases)** — optional GPU upscaler for sharper map textures.

> **Important:** `data.grf` must be **unencrypted** (Gepard-protected or encrypted private-server archives cannot be read).

---

## Installation & First Launch

### 1. Clone the repository

```sh
git clone https://github.com/LemonMantis5571/Bifrost.git
cd Bifrost
```

### 2. Install dependencies

```sh
npm ci
```

### 3. Start Bifrost

- **Windows:** Double-click `start.cmd`, or run in a terminal:
  ```sh
  npm start
  ```
- **macOS / Linux:**
  ```sh
  npm start
  ```

### What happens on the first launch

Bifrost automates the entire setup in 5 steps:

1. **System check** — verifies Node.js, Docker, Go, and locates your Ragnarok Online folder automatically (or prompts you once and saves the path to `.bifrost/config.json`). You can also specify it directly with `npm start -- --assets "D:\Path\To\RO"`.
2. **Docker startup** — starts Docker Desktop automatically on Windows/macOS if it isn't running.
3. **Server build** — compiles the Go bridge and builds the Pre-Renewal rAthena server (`--enable-prere=yes`) from source inside Docker (~5–10 minutes on the very first run; instant thereafter).
4. **English locale build** — generates clean English item, skill, map, mob, and quest tables into `.bifrost/locale/en/`.
5. **Ready** — opens your browser directly to the private invite link and starts the local-only Admin Dashboard.

Every subsequent launch starts in a few seconds with no prompts.

### Stopping Bifrost

- Press `Ctrl+C` in the terminal to stop the web server, bridge, admin panel, and public tunnel.
- The rAthena + MariaDB Docker containers remain running so your next restart is instant. To stop them as well:
  ```sh
  docker compose down
  ```

---

## Sharing & Playing with Friends

Friends **do not install anything** — they only need Chrome, Edge, Firefox, or Safari.

### Option A: Share over the Internet (Recommended)

1. Install [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) on the host machine and verify it is in your `PATH`:
   - **Windows (winget):** `winget install --id Cloudflare.cloudflared`
   - **macOS (Homebrew):** `brew install cloudflared`
   - **Linux:** Follow [Cloudflare's official package guide](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
2. Launch Bifrost with `--share`:
   ```sh
   npm start -- --share
   ```
   *(On Windows, you can also run `start.cmd --share`.)*
3. Bifrost opens a temporary Cloudflare Quick Tunnel and prints two links:
   ```text
   Play here:   http://127.0.0.1:8099/#invite=<token>
   Share link:  https://<random-subdomain>.trycloudflare.com/#invite=<token>
   Admin panel: http://127.0.0.1:8100/  (local host only — never shared)
   ```
4. Send the **Share link** to your friends.

### Option B: How Friends Join & Create Accounts

1. Friends open your invite link in their browser.
2. On the sign-in screen, they click **Create an account**, choose a username (`6–21` letters/digits), a password (`6+` characters), and character sex — no manual GM action required.
3. *(Optional)* The host can also pre-create accounts from the CLI:
   ```sh
   npm run account -- PlayerName
   ```

### Invite Security & Session Lifecycle

- **Fresh Invite Token per Session:** Every `npm start` generates a new random 128-bit invite token. Anyone without the link is blocked from the sign-in screen, game assets, and WebSocket bridge.
- **Admin Dashboard Never Exposed:** The Admin Dashboard binds strictly to `127.0.0.1` and is never routed through the Cloudflare tunnel.
- **Clean Shutdown Behavior:** Stopping Bifrost immediately closes the tunnel and notifies open browser tabs (*"The host is closed"*), muting sign-in audio automatically.

---

## Host Admin Dashboard

Whenever Bifrost is running, the host has a local-only admin page at `http://127.0.0.1:8100/` (or launch it standalone with `npm run admin`). It uses Bifrost's own look, the dark navy and gold of the sign-in screen, and a status line shows who is online, the accounts and characters, and the current rates.

- **Rates and rules:** Base/Job/Quest/MVP EXP and every kind of drop (with 1x to 100x presets), MVP HP, ASPD and stat caps, death penalties, party sharing, sign-up on the sign-in screen, PK outside towns, the login message, and extra `battle_conf` lines. Saving restarts the game server.
- **NPCs:** Server profiles (Official 1x, 5x with friends, 10x, Sandbox), where new characters start, where the Warper goes, and a switch for each helper, progression and sandbox NPC.
- **Accounts and characters:** Make accounts, edit characters (job, levels, stats, Zeny, position), give items, and look into inventories and Kafra storage.
- **Guilds, parties and the server log**, plus a database backup to download.

---

## Pre-Renewal Prontera Hub

To let small friend groups jump straight into testing builds and hunting MVPs, Prontera's central square includes optional helper NPCs (enabled by default; disable with `BIFROST_HELPERS=off`):

- **Trainer (`prontera 149, 193`)** — Level up to max (or any target level), change to any Pre-Renewal 1st, 2nd, Transcendent, or Extended job with full job-path skill points, unlock all skills, reset stats/skills, grant Zeny, or rent Cart/Peco/Falcon.
- **Healer & Buffer (`prontera 146, 193`)** — Instant full HP/SP restore, Blessing, and Increase AGI.
- **Refine Master (`prontera 161, 193`)** — 100% safe refining up to `+10` on equipped weapons and armor.
- **Item Search (`prontera 155, 193`)** — Search across **all** item categories (Weapons, Armor, Headgears, Cards, Supplies) by Item ID or partial name without picking a category first.
- **Gear, Card & Consumables Shops (`prontera 140–170, 180–188`)** — Weapons, Armor, Headgears, alphabetical Card Shops + MVP Cards, class Supply Sellers, and a **Consumables & MVP Shop** (Yggdrasil Berries/Seeds/Leaves, Compact/White/Blue Potions, Convex Mirrors, Token of Siegfried, Speed Potions, Scrolls, Converters, and +10 Stat Foods).
- **Card Remover, Stylist & Platinum Skills (`prontera 152–167, 193`)** — Free card removal, hair/cloth styling, and instant quest/platinum skills.
- **Warper & 9 Kafra Storages** — Town/field/dungeon warper in every town plus 9 account storages with **Tidy All**.

---

## Bot Players & Showcase Videos

### Bot players

```bash
npm start -- --bots 8
```

`--bots <number>` (1 to 500) signs in that many bot players across Rune-Midgarts — keeping Prontera bustling while spreading larger counts across **80 classic Pre-Renewal maps** (22 towns, 16 fields, and 42 dungeons) — and you can recruit them into a real party to hunt MVPs or clear **Endless Tower (1F–102F)** together. They are ordinary accounts that join through the same bridge as a browser, each equipped with a full Pre-Renewal +7 gear set, authentic class skills, potions, Blue Gemstones/arrows, Tokens of Siegfried, hairstyle/dyes, and a role:

- **Wanderers** walk smoothly between Prontera landmarks (fountain, Healer, Warper, squares), turn and emote toward players, and chat now and then.
- **Sitters** pick a spot around the square, turn toward the plaza, sit down, emote, and talk about trades.
- **Buffers** (Priests and High Priests) cast Blessing, Increase AGI, and Heal on nearby players in town.
- **Hunters** fight monsters in `prt_fild08` with class skills, kiting, potions, and loot pickup.

**Party & Endless Tower co-op:** Invite any bot to your party in-game and they will auto-accept, switch into tactical **Party Mode**, follow you across maps (using Prontera's Warper → `e_tower` → Tower Protection Stone → `1@tower`–`6@tower`), advance through cleared Endless Tower floor portals, and fight with class-specific Pre-Renewal AI (High Priest Resurrection/Heal/Status Recovery/Assumptio/Safety Wall/Lex Aeterna, Knight/Paladin Provoke peeling & Devotion, High Wizard AoE clusters, Sniper kiting & Silver Arrows, Professor Spell Breaker & Soul Change SP battery, Champion Zen→Fury→Asura). Direct them in party chat with commands like `follow`, `stay`, `buff`, `heal`, `res`, `go`/`portal`, `et`, `push`/`aggressive`, `safe`/`passive`, `status`, `reset`, or `leave` (or target one bot, e.g. `Galen buff`).

Bots greet players who walk up to them, take turns to speak so the chat stays readable, and wait for Resurrection (or use a Token of Siegfried) inside instances instead of respawning out to town. The first start makes their accounts and characters, which takes a few seconds per bot; after that they are kept in `.bifrost/bots.json` (and older saved bots auto-upgrade to full builds on sign-in). To add bots to a host that is already running, use `npm run bots -- --count 8`.

### The director: AI-driven showcase videos

`scripts/director.mjs` is an [MCP](https://modelcontextprotocol.io) server that lets an AI assistant play Bifrost and film it. Claude Code finds it through `.mcp.json` in this folder (approve the `bifrost-director` server when asked). With Bifrost running, the assistant can:

- **open** the game in a browser window of its own (Chrome or Edge), sized so the picture is exactly 1920 by 1080, and sign in a director character (`Heimdall`) that may use @commands such as `@warp` and `@monster`;
- **walk**, **say**, **attack**, **cast** skills (on a monster, a player or a spot on the ground, such as `Storm Gust`) and press **keys** and **clicks** as a player does, and take **screenshots** to see the shot;
- move the **camera** smoothly (yaw, pitch, distance), **orbit** round the character and hide the **interface** for clean shots;
- **record** the window with its sound (`record_start`, `record_stop`). Recordings land in `recordings/` as WebM, and as MP4 (H.264, 60 frames a second) when [ffmpeg](https://ffmpeg.org) is installed.

The page side of these actions is `client/director.mjs` (`window.bifrostDirector`). A browser that supports [WebMCP](https://github.com/webmachinelearning/webmcp) (`navigator.modelContext`) also offers them to its own assistant as tools.

---

## Controls & Gameplay Guide

| Action | Control |
|---|---|
| Move | Left-click ground or click the minimap (top-right) |
| Rotate Camera | Right-click and drag |
| Zoom Camera | Mouse wheel |
| Attack / Target | Left-click monster |
| Talk to NPC / Pick Up Loot | Left-click NPC or dropped item |
| Use / Equip Item | Double-click in Inventory (right-click for Inspect / Compound / Drop) |
| Drop Item | Drag from Inventory onto the ground |
| Use Skill / Hotkey | `F1`–`F9` (customizable) or click the 4×9 skill bar |
| Cancel Aimed Skill / Close Top Window | `Esc` |
| Sit / Stand | `Insert` |
| Chat / Switch Channel | `Enter` (`Tab` cycles Say / Party / Whisper; `/w Name msg` or `%msg`) |
| NPC Dialog Navigation | `Enter` / `Space` for Next/Close; Arrow keys or digits for menu choices |
| Windows | `Alt+E` Inventory · `Alt+Q` Equipment · `Alt+A` Status · `Alt+S` Skill Tree · `Alt+U` Quests · `Alt+Z` Party · `Alt+O` Options |

---

## Display, Audio & HD Upscaling

Open **Options (`Alt+O`)** to customize Sound, Display, and Keys (saved per browser):

- **Window Skins:** `Classic` (light RO-inspired CSS), `Original` (pixel-for-pixel bitmaps from your RO client), or `Night` (dark glass).
- **Rendering:** Crisp pixel sprites, optional `2x` / `4x` Scale2x sprite edge smoothing, ground shadows, subtle skill bloom, and HD map textures.

### Optional: Generate Sharper HD Map Textures

Download [`realesrgan-ncnn-vulkan`](https://github.com/xinntao/Real-ESRGAN/releases) (requires a Vulkan-capable GPU) and run:

```sh
npm run upscale -- --maps prontera,izlude,prt_fild08 --tool /path/to/realesrgan-ncnn-vulkan
```

Upscaled textures are cached in `.bifrost/hd/` (with automatic alpha-edge bleed and seamless tiling border handling). Delete `.bifrost/hd/` at any time to revert.

---

## Architecture

```mermaid
flowchart LR
  client["Browser Client (client/)\nWebGL 2 · Plain ES Modules"]
  subgraph host["Host Computer"]
    bridge["Go WebSocket Bridge (host/)"]
    web["Asset & Locale Server (server/)"]
    admin["Local Admin UI (127.0.0.1:8100)"]
    files[("RO Installation\n(data.grf / data/)")]
    subgraph docker["Docker Compose"]
      rathena["rAthena Pre-RE\nLogin · Char · Map"]
      db[("MariaDB 11.4")]
    end
  end
  client -- "Binary WebSocket (RO Packets)" --> bridge
  client -- "HTTPS/HTTP (Client, GRF Assets, English Locale)" --> bridge
  bridge -- "TCP 6900 / 6121 / 5121" --> rathena
  bridge -- "HTTP" --> web
  web --> files
  rathena --> db
  admin -. "Local Only" .-> rathena
  admin -. "Local Only" .-> db
```

| Directory | Responsibility |
|---|---|
| `client/` | Zero-build browser client: packet codecs (`login-codec.mjs`, `protocol.mjs`, `map-events.mjs`), binary parsers (`formats/`), WebGL 2 renderer (`render/`), UI windows (`ui/`), combat/MVP/status state (`state.mjs`, `mvp.mjs`), and controls (`controls.mjs`). |
| `host/` | Minimal Go binary bridging browser WebSockets to allowlisted rAthena TCP ports (`6900`, `6121`, `5121`) and enforcing the session invite token. |
| `server/` | Node.js host server: GRF 2.0/3.0 & LZMA archive reader (`grf.mjs`, `assets.mjs`), English table compiler (`locale/`), Lua 5.0/5.1 bytecode reader (`lua/`), rAthena map cache reader (`mapcache.mjs`), HD upscaler (`hd.mjs`), and local Admin Dashboard (`admin.mjs`, `admin-ui/`). |
| `rathena/` | Pre-Renewal rAthena Dockerfile (`PACKETVER 20220406`), startup scripts, and custom Prontera hub NPCs (`rathena/npc/`). |
| `scripts/` | Session launcher (`host.mjs`), bridge build (`build.mjs`), account creator (`account.mjs`), upscaler (`upscale.mjs`), and source/text audits. |

---

## Development & Testing

```sh
npm ci
npm run build
npm test
```

To also run full live-server integration tests against Dockerized rAthena:

```sh
docker compose up -d --build --wait --wait-timeout 180
npm run test:rathena
docker compose down
```

### Test Suites

| Command | Scope |
|---|---|
| `npm run audit:text` | Ensures zero Korean/CJK text or mojibake in client/server source |
| `npm run test:client` | Protocol codecs, map/combat/MVP/status state, pathfinding, tooltips, skins, formats, audio |
| `npm run test:server` | GRF reader, asset server, English locale builder, Lua VM, map cache, Admin API, HD upscaler |
| `npm run test:host` | Go WebSocket bridge unit tests |
| `npm run test:e2e` | Real Go bridge login handshake, token enforcement, and target allowlist |
| `npm run test:rathena` | End-to-end two-player combat, walking, shops, trading, party, whispers, and storage against live rAthena |

---

## CLI & Environment Reference

### Launcher Flags (`npm start -- [options]`)

| Flag | Description |
|---|---|
| `--share` | Open a public Cloudflare Tunnel link for friends (requires `cloudflared`) |
| `--assets <folder>` | Set and remember your Ragnarok Online installation folder |
| `--port <number>` | Local port for the game bridge (default `8099`, auto-increments if busy) |
| `--admin-port <number>` | Local-only Admin Dashboard port (default `8100`) |
| `--bots <number>` | Sign in bot players across up to 80 world maps (1–500; `--bots` alone means 6) |
| `--no-open` | Start without automatically opening a browser tab |
| `--help` | Show CLI usage |

### npm Scripts

| Script | Description |
|---|---|
| `npm start` / `npm run host` | Start the full stack (Docker, locale, web server, bridge, admin UI) |
| `npm run admin` | Run only the local Admin Dashboard |
| `npm run account -- <name>` | Create a player account from the CLI |
| `npm run bots -- --count <n>` | Add bot players to a host that is already running |
| `npm run upscale -- --maps <list>` | Upscale map textures with Real-ESRGAN |
| `npm run build` | Compile the Go bridge (`host/bin/bifrost-host`) |
| `npm run locale` | Manually rebuild `.bifrost/locale/en/` |
| `npm run audit:locale` | Audit built locale JSON files for non-English text |
| `npm test` | Run `audit:text`, `test:client`, `test:server`, `test:host`, and `test:e2e` |

### Environment Variables

| Variable | Description |
|---|---|
| `BIFROST_GAME_ASSETS` | Path to your Ragnarok Online folder (overrides `.bifrost/config.json`) |
| `BIFROST_STORAGES` | Account storage count, `1`–`50` (default `9`) |
| `BIFROST_HELPERS` | Set to `off` to disable Prontera helper NPCs and play vanilla Pre-RE (default `on`) |
| `BIFROST_UPSCALER` | Path to `realesrgan-ncnn-vulkan` executable |
| `BIFROST_BROWSER` | Browser the director opens (default: Chrome, then Edge) |
| `BIFROST_FFMPEG` | `ffmpeg` the director uses to make MP4s (default: the one on the `PATH`) |

### Local Data (`.bifrost/`)

All generated host files live in `.bifrost/` (git-ignored): `config.json`, `locale/`, `rathena/`, and `hd/`; also `host.json` (where the running host is and its invite, for the bots and the director), `bots.json` (the bot players' accounts), `director.json` and `director-browser/` (the director's account and browser profile). Player accounts, characters, items, and storages persist in the Docker MariaDB volume. Director recordings go to `recordings/` (git-ignored).

---

## Known Limits

- **Not yet implemented:** Guild management UI, player vending stalls, RODEX mail, cash shop, and visual cart/mount rendering (skills requiring a cart/mount work functionally; unsupported packets are safely skipped without disconnecting).
- **Encrypted GRFs / Palettes:** Archives protected by Gepard or custom encryption cannot be read; unreadable dye palettes fall back to default sprite colors.
- **Map Models:** Static RSM rest poses are rendered (animated windmill sails/scrolling model UVs are not animated yet).

---

## Credits & Legal

Bifrost is free software under the [GNU General Public License v3.0](LICENSE). Its walking code (`client/pathfinding.mjs`) is a port of rAthena's `path_search`, which is GPL-3.0 as well.

- **[rAthena](https://github.com/rathena/rathena)** — Pre-Renewal server emulator, built from source at a pinned commit.
- **[Korangar](https://github.com/vE5li/korangar)** — Reference for `ragnarok-packets` and RSM 2 binary layouts.
- **js-lzma** (`server/vendor/js-lzma.mjs`) — LZMA decoder by Juan Mellado (MIT License).
- **[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN)** — Optional external upscaler installed separately by the host.

*Ragnarok Online is a trademark of Gravity Co., Ltd. Bifrost is an independent open-source project and is not affiliated with or endorsed by Gravity. No game assets are included; you must provide your own legal Ragnarok Online installation.*
