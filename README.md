# Bifrost

[![ci](https://github.com/LemonMantis5571/Bifrost/actions/workflows/ci.yml/badge.svg)](https://github.com/LemonMantis5571/Bifrost/actions/workflows/ci.yml)

**Ragnarok Online in a browser, hosted from one computer for a group of friends.**

Bifrost is a browser client for [rAthena](https://github.com/rathena/rathena) together with everything needed to host it. One person runs `npm start`. Everyone else opens an invite link, creates an account on the sign-in screen and plays. Players install nothing.

The maps, sprites, icons, music and sounds come from the host's own Ragnarok Online installation, read on the fly. This repository contains no game assets. The client is plain JavaScript on WebGL 2, written for this project, with no build step and no dependency on roBrowser.

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Playing with friends](#playing-with-friends)
- [How to play](#how-to-play)
- [Display and sound](#display-and-sound)
- [Sharper map textures](#sharper-map-textures)
- [English text](#english-text)
- [How it works](#how-it-works)
- [Development](#development)
- [Reference](#reference)
- [Limits](#limits)
- [Credits and legal](#credits-and-legal)

## Features

**The world**

- Maps drawn from the game's own files: the ground with its baked light, buildings and trees (RSM 1.x, 2.2 and 2.3 models), moving water and fog.
- Characters, monsters and NPCs animated from the game's sprites. Players wear their weapons, shields, headgear and garments, and dyed hair and clothes where the installation's palettes can be read.
- Each map's own music and background sounds, and the sounds of monsters, weapons, skills and voices, placed left and right of your character.

**The game**

- Walking that never snaps back. The client plans every walk exactly as the server does, on the server's own map data.
- Changes of map that take a moment, not a loading screen: the ground is there in a fraction of a second and the buildings follow.
- Combat with floating numbers, health bars, drops and pick-up; death and return to the save point.
- The Skill Tree, a skill bar of four rows of nine, casting circles, and the game's own skill effects.
- Inventory, equipment with a portrait of the character, item tooltips, the Status window and the Quest Log.
- NPC dialogue, shops, trading between players, parties, whispers and chat tabs.
- Status effects (Blessing, poison, ...) shown as the game's icons with the time each has left.
- Kafra storage with search and sorting, nine storages for every account, and **Tidy all**, which packs the later storages into the earlier ones.
- Helpers for trying things out: a **Trainer** who gives levels, any job, every skill and a cart or mount, **supply sellers** for what each job uses up, and a **Warper** in every town.

**The interface**

- Windows in three looks, as you choose: the game's own, built from the interface pictures of your installation; a classic look after it (light panels, a slim blue title bar, small type); or a dark "night" look.
- The Skill Tree on the game's own seven-wide grid, and a map with a red dot on every warp portal.
- Conversations with the speaker's picture beside their words and their choices as buttons, with a box to type in when the list is long.
- A sword for a pointer over what can be attacked and a speech bubble over who can be talked to, a ring under them, and the health of the monster you fight or point at in a frame at the top.
- Keys you can change: the skill bar's, the windows' and the one for sitting down.

**The picture**

- Ground and walls that stay sharp into the distance, sprites with crisp pixels at any zoom, smooth edges on leaves and fences, a shadow under everyone and a glow on skill effects.
- Item and skill pictures with clean edges at the size they are shown, not stretched pixels.
- Optional smoothing of sprite edges (2 or 4 times), and optional [sharper map textures](#sharper-map-textures) redrawn by an image upscaler on the host.

**Hosting**

- One command. It checks the computer, builds the game server from source in Docker, prepares the English text and opens the browser.
- Players create their own accounts. Only people with the invite link reach the sign-in screen.
- `--share` gives friends on other networks a public link through Cloudflare Tunnel.
- Everything a player reads is [English](#english-text), whatever language the installation is in.

## Quick start

### Requirements

| You need | Version | What for |
|---|---|---|
| Ragnarok Online | an installation with `data.grf` | the game's art, music and data |
| [Docker](https://www.docker.com/products/docker-desktop) | Desktop, or Engine with Compose | runs the rAthena game server and its database |
| [Node.js](https://nodejs.org) | 22.12 or newer | the launcher and the server for game files |
| [Go](https://go.dev/dl) | 1.24 or newer | builds the WebSocket bridge, once |

Optional: [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) for `--share`, and [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN/releases) for sharper map textures.

### Start

On Windows, double-click `start.cmd`. Anywhere else:

```sh
npm start
```

That is the whole routine. The first start:

1. installs the dependencies;
2. asks where Ragnarok Online is (the folder that contains `data.grf`) and remembers the answer in `.bifrost/config.json`;
3. checks what it needs and lists everything that is missing in one go;
4. starts Docker Desktop if it is stopped, and builds the rAthena game server from source, which takes 5 to 10 minutes;
5. builds the English text tables from the installation and rAthena's databases;
6. picks a free port if 8099 is taken, and opens the browser on the invite link.

Every start after that needs no answers and takes a few seconds.

### Options

Options go after `--`, for example `npm start -- --share`.

| Option | Effect |
|---|---|
| `--share` | also opens a public link for friends (needs `cloudflared`) |
| `--assets <folder>` | uses another Ragnarok Online folder, and remembers it |
| `--port <number>` | chooses the local port (default 8099, or the next free one) |
| `--no-open` | does not open the browser |
| `--help` | lists the options |

### Stop

Press Ctrl+C. The game server keeps running in Docker, with its database, so the next start is quick. Stop it with `docker compose down`.

## Playing with friends

- **The invite link** is printed when Bifrost starts. It carries a token that is new on every start; without it nobody reaches the sign-in screen, the game files or the game server. The page takes it out of the address once it has read it and keeps it for as long as the tab is open, so a refresh needs no link; a new tab does.
- **On the same computer**, open the link as it is.
- **From other computers**, start with `npm start -- --share`. Bifrost opens a Cloudflare Tunnel and prints a second link to send to your friends. It stops working when you stop Bifrost.
- **Accounts.** On the sign-in screen players choose "Create an account" and pick a name of 6 to 21 letters or digits, a password of at least 6 characters and a character sex. The host does nothing. `npm run account -- PlayerName` creates one from the command line if you prefer.

## How to play

### Controls

| To | Do this |
|---|---|
| Walk | Click the ground, or the map in the top right corner |
| Turn the camera | Drag with the right mouse button |
| Zoom | Mouse wheel |
| Fight | Click a monster |
| Talk | Click an NPC |
| Pick up | Click what a monster dropped |
| Use or equip an item | Double-click it; right-click it for everything else |
| Drop an item | Drag it from the inventory onto the ground |
| Use the skill bar | F1 to F9 (or the keys you chose), or click a slot |
| Cancel a skill you are aiming | Esc |
| Sit down, stand up | Insert |
| Chat | Enter; Tab switches between Say, Party and the last player you whispered with |
| Talk to an NPC by keyboard | Enter or Space for Next and Close; arrow keys and Enter, or a digit, to pick from a list |
| Open a window | Alt+E Inventory, Alt+Q Equipment, Alt+A Status, Alt+S Skill Tree, Alt+U Quest Log, Alt+Z Party, Alt+O Options (or the buttons on the left) |
| Change a key | Options, Keys: click an action and press the key for it |
| Close the window on top | Esc |

### Walking and the map

The cell under the pointer is outlined, green where the character can stand, and the cell it sets out for flashes. The server walks at most seventeen steps at a time, so a click further off is walked in legs, round whatever is in the way.

The map in the top right corner shows the whole map, with a red dot on every warp portal: the ways out. Click it to walk there. A portal itself is rings of blue light running in to its middle, as in the game, made from the game's own ring picture; walk into it. Changing map takes a moment: the ground appears at once and the buildings and trees a little after, and only a map that is slow in coming brings up the loading screen.

### The Trainer, the supply sellers and the Warper

Helpers stand in Prontera's square, round where new characters arrive, for trying the game out without weeks of levelling:

- **The Trainer** (north of the arrival point) gives the highest levels your job allows or a level you name, any job from the first to the fourth (it takes you there by the road a player walks, through every job before it, so you have the skill points of all of them), every skill of the job, the highest stats, a fresh start for your stat and skill points, Zeny and full health. It also gives a pushcart, a mount, a falcon or a Madogear to a job that has the skill for it, so that skills such as Cart Boost can be used; ask for every skill of the job first.
- **The supply sellers** (a row to the south) each sell what one kind of job uses up, at the game's own prices: arrows and traps; gemstones and Holy Water for Priests; gemstones and converters for Mages; hammers, anvils, ores and Madogear fuel for Blacksmiths; bottles, herbs, ingredients and creation guides for Alchemists; shuriken, kunai, stones and amulets for Ninjas and Kagerou; bullets for Gunslingers; poisons for Assassins; and potions, wings and rune stones for everyone.
- **The Warper** (rAthena's own) stands in every town and sends you to any town, field or dungeon.

They are on unless the host switches them off: start Bifrost with `BIFROST_HELPERS=off` in the environment to play the game as it was made. A cart or a mount works for the skills that need one, but is not drawn yet.

### Fighting and skills

Over a monster the pointer turns into a sword, a red ring appears under the monster and "Attack" under its name. Click it and the character walks into reach and keeps attacking until the monster is dead or you click somewhere else. A frame at the top of the screen shows the name, level and health of the monster you are fighting, or else of the one under the pointer; the server only tells a monster's health once it is hurt, so until then the frame shows the full health of its kind. Damage, misses and healing float up as numbers. Your own character has its health and SP in two thin bars under its name. If the character dies, a window offers the way back to the save point.

Skills show the game's own effects (Fire Bolt's fire, Storm Gust's blizzard, Heal's light), and a spell with a cast time draws a circle in its element's colour under the caster. A Novice needs Basic Skill level 3 to sit, and the chat says so.

**The Skill Tree** (Alt+S) lays the skills out as the game does, seven to a row, with the tabs the game has: the first job together with the Novice's skills, the second job together with its transcendent job's, then the third and the fourth. A cell shows the skill's picture, its level and its name; a skill you cannot learn yet is grey. Hold the pointer on a skill to read what it does and what it needs first, and click it to read all of it beside the grid. Double-click a learned skill to use it.

Skill points are planned before they are spent. The green **+** on a skill marks a level and the red **−** takes the last one back; the **+** on a skill that still needs others marks the levels of those first, when you have the points for all of it (**+** on Heaven's Drive marks Earth Spike up to 3 and then Heaven's Drive), and each tab shows how many levels you have marked in it. Nothing is sent to the server until you press **Apply**, and **Reset** drops the plan. A point, once applied, stays spent.

The game opens the skills of a job only after the points of the jobs before it are spent: nine on Basic Skill, then as many as each earlier job gave you. A tab that is not open yet carries a small lock, and the next one to open says how many more points it wants ("High Wizard 🔒 49"); the note above its grid says the same in words and counts what you have planned. A job from the Trainer comes with the points of every job on the way to it, so each tab can be opened; the Trainer's **Every skill of my job** skips the spending altogether.

**The skill bar** at the bottom holds nine skills or items a row, in four rows (the arrow switches rows). There are three ways to put a skill on it: drag it from the Skill Tree (the slots light up while you drag); click the skill and press **To the skill bar**, which takes the first free slot; or hold the pointer on the skill and press a slot's key. Items are dragged from the inventory. A skill that needs a target waits for your next click. A skill for a spot on the ground marks the cells it will reach around the pointer while you aim, and while it is cast its circle lies on that spot, as wide as the skill reaches. Right-click a slot to empty it. The server keeps the bar with the character. To move the bar, drag it by the three beads at its left end, to the top of the screen if you like; a double-click on them puts it back.

### Talking to NPCs

Over someone you can talk to the pointer turns into a speech bubble, with a blue ring under them and "Talk" under their name. A conversation opens in a window named after whoever speaks, with their picture beside their words, a page at a time. Where the NPC offers a choice, the choices are buttons, in columns when there are many, with the way out ("Cancel", "Nothing, thank you") apart from them at the bottom: click one, or move with the arrow keys and press Enter, or press its digit. A long list, such as every town of the world, has a box to type in that leaves the entries that match. The window closes by itself when the NPC is done with you.

### Chat, whispers and parties

To whisper, type `/w Name` and your message (`/w "Two Words" hello` for a name of several words), or right-click a player and choose Whisper. Whispers are pink, have their own Private tab, and clicking one answers it.

Right-click another player to invite them to your party. The Party window forms a party, invites players by name and shows each member's health and map. Start a chat line with `%`, or switch the chat to Party with Tab, to talk to the party.

### Shops and trading

Click a shop NPC to buy (pick goods into a basket) or to sell (pick items from your bag). Right-click another player to ask them to trade: drag items into your side or double-click them in the inventory, type the Zeny you offer, click Ready, and once both sides are ready, Trade.

### Storage

A Kafra's "Use Storage" opens the Storage window. Double-click or drag an item to take it out; double-click or drag one from your bag to put it in. The window has a search box and shows the items as stored, by name or by kind.

Every account has nine storages on Bifrost's own game server: the tabs 1 to 9, which open in any town. **Tidy all** carries everything from the later storages into the earlier ones, so the first fill up and the last end up empty. It takes the items through your bag, as much as it can carry at a time, and tells you if the bag is too full to go on.

### Status effects

The effects on your character (Blessing, Increase AGI, being poisoned) show under the map as the game's own small pictures, each with the time it has left. Hold the pointer on one to read what it is.

## Display and sound

The Options window (the ⚙ button, or Alt+O) has three parts, Sound, Display and Keys. The browser remembers all of it.

| Option | Starts | What it does |
|---|---|---|
| Everything, Music, Sound effects | full | how loud each is |
| Mute all sound | off | silence |
| Windows | Classic | the look of the windows: Classic (light, after the game's own), Original (built from the game's own interface pictures) or Night (dark glass) |
| Crisp sprites | on | sprites keep sharp pixels at any zoom instead of the graphics card's blur |
| Smooth sprite edges | off | redraws every sprite 2 or 4 times larger with its stair-steps turned into slopes |
| Shadows under characters | on | a soft shadow on the ground under everyone |
| Glow on skill effects | on | the light of an effect spills over what is around it |
| Sharper map textures | on | uses the textures the host has made sharper, where it has made any |

**Windows.** The classic look follows the windows of the game itself: light panels, a slim blue title bar, small type, with the chat and the skill bar dark and see-through over the world. It is drawn in CSS. The original look builds the windows from the game's own pieces, read from your installation and shown pixel for pixel: the striped title bar and its round close button, the buttons, the tabs, the cells of an item window and the bar at a window's foot, and with them the things that are always on the screen, each where the game has it: the box with your character in the top left corner (the game's own, with the menu in its right column and each level beside its experience), the skill bar beside it (the game's bar of nine cells, with the number of the row in the tenth), the map in the top right corner with no box around it, and the chat at the bottom left (the game's see-through dark box over its own bar to type in) (`client/ui/skin.mjs`). What Bifrost adds stays: the plan for skill points, the keys you chose, the numbers on the gauges. The skill bar keeps a place of its own in this look if you move it. It uses only the pieces without lettering, because the game paints Korean words into the others; those words are written as English text instead. An installation that lacks a piece gets the classic look. The night look is Bifrost's own dark glass. The screens before the game (signing in, creating an account, choosing a character) are in the night look whichever you choose.

**Display.** The game's art is small: a character is about 40 by 90 pixels and most textures are 256 a side, on screens that show each of those pixels several times over. Bifrost draws the same art with more care. Besides the options above, the ground and the walls always stay sharp into the distance and at a slant, and leaves, fences and railings have smooth edges without the dark rim that cut-out pictures usually get. **Smooth sprite edges** suits a large screen or a close camera, but it changes the look of the pixel art, so try it and see.

**Keys.** Every slot of the skill bar, every window and sitting down has a key, listed under Keys. Click an action and press the key you want for it, with Ctrl, Alt or Shift if you like; Backspace takes its key away and Esc leaves it as it is. A key belongs to one action only, so giving it to another takes it from the first. Enter, Esc and Tab keep their own meaning. "Back to the usual keys" restores F1 to F9 and the Alt keys.

**Sound.** Each map plays its own music and its own background sounds (birds, a brook, a church bell near where they are). Monsters make the sounds their animations name, weapons sound like what they are when swung and when they land, skills have their sounds, and players cry out when hurt or falling. Things further from your character are quieter, and things to its left on screen come from the left. Sound starts with your first click or key press, because browsers do not let a page make noise before that.

## Sharper map textures

The host can have the textures of the ground and the buildings redrawn larger by an image upscaler, once. Bifrost then gives those to players in place of the game's own. This is the one feature that adds detail that is not in the game files; everything under [Display](#display-and-sound) only draws what is there more carefully.

The upscaler is [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN/releases), which is not part of Bifrost. Download `realesrgan-ncnn-vulkan` from its releases page and unpack it anywhere. It needs a graphics card with Vulkan. Then:

```sh
npm run upscale -- --maps prontera,izlude,prt_fild08 --tool <the folder you unpacked>/realesrgan-ncnn-vulkan
```

Start Bifrost again afterwards. Players get the sharper textures unless they switch **Sharper map textures** off in Options.

| Option | Effect |
|---|---|
| `--maps <names>` | the maps to do, by file name (the name shown on the map window) |
| `--all` | every map among the game files; a great many textures, so start with the maps you play on |
| `--scale <2\|4>` | how many times larger the textures become (default 2; a whole town at 4 is a lot for a graphics card to hold) |
| `--tool <file>` | the Real-ESRGAN program; not needed when it is on the PATH or named in `BIFROST_UPSCALER` |
| `--model <name>` | the Real-ESRGAN model (default `realesrgan-x4plus`) |
| `--force` | makes again what was already made |

A town has about two hundred textures (Prontera: 218), and how long they take depends on the graphics card. The results are kept in `.bifrost/hd`. A second run only makes what is missing, and deleting the folder undoes it all.

Bifrost prepares each texture for the upscaler and finishes it afterwards (`server/hd.mjs`):

- **Holes.** The holes of cut-out textures are filled with the colour of their edges, and put back afterwards. An upscaler that sees the game's hole colour draws a dark rim round every leaf.
- **Seams.** Each picture gets a border that continues it from its opposite side, which is cut off again. Ground textures laid side by side then show no seam.
- **Size.** The upscaler's four-times pictures are brought down to the size asked for.

## English text

Everything a player reads is English.

- **Names and descriptions.** The game's own Lua tables are Korean (CP949). A client that reads them as Latin-1 shows `ÀÀ±Þ Ä¡·á` where the Skill Tree should say "First Aid". Bifrost never reads those tables in the browser. The host builds English tables instead: skill, item, job, map and quest names come from rAthena's databases, descriptions from the English parts of the installed client (`skilldesctable.txt`, the ROenglishRE item info), and client messages from the English message table. The build fails if any Hangul, CJK text or misread Korean is left in them (`npm run audit:locale`).
- **Interface.** Interface text lives in `client/strings.mjs`. NPC dialogue, chat and server messages are English because rAthena sends them that way, and the client reads them as the single-byte code page they use.
- **Numbered messages.** The game server sometimes sends a message by number (for example "Finish what you are doing and try again" when a player clicks a second NPC). The installed client's message table ends at number 1825 and a few of its lines read badly, so `server/locale/server-messages.mjs` holds English for every number rAthena sends, and the client shows all four kinds of numbered message (`0x0291`, `0x07e2`, `0x07e6`, `0x09cd`).
- **Maps and items.** Map names come from the English client first, then from rAthena's instance database, then from a table of well-known name prefixes. A map that has no name in any of them (about 190 internal event, arena and quest maps that no normal player visits) is shown honestly as "Unnamed map (file name)" instead of an invented name. Item names written as sentences in the rAthena database ("First aid Box") are capitalised like the rest, and the tooltip shows each fact (type, weight, attack) once. Refusals from the login and character servers are explained in words, not as codes.
- **Untranslated lines.** A few description lines in the installed English tables were never translated (Korean or Japanese). `server/locale/item-translations.mjs` and `quest-translations.mjs` supply English for them, and the table build stops with a list of ids if it meets any line that has no entry, so no description can lose text silently.
- **Pictures with text.** The game's window frames, buttons and banners have Korean text painted into the bitmaps. The client draws its own windows in CSS and only shows item and skill icon art plus the five text-free HUD button pictures; `client/ui/icons.mjs` refuses any other texture. The icons and the map's textures were checked by eye and by size: every skill and item icon is at most 24×24 pixels, and the only writing in Prontera's textures is Latin script (signposts, a gravestone).
- **What characters wear.** Equipment is drawn from sprites named in the client's own Lua tables (`weapontable`, `accname`, `spriterobename`). The host reads them into `appearance.json` (`server/locale/equipment.mjs`); their Korean names are only ever used as file names, never shown.
- **The source.** `npm run audit:text` fails if the client or server source contains Korean, Chinese or Japanese text or mojibake.

## How it works

```mermaid
flowchart LR
  client["Browser client (client/)"]
  subgraph host["Host computer"]
    bridge["Go bridge (host/)"]
    web["Web server (server/)"]
    files[("Ragnarok Online installation")]
    subgraph docker["Docker"]
      rathena["rAthena: login, character, map"]
      db[("MariaDB")]
    end
  end
  client -- "WebSocket: game packets" --> bridge
  client -- "HTTP: client, game files, English text" --> bridge
  bridge -- "TCP 6900, 6121, 5121" --> rathena
  bridge -- "HTTP" --> web
  web --> files
  rathena --> db
```

| Part | What it does |
|---|---|
| `client/` | The browser application. `login-codec.mjs`, `protocol.mjs`, `map-events.mjs` and `session.mjs` speak the rAthena packets. `formats/` parses GND, GAT, RSW, RSM, SPR, ACT, STR and image files. `render/` draws the world, `ui/` holds the windows, `state.mjs` keeps what the player can see, and `controls.mjs` turns clicks and keys into walking, fighting, picking up and aiming skills. `audio.mjs` plays sounds and music; `sounds.mjs` and `skill-effects.mjs` say which file goes with what. |
| `host/` | The Go bridge. Browsers cannot open TCP sockets, so it relays binary WebSocket messages to the three allowlisted rAthena ports and forwards every other request to the web server. It never reads a packet. |
| `server/` | Runs on the host. `grf.mjs` and `assets.mjs` read GRF 2.0 archives (zlib and raw LZMA) and loose files in DATA.INI order, and decode the Korean file names. `web.mjs` serves the client, the game files and the English tables to holders of the invite token. `locale/` builds the English tables and `lua/` reads the compiled Lua 5.0 and 5.1 data files they need. `mapcache.mjs` reads the game server's map cache, and `hd.mjs` and `png.mjs` make the sharper map textures. |
| `rathena/`, `compose.yml` | The game server: rAthena built from source at a pinned commit, with `PACKETVER 20220406`, character PINs off, packet obfuscation off and self-registration on, next to a MariaDB database. Its ports are bound to this computer only. `rathena/npc/` holds Bifrost's own scripts: the storages, the Trainer and the supply sellers. |
| `scripts/` | The launcher (`host.mjs`), first-run setup, account creation, the texture upscaler and the source audits. |
| `docs/` | Design notes, such as [whether Bifrost should run its own game server](docs/server-plan.md). |

A few decisions shape the rest:

- **The client walks the server's route.** `client/pathfinding.mjs` is rAthena's own path search, line for line, with its limits (seventeen steps; beyond fourteen only along a clear straight line). A character on screen that walked any other route, however sensible, would be somewhere the server does not have it, and the next click would pull it back.
- **Walks are planned on the server's map.** The server plans on its map cache, and a player's installation can be newer than the files that cache was made from (in Prontera the two differ by two cells at the flower beds). The client asks the host for the server's cells and plans on those.
- **The client walks first and acts on arrival.** rAthena only lets a character act on what is within reach and does not walk it there.
- **The client knows the length of every packet.** It ends the session when the server sends a packet whose length it does not know, so it knows the length of every packet rAthena can send, including the many it only skips (`client/skipped-packets.mjs`).
- **A map is ready when its ground is.** `render/scene.mjs` enters a map as soon as the ground and its textures are there, and places the buildings and trees afterwards, a few milliseconds at a time between frames. Model files stay read from one map to the next, since towns share their trees and lamps.
- **Portals.** The server only tells a player about the portals near them, so the host reads where all of them are from the game server's warp scripts (`server/locale/warps.mjs`) for the dots on the map. The game builds its portal in its program, from its ring picture; Bifrost builds the same from the same (`render/effects.mjs`).
- **Light.** A map file gives the direction to the sun and the colour of sun and shade. A surface in full sun shows its texture as it was painted, never brighter; shade and the baked shadows take away from that (`render/terrain.mjs`).
- **When a tab opens.** The server keeps the job level at which a character left each job and lets it learn a later job's skills only when that many points, less one, are spent. No client is told those levels, so Bifrost's own server answers a whispered question with them (`rathena/npc/bifrost_skills.txt`) and `skill-gates.mjs` works out what is still owed. The answer is a line the client reads and does not show.
- **A plan, then the points.** `skill-plan.mjs` keeps the skill levels the player has marked and says which more can be marked; only Apply sends them, in the order they were marked.
- **Keys and choices.** `keys.mjs` keeps which key does what, and `npc-menu.mjs` lays a script's plain list of choices out as buttons, with its way out apart.
- **Drawing.** `render/effects.mjs` plays the STR effect files and `render/glow.mjs` adds their glow. `display.mjs` keeps the display options, `formats/scale2x.mjs` smooths sprites and `formats/edges.mjs` takes the dark rim off cut-out textures.

## Development

```sh
npm ci
npm run build
npm test
docker compose up -d --build --wait --wait-timeout 180
npm run test:rathena
docker compose down
```

`npm run build` compiles the Go bridge. The client needs no build: the browser loads its modules as they are.

### Tests

| Command | Covers |
|---|---|
| `npm run audit:text` | no Korean, Chinese or Japanese text or mojibake in the source |
| `npm run test:client` | the login codec, packet decoders, game state, path search, format parsers, sound rules, storage tidying and display code |
| `npm run test:server` | the archive reader, the asset server, the English tables, the Lua reader, the map cache and the texture upscaling |
| `npm run test:host` | the Go bridge |
| `npm run test:e2e` | a sign-in through the real bridge, and the bridge refusing a wrong token or a target it does not allow |
| `npm run test:rathena` | two players against a running rAthena |

`npm test` runs all but the last. CI runs every one of them on each push, on a clean Linux machine.

What the tests are checked against:

- **Recorded bytes.** The login codec is checked against bytes written by Korangar's `ragnarok-packets` and against a login reply captured from a real rAthena (`client/test/fixtures`). The combat decoders are checked against a fight recorded from a real rAthena (two Porings, a drop, picking it up); the shop, trade, party, skill bar, whisper, status and storage packets against rAthena's own structs.
- **A live server.** `npm run test:rathena` creates accounts in the running Compose database and signs them in through the real bridge. A second player sees the first one walk; a character fights a Poring to the death; two characters buy Apples from an NPC shop, trade them for Zeny and form a party that they talk in; two more whisper to each other while one fills two storages and has them tidied into the first; and one is sent on a walk and stopped half way, to check that the server has it on the cell the client worked out.
- **Real game files.** Tests that read an installation skip themselves unless `BIFROST_GAME_ASSETS` points at one. With it set, every sound file the client names is checked to exist, and real maps, models and sprites are parsed.
- **Stand-ins.** The sound rules are checked with stand-ins for the browser's audio parts. The texture upscaling is tested with a stand-in for Real-ESRGAN that only enlarges, which checks everything Bifrost does round the program but not the program itself.

### Changing the rAthena version

`node scripts/packet-lengths.mjs <folder> --write` works the packet lengths out from rAthena's own headers (`packets.hpp`, `packets_struct.hpp` and `mmo.hpp` of the commit that `rathena/Dockerfile` pins) and adds the missing ones to `client/skipped-packets.mjs`. Run it again after changing the rAthena commit or `PACKETVER`.

### Another rAthena

To run the bridge against an existing compatible rAthena instead of the Compose stack, build Bifrost and start `host/bin/bifrost-host -listen 127.0.0.1:8099 -web-upstream 127.0.0.1:<web port>`, with the login, character and map servers on ports 6900, 6121 and 5121.

## Reference

### Commands

| Command | Does |
|---|---|
| `npm start` | starts everything and opens the browser (`npm run host` is the same) |
| `npm run account -- <name>` | creates an account from the command line |
| `npm run upscale -- --maps <names>` | makes [sharper map textures](#sharper-map-textures) |
| `npm run build` | compiles the Go bridge |
| `npm test` | runs the audits and the tests that need no game server |
| `npm run test:rathena` | runs the tests against a running game server |
| `npm run locale` | builds the English tables by hand |
| `npm run audit:locale` | checks the built English tables for text that is not English |

### Environment

| Variable | Effect |
|---|---|
| `BIFROST_GAME_ASSETS` | the Ragnarok Online folder, for the launcher and for tests that read real game files |
| `BIFROST_STORAGES` | how many storages every account has, from 1 to 50 (default 9); set it before starting |
| `BIFROST_HELPERS` | `off` takes the Trainer, the supply sellers and the Warper out of the world (default `on`); set it before starting |
| `BIFROST_UPSCALER` | the Real-ESRGAN program, for `npm run upscale` |

### What Bifrost keeps

Everything it writes is in `.bifrost/`, which Git ignores: `config.json` (the Ragnarok Online folder), `locale/` (the English tables), `rathena/` (data copied from the game server) and `hd/` (the sharper map textures). Deleting any of them is safe; they are made again when needed, except `hd/`, which `npm run upscale` makes. Accounts and characters live in the Compose database.

## Limits

- **Maps.** Models that move (a windmill's sails, flowing textures) stand still in their rest pose, and sound is not placed in three dimensions beyond left and right.
- **Dyes.** Dyed hair and clothes are drawn with the game's palette files. An installation whose palettes cannot be read shows everyone in the sprites' own colours: some community patch archives scramble their entries, and Bifrost does not try to undo that.
- **Skill effects.** Effects come from the game's STR effect files. The table in `client/skill-effects.mjs` covers the first and second jobs' skills by hand; for the rest the host looks through the game files for effects and sounds named after each skill (`server/locale/skillfx.mjs`), which finds most of the newest jobs' skills and the sound of many others. Skills the original game draws in its program, which is most of the third jobs', have no file to find: they get the colour of their element on the casting circle and a plain hit. A few effects of that kind (the casting circle, the base level up) are drawn by Bifrost itself. Effect files an archive scrambles are not shown.
- **Status icons.** The pictures of the classic status effects are named in the original program, not in a table. Bifrost finds them by the Korean name of the skill behind each status; a status it finds no picture for (carrying too much, a speed potion) shows as a tile with its initials.
- **Sounds.** Sounds the original game chooses in its program are chosen here by simple rules: a weapon by its kind, a player's voice and the sound of their armour by the first job their job grew from. Status effects (poison, stun) are silent.
- **Display.** The display options draw the game's own art; nothing is repainted. Smoothing sprites 4 times keeps every sprite sixteen times as large in the graphics card's memory, and a sprite too large for that is smoothed less. The glow copies the screen twice for every frame in which an effect plays. Shadows are round and the same for everyone; the game's own shadow sizes for monsters are not read.
- **Portals.** The dots on the map are the portals of the game server's warp scripts. A portal that another script makes (a quest's, an instance's) has no dot until it is in sight, and a server other than Bifrost's own has dots only for portals in sight. Guild flags and a few other things the game draws in its program are not drawn.
- **Not built yet.** Guilds, vending, mail, the cart and the cash shop. Their packets are skipped, so they never end the session.
- **Storages and helpers on another server.** The nine storages and their tabs need Bifrost's own game server, which opens them through a small script (`rathena/npc/bifrost_storage.txt`). On another rAthena the Storage window works with the one storage a Kafra opens, the Trainer and the supply sellers are not there, and a tab of the Skill Tree that is not open yet has its lock without the number of points.
- **The original look.** It covers the windows (their title bar, close button, buttons, tabs, item cells and foot), the box with your character, the menu, the map, the skill bar and the chat, all at the game's own size, which is small on a large screen. The frame of the monster you fight and the status pictures keep Bifrost's own look, and so do the cells of the Skill Tree and the equipment slots. The pictures of the menu's buttons are the newer text-free ones, not the lettered buttons of the old box.
- **Skill areas.** How wide a skill reaches comes from the game server's skill table: the area it strikes around a point, or the square it lays its pieces out in. A skill that lays a shape of its own (Fire Wall, Sanctuary) shows the one cell it is aimed at, and Meteor Storm shows the reach of one meteor.

## Credits and legal

- [rAthena](https://github.com/rathena/rathena) is the game server. Bifrost builds it from source at a pinned commit and does not include it.
- [Korangar](https://github.com/vE5li/korangar)'s `ragnarok-packets` and format crates were the reference for packet layouts and for the RSM 2 model layout.
- `server/vendor/js-lzma.mjs` is Juan Mellado's LZMA decoder, under the MIT licence printed in the file.
- [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) is optional and is installed by the host, not shipped here.

Ragnarok Online is a trademark of Gravity Co., Ltd. Bifrost is not affiliated with or endorsed by Gravity. It contains none of the game's files: you need your own installation, and your use of it is governed by the terms it came with.
