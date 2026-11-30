# Bifrost

[![CI](https://github.com/LemonMantis5571/Bifrost-RO/actions/workflows/ci.yml/badge.svg)](https://github.com/LemonMantis5571/Bifrost-RO/actions/workflows/ci.yml)

Play **Pre-Renewal Ragnarok Online in your browser**. One person runs Bifrost and sends the invite link. Everyone else just needs a browser.

Bifrost provides its own WebGL 2 client and runs rAthena locally. The host supplies a Ragnarok Online installation with a readable, unencrypted `data.grf`. Game assets are served from that installation; they are not included in this repository.

## Host a game for friends

1. On the host computer, install [Node.js 22.12+](https://nodejs.org/), [Go 1.24+](https://go.dev/dl/), and [Docker Engine with Compose v2](https://docs.docker.com/get-docker/). Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) only if you plan to use `--share`.

   On Linux with systemd, start Docker with `sudo systemctl start docker` and make sure your user can access the Docker socket. On Arch Linux or CachyOS, the packages are `nodejs npm go docker docker-compose docker-buildx` (buildx makes building the game server faster); after installing them, run `sudo systemctl enable --now docker` and sign out and back in if you add your user to the `docker` group.
2. Clone and launch Bifrost:

   ```sh
   git clone https://github.com/LemonMantis5571/Bifrost-RO.git
   cd Bifrost-RO
   ./start.sh --share
   ```

   On Linux, `./start.sh` starts a local game and `./start.sh --share` also creates a friends link. You can also use `npm start -- --share`. On Windows PowerShell, use `npm.cmd start -- --share` if PowerShell blocks `npm.ps1`; `start.cmd --share` is available from the project folder.
3. If prompted, select the **folder containing `data.grf`**. To set it explicitly, add `--assets "/path/to/Ragnarok Online"` to the launch command. You can also paste the path of `data.grf` itself. Bifrost remembers the folder. The first launch installs dependencies, builds the bridge and downloads the prebuilt game server, which takes a few minutes; if your copy of `rathena/` has changes, or the download is not possible, it builds rAthena from source instead (5 to 10 minutes, once). Run `./start.sh --check` at any time to see what is ready and what is missing, without starting anything.
4. Use the terminal's **Play here** link to join from the host. Send friends the complete **Friends** link, including `#invite=...`. That link is for people you trust and changes each time you launch Bifrost. Keep the launch terminal open while everyone plays.

For solo play on the host, run `npm start` without `--share`. You do not need `cloudflared` for this. The local game and admin links usually use ports 8099 and 8100; use the printed URLs if those ports are busy.

## Join and form a party

1. Open the host's **Friends** link in a modern browser. You do not need to install Ragnarok Online or pick a GRF file.
2. Select **Create an account**. Use 6–21 letters or digits for your username and at least six characters for your password. Sign in, select an empty character slot, and create a character.
3. Meet in game. Press **Alt+Z** to open **Party**, create a party and invite your friends by **character name**. They accept the invitation in game. If the host has turned on Bifrost's helper NPCs, the Healer, Trainer and Warper in Prontera can help you get started.
4. If the host runs bots, invite them the same way. A bot accepts, follows you from map to map, and fights, heals and buffs the way its class does, Endless Tower included. Talk to them in party chat: `follow`, `stay`, `buff`, `heal`, `res`, `go`, `et`, `status` or `leave`, or one bot by name (`Galen buff`). `help` lists every command.

| To do this | Control |
|---|---|
| Walk, fight, talk to NPCs, pick up loot | Left-click the ground, monster, NPC or item |
| Rotate or zoom the camera | Right-drag or scroll |
| Open Inventory, Skill Tree, Party or Options | `Alt+E`, `Alt+S`, `Alt+Z`, `Alt+O` |
| Use a skill from the hotbar | Click it or use its assigned key |
| Chat or switch channels | `Enter` to chat, `Tab` to change channel |

Windows are dark by default. For the game's own interface art, open **Options → Display → Original**. Sound, graphics and keys can be set per browser.

## Manage or stop the host

- Open the local **Admin panel** link to change rates, helper NPCs and sign-up settings or manage accounts and characters. Some settings restart the game server. The admin page is accessible only from the host.
- Bifrost's helper NPCs in Prontera (Trainer, Warper, Healer, shops and progression boards) are off by default, so the game plays like the original. Turn them all on with `./start.sh --helpers on` (or `npm start -- --helpers on`), and off again with `--helpers off`; the choice is remembered. To pick them one by one, use the admin panel's **NPCs** tab.
- Battlegrounds: players open the **Battlegrounds** window (`Alt+B`, or the Battle button) to queue for KVM, Tierra Gorge or Flavius from anywhere, and accept when the match is ready. Teams are the official sizes (KVM 5 vs 5, Tierra Gorge and Flavius 10 vs 10). To have bot players fill KVM (Level 80 and up), turn on **Battleground bots** in the admin panel's **NPCs** tab, or launch with `./start.sh --bg-bots standard`; nine bots wait in the queue, so a match starts as soon as one player joins. Their gear is `budget` (+4, no cards), `standard` (+7 PvP cards) or `bis` (+10, best in slot). The admin panel can also put Bifrost's Battleground Recruiter beside the Kafra of 14 more towns.
- To add bot players, use `npm start -- --share --bots 8` when launching, or `npm run bots -- --count 8` when the host is already running. Up to 500 bots can play; the first ones keep Prontera busy and larger numbers spread over the towns, fields and dungeons, travelling by portals, Kafra and ships as players do.
- Press **Ctrl+C** in the launch terminal to stop Bifrost and close the invite. Stop the database and game containers with `docker compose down`. This keeps the account and character data; `down -v` also deletes the data volumes.

| Problem | What to check |
|---|---|
| Friends see a missing or invalid invite | Resend the current **Friends** link with its `#invite=...` fragment. The host's `127.0.0.1` link only works on the host. |
| No **Friends** link appears | Start with `--share` and check that `cloudflared --version` works and the tunnel connects. |
| Bifrost will not start | Run `./start.sh --check` (or `npm start -- --check`) and fix each ✗ it lists. |
| Bifrost cannot load game files | Pass the installation folder to `--assets`. Encrypted GRFs are unsupported. |
| Sign-up is disabled | The host can enable it in Admin or create an account with `npm run account -- PlayerName`. |

## How it works

Bifrost has four parts on the host and one in the browser. Players need only the browser; everything that touches the game files or the game server stays on the host.

```mermaid
flowchart LR
  subgraph browser [Player's browser]
    client["Bifrost client<br/>WebGL 2, plain JavaScript"]
  end
  subgraph host [Host computer]
    tunnel["cloudflared<br/>(only with --share)"]
    bridge["bifrost-host<br/>Go bridge, 127.0.0.1:8099"]
    web["Web server<br/>Node, loopback only"]
    install[("Ragnarok Online install<br/>data.grf")]
    rathena["rAthena, Pre-Renewal<br/>login · char · map"]
    db[("MariaDB")]
    admin["Admin page<br/>127.0.0.1:8100"]
    bots["Bot players<br/>Node"]
  end
  client -- "HTTPS and WebSocket" --> tunnel --> bridge
  bridge -- "/ws: game packets over TCP" --> rathena
  bridge -- "pages, game files, text" --> web
  web -- reads --> install
  rathena --> db
  admin -- "rates, accounts, restarts" --> rathena
  bots -- WebSocket --> bridge
```

| Part | Code | What it does |
|---|---|---|
| Browser client | `client/` | Speaks the game protocol, reads the game's file formats (GRF contents such as SPR, ACT, GND, RSW and RSM), draws the world with WebGL 2 and the windows with HTML and CSS. It is served as it is, with no build step. |
| Bridge | `host/` | Relays each WebSocket to a TCP port on its allowlist (the three local rAthena ports) after checking the invite token. It never reads the packets. Every other request goes to the web server. |
| Web server | `server/web.mjs` | Serves the client, the game files the browser asks for from the host's install (`/assets`), walkable cells from rAthena's map cache (`/cells`) and the English text tables (`/locale`). |
| Text tables | `server/locale/` | Built at start into `.bifrost/locale/en` from rAthena's databases and the install's English client files, and rebuilt only when a source changes. |
| Game server | `rathena/`, `compose.yml` | rAthena at a pinned commit, built for Pre-Renewal with packet version 20220406, plus Bifrost's NPC scripts and items. Runs in Docker Compose with MariaDB; its ports listen on 127.0.0.1 only. |
| Admin page | `server/admin.mjs`, `server/admin-ui/` | A page and API on the host only: rates and rules, helper NPCs, accounts, characters, parties, logs and database backups. |
| Bot players | `server/bots.mjs`, `server/bots/` | Scripted players. Each one runs the client's own session code in Node, signs in through the bridge like a browser, and plays its class: travelling, hunting, joining parties and answering party chat. |
| Launcher | `scripts/host.mjs` | `npm start`: checks the machine, builds the bridge, starts the containers, builds the text tables, then starts the web server, bridge, admin page, optional tunnel and bots, and prints the links. |

A session in order:

1. The launcher makes a random invite token for this run and prints the **Play here** link and, with `--share`, the **Friends** link. The token travels in the URL fragment, so it is never sent in a page request.
2. The browser loads the client from the web server. Game files are fetched one by one as the client needs them, so players never install anything.
3. The client signs in by opening `/ws?to=127.0.0.1:6900&token=…`, then the char and map servers the same way. The bridge refuses any other target and any session without the token.
4. Map packets become events (`client/map-events.mjs`) that update one state store (`client/state.mjs`). The renderer and the windows read that state; neither parses packets.

See [SECURITY.md](SECURITY.md) for what the invite link and each port allow.

## Develop and test

```sh
npm ci
npm run build
npm test
```

`npm test` checks the text, then runs the client, server, Go and end-to-end login tests. For the live multiplayer test, start the Docker stack with `docker compose up -d --build --wait`, then run `npm run test:rathena`. Set `BIFROST_GAME_ASSETS` to an install folder to also run the tests that read real game files. Run `npm start -- --help` for launcher flags, and see [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

| Folder | Contents |
|---|---|
| `client/` | Browser client: protocol and session (`protocol.mjs`, `session.mjs`), state, file formats (`formats/`), renderer (`render/`), windows (`ui/`) and tests (`test/`). |
| `host/` | Go bridge (`cmd/bifrost-host`, `internal/bridge`). |
| `server/` | Web server, GRF and Lua readers, text table builder (`locale/`), admin page, bots and tests. |
| `rathena/` | Game server image: Dockerfile, start script, Bifrost's NPC scripts (`npc/`) and items (`db/`). |
| `scripts/` | Command-line entry points: launcher, setup, build, accounts, bots, admin, director, text audit. |
| `docs/` | Design notes, such as the study of a Bifrost game server (`server-plan.md`). |

## License

Bifrost is licensed under [GPL-3.0-only](LICENSE). Its pathfinding is based on [rAthena](https://github.com/rathena/rathena); [Korangar](https://github.com/vE5li/korangar) served as a packet and format reference. The vendored js-lzma decoder by Juan Mellado is MIT licensed. Ragnarok Online is a trademark of Gravity Co., Ltd. Bifrost is independent of Gravity and includes none of its game data.
