// What the chat's slash commands do (client/game/commands.mjs). How a typed line is read has tests beside those of
// client/chat-commands.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createCommands } = await import("../game/commands.mjs")
const { createToggles } = await import("../toggles.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

function game({ music = 0.4 } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me" })
  const sent = [], told = [], opened = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const windows = new Proxy({}, { get: (_, name) => ({ open: () => opened.push(name), toggle: () => opened.push(name), show: what => opened.push([name, what]) }) })
  const volumes = { music, effects: 0.7 }
  const later = /** @type {any} */ ({ character: { name: "Me" }, lastBlocked: "" })
  const settings = { effects: "full", weather: true }
  const { handleSlashCommand } = createCommands(/** @type {any} */ ({
    state, session, windows, game: later, tell: text => told.push(text), toggles: createToggles(),
    audio: { volumes, set: (name, value) => { volumes[name] = value } },
    display: { settings, set: (name, value) => { settings[name] = value } },
    showEmotion: id => sent.push(["emotion", id]), sendWhisper: (...args) => sent.push(["whisper", ...args]), scene: { actors: new Map() },
    keys: { battleMode: false, setBattleMode(on) { this.battleMode = on; return on } },
  }))
  return { type: handleSlashCommand, state, sent, told, opened, volumes, settings, later }
}

test("a line that is no command and no emotion is left to the chat to refuse", () => {
  const { type, sent, told } = game()
  assert.equal(type("/nosuchthing"), false)
  assert.equal(type("/!"), true)
  assert.deepEqual(sent, [["emotion", 0]])
  assert.deepEqual(told, [])
})

test("a command that needs a name says how it is typed", () => {
  const { type, sent, told } = game()
  assert.equal(type("/invite"), true)
  assert.deepEqual(told, [ui.commands.usage("/invite and a character's name")])
  type('/invite "Two Words"')
  assert.deepEqual(sent, [["partyInvite", "Two Words"]])
})

test("the dead neither sit nor stand", () => {
  const { type, state, sent } = game()
  type("/sit")
  state.self.dead = true
  type("/sit")
  type("/stand")
  assert.deepEqual(sent, [["sit", true]])
})

test("/bgm and /sound give back the volume they took", () => {
  const { type, volumes, told } = game()
  type("/bgm")
  type("/sound")
  assert.deepEqual(volumes, { music: 0, effects: 0 })
  type("/bgm")
  type("/sound")
  assert.deepEqual(volumes, { music: 0.4, effects: 0.7 })
  assert.deepEqual(told, [ui.commands.musicOff, ui.commands.soundOff, ui.commands.musicOn, ui.commands.soundOn])
})

test("/ex and /in keep the name, which the server's answer leaves out; /ex alone asks for the list", () => {
  const { type, sent, later } = game()
  type("/ex Bob")
  assert.equal(later.lastBlocked, "Bob")
  type("/ex")
  type("/in Eve")
  assert.equal(later.lastBlocked, "Eve")
  assert.deepEqual(sent, [["whisperBlock", "Bob", false], ["whisperBlockList"], ["whisperBlock", "Eve", true]])
})

test("/expel finds the member whatever the case, and says so when there is none", () => {
  const { type, state, sent, told } = game()
  type("/expel Bob")
  state.party = /** @type {any} */ ({ members: new Map([[7, { accountId: 7, name: "Bob" }]]) })
  type("/expel bOB")
  type("/expel Eve")
  assert.deepEqual(sent, [["partyExpel", 7, "Bob"]])
  assert.deepEqual(told, [ui.party.none, ui.chat.whisperFailed[1]("Eve")])
})

test("/guild opens the window, founds a guild, and refuses a second one", () => {
  const { type, state, sent, told, opened } = game()
  type("/guild")
  type("/guild Odin")
  state.guild = /** @type {any} */ ({ name: "Odin" })
  type("/guild Thor")
  assert.deepEqual(opened, ["guild"])
  assert.deepEqual(sent, [["guildCreate", "Odin"]])
  assert.deepEqual(told, [ui.guild.createFailed[1]])
})

test("/savechat names its file after the player's own day, which in the Americas ends hours after the one in UTC", t => {
  const zone = process.env.TZ
  process.env.TZ = "America/El_Salvador"
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
  // Half past eight in the evening of New Year's Eve, when it is already 2027 in UTC.
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2027, 0, 1, 2, 30) })
  const links = []
  const create = document.createElement
  t.mock.method(document, "createElement", tag => { const node = create(tag); if (tag === "a") links.push(node); return node })
  const { type, told } = game()
  type("/savechat")
  assert.deepEqual(links.map(link => /** @type {any} */ (link).download), ["chat-Me-2026-12-31.txt"])
  assert.deepEqual(told, [ui.commands.chatSaved])
})

test("/battlechat says where the next line goes, and that there is no team outside a battleground", () => {
  const { type, told, later } = game()
  const answers = [undefined, true, false]
  later.hud = { toggleTeamChat: () => answers.shift() }
  for (let i = 0; i < 3; i++) type("/battlechat")
  assert.deepEqual(told, [ui.battleground.noTeam, ui.battleground.teamChatOn, ui.battleground.teamChatOff])
})

test("/hi greets the friends who are online, with the words given or its own", () => {
  const { type, state, sent, told } = game()
  type("/hi")
  assert.deepEqual([sent, told], [[], [ui.commands.hiNobody]])
  for (const [charId, name, online] of [[1, "Mint", true], [2, "Lime", false], [3, "Red Mint", true]]) state.friends.set(charId, { charId, name, online })
  type("/hi")
  type("/hi Poring hunt tonight?")
  assert.deepEqual(sent, [
    ["whisper", "Mint", ui.commands.hi], ["whisper", "Red Mint", ui.commands.hi],
    ["whisper", "Mint", "Poring hunt tonight?"], ["whisper", "Red Mint", "Poring hunt tonight?"],
  ])
})

test("/deal asks a player in sight for a trade by name, and nobody else", () => {
  const { type, state, sent, told } = game()
  state.entities.set(7, { id: 7, kind: 0, name: "Red Mint", level: 40 })
  state.entities.set(8, { id: 8, kind: 5, name: "Poring" })
  type("/deal")
  type("/deal Poring")
  type("/deal Lime")
  assert.deepEqual(sent, [])
  assert.deepEqual(told, [ui.commands.usage("/deal and the name of a player near you"), ui.commands.notNear("Poring"), ui.commands.notNear("Lime")])
  type("/deal red mint")
  assert.deepEqual(sent, [["tradeRequest", 7]])
  assert.equal(state.trade?.partner?.name ?? state.trade?.name, "Red Mint")
  type("/deal red mint")
  assert.equal(sent.length, 1, "one trade at a time")
})

test("/pvpinfo asks for the character's own record", () => {
  const { type, sent, later } = game()
  later.character.id = 150000
  type("/pvpinfo")
  assert.deepEqual(sent, [["pvpInfo", 150000, 2000001]])
})

test("/v and /bv set the volumes as the original client counts them, and say them without a number", () => {
  const { type, volumes, told } = game({ music: 0.5 })
  type("/v 127")
  type("/bv 0")
  type("/v 999")
  assert.deepEqual(volumes, { music: 0, effects: 1 })
  type("/bv 64")
  assert.ok(Math.abs(volumes.music - 64 / 127) < 1e-9)
  type("/bv")
  type("/v loud")
  const { effects, music } = ui.commands.volume
  assert.deepEqual(told, [effects(127), music(0), effects(127), music(64), music(64), ui.commands.usage("/v and a number from 0 to 127")])
  assert.equal(volumes.effects, 1)
})

test("the original client's switches turn over and say so, those with a number in their name too", () => {
  const { type, told } = game()
  for (const line of ["/notalkmsg", "/notalkmsg", "/notalkmsg2", "/miss", "/skillfail"]) assert.equal(type(line), true)
  const { notalkmsg, notalkmsg2, miss, skillfail } = ui.commands
  assert.deepEqual(told, [notalkmsg(true), notalkmsg(false), notalkmsg2(true), miss(false), skillfail(false)])
})

test("the original client's other names for its commands do the same", () => {
  const { type, sent, told, volumes } = game()
  type("/player")
  type("/h")
  type("/music")
  assert.deepEqual(sent, [["userCount"]])
  assert.deepEqual(told, [ui.commands.help, ui.commands.musicOff])
  assert.equal(volumes.music, 0)
})
