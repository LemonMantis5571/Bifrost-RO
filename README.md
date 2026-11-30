# Bifrost

[![CI](https://github.com/LemonMantis5571/Bifrost-RO/actions/workflows/ci.yml/badge.svg)](https://github.com/LemonMantis5571/Bifrost-RO/actions/workflows/ci.yml)

Play **Pre-Renewal Ragnarok Online in your browser**. One person runs Bifrost and sends the invite link. Everyone else just needs a browser.

Bifrost provides its own WebGL 2 client and runs rAthena locally. The host supplies a Ragnarok Online installation with a readable, unencrypted `data.grf`. Game assets are served from that installation; they are not included in this repository.

## Host a game for friends

1. On the host computer, install [Node.js 22.12+](https://nodejs.org/), [Go 1.24+](https://go.dev/dl/), [Docker with Compose](https://docs.docker.com/get-docker/), and [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/). Start Docker. Ensure `cloudflared --version` works in your terminal.
2. Clone and launch Bifrost:

   ```sh
   git clone https://github.com/LemonMantis5571/Bifrost-RO.git
   cd Bifrost-RO
   npm start -- --share
   ```

   On Windows PowerShell, use `npm.cmd start -- --share` if PowerShell blocks `npm.ps1`. You can also run `start.cmd --share` from the project folder.
3. If prompted, select the **folder containing `data.grf`**. To set it explicitly, add `--assets "/path/to/Ragnarok Online"` to the launch command. Bifrost remembers the folder. The first launch installs dependencies and builds the bridge and rAthena, so give it several minutes.
4. Use the terminal's **Play here** link to join from the host. Send friends the complete **Friends** link, including `#invite=...`. That link is for people you trust and changes each time you launch Bifrost. Keep the launch terminal open while everyone plays.

For solo play on the host, run `npm start` without `--share`. You do not need `cloudflared` for this. The local game and admin links usually use ports 8099 and 8100; use the printed URLs if those ports are busy.

## Join and form a party

1. Open the host's **Friends** link in a modern browser. You do not need to install Ragnarok Online or pick a GRF file.
2. Select **Create an account**. Use 6–21 letters or digits for your username and at least six characters for your password. Sign in, select an empty character slot, and create a character.
3. Meet in game. Press **Alt+Z** to open **Party**, create a party and invite your friends by **character name**. They accept the invitation in game. If the host has kept the default Prontera helpers, the Healer, Trainer and Warper can help you get started.
4. If the host runs bots, invite them the same way. A bot accepts, follows you from map to map, and fights, heals and buffs the way its class does, Endless Tower included. Talk to them in party chat: `follow`, `stay`, `buff`, `heal`, `res`, `go`, `et`, `status` or `leave`, or one bot by name (`Galen buff`). `help` lists every command.

| To do this | Control |
|---|---|
| Walk, fight, talk to NPCs, pick up loot | Left-click the ground, monster, NPC or item |
| Rotate or zoom the camera | Right-drag or scroll |
| Open Inventory, Skill Tree, Party or Options | `Alt+E`, `Alt+S`, `Alt+Z`, `Alt+O` |
| Use a skill from the hotbar | Click it or use its assigned key |
| Chat or switch channels | `Enter` to chat, `Tab` to change channel |

For the classic interface art, open **Options → Display → Original**. Sound, graphics and keys can be set per browser.

## Manage or stop the host

- Open the local **Admin panel** link to change rates, helper NPCs and sign-up settings or manage accounts and characters. Some settings restart the game server. The admin page is accessible only from the host.
- To add bot players, use `npm start -- --share --bots 8` when launching, or `npm run bots -- --count 8` when the host is already running. Up to 500 bots can play; the first ones keep Prontera busy and larger numbers spread over the towns, fields and dungeons, travelling by portals, Kafra and ships as players do.
- Press **Ctrl+C** in the launch terminal to stop Bifrost and close the invite. Stop the database and game containers with `docker compose down`. This keeps the account and character data; `down -v` also deletes the data volumes.

| Problem | What to check |
|---|---|
| Friends see a missing or invalid invite | Resend the current **Friends** link with its `#invite=...` fragment. The host's `127.0.0.1` link only works on the host. |
| No **Friends** link appears | Start with `--share` and check that `cloudflared --version` works and the tunnel connects. |
| Bifrost cannot load game files | Pass the installation folder to `--assets`. Encrypted GRFs are unsupported. |
| Sign-up is disabled | The host can enable it in Admin or create an account with `npm run account -- PlayerName`. |

## Develop and test

```sh
npm ci
npm run build
npm test
```

The browser client in `client/` is plain JavaScript. The Go bridge is in `host/`, asset and locale tooling is in `server/`, and the rAthena stack is in `rathena/`. For live multiplayer integration tests, start the Docker stack with `docker compose up -d --build --wait`, then run `npm run test:rathena`. Run `npm start -- --help` for launcher flags.

Bifrost is licensed under [GPL-3.0-only](LICENSE). Its pathfinding is based on [rAthena](https://github.com/rathena/rathena); [Korangar](https://github.com/vE5li/korangar) served as a packet and format reference. The vendored js-lzma decoder by Juan Mellado is MIT licensed. Ragnarok Online is a trademark of Gravity Co., Ltd. Bifrost is independent of Gravity.
