# Changelog

What changed for players and hosts in each Bifrost release. `./start.sh --check` (or `npm start -- --check`) says when a newer release is out; update with `git pull`, then start again.

## v0.1.0 — 2026-11-30

The first tagged release.

- **Play in the browser.** Bifrost's own WebGL 2 client draws Pre-Renewal Ragnarok Online from the host's own `data.grf`, with English text throughout. Players need only the invite link.
- **Two looks.** Dark windows by default, or **Original**, which draws the windows, Basic Information and hotkey bar from the game's own interface pictures, laid out like the original client.
- **Play together.** Parties, guilds with emblems and guild chat, a friends list, trading, a Quest Log that counts hunts as they happen, and server-wide chat channels.
- **Battlegrounds.** KVM, Tierra Gorge and Flavius, queued from anywhere in the Battlegrounds window.
- **Bot players.** Up to 500 scripted players across the towns, fields and dungeons; invite them to a party and they follow, fight, heal and answer party chat. A roster of 48 battleground bots fills the queues so a single player can start a match.
- **Hosting.** `./start.sh` (or `start.cmd`) checks the computer, downloads the prebuilt game server and, new in this release, the prebuilt bridge, so a host no longer needs Go. `--share` opens a link for friends, and the admin page sets rates, helper NPCs and accounts.
