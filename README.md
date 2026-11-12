# Bifrost

Host a Ragnarok Online session for friends. Bifrost is its own browser client for [rAthena](https://github.com/rathena/rathena): it signs players in through a WebSocket bridge, draws Prontera and the characters with WebGL, and reads maps, sprites and icons from the host's existing Ragnarok installation. Players open an invite link and use their rAthena accounts. The repository contains no game assets and the client has no roBrowserLegacy dependency.

## English text

Everything a player reads is English.

- The game's own Lua tables are Korean (CP949). A client that reads them as Latin-1 shows `ÀÀ±Þ Ä¡·á` where the Skill Tree should say "First Aid". Bifrost never reads those tables in the browser. The host builds English tables instead: skill, item, job, map and quest names come from rAthena's databases, descriptions from the English parts of the installed client (`skilldesctable.txt`, the ROenglishRE item info), and client messages from the English message table. The build fails if any Hangul, CJK text or misread Korean is left in them (`npm run audit:locale`).
- Interface text lives in `client/strings.mjs`. NPC dialogue, chat and server messages are English because rAthena sends them that way, and the client reads them as the single-byte code page they use.
- The game's window frames, buttons and banners have Korean text painted into the bitmaps. The client draws its own windows in CSS and only shows item and skill icon art; `client/ui/icons.mjs` refuses any other texture.
- `npm run audit:text` fails if the client or server source contains Korean, Chinese or Japanese text or mojibake.

## Run it

The host needs Docker with Compose, Node 22.12+, Go 1.24+ and a Ragnarok installation that contains `data.grf`. The first run also needs the wasm login codec, which `npm run build` creates (see below).

```powershell
npm.cmd install
npm.cmd run host -- --assets 'D:\Ro\Shining\ShiningMoon20260114'
```

The launcher builds the bridge, starts rAthena on `PACKETVER 20220406` in Renewal mode, builds the English tables into `.bifrost/` (cached until the game data or the builder changes) and prints a **Local invite** URL. Create an account for each player in another terminal:

```powershell
npm.cmd run account -- PlayerName
```

Open the invite, sign in, create a character and click the ground to walk. Right-drag turns the camera and the wheel zooms. Enter opens chat. Alt+E, Alt+Q, Alt+A, Alt+S and Alt+U open the Inventory, Equipment, Status, Skill Tree and Quest Log windows. Click an NPC to talk to it. Double-click an item to use or equip it.

Add `--share` to use Cloudflare Tunnel when `cloudflared` is installed. The invite contains a shared token and expires when the launcher stops. The launcher binds locally on port 8099, so stop any older Bifrost process first or choose another port with `--port 8199`. Stop rAthena and MariaDB with `docker compose down`; the database volume persists.

On PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`.

## Build and verify

```sh
cargo install wasm-bindgen-cli --version 0.2.130 --locked
npm ci
npm run build
npm test
docker compose up -d --build --wait --wait-timeout 180
npm run test:rathena
docker compose down
```

`npm run build` compiles the Rust/WASM login codec (Korangar's packet crates) and the Go bridge. `npm test` runs the source text audit and covers the packet decoders, the format parsers, the asset server, the locale tables, the bridge and the codec. The rAthena test creates two accounts in the running Compose database, signs both in through the real bridge, and checks that the second player sees the first one walk.

Tests that read real game files skip themselves unless `BIFROST_GAME_ASSETS` points at an installation.

## How it fits together

- `server/` runs on the host. `grf.mjs` and `assets.mjs` read GRF 2.0 archives (zlib and raw LZMA) and loose files in DATA.INI order and decode the Korean file names. `web.mjs` serves the client, the game resources and the locale tables to holders of the invite token. `locale/` builds the English tables and `lua/` reads the compiled Lua 5.0 and 5.1 data files they need.
- `host/` is the Go bridge. Browsers cannot open TCP sockets, so it relays binary WebSocket messages to the three allowlisted rAthena ports and forwards every other request to the web server.
- `client/` is the browser application. `protocol.mjs`, `map-events.mjs` and `session.mjs` speak the rAthena packets; `formats/` parses GND, GAT, RSW, RSM, SPR, ACT and image files; `render/` draws the world; `ui/` holds the windows; `state.mjs` keeps what the player can see.
- The Compose configuration sets what the client expects: `PACKETVER 20220406`, character PINs off and packet obfuscation off.

To run the bridge against an existing compatible rAthena instead of the Compose stack, build Bifrost and start `host/bin/bifrost-host -listen 127.0.0.1:8099 -web-upstream 127.0.0.1:<web port>`, with the login, character and map servers on ports 6900, 6121 and 5121.

## Limits

- Maps are drawn from GND, RSW and RSM 1.x files. Models in the newer RSM 2.x format, water, effects and sound are not drawn yet.
- Some files that the community patch archive scrambles cannot be read. Hair colour palettes are among them, so hairstyles use their default colour.
- Characters, NPCs and monsters stand and walk. Combat animations, skill effects, shops and parties are not built yet.
