# Should Bifrost run its own game server?

Status: proposal, 14 November 2026. Research and design only; no client, host or server code changes.

## Summary

- **Recommendation: stay on rAthena for playing, and build the new server as a separate, time-boxed vertical slice.** Do not adopt an existing rewrite: none is near parity. Spend the slice's first week checking goAthena, a new Go rewrite, against Bifrost's live tests. Decide after the slice whether to continue (section 8).
- **The wire protocol is the easy part.** The client already speaks it, and a new server can be checked byte for byte against bytes captured from rAthena.
- **The game rules are the hard part.** At the pinned commit, Renewal has 1,635 skills, 1,018 status effects, 2,675 monsters and 29,356 items. The default NPC load is 835 script files (722,420 lines) that call 350 different script commands. rAthena's map server alone is about 299,000 lines of C++.
- **Effort:** the vertical slice is about 3 months full-time for one developer (6 to 8 months at 15 hours a week). A "classic" game that a group of friends can level through to second jobs is another 12 to 18 months. Full Renewal parity is several person-years and a moving target.
- **What a new server buys first:** no Docker, no MariaDB and no 5 to 10 minute C++ build. It also lets Bifrost send English text instead of message numbers and extend the protocol where the original client's limits no longer apply. Most game-rule caps (rates, stat caps, view range) are already settings in rAthena, so they are not on their own a reason to rewrite.

## 1. How Bifrost talks to rAthena today

```
browser client ──wss /ws?to=127.0.0.1:6900&token=…──► Go bridge (host/) ──TCP──► rAthena login  :6900
   client/session.mjs                                 allowlist + token          rAthena char   :6121
                                                      never parses packets       rAthena map    :5121
                                                                                        │
                                                                                 MariaDB (compose "db")
```

- [rathena/Dockerfile](../rathena/Dockerfile) builds rAthena commit `1ca3e7700939ea40120cb51a777f8681ba5e84ae` (10 November 2026) with `--enable-packetver=20220406` and packet obfuscation turned off. The build runs in Docker next to a MariaDB 11.4 that loads `sql-files/main.sql`. [compose.yml](../compose.yml) publishes the three ports on loopback only.
- [rathena/start.sh](../rathena/start.sh) sets the start point (`prontera,155,185`), turns off character PINs and turns on self-registration (`new_account: yes`, the `_M`/`_F` name suffix).
- The bridge ([host/internal/bridge/bridge.go](../host/internal/bridge/bridge.go)) relays bytes between one WebSocket and one TCP socket. Its default allowlist is `127.0.0.1:6900,127.0.0.1:6121,127.0.0.1:5121`.
- The client ([client/session.mjs](../client/session.mjs)) always dials `127.0.0.1:6900`. It then follows the addresses that the server sends: the char server from the login reply `0x0ac4`, the map server from `0x0ac5`. A replacement must advertise addresses on the bridge's allowlist.
- On the wire: the client sends 45 packet types ([client/protocol.mjs](../client/protocol.mjs), [client/login-codec.mjs](../client/login-codec.mjs)). It turns about 100 server packet types into events ([client/map-events.mjs](../client/map-events.mjs)) and skips 1,126 more by their length ([client/skipped-packets.mjs](../client/skipped-packets.mjs)). The layouts follow rAthena's `packets_struct.hpp` and Korangar's `ragnarok-packets`. `client/test/fixtures/` holds bytes captured from a real rAthena: a login reply, a map login and a fight.

The connection is more than the wire. These are the other things that tie Bifrost to rAthena. A replacement must provide each of them, or the tests and tools must change:

| Coupling | Where |
|---|---|
| Test and command-line accounts are SQL inserts into rAthena's `login` table, sent through `docker compose exec db mariadb` | [scripts/account.mjs](../scripts/account.mjs) |
| The live tests use GM commands `@monster`, `@warp`, `@zeny`, `@allskill` and account group 99 | [client/test/rathena.test.mjs](../client/test/rathena.test.mjs) |
| The shop test buys Apples (item 512) from `Fruit Gardener#prt` at `prontera,104,49`, a `shop` line in rAthena's `npc/merchants/shops.txt` | same |
| Players register with rAthena's `_M`/`_F` suffix convention | [client/accounts.mjs](../client/accounts.mjs) |
| Numbered server messages (`0x0291`, `0x07e2`, `0x07e6`, `0x09cd`) are turned into English by a table of rAthena's numbers | [server/locale/server-messages.mjs](../server/locale/server-messages.mjs) |
| Skill, item, job, map and quest names come from rAthena's YAML databases | `server/locale/` |
| NPC dialogue is English because rAthena's scripts are English (about 301,000 `mes` lines) | rAthena `npc/` |

## 2. Existing rewrites

Checked on GitHub on 14 November 2026, from repository metadata, source trees, READMEs and issues. None of these projects was run. Feature claims marked "README" are each project's own claims.

| Project | Language, licence | Activity | Protocol | How far it got | Reuse of rAthena data |
|---|---|---|---|---|---|
| [nmeylan/rust-ro](https://github.com/nmeylan/rust-ro) | Rust, MIT, 210 stars | Aug 2021 → Oct 2026, 971 commits, mostly one author | Official client, PACKETVER 20120307, pre-renewal only | Login, characters, movement, warps, monster spawn and death, drops, EXP, stats, basic attack and items work. Its skill progress page shows 689 of 1,440 skill tests passing. In 2024 the only NPCs working were warper, shop and stylist. Issue #3 lists most script functions (Kafra, healer, jobs) as not done | rAthena schema ported to PostgreSQL. It loads rAthena's `npc/` files and runs item scripts in its own VM ([rathena-script-lang-interpreter](https://github.com/nmeylan/rathena-script-lang-interpreter)). The author is now writing his own client |
| [bouroo/goAthena](https://github.com/bouroo/goAthena) | Go, GPL-3.0, 0 stars | Jul 2026 → Nov 2026, 458 commits | Official client, PACKETVER 20250604. Packet tables are generated from rAthena source for each version | README: milestones M0–M7 done (login, characters, map entry, moving, sitting, attacking, pick-up, warps, healing, respawn). The script VM is partial. "Not yet a drop-in rAthena replacement" | README: rAthena schema and YAML databases work as they are. Has its own Go lexer, parser and VM for the script language |
| [PallasSoftware/pAthena](https://github.com/PallasSoftware/pAthena) | C#, GPL-3.0, 4 stars | Jan 2026 → Nov 2026, 84 commits | Official client, **PACKETVER 20220406**, the same as Bifrost | README: an "early-game vertical slice" (login, characters, map, first NPC scripts, quests, monsters, Renewal basic combat, inventory, EXP, warps). Movement and pathfinding are not yet reliable | A build-time importer parses rAthena scripts and YAML at a pinned commit and turns them into C# |
| [EndurnyrProject/aesir](https://github.com/EndurnyrProject/aesir) | Elixir, MIT, 35 stars | Jun 2025 → Nov 2026, 2,405 commits | Started on the official protocol. In June 2026 it moved to Protobuf over QUIC with its own Rust client | README: Renewal and pre-renewal, rAthena formulas | Turns rAthena NPC and item scripts into Elixir modules (1,959), then edits them by hand. Will not stay rAthena-database compatible |
| [lxsmnsyc/wathena](https://github.com/lxsmnsyc/wathena) | Go + TypeScript, GPL-3.0+, 2 stars | Sep 2026 → Nov 2026, 316 commits | Its own protobuf protocol and browser client. The official client is an explicit non-goal | v0.1.0. Places 4,982 of 15,337 rAthena NPC lines | Converts rAthena scripts and data to Lua and YAML |
| [Doddler/RagnarokRebuildTcp](https://github.com/Doddler/RagnarokRebuildTcp) | C# + Unity, non-commercial licence, 321 stars | Aug 2021 → Oct 2026 | Its own WebSocket protocol and Unity client | A playable game in the style of Ragnarok | None: its own data and its own script language. In issue #20 the author explains that rAthena compatibility would mean redoing all network code |

Older attempts all stopped early: aliter (Erlang, 2009–2012), zeus-server (Go, 2016), JRagnarok (Java, 2016–2017), node-ro (Node, 2016), romulus (Go, 2022, gets as far as ping) and rust-athena (login and char only). jAthena is the Japanese Athena in C, not a Java port. Hercules, brAthena and Cronus are forks of the same C code. Not verified: Horizon (its repository is gone) and Helios (SourceForge).

Pieces that could help:
- Korangar's `ragnarok-packets` (MIT) reads and writes packets for PACKETVER 20220406, but covers only about 44 client and 128 server packets, and only in Rust.
- [lenaxia/rathena-client](https://github.com/lenaxia/rathena-client) (Go, Apache-2.0) has 281 server and 152 client packet layouts generated from rAthena's source. It is written for a client, but the layouts are a useful cross-check for a Go server.
- [nmeylan's ANTLR grammar](https://github.com/nmeylan/rathena-script-lang-interpreter/blob/master/RathenaScriptLang.g4) (405 lines) is the only published grammar for the script language. It has no licence file, so read it as a reference but do not copy it.

What the survey shows:
- No rewrite that speaks the official protocol is close to parity. The most mature, rust-ro, has five years and 971 commits behind it and still has half its skill tests and most NPCs to go.
- They all get stuck in the same places: script commands, skills and battle formulas.
- The newer projects that went furthest with content (Aesir, wAthena, RagnarokRebuild) left the official protocol for their own protocol and client.
- goAthena is the closest to the architecture proposed below (Go, GPL-3.0, rAthena data unchanged). It is four months old with one author and targets a different PACKETVER, so adopting it now would mean depending on its direction. Checking it for a week is cheap (section 6, S−1).

## 3. How big rAthena's game rules are

Measured on the pinned commit in Renewal mode, which is what the Dockerfile builds (`src/config/renewal.hpp` defines `RENEWAL`). The method is in the appendix.

| What | Renewal | Pre-renewal | Where |
|---|---:|---:|---|
| Skills | 1,635 | 1,228 | `db/re/skill_db.yml` |
| Status effects | 1,018 (1,026 in the C++ enum) | 699 | `db/re/status.yml`, `src/map/status.hpp` |
| Monsters | 2,675 | 1,004 | `db/re/mob_db.yml` |
| Monster skill rows | 14,514 | 5,494 | `db/re/mob_skill_db.txt` |
| Items (equipment / usable / other) | 29,356 (12,982 / 6,415 / 9,959) | 6,169 | `db/re/item_db_*.yml` |
| Items with a script | 20,037 (242 `bonus` types) | | same, `script_constants.hpp` |
| Quests | 4,821 | 2,879 | `db/re/quest_db.yml` |
| Maps in the index | 1,295 | | `db/map_index.txt` |
| YAML database files | 181 | | `db/` |

| NPC scripts | Count |
|---|---:|
| `.txt` files under `npc/` (all, including custom and test) | 1,138 files, 808,716 lines |
| Loaded by the Renewal default (`npc/re/scripts_main.conf` and its imports) | 835 files, 722,420 lines |
| Definitions in the default load: `script` / `duplicate` | 9,184 / 10,507 |
| Definitions in the default load: `warp` + `warp2` / `shop` + `marketshop` | 4,092 / 347 |
| Definitions in the default load: `monster` + `boss_monster` spawn lines | 3,673 |
| Script commands defined in `src/map/script.cpp` | 671 |
| Script commands used by the default load | 350. The top 20 make 89.5 % of call sites, the top 50 97.3 %, the top 100 99.3 % |
| Prontera alone | 85 scripts, 36 duplicates, 12 shops, 23 warps in 75 files, using 81 commands |
| `prt_fild08` (the Poring field) | 26 spawn lines, 4 scripts, 15 commands |
| Script constants exported from C++ | 10,710 |
| GM `@commands` | 300 |
| Map server source (`src/map`) | 298,547 lines (`script.cpp` 28.7k, `clif.cpp` 25.9k, `status.cpp` 16.5k, `skill.cpp` 16.3k, `pc.cpp` 16.2k, `battle.cpp` 9.2k, `mob.cpp` 7.4k) |
| Char / login / common source | 16,505 / 4,557 / 19,772 lines |

The most used commands, in order: `mes`, `next`, `close`, `end`, `set`, `cutin`, `select`, `instance_npcname`, `npctalk`, `strcharinfo`, `monster`, `donpcevent`, `disablenpc`, `countitem`, `emotion`, `close2`, `delitem`, `mapannounce`, `warp`, `setquest`.

Two things in these numbers matter for planning. First, the slice needs no script interpreter: shops, warps and monster spawns are declarative one-line definitions. Second, the coverage curve is steep but long. A small command set covers most call sites, but one NPC fails if any one of its commands is missing.

### The NPC script language

There is no formal grammar. The specification is `doc/script_commands.txt` (11,801 lines) together with the parser in `script.cpp`. An interpreter needs these parts:

- **Top-level definitions, separated by tabs.** These are `map,x,y,dir<TAB>script<TAB>Name#tag::Unique<TAB>sprite,{…}`, floating `-` NPCs, `function<TAB>script<TAB>Name<TAB>{…}` global functions, `duplicate(Name)`, `shop`/`cashshop`/`itemshop`/`pointshop`/`marketshop`, `warp`/`warp2`, `monster`/`boss_monster` and `mapflag`. Touch areas are written as `sprite,xs,ys,{`.
- **A C-like body.** This includes `if/else`, `for`, `while`, `do…while`, `switch/case` with fall-through, `goto` with labels, `callsub`, `callfunc` with `getarg`, local `function` declarations, `return` and `end`. Expressions use C precedence, the ternary operator, `++`/`--`, compound assignment and string `+`. A command can be called as `cmd a, b;` or as `cmd(a, b)`.
- **Variable scope set by a sigil.** No sigil is a permanent character variable. `@` is a temporary character variable, `$` a permanent global, `$@` a temporary global, `.` belongs to the NPC, `.@` to the function call, `'` to the instance, `#` to the account and `##` is a global account variable. A trailing `$` makes the variable a string. Arrays are sparse and indexed by `[i]`. Permanent variables are SQL rows (`char_reg_num`, `mapreg`, …).
- **Coroutines.** A script that runs for a player stops at `next`, `select`, `menu`, `input`, `sleep2` and `progressbar`. It continues when the client answers. Each player has at most one attached script. Scripts without a player run from timers and events.
- **Events.** Labels such as `OnInit`, `OnTimer<ms>`, `OnTouch`, `OnPCLoginEvent`, `OnClock<hhmm>` and `OnMyMobDead` are called by name, also from other NPCs (`donpcevent "NPC::OnLabel"`). In the npc folder, `OnTimer` labels appear 4,064 times, `OnTouch` 1,822 times and `OnInit` 1,533 times.
- **Constants.** These are the 10,710 constants exported in `script_constants.hpp` plus ones registered from the databases. Their values come from C++ enums, so they cannot be read from the header alone. The plan is to dump them once from a compiled rAthena (section 4).
- **The same language in the item database.** Item scripts such as `itemheal rand(45,65),0;` and `bonus bStr,1;` run through the same engine, so the engine is needed for items, not only NPCs.
- **Not needed by default content:** `query_sql`. It appears only in three files under `npc/custom/`, and none of them is in the default load.

rAthena's own script tests (`npc/test/ci`) are tiny (74 lines), so a conformance suite would have to be built. The best oracle is rAthena itself: run the same NPC conversation on both servers and compare the packets.

## 4. Proposed architecture

**Language: Go.** Bifrost already builds and tests Go for the bridge (`go -C host test ./...`), and Go cross-compiles to one static Windows binary without cgo. The runner-up is Node: it would share packet code with the client, and generator functions suit suspendable scripts. Two things count against it: it has no static types for a code base that will model more than a thousand skills, and the repository's rule is plain JavaScript with no build step. Rust makes sense only if Bifrost adopts an existing Rust server, which section 2 advises against. The repository has also just removed its Rust/wasm code and the nightly toolchain that came with it.

**Process layout.** Use one binary, `bifrost-game`, at `host/cmd/bifrost-game`, with packages under `host/internal/game/`. It contains the login, char and map services in one process and keeps the three loopback TCP ports 6900, 6121 and 5121. The bridge, its allowlist and the client then work without changes, and the official Windows client can connect too, which is useful for comparisons. Later, the bridge can host the game in-process and skip the TCP hop.

**Simulation.** Use one goroutine for the whole world: a timer heap and a 50 ms tick, the same single-threaded model as rAthena. Network goroutines decode packets into commands for the world goroutine and write encoded replies from per-session queues. This makes the game state lock-free and repeatable, which helps tests. Split it per map only if profiling ever shows a need; at friends scale it will not.

**Persistence: SQLite** (`modernc.org/sqlite`, pure Go) in `.bifrost/game.db`, using **rAthena's table and column names** for the subset in use (`login`, `char`, `inventory`, `skill`, `hotkey`, `char_reg_num`/`char_reg_str`, `mapreg`, `party`, …; rAthena has 56 tables). Then:
1. `scripts/account.mjs` keeps the same SQL and only changes who runs it.
2. A one-way importer can copy a group's characters from the rAthena MariaDB into SQLite and back, so changing servers never costs a save.
3. rAthena's schema already records what must be kept.

Trades, shop purchases and drops are written straight away, so a crash cannot duplicate items. Everything else is saved on logout, on map change and by autosave.

**Reuse rAthena's data unchanged.** Fetch the same pinned rAthena commit at setup, the way the Dockerfile does. Do not copy it into the repository: that keeps rAthena's GPL-3.0 data separate, and an update stays a one-line pin bump.

- YAML databases are read as rAthena reads them: `Header`/`Body`/`Footer` with `Imports`, `Mode: Renewal`, and `db/import/` overrides.
- Walkable cells come from `db/re/map_cache.dat` (zlib grids, one per map). The server does not need the GRF.
- `conf/battle/*.conf` supplies the default rates and caps. Bifrost's own settings override them.
- NPC scripts: from the first day, **parse every file in the default load** and spawn every NPC, shop, warp and monster. An NPC whose script uses a command the engine does not have yet still appears and can be clicked. It says "This NPC is not available on Bifrost's server yet." and the missing command is logged. A `bifrost-game scripts --report` command prints the parse coverage and the per-map run coverage. CI fails if any default file stops parsing.
- Script constants: a small generator built in the existing Docker build stage includes `script_constants.hpp` and writes every name and value to a data file. This is the one place where rAthena's C++ is compiled, and only to read values.

**Script engine.** A parser builds an AST, which is compiled to bytecode for a stack VM. A paused script is a VM frame kept on the player or the NPC, not a goroutine, so it runs on the world goroutine like everything else. Built-in commands are Go functions registered with rAthena's argument signatures (`"sii?"`), so argument checks follow rAthena.

**Protocol.** Keep PACKETVER 20220406 as the baseline, so the client works with both servers. Bifrost-only additions go in a reserved packet range and are used only after the server announces them, so the client still works with rAthena (section 5).

**Licence.** Reading rAthena's data files at run time does not copy rAthena's code. Porting its formulas from `battle.cpp`, `status.cpp` or `skill.cpp`, which parity needs, makes the server a derived work of a GPL-3.0 program. The repository has no licence file yet (see the open questions).

## 5. Which limits it could lift

There are three kinds of limit. **Settings** are already configurable in rAthena, so a rewrite gains nothing. **Server caps** are compiled into rAthena and its database, so a new server can lift them freely. **Protocol limits** are fixed-width fields in the original packets, so only Bifrost's own client, through extension packets, can go past them.

| Limit | Today | Kind | Lift with |
|---|---|---|---|
| EXP and drop rates, stat cap (99 / 130), ASPD cap (190 / 193), view range (14 cells) | `conf/battle` | Setting | rAthena `conf/import`, today |
| Base level cap 275, party size 12, storage 600, inventory 100 + expansion, character slots 15 | `mmo.hpp`, `map.hpp` | Server cap | A new server. The Bifrost client already draws lists of any length; the official client may not |
| Stack size 30,000 | `MAX_AMOUNT`, and the count is `int16` in item packets | Protocol | Extension packets |
| Names 23 bytes, map names 15 | 24- and 16-byte fields in many packets | Protocol | Extension packets |
| Text in a single-byte code page | The packets do not say the encoding | Protocol | UTF-8 agreed at login (both ends are Bifrost's) |
| Numbered client messages | `0x0291` and the others refer to the client's message table | Protocol | Send English text instead; [server/locale/server-messages.mjs](../server/locale/server-messages.mjs) becomes unnecessary |
| Map coordinates 0 to 1023 | 10-bit packed positions | Protocol | Extension packets, plus map files larger than the current ones |
| Packet size 65,535 bytes, Zeny about 2.1 billion | `u16` length, `int32` fields | Protocol | Extension framing and fields |
| Hotkeys 38 per bar | `MAX_HOTKEYS_PACKET` | Protocol | Extension packets |

Speed is not on the list. rAthena is fast enough for thousands of players. The "faster" that friends will notice is start-up: no Docker Desktop, no MariaDB, and no first build of 5 to 10 minutes.

## 6. The first vertical slice

**In scope:** sign-in (including `_M`/`_F` registration), the character list and creation, one map (`prontera`, with `prt_fild08` as the stretch goal), walking seen by other players, local chat, melee combat against Porings (1002) with EXP, drops, pick-up and level up, and NPC shops (`shop` and `marketshop` lines). It also covers the GM commands the tests use (`@monster`, `@warp`, `@zeny`) with account groups, and SQLite persistence.

**Out of scope:** skills beyond Basic Skill, script execution (NPCs say the English "not available yet" line), trading, parties, storage and other maps.

**Packets.** The slice uses about 15 client packet types and about 35 server packet types:

| Phase | Client → server | Server → client |
|---|---|---|
| Login | `0x0064` | `0x0ac4`, `0x0081`, `0x083e` |
| Characters | `0x0065`, `0x0a39`, `0x0066`, `0x0187` | account id, `0x082d`, `0x006b`, `0x08b9`, `0x0b6f`, `0x006e`, `0x0ac5` |
| Enter map | `0x0436`, `0x007d`, `0x0360` | `0x02eb`, `0x0091`, `0x00bd`, `0x00b0`/`0x00b1`/`0x0acb`/`0x0141`, `0x0b08`/`0x0b09`/`0x0b0b`, `0x010f`, `0x0b20` |
| World | `0x035f`, `0x00f3`, `0x088a` | `0x0087`, `0x0086`, `0x0088`, `0x09fd`/`0x09fe`/`0x09ff`, `0x0080`, `0x008d`, `0x008e`, `0x0a30` |
| Combat | `0x0437`, `0x0362`, `0x00b2` | `0x08c8`, `0x0977`, `0x0139`, `0x013a`, `0x0add`, `0x00a1`, `0x0b41`, `0x0acc`, `0x019b` |
| Shops | `0x0090`, `0x00c5`, `0x00c8`, `0x00c9`, `0x09d4` | `0x00c4`, `0x0b77`, `0x00c7`, `0x00ca`, `0x00cb` |

**Milestones.** Each one ends with a passing test:

| | Milestone | Exit test | Weeks |
|---|---|---|---:|
| S−1 | Check goAthena: build it for PACKETVER 20220406 and point live test 1 at it | A written result. If the test passes and the code is sound, build S0–S5 as a fork of goAthena or as contributions to it, instead of from scratch | 1 |
| S0 | Packet codecs for the table above | A Go test writes each server packet to a fixture, and a Node test decodes it with the client's own decoder. The login and map-login bytes match `client/test/fixtures/` field by field (ids and ticks masked) | 1 |
| S1 | Login and char services, SQLite, `account.mjs` executor switch | `npm run test:e2e` style sign-in, plus character creation with rAthena's start stats and items | 1 |
| S2 | Data loaders: YAML databases, `map_cache.dat`, headers of all 835 NPC files, constants dump | The parse report shows 100 % of the default files parsed | 1.5 |
| S3 | World: grid, 14-cell areas, rAthena's path rules and walk timing, spawn and vanish, chat, names | Live test 1 ("signs in two accounts and relays movement") | 1.5 |
| S4 | Monsters and melee: spawn lines, respawn, basic AI modes, Renewal hit, flee, crit, ATK and DEF, size and element tables, ASPD, death, EXP with level penalty, drops, pick-up, level up | Live test 2 ("fight it to the death") | 3.5 |
| S5 | Shops and GM commands | The shop half of live test 3 | 2 |
| | Persistence hardening, CI job, write-up of the measured effort | All of the above in CI | 1 |
| | **Total** | | **≈ 12.5** |

Optional S6, 3 to 4 weeks: the script VM core with the top 20 commands. That covers about 90 % of call sites and lets most dialogue-only NPCs talk.

### Running the existing live tests against it

[client/test/rathena.test.mjs](../client/test/rathena.test.mjs) already exercises the full stack through the real bridge, so it is the acceptance test. The changes it needs belong to the implementation work; this plan makes none of them:

1. Start `bifrost-game` instead of `docker compose up`. It listens on the same three loopback ports, so the bridge's default allowlist and the client's `127.0.0.1:6900` stay as they are.
2. Give `scripts/account.mjs` a backend switch, for example `BIFROST_BACKEND=game`. With it set, the same `INSERT INTO login …` and `UPDATE login SET group_id …` statements run against `.bifrost/game.db` through `bifrost-game sql` instead of `docker compose exec db mariadb`. The table names match, so the SQL does not change.
3. Run `BIFROST_BACKEND=game npm run test:rathena`. Tests 1 and 2 are the slice's exit criteria. Test 3 bundles shop, trade and party, so either split it into three tests or run only its shop half until trading and parties exist. Rename the file `live.test.mjs` once it covers two servers.
4. Assertions that encode rAthena behaviour and that the new server must reproduce:
   - the map name is `prontera.gat`
   - `@monster 1002 1` puts the Poring next to the character
   - an attack from too far away can get `0x0139` back, and the client then walks closer itself
   - monster health only goes down
   - a dead monster vanishes with reason 1
   - the Fruit Gardener sells item 512

Beyond these tests, add a **differential harness**. A script replays the same client session against rAthena and against `bifrost-game`, then compares the server packets after masking ids, ticks and random rolls. Every new feature first gets a recording from rAthena, then an implementation that matches it.

## 7. Effort

Estimates are for one experienced developer working full-time with AI help.

| Stage | Scope | Estimate |
|---|---|---|
| Vertical slice | Section 6 | ≈ 3 months (6 to 8 months at 15 h/week) |
| Classic play | Novice, first and second jobs to level 99. Towns and fields around Prontera, Payon, Geffen, Morroc, Alberta and Izlude. Kafra storage and teleport, job-change quests, parties and trading. About 250 player skills, about 150 status effects, all monsters with their monster skills, the most used about 100 of 242 item bonus types, cards and refining. The script VM with the 150 most used commands | 12 to 18 months more |
| Full Renewal parity | Third and fourth jobs, all 1,635 skills, instances, War of Emperium, guilds, homunculi, mercenaries, pets, cash shop, achievements and the rest of the 350 commands | Several person-years. rAthena still changes every week (the pinned commit is four days old) |

For comparison, rust-ro reached its current state (half its skill tests, a handful of NPCs) after five years of spare-time work. That fits these full-time numbers multiplied by about 2.5 for a hobby pace.

The largest risk is formula fidelity, not code volume. Damage, status resistance and skill side effects are 20 years of tuning to match official servers. A server that is close but not exact feels wrong to players who know the game.

## 8. Recommendation

**Stay on rAthena as Bifrost's game server, and build `bifrost-game` as its own track up to the vertical slice.** Then decide, using numbers measured during the slice.

- **Why not stop at rAthena:** the slice is the cheapest way to learn the real cost. It also gives something rAthena cannot: a server that starts in seconds from one binary, which Bifrost controls end to end.
- **Why not adopt an existing rewrite:**
  - rust-ro targets pre-renewal and a 2012 client, uses Rust and PostgreSQL, and its author is moving to his own client.
  - goAthena and pAthena are a few months old, each with one main author, and are not past their own early slices.
  - The others left the official protocol.
  - Week S−1 checks goAthena before any code is written.
- **Why not commit to parity now:** the numbers in section 3 make full parity a multi-year project. The friends who want to play next month need rAthena.

Go/no-go after the slice:
- **Continue** if live tests 1 and 2 and the shop test pass, the slice took at most 1.5 times its estimate, and the server starts in under 2 seconds without Docker.
- **Otherwise** keep the server as a test double (fast CI and protocol experiments) and put the effort into rAthena instead: a prebuilt image, `conf/import` settings, and small patches in `rathena/`.
- **Changing the default server** is a separate decision. It needs the "classic play" stage for the content the group actually plays.

Things to do on rAthena now, whatever is decided:
1. Publish a prebuilt image for the pinned commit, so the first start pulls the image instead of compiling for 5 to 10 minutes.
2. Use `conf/import` for rates and caps.
3. Record the differential harness's reference sessions from rAthena now, while it is the server in use.

## 9. Open questions for the user

1. **Goal.** Is the aim a server for your group's play within months, or a long project that you enjoy building? The recommendation assumes play comes first.
2. **Renewal or pre-renewal?** The Dockerfile builds Renewal. Pre-renewal has about 25 % fewer skills and far fewer items and monsters (1,228 / 6,169 / 1,004). That cuts the parity work a lot and is what many private groups play.
3. **Licence.** Is it acceptable that `bifrost-game` is GPL-3.0? Parity means porting rAthena's formulas. If not, every formula must come from clean-room observation, which is much slower.
4. **Protocol extensions.** May Bifrost's own client get packets that the official client does not understand (UTF-8 text, larger stacks and inventories)? Or must `bifrost-game` always stay playable with the official Windows client?
5. **Content scope.** Which maps, jobs and level range does your group play? This decides what "classic play" contains.
6. **Building on someone else's project.** If week S−1 goes well, may Bifrost fork goAthena or contribute to it, which ties it to a young project with one author? Or should Bifrost own all of its server code?
7. **Persistence.** Is SQLite in `.bifrost/` acceptable, with an importer for existing rAthena characters? Or should the new server keep using the MariaDB container?

## Appendix: how the numbers were measured

- rAthena was fetched at `1ca3e7700939ea40120cb51a777f8681ba5e84ae` (`git fetch --depth 1`).
- Database entries are top-level `  - Id:` / `  - Status:` rows. The default NPC load follows `npc:` and `import:` lines from `npc/re/scripts_main.conf`. Definitions are tab-separated header lines.
- Command usage counts identifiers inside script bodies that match a `BUILDIN_DEF` name, with comments and strings removed. The counts are approximate: a variable named like a command is counted as a command.
- Source lines are all `.c`, `.h`, `.cpp` and `.hpp` files under each `src/` folder.
- Bifrost's packet counts come from `client/protocol.mjs`, `client/login-codec.mjs`, `client/map-events.mjs` and `client/skipped-packets.mjs` on the `feat/own-web-client` branch (`9a6e586`).
