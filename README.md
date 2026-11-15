# Bifrost

Host a Ragnarok Online session for friends. Bifrost is its own browser client for [rAthena](https://github.com/rathena/rathena): it signs players in through a WebSocket bridge, draws Prontera and the characters with WebGL, and reads maps, sprites, icons, music and sounds from the host's existing Ragnarok installation. Players open an invite link and use their rAthena accounts. The repository contains no game assets and the client has no roBrowserLegacy dependency.

## English text

Everything a player reads is English.

- The game's own Lua tables are Korean (CP949). A client that reads them as Latin-1 shows `ÀÀ±Þ Ä¡·á` where the Skill Tree should say "First Aid". Bifrost never reads those tables in the browser. The host builds English tables instead: skill, item, job, map and quest names come from rAthena's databases, descriptions from the English parts of the installed client (`skilldesctable.txt`, the ROenglishRE item info), and client messages from the English message table. The build fails if any Hangul, CJK text or misread Korean is left in them (`npm run audit:locale`).
- Interface text lives in `client/strings.mjs`. NPC dialogue, chat and server messages are English because rAthena sends them that way, and the client reads them as the single-byte code page they use.
- The game server sometimes sends a message by number (for example "Finish what you are doing and try again" when a player clicks a second NPC). The installed client's message table ends at number 1825 and a few of its lines read badly, so `server/locale/server-messages.mjs` holds English for every number rAthena sends, and the client shows all four kinds of numbered message (`0x0291`, `0x07e2`, `0x07e6`, `0x09cd`).
- Map names come from the English client first, then from rAthena's instance database, then from a table of well-known name prefixes. A map that has no name in any of them (about 190 internal event, arena and quest maps that no normal player visits) is shown honestly as "Unnamed map (file name)" instead of an invented name. Item names written as sentences in the rAthena database ("First aid Box") are capitalised like the rest, and the tooltip shows each fact (type, weight, attack) once. Refusals from the login and character servers are explained in words, not as codes.
- A few description lines in the installed English tables were never translated (Korean or Japanese). `server/locale/item-translations.mjs` and `quest-translations.mjs` supply English for them, and the table build stops with a list of ids if it meets any line that has no entry, so no description can lose text silently.
- The game's window frames, buttons and banners have Korean text painted into the bitmaps. The client draws its own windows in CSS and only shows item and skill icon art plus the five text-free HUD button pictures; `client/ui/icons.mjs` refuses any other texture. The icons and the map's textures were checked by eye and by size: every skill and item icon is at most 24×24 pixels, and the only writing in Prontera's textures is Latin script (signposts, a gravestone).
- What a character wears is drawn from sprites named in the client's own Lua tables (`weapontable`, `accname`, `spriterobename`). The host reads them into `appearance.json` (`server/locale/equipment.mjs`); their Korean names are only ever used as file names, never shown.
- `npm run audit:text` fails if the client or server source contains Korean, Chinese or Japanese text or mojibake.

## Run it

On Windows, double-click `start.cmd`. Anywhere else, run:

```sh
npm start
```

That is the whole routine. The first time, it installs the dependencies and asks where Ragnarok Online is (the folder that contains `data.grf`), then remembers the answer in `.bifrost/config.json`. Every start after that needs no options. It checks what it needs and lists everything that is missing in one go, starts Docker Desktop for you if it is stopped, picks a free port if 8099 is taken, and opens your browser on the invite link.

You need Docker, Node 22.12+, and Go 1.24+ (Go is only used to build the bridge, once; `npm start` does that for you). There is nothing else to install: the client is plain JavaScript with no build step. The first start also builds the rAthena game server from source, which takes 5 to 10 minutes; later starts take a few seconds.

**Players create their own account.** On the sign-in screen they choose "Create an account", pick a name of 6 to 21 letters or digits, a password of at least 6 characters and a character sex, and they are in. No command is needed on the host. Only people with your invite link can reach the sign-in screen. `npm run account -- PlayerName` still creates an account from the command line if you prefer.

In the game, click the ground (or the map in the top right corner) to walk. The cell under the pointer is outlined, green where the character can stand, and the cell it sets out for flashes. The server walks at most seventeen steps at a time, so a click further off is walked in legs, round whatever is in the way. Right-drag turns the camera and the wheel zooms. Enter opens chat. Alt+E, Alt+Q, Alt+A, Alt+S, Alt+U, Alt+Z and Alt+O open the Inventory, Equipment, Status, Skill Tree, Quest Log, Party and Options windows, and the buttons on the left do the same. Esc closes the window on top. Click an NPC to talk to it. Double-click an item to use or equip it; right-click it for everything else you can do with it.

Click a monster to fight it: the character walks into reach and keeps attacking until the monster is dead or you click somewhere else. Damage, misses and healing float up as numbers, a hurt monster shows a health bar, and a monster's name appears when the pointer is on it. Skills show the game's own effects (Fire Bolt's fire, Storm Gust's blizzard, Heal's light), spells with a cast time draw a circle in their element's colour under the caster, and characters wear their weapons, shields, headgear and garments. Click something a monster dropped to walk over and pick it up; drag an item from the inventory onto the ground, or right-click it, to drop it. Insert sits down and stands up (a Novice needs Basic Skill level 3 first, and the chat says so). If the character dies, a window offers the way back to the save point.

**The skill bar** at the bottom holds nine skills or items a row, in four rows (the arrow switches rows). Drag a skill from the Skill Tree or an item from the inventory onto it, and press F1 to F9 or click a slot to use it. A skill that needs a target waits for your next click, and Esc cancels. Right-click a slot to empty it. The server keeps the bar with the character.

**Sound.** Each map plays its own music and its own background sounds (birds, a brook, a church bell near where they are). Monsters make the sounds their animations name, weapons sound like what they are when swung and when they land, skills have their sounds, and players cry out when hurt or falling. Things further from your character are quieter, and things to its left on screen come from the left. The Options window (the ⚙ button, Alt+O) sets how loud everything, the music and the effects are, or mutes them; the browser remembers it. Sound starts with your first click or key press, because browsers do not let a page make noise before that.

**Display.** The game's art is small: a character is about 40 by 90 pixels and most textures are 256 a side, on screens that show each of those pixels several times over. Bifrost draws the same art with more care. The ground and the walls stay sharp into the distance and at a slant. Sprites keep crisp pixels at any zoom instead of going soft. Leaves, fences and railings have smooth edges without the dark rim their cut-out pictures used to get. Everyone has a soft shadow on the ground, and the light of a skill effect spills over what is around it. The Options window switches each of these, and has one more that is off to begin with: **Smooth sprite edges**, 2 or 4 times, redraws every sprite larger with its stair-steps turned into slopes, which suits a large screen or a close camera. It changes the look of the pixel art, so try it and see.

**Buffs and whispers.** The status effects on your character (Blessing, Increase AGI, being poisoned) show under the map as the game's own small pictures, each with the time it has left; hold the pointer on one to read what it is. To whisper, type `/w Name` and your message (`/w "Two Words" hello` for a name of several words), or right-click a player and choose Whisper. Whispers are pink, have their own Private tab, and clicking one answers it. Tab in the chat box goes round Say, Party and the last player you whispered with.

**Storage.** A Kafra's "Use Storage" opens the Storage window. Double-click or drag an item to take it out; double-click or drag one from your bag to put it in. The window has a search box and can show the items as stored, by name or by kind. Every account has nine storages on Bifrost's own game server (the tabs 1 to 9; they open in any town). **Tidy all** carries everything from the later storages into the earlier ones, so the first fill up and the last end up empty: it takes the items through your bag, as much as it can carry at a time, and tells you if the bag is too full to go on. Start Bifrost with `BIFROST_STORAGES=5` (any number from 1 to 50) in the environment to have another number of storages.

**Shops, trading and parties.** Click a shop NPC to buy (pick goods into a basket) or sell (pick items from your bag). Right-click another player to ask them to trade or to join your party. In a trade, drag items into your side or double-click them in the inventory, type the Zeny you offer, click Ready, and once both sides are ready, Trade. The Party window forms a party, invites players by name and shows each member's health and map. Start a chat line with `%`, or switch the chat to Party (Tab), to talk to the party.

Options go after `--`, for example `npm start -- --share`:

- `--share` opens a public link for friends through Cloudflare Tunnel (install `cloudflared` first). The link stops working when you stop Bifrost.
- `--assets <folder>` points at a different Ragnarok folder and remembers it.
- `--port <number>` chooses the local port, `--no-open` keeps the browser closed, `--help` lists them.

Press Ctrl+C to stop. The game server keeps running in Docker, with its database; stop it with `docker compose down`. `npm run host` is the same launcher under its old name.

## Sharper map textures

The host can have the textures of the ground and the buildings redrawn larger by an image upscaler, once, and Bifrost then gives those to players in place of the game's own. This is the one thing that adds detail that is not in the game files; everything under Display above only draws what is there more carefully.

The upscaler is [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN/releases), which is not part of Bifrost: download `realesrgan-ncnn-vulkan` from its releases page and unpack it anywhere. It needs a graphics card with Vulkan. Then:

```sh
npm run upscale -- --maps prontera,izlude,prt_fild08 --tool <the folder you unpacked>/realesrgan-ncnn-vulkan
```

Name the maps by their file names (the name on the map window). A town has about two hundred textures (Prontera: 218), and how long they take depends on the graphics card; `--all` does every map in the game files, which is a great many textures, so start with the maps you play on. `--tool` can be left out when the program is on the PATH or named in `BIFROST_UPSCALER`. The textures come out twice as large each way (`--scale 4` for four times, which a whole town of is a lot for a graphics card to hold) and are kept in `.bifrost/hd`; a second run only makes what is missing, and deleting the folder undoes it all. Start Bifrost again afterwards. Players get the sharper textures unless they switch **Sharper map textures** off in Options.

Bifrost prepares each texture for the upscaler and finishes it afterwards (`server/hd.mjs`): the holes of cut-out textures are filled with the colour of their edges and put back afterwards, so that no dark rim is drawn round every leaf; each picture gets a border that continues it from its opposite side, so that ground textures laid side by side show no seam; and the upscaler's four-times pictures are brought down to the size asked for.

## Build and verify

```sh
npm ci
npm run build
npm test
docker compose up -d --build --wait --wait-timeout 180
npm run test:rathena
docker compose down
```

`npm run build` compiles the Go bridge. `npm test` runs the source text audit and covers the login codec, the packet decoders, the format parsers, the asset server, the locale tables and the bridge. The login codec is checked against bytes written by Korangar's `ragnarok-packets` and against a login reply captured from a real rAthena (`client/test/fixtures`). The combat decoders are checked against a fight recorded from a real rAthena (two Porings, a drop, picking it up); the shop, trade, party, skill bar, whisper, status and storage packets against rAthena's own structs. The sound rules are checked with stand-ins for the browser's audio parts, and every sound file the client names is checked against a real installation when `BIFROST_GAME_ASSETS` is set. The rAthena test creates accounts in the running Compose database and signs them in through the real bridge. It checks that a second player sees the first one walk, has a character fight a Poring to the death, and has two characters buy Apples from an NPC shop, trade them for Zeny and form a party that they talk in. Two more whisper to each other while one of them fills two storages and has them tidied into the first, and one is sent on a walk and stopped half way, to check that the server has it on the cell the client worked out.

The client ends the session when the server sends a packet whose length it does not know, so it has to know the length of every packet rAthena can send, including the many it only skips. `node scripts/packet-lengths.mjs <folder> --write` works those lengths out from rAthena's own headers (`packets.hpp`, `packets_struct.hpp` and `mmo.hpp` of the commit that `rathena/Dockerfile` pins) and adds the missing ones to `client/skipped-packets.mjs`. Run it again after changing the rAthena commit or `PACKETVER`.

Tests that read real game files skip themselves unless `BIFROST_GAME_ASSETS` points at an installation. The texture upscaling is tested with a stand-in for Real-ESRGAN that only enlarges, which checks everything Bifrost does round the program but not the program itself.

## How it fits together

- `server/` runs on the host. `grf.mjs` and `assets.mjs` read GRF 2.0 archives (zlib and raw LZMA) and loose files in DATA.INI order and decode the Korean file names. `web.mjs` serves the client, the game resources and the locale tables to holders of the invite token. `locale/` builds the English tables and `lua/` reads the compiled Lua 5.0 and 5.1 data files they need.
- `server/mapcache.mjs` reads rAthena's map cache: the server's own idea of which cells can be walked on. A player's installation can be newer than the files that cache was made from (in Prontera the two differ by two cells at the flower beds), and the server plans every walk on its cache, so the client asks the host for the server's cells and plans on those.
- `server/hd.mjs` makes and lists the sharper map textures (see above), and `server/png.mjs` reads and writes the PNG files it passes to the upscaler and keeps. `web.mjs` gives a sharper texture to a client that asks for the game's file with `?hd=1`.
- `host/` is the Go bridge. Browsers cannot open TCP sockets, so it relays binary WebSocket messages to the three allowlisted rAthena ports and forwards every other request to the web server.
- `client/` is the browser application. `login-codec.mjs`, `protocol.mjs`, `map-events.mjs` and `session.mjs` speak the rAthena packets; `formats/` parses GND, GAT, RSW, RSM, SPR, ACT and image files; `render/` draws the world; `ui/` holds the windows; `state.mjs` keeps what the player can see; `controls.mjs` turns clicks and keys into walking, fighting, picking up and aiming skills; `render/effects.mjs` plays the STR effect files and `render/glow.mjs` adds their glow; `display.mjs` keeps the Options window's display choices, `formats/scale2x.mjs` smooths sprites and `formats/edges.mjs` takes the dark rim off cut-out textures; `audio.mjs` plays sounds and music, and `sounds.mjs` and `skill-effects.mjs` say which file goes with what. rAthena only lets a character act on what is within reach and does not walk it there, so the controls walk first and act on arrival. `pathfinding.mjs` is rAthena's own path search, line for line, with its limits (seventeen steps; beyond fourteen only along a clear straight line): a character on screen that walked any other route, however sensible, would be somewhere the server does not have it, and the next click would pull it back.
- The Compose configuration sets what the client expects: `PACKETVER 20220406`, character PINs off and packet obfuscation off.

To run the bridge against an existing compatible rAthena instead of the Compose stack, build Bifrost and start `host/bin/bifrost-host -listen 127.0.0.1:8099 -web-upstream 127.0.0.1:<web port>`, with the login, character and map servers on ports 6900, 6121 and 5121.

## Limits

- Maps are drawn from GND, RSW and RSM files (1.x, 2.2 and 2.3), with their water. Models that move (a windmill's sails, flowing textures) stand still in their rest pose, and sound is not placed in three dimensions beyond left and right.
- Dyed hair and clothes are drawn with the game's palette files. An installation whose palettes cannot be read shows everyone in the sprites' own colours: some community patch archives scramble their entries, and Bifrost does not try to undo that.
- Skill effects come from the game's STR effect files. The table in `client/skill-effects.mjs` covers the first and second jobs' skills by hand; for the rest the host looks through the game files for effects and sounds named after each skill (`server/locale/skillfx.mjs`), which finds most of the newest jobs' skills and the sound of many others. Skills the original game draws in its program, which is most of the third jobs', have no file to find: they get the colour of their element on the casting circle and a plain hit. A few effects of that kind (the casting circle, the base level up) are drawn by Bifrost itself. The archive scrambles a few effect files, and those are not shown.
- The pictures of the classic status effects are named in the original program, not in a table. Bifrost finds them by the Korean name of the skill behind each status; a status it finds no picture for (carrying too much, a speed potion) shows as a tile with its initials.
- Sounds the original game chooses in its program are chosen here by simple rules: a weapon by its kind, a player's voice and the sound of their armour by the first job their job grew from. Status effects (poison, stun) are silent.
- The display options draw the game's own art; nothing is repainted. Smoothing sprites 4 times keeps every sprite sixteen times as large in the graphics card's memory, and a sprite too large for that is smoothed less. The glow copies the screen twice for every frame in which an effect plays. Shadows are round and the same for everyone; the game's own shadow sizes for monsters are not read.
- Guilds, vending, mail, the cart and the cash shop are not built yet. Their packets are skipped, so they never end the session.
- The nine storages and their tabs need Bifrost's own game server, which opens them through a small script (`rathena/npc/bifrost_storage.txt`). On another rAthena the Storage window works with the one storage a Kafra opens.
