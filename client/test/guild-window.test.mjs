// The Guild window (client/ui/guild.mjs): founding a guild, what each tab asks the server for, and what the rights of
// a position let its holder do. The packets themselves are tested in guild.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createGuild } = await import("../ui/guild.mjs")

const words = ui.guild
// The rights in a position's mode (e_guild_permission in rAthena's guild.hpp), and one this window does not show.
const invite = 0x01, expel = 0x10, store = 0x100, other = 0x1000
const me = 150001, bob = 150002, eve = 150003
const member = (charId, name, position, over = {}) => ({ accountId: charId + 1850000, charId, name, position, online: true, job: 1, level: 50, lastLogin: 0, ...over })

const fire = (node, type) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} }) }
const textOf = node => (node instanceof Node ? node.textContent + node.children.map(textOf).join("") : String(node))
const turn = () => new Promise(resolve => setImmediate(resolve))

function open({ master = false, mode = 0, inGuild = true } = {}) {
  const state = new GameState()
  state.reset(me + 1850000)
  state.characterId = me
  if (inGuild) {
    state.apply({ type: "guildBelong", guildId: 7, name: "Odin", emblem: 0, mode, master, masterCharId: master ? me : bob })
    state.apply({ type: "guildPositions", positions: [{ id: 0, name: "Master", mode: invite | expel | store, ranking: 0, tax: 0 }, { id: 1, name: "Elder", mode: other | invite, ranking: 1, tax: 10 }, { id: 2, name: "Member", mode, ranking: 2, tax: 0 }] })
    state.apply({ type: "guildMembers", members: [member(me, "Me", master ? 0 : 2), member(bob, "Bob", master ? 1 : 0), member(eve, "Eve", 2)] })
  }
  const sent = [], whispered = [], told = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { jobName: job => `Job ${job}`, item: id => ({ id, name: `Item ${id}` }), prepareItems: async () => {}, skill: id => ({ id, name: `Skill ${id}` }) }
  const win = createGuild({ state, locale, session, assets: undefined, emblems: undefined, onWhisper: name => whispered.push(name), onNotice: text => told.push(text) })
  win.open()
  const button = (text, root = win.root) => root.querySelectorAll("button").find(node => textOf(node) === text)
  const field = label => ["input", "textarea"].flatMap(tag => win.root.querySelectorAll(tag)).filter(node => node.attributes["aria-label"] === label)
  // The menu a right click on a member opens.
  const menu = name => {
    document.body.children = []
    fire(win.root.querySelectorAll("div").find(node => /^member( |$)/.test(node.className) && textOf(node).includes(name)), "contextmenu")
    return document.body
  }
  // Answers the question on show; without an answer it is cancelled.
  const answer = async text => {
    const question = document.body.children.at(-1)
    if (text === undefined) button(ui.dialog.cancel, question).click()
    else { question.querySelector("input").value = text; fire(question.querySelector("form"), "submit") }
    await turn()
  }
  return { state, win, sent, whispered, told, button, field, menu, answer }
}

test("a name founds a guild, and an empty one asks the server for nothing", () => {
  const { state, win, sent, button } = open({ inGuild: false })
  const form = win.root.querySelector("form")
  fire(form, "submit")
  form.querySelector("input").value = " Odin "
  fire(form, "submit")
  assert.deepEqual(sent, [["guildCreate", "Odin"]])
  state.apply({ type: "guildBelong", guildId: 7, name: "Odin", emblem: 0, mode: 0, master: true, masterCharId: me })
  assert.ok(button(words.disband), "the new guild is the founder's")
})

test("the window asks the server for the guild when it opens, and for a tab's own page when it is chosen", () => {
  const { sent, button } = open()
  assert.deepEqual(sent, [["guildMenu"], ["guildPage", 0], ["guildPage", 1]])
  sent.length = 0
  for (const tab of ["positions", "skills", "notice", "expelled"]) button(words.tabs[tab]).click()
  assert.deepEqual(sent, [["guildPage", 2], ["guildPage", 3], ["guildPage", 4]], "the notice comes by itself")
})

test("a position with the right expels a member with a reason, but never the Guild Master", async () => {
  const { state, sent, whispered, button, menu, answer } = open({ mode: expel })
  button(words.tabs.members).click()
  assert.equal(button(words.expel, menu("Bob")), undefined)
  button(ui.world.whisper("Bob"), menu("Bob")).click()
  assert.deepEqual(whispered, ["Bob"])

  sent.length = 0
  button(words.expel, menu("Eve")).click()
  await answer(undefined)
  assert.deepEqual(sent, [], "a cancelled question expels nobody")
  button(words.expel, menu("Eve")).click()
  await answer("Never online")
  assert.deepEqual(sent, [["guildExpel", 7, state.guild.members.get(eve), "Never online"]])

  // The right is taken from the position while the window is open.
  state.apply({ type: "guildPositions", positions: [{ id: 2, name: "Member", mode: 0, ranking: 2, tax: 0 }] })
  assert.equal(button(words.expel, menu("Eve")), undefined)
})

test("saving the positions sends only the changed one, with its other rights kept and the tax held to 50%", () => {
  const { sent, told, button, field } = open({ master: true })
  button(words.tabs.positions).click()
  sent.length = 0
  field(words.positionName)[1].value = "Officer"
  field(words.rightExpel)[1].checked = true
  field(words.tax)[1].value = "80"
  button(words.save).click()
  assert.deepEqual(sent, [["guildPositions", [{ id: 1, ranking: 1, name: "Officer", mode: other | invite | expel, tax: 50 }]]])
  assert.deepEqual(told, [words.saved])

  const others = open({ mode: invite | expel | store })
  others.button(words.tabs.positions).click()
  assert.equal(others.button(words.save), undefined, "only the Guild Master may")
  assert.ok(others.field(words.positionName).every(node => node.disabled))
})

test("a page being filled in is there again after a look at another tab, and never stands in another's place", () => {
  const { state, button, field } = open({ master: true })
  button(words.tabs.positions).click()
  const [name] = field(words.positionName)
  name.value = "Leader"
  fire(name, "input")
  button(words.tabs.notice).click()
  assert.equal(field(words.positionName).length, 0)
  const [subject] = field(words.noticeSubject)
  subject.value = "Siege"
  fire(subject, "input")
  button(words.tabs.positions).click()
  assert.equal(field(words.positionName)[0].value, "Leader")
  assert.equal(field(words.noticeSubject).length, 0)
  button(words.tabs.notice).click()
  assert.equal(field(words.noticeSubject)[0].value, "Siege")
  state.apply({ type: "guildMemberOnline", accountId: bob + 1850000, charId: bob, online: false })
  assert.equal(field(words.noticeSubject)[0], subject)
})

test("a notice being written stays while members come and go, and is posted to the guild", () => {
  const { state, sent, button, field } = open({ master: true })
  button(words.tabs.notice).click()
  sent.length = 0
  const [subject] = field(words.noticeSubject), [body] = field(words.noticeBody)
  subject.value = "Siege "
  fire(subject, "input")
  state.apply({ type: "guildMemberOnline", accountId: bob + 1850000, charId: bob, online: false })
  assert.equal(field(words.noticeSubject)[0], subject)
  body.value = "Saturday at eight"
  button(words.noticePost).click()
  assert.deepEqual(sent, [["guildNotice", 7, "Siege", "Saturday at eight"]])
  state.apply({ type: "guildNotice", subject: "Siege", notice: "Sunday at eight" })
  assert.equal(field(words.noticeBody)[0].value, "Sunday at eight", "once posted, the server's notice shows again")
})
