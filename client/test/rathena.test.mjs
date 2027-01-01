import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { test } from "node:test"
import { provisionAccount, setAccountGroup } from "../../scripts/account.mjs"
import { bridgeAllow, publishedGamePorts } from "../../server/launcher.mjs"
import { createPlayerPreferences } from "../../server/player-preferences.mjs"
import { startWeb } from "../../server/web.mjs"
import { approachCell } from "../controls.mjs"
import { findPath } from "../pathfinding.mjs"
import * as loginCodec from "../login-codec.mjs"
import { GameSession } from "../session.mjs"
import { GameState } from "../state.mjs"
import { storageNumber, tidyStorages } from "../storage-tidy.mjs"
import { ui } from "../strings.mjs"
import { startBridgeProcess } from "./support/bridge.mjs"

const root = path.resolve(import.meta.dirname, "../..")

async function startBridge(t) {
  const token = randomBytes(16).toString("hex")
  // The web side only needs to serve the client here; the game files are not involved.
  const web = await startWeb({
    assets: { read: async () => undefined }, client: path.join(root, "client"),
    locale: path.join(root, ".bifrost", "locale"), token,
  })
  t.after(() => web.close())
  const bridge = await startBridgeProcess({
    token,
    // A stack beside another one has its game ports moved (AGENTS.md, "A second stack beside the user's").
    allow: bridgeAllow(publishedGamePorts()),
    webUpstream: `127.0.0.1:${web.address().port}`,
  })
  t.after(() => bridge.child.kill())
  return { url: bridge.url, token: bridge.token }
}

function player(t) {
  const events = []
  const watchers = []
  let wait
  const session = new GameSession(loginCodec, event => {
    events.push(event)
    for (const watcher of watchers) watcher(event)
    wait?.()
  })
  t.after(() => session.close())
  function until(predicate, description, start = 0, timeoutMs = 14000) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        wait = undefined
        reject(new Error(`Timed out waiting for ${description}.`))
      }, timeoutMs)
      wait = () => {
        const event = events.slice(start).find(item => item.type === "error" || predicate(item))
        if (!event) return
        clearTimeout(timeout)
        wait = undefined
        if (event.type === "error") reject(new Error(event.message))
        else resolve(event)
      }
      wait()
    })
  }
  // A game state that is fed every event this player has had and will have, as the page's is.
  function follow() {
    const state = new GameState()
    state.reset(session.accountId)
    for (const event of events) state.apply(event)
    watchers.push(event => state.apply(event))
    return state
  }
  return { session, until, events, count: () => events.length, follow }
}

async function enter(t, token, name, { group = 0 } = {}) {
  const account = provisionAccount(name, undefined, { group })
  const current = player(t)
  current.session.connect(token, account.username, account.password)
  const roster = await current.until(event => event.type === "characters", "the character list")
  assert.equal(roster.canCreate, true)
  assert.deepEqual(roster.characters, [])
  const before = current.count()
  current.session.create(name)
  const created = await current.until(event => event.type === "characters", "character creation", before)
  assert.equal(created.characters[0]?.name, name, created.message)
  current.session.select(created.characters[0].slot)
  const map = await current.until(event => event.type === "map", "map login", before)
  assert.equal(map.map, "prontera.gat")
  return { ...current, map }
}

test("real rAthena serves the client, signs in two accounts and relays movement", { timeout: 90000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const page = await fetch(url)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<title>Bifrost · Ragnarok Online<[/]title>/)
  const module = await fetch(new URL("main.mjs", url))
  assert.match(module.headers.get("content-type"), /javascript/)
  const codec = await fetch(new URL("login-codec.mjs", url))
  assert.match(codec.headers.get("content-type"), /javascript/)
  assert.match(await codec.text(), /export function encodeLogin/)

  const suffix = randomBytes(4).toString("hex")
  const first = await enter(t, token, `BifrostA${suffix}`)
  const second = await enter(t, token, `BifrostB${suffix}`)
  await first.until(event => event.type === "entity" && event.id === second.map.accountId, "the second player")
  await second.until(event => event.type === "entity" && event.id === first.map.accountId, "the first player")
  const offsetFirst = first.count()
  const offsetSecond = second.count()
  const position = { x: first.map.position.x + 1, y: first.map.position.y }
  first.session.move(position.x, position.y)
  const moved = await first.until(event => event.type === "selfWalk", "movement confirmation", offsetFirst)
  const seen = await second.until(event => ["walk", "entity"].includes(event.type) && event.id === first.map.accountId, "the other player's movement", offsetSecond)
  assert.deepEqual(moved.position, position)
  assert.deepEqual(seen.position ?? seen.to, position)
})

test("real rAthena makes a character with the gender, hair style and hair color chosen for it", { timeout: 60000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostW${randomBytes(4).toString("hex")}`
  const account = provisionAccount(name)
  const a = player(t)
  a.session.connect(token, account.username, account.password)
  await a.until(event => event.type === "characters", "the character list")
  assert.equal(a.session.sex, "Male", "the account's own gender, which the character need not have")
  let mark = a.count()
  a.session.create(name, { sex: "Female", hair: 23, hairColor: 8 })
  const { characters: [made] } = await a.until(event => event.type === "characters", "character creation", mark)
  assert.deepEqual([made?.name, made?.sex, made?.hair, made?.hairColor], [name, "Female", 23, 8])
  // The same name again is refused, and the list comes back with the reason.
  mark = a.count()
  a.session.create(name, { sex: "Male", hair: 1, hairColor: 0 })
  const refused = await a.until(event => event.type === "characters", "the refusal", mark)
  assert.equal(refused.message, ui.characters.createRefusals[0])
  assert.equal(refused.characters.length, 1)
})

test("real rAthena lets a player walk up to a monster and fight it to the death", { timeout: 120000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostC${randomBytes(4).toString("hex")}`
  // An administrator, so that the test can put a Poring next to the character.
  const fighter = await enter(t, token, name, { group: 99 })
  t.after(() => setAccountGroup(name, 0))
  // In Pre-Renewal a level 1 Novice (40 HP, 1 DEX) can lose a fight to a Poring on unlucky misses;
  // level up to 11 so the fight still takes multiple hits while reliably ending in the Poring's death.
  await command(fighter, name, "@blvl 10", event => event.type === "parameter" && event.values.baseLevel >= 11)
  const self = fighter.map.accountId
  let cursor = fighter.count()
  // Spawn a Poring right next to the character.
  let poring
  for (let attempt = 0; attempt < 8 && !poring; attempt++) {
    fighter.session.say(name, "@monster 1002 1")
    await new Promise(resolve => setTimeout(resolve, 700))
    poring = fighter.events.slice(cursor).find(event => event.type === "entity" && event.kind === 5 && event.job === 1002)
  }
  assert.ok(poring, "a Poring appeared next to the character")
  const about = event => (event.type === "attackOutOfRange" && event.target === poring.id)
    || (event.type === "attack" && event.source === self && event.target === poring.id)
    || (event.type === "health" && event.id === poring.id)
    || (event.type === "vanish" && event.id === poring.id)
  const blows = []
  const health = []
  fighter.session.attack(poring.id)
  for (;;) {
    const event = await fighter.until(about, "the next turn of the fight", cursor)
    cursor = fighter.events.indexOf(event) + 1
    if (event.type === "vanish") {
      assert.equal(event.reason, 1, "the Poring died, it did not just leave")
      break
    }
    if (event.type === "attack") blows.push(event.damage)
    if (event.type === "health") health.push(event.hp)
    if (event.type === "attackOutOfRange") {
      // The server does not walk the character into range: the client does, then asks again.
      const cell = approachCell(event.position, event.targetPosition, event.range)
      fighter.session.move(cell.x, cell.y)
      await new Promise(resolve => setTimeout(resolve, 600))
      fighter.session.attack(poring.id)
    }
  }
  assert.ok(blows.some(damage => damage > 0), "at least one blow landed")
  assert.equal(health.at(-1), 0)
  assert.deepEqual(health, health.toSorted((a, b) => b - a), "the Poring's health only went down")
})

// Knockback is the server's: it slides the target and tells every client where it now stands (clif_blown sends
// ZC_HIGHJUMP, then ZC_STOPMOVE). rAthena turns it off on battleground and War of Emperium maps, as the original
// game does (unit_blown_immune in src/map/unit.cpp: "No knocking back in WoE / BG").
test("real rAthena: Jupitel Thunder knocks a monster back in a field and not in a battleground", { timeout: 120000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostK${randomBytes(4).toString("hex")}`
  const wizard = await enter(t, token, name, { group: 99 })
  t.after(() => setAccountGroup(name, 0))
  const self = wizard.map.accountId
  // The job is the look's part 0; the skill list the server sends on arriving would not say the job changed.
  await command(wizard, name, "@job 9", event => event.type === "look" && event.id === self && event.part === 0 && event.value === 9)
  await command(wizard, name, "@allskill", event => event.type === "skills" && event.skills.some(skill => skill.id === 84))
  await command(wizard, name, "@blvl 98", event => event.type === "parameter" && event.values.baseLevel >= 99)

  // Casts Jupitel Thunder at level 1 on a Poring spawned beside the wizard; gives the Poring's slides.
  const thunderOn = async () => {
    let cursor = wizard.count()
    let poring
    for (let attempt = 0; attempt < 8 && !poring; attempt++) {
      wizard.session.say(name, "@monster 1002 1")
      await new Promise(resolve => setTimeout(resolve, 700))
      poring = wizard.events.slice(cursor).find(event => event.type === "entity" && event.kind === 5 && event.job === 1002)
    }
    assert.ok(poring, "a Poring appeared next to the wizard")
    cursor = wizard.count()
    wizard.session.useSkill(84, 1, poring.id)
    await wizard.until(event => event.type === "attack" && event.skill === 84 && event.source === self && event.target === poring.id, "the thunder landing", cursor, 20000)
    await new Promise(resolve => setTimeout(resolve, 800))
    return wizard.events.slice(cursor).filter(event => event.type === "jump" && event.id === poring.id)
  }

  assert.ok((await thunderOn()).length > 0, "in Prontera Field the Poring is thrown back")
  await command(wizard, name, "@warp bat_a01 167 107", event => event.type === "changeMap" || event.type === "map")
  assert.deepEqual(await thunderOn(), [], "in Tierra Gorge it stays where it was hit")
})

// Sends an @command until the server has taken it (it ignores commands while a character is arriving).
async function command(player, name, text, done) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const mark = player.count()
    player.session.say(name, text)
    await new Promise(resolve => setTimeout(resolve, 500))
    if (player.events.slice(mark).some(done)) return
  }
  throw new Error(`The server did not take ${text}.`)
}

test("real rAthena: two players shop, trade and form a party", { timeout: 150000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const suffix = randomBytes(4).toString("hex")
  const [nameA, nameB] = [`BifrostS${suffix}`, `BifrostT${suffix}`]
  // Administrators, so that the test can hand out Zeny and Basic Skill (trading needs level 1 of it).
  const a = await enter(t, token, nameA, { group: 99 })
  const b = await enter(t, token, nameB, { group: 99 })
  t.after(() => { setAccountGroup(nameA, 0); setAccountGroup(nameB, 0) })
  const learned = event => event.type === "skills"
  await command(a, nameA, "@allskill", learned)
  await command(b, nameB, "@allskill", learned)
  await command(a, nameA, "@zeny 1000", event => event.type === "parameter" && event.values.zeny >= 1000)
  await command(b, nameB, "@zeny 100", event => event.type === "parameter" && event.values.zeny >= 100)

  // Shopping: the fruit seller by Prontera's south gate sells Apples for 15 Zeny.
  await command(a, nameA, "@warp prontera 104 51", event => event.type === "map" || event.type === "stop" || event.type === "selfWalk")
  const seller = await a.until(event => event.type === "entity" && /^Fruit Gardener/.test(event.name), "the fruit seller")
  let mark = a.count()
  a.session.talkToNpc(seller.id)
  await a.until(event => event.type === "shopChoice" && event.id === seller.id, "the buy or sell question", mark)
  a.session.shopDeal(seller.id, false)
  const goods = await a.until(event => event.type === "shopBuy", "the shop's goods", mark)
  const apple = goods.items.find(item => item.id === 512)
  assert.ok(apple, "the fruit seller sells Apples")
  a.session.shopBuy([{ id: 512, amount: 3 }])
  const bought = await a.until(event => event.type === "shopResult", "the purchase", mark)
  assert.equal(bought.result, 0)
  const apples = await a.until(event => event.type === "itemAdded" && event.item.id === 512, "the Apples", mark)
  assert.equal(apples.item.count, 3)
  a.session.shopClose()

  // Trading: A gives B two Apples, B gives A 10 Zeny.
  await command(a, nameA, "@warp prontera 155 186", event => event.type === "entity" && event.id === b.map.accountId)
  mark = b.count()
  const markA = a.count()
  a.session.tradeRequest(b.map.accountId)
  const asked = await b.until(event => event.type === "tradeRequest", "the trade request", mark)
  assert.equal(asked.name, nameA)
  b.session.tradeReply(true)
  await a.until(event => event.type === "tradeReply" && event.result === 3, "the trade opening", markA)
  a.session.tradeAdd(apples.item.index, 2)
  await a.until(event => event.type === "tradeItemAck" && event.result === 0, "the offered Apples", markA)
  b.session.tradeAdd(0, 10)
  const offered = await b.until(event => event.type === "tradeItem" && event.item.id === 512, "A's Apples in B's window", mark)
  assert.equal(offered.item.count, 2)
  await a.until(event => event.type === "tradeItem" && event.item.id === 0 && event.item.count === 10, "B's Zeny in A's window", markA)
  a.session.tradeLock()
  b.session.tradeLock()
  await a.until(event => event.type === "tradeLocked" && !event.self, "B being ready", markA)
  a.session.tradeCommit()
  b.session.tradeCommit()
  assert.deepEqual(await b.until(event => event.type === "tradeDone", "the trade", mark), { type: "tradeDone", ok: true })
  const received = await b.until(event => event.type === "itemAdded" && event.item.id === 512, "the Apples arriving", mark)
  assert.equal(received.item.count, 2)

  // A party: A forms it, invites B, B joins and talks to it.
  mark = b.count()
  a.session.partyCreate(`Crew${suffix}`)
  await a.until(event => event.type === "partyCreated" && event.result === 0, "the new party", markA)
  a.session.partyInvite(nameB)
  const invite = await b.until(event => event.type === "partyInvite", "the invitation", mark)
  assert.equal(invite.name, `Crew${suffix}`)
  b.session.partyReply(invite.partyId, true)
  const list = await b.until(event => event.type === "party" && event.members.length === 2, "the party list", mark)
  assert.deepEqual(list.members.map(member => [member.name, member.leader]).sort(), [[nameA, true], [nameB, false]])
  b.session.partySay(nameB, "hello party")
  const heard = await a.until(event => event.type === "partyChat" && /hello party/.test(event.text), "the party chat", markA)
  assert.equal(heard.accountId, b.map.accountId)
  // Bifrost's party application stays grouped even if a guest leaves the party before cancellation.
  const queueA = a.count(), queueB = b.count()
  const kvm = "KVM (Level 59 and below"
  a.session.battlegroundJoin(kvm, 2)
  assert.equal((await a.until(event => event.type === "battlegroundApplied", "the leader's queue application", queueA)).result, "accepted")
  assert.equal((await b.until(event => event.type === "battlegroundApplied", "the guest's queue application", queueB)).result, "accepted")
  b.session.partyLeave()
  const left = await a.until(event => event.type === "partyLeave" && event.accountId === b.map.accountId, "B leaving", markA)
  assert.equal(left.result, 0)
  a.session.battlegroundLeave(kvm)
  assert.equal((await a.until(event => event.type === "battlegroundCancelled", "the leader leaving the group queue", queueA)).ok, true)
  assert.equal((await b.until(event => event.type === "battlegroundCancelled", "the former party guest leaving the group queue", queueB)).ok, true)

  // The native NPC, rather than an HTTP account ID, proves which account owns a preference ticket.
  const preferences = createPlayerPreferences({ root })
  const ticket = preferences.issue()
  a.session.whisper("npc:BifrostPreferences", `claim#${ticket}`)
  let profile
  for (let attempt = 0; attempt < 30 && !profile; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 250))
    try { profile = await preferences.read(ticket) } catch (error) { if (error.status !== 425) throw error }
  }
  assert.equal(profile?.accountId, a.map.accountId)
  assert.equal((await preferences.verify(ticket)).characterId, a.session.characterId)
})

test("real rAthena sells gear one piece to a line, as the shop window asks for it", { timeout: 90000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostK${randomBytes(4).toString("hex")}`
  const a = await enter(t, token, name, { group: 99 })
  t.after(() => setAccountGroup(name, 0))
  await command(a, name, "@zeny 1000", event => event.type === "parameter" && event.values.zeny >= 1000)
  await command(a, name, "@warp prt_in 169 132", event => event.type === "map" || event.type === "changeMap")
  const dealer = await a.until(event => event.type === "entity" && /^Weapon Dealer/.test(event.name), "the weapon dealer")
  // The Knives (1201) that a purchase brings.
  const buy = async items => {
    const mark = a.count()
    a.session.talkToNpc(dealer.id)
    await a.until(event => event.type === "shopChoice" && event.id === dealer.id, "the buy or sell question", mark)
    a.session.shopDeal(dealer.id, false)
    await a.until(event => event.type === "shopBuy", "the shop's goods", mark)
    a.session.shopBuy(items)
    assert.equal((await a.until(event => event.type === "shopResult", "the purchase", mark)).result, 0)
    return a.events.slice(mark).filter(event => event.type === "itemAdded" && event.item.id === 1201).length
  }
  assert.equal(await buy([{ id: 1201, amount: 1 }, { id: 1201, amount: 1 }]), 2)
  assert.equal(await buy([{ id: 1201, amount: 2 }]), 1)
})

test("real rAthena: written skills, the cart and the Peco Peco, blocked invitations, a repair, a marriage and a prayer", { timeout: 150000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const suffix = randomBytes(4).toString("hex")
  const [nameA, nameB] = [`BifrostO${suffix}`, `BifrostP${suffix}`]
  const a = await enter(t, token, nameA, { group: 99 })
  const b = await enter(t, token, nameB)
  t.after(() => setAccountGroup(nameA, 0))
  const state = a.follow()
  const is = (type, more = {}) => event => event.type === type && Object.entries(more).every(([key, value]) => event[key] === value)
  const onSelf = (status, on) => is("statusEffect", { status, id: a.map.accountId, on })
  const become = async job => {
    await command(a, nameA, `@job ${job}`, is("look", { id: a.map.accountId, part: 0, value: job }))
    await command(a, nameA, "@allskill", is("skills"))
  }

  // A says something first: the server takes little from a character that has not finished arriving. The levels bring
  // the SP that the skills cost.
  await command(a, nameA, "@blvl 79", is("levelUp", { id: a.map.accountId }))
  await become(5)

  // Party invitations: turned down by the server itself, which tells the one who asked.
  assert.equal((await b.until(is("partyRefuse"), "the choice kept with the character")).refuse, false)
  let markB = b.count()
  b.session.partyRefuse(true)
  assert.equal((await b.until(is("partyRefuse"), "the new choice", markB)).refuse, true)
  let mark = a.count()
  a.session.partyCreate(`Small${suffix}`)
  await a.until(is("partyCreated", { result: 0 }), "A's party", mark)
  mark = a.count()
  a.session.partyInvite(nameB)
  assert.equal((await a.until(is("partyInviteResult"), "the refusal", mark)).result, 5)

  // The cart and the Peco Peco go with one and the same message.
  await command(a, nameA, "@cart 1", is("cartInfo"))
  assert.equal(state.attached, "cart")
  mark = a.count()
  a.session.takeOff()
  await a.until(is("cartOff"), "the cart left behind", mark)
  assert.equal(state.attached, undefined)
  await become(7)
  await command(a, nameA, "@mount", onSelf(27, true))
  assert.equal(state.attached, "riding")
  mark = a.count()
  a.session.takeOff()
  await a.until(onSelf(27, false), "getting off the Peco Peco", mark)

  // A Talkie Box says what its owner wrote to whoever steps on it, and a Graffiti shows it.
  const { x, y } = a.map.position
  await become(11)
  await command(a, nameA, "@item 1065 5", is("itemAdded"))
  markB = b.count()
  a.session.useSkillAtWith(125, 1, x + 1, y, "Boo!")
  const box = await b.until(is("skillUnit", { creator: a.map.accountId }), "the Talkie Box", markB)
  b.session.move(box.x, box.y)
  assert.equal((await b.until(is("talkieBox"), "its words", markB)).text, "Boo!")
  await become(17)
  await command(a, nameA, "@item 716 5", is("itemAdded"))
  markB = b.count()
  a.session.useSkillAtWith(220, 1, x - 1, y, "I was here")
  const scribble = await b.until(is("skillUnit", { unit: 0xb0 }), "the Graffiti", markB)
  assert.deepEqual([scribble.text, scribble.x, scribble.y, scribble.visible], ["I was here", x - 1, y, true])

  // A broken Knife, mended by a Blacksmith with what it takes.
  await become(10)
  await command(a, nameA, "@item2 1201 1 1 0 1 0 0 0 0", is("itemAdded"))
  await command(a, nameA, "@item 1002 5", is("itemAdded"))
  mark = a.count()
  a.session.useSkill(108, 1, a.map.accountId)
  const broken = await a.until(is("repairList"), "the broken things", mark)
  a.session.repairItem(broken.items.find(item => item.id === 1201))
  assert.equal((await a.until(is("itemRepaired"), "the repair", mark)).ok, true)

  // Husband or wife is called by name, which both hear. The skill comes with the Wedding Ring on the finger.
  mark = a.count()
  await command(a, nameA, `@marry ${nameB}`, is("itemAdded"))
  const { item: ring } = await a.until(event => event.type === "itemAdded" && event.item.id === 2634, "the ring", mark)
  a.session.equip(ring.index, ring.location)
  await a.until(is("equipResult", { ok: true }), "the ring on the finger", mark)
  markB = b.count()
  a.session.useSkill(336, 1, a.map.accountId)
  assert.equal((await b.until(is("partnerName"), "the name called", markB)).name, nameB)
  await b.until(is("skillEffect", { skill: 336, source: a.map.accountId }), "the skill after it", markB)

  // The record of a PvP map, and Fury for the prayer of a Super Novice at a tenth of a level.
  mark = a.count()
  a.session.pvpInfo(0, a.map.accountId)
  assert.deepEqual(await a.until(is("pvpInfo"), "the PvP record", mark), { type: "pvpInfo", won: 0, lost: 0, points: 0 })
  await become(23)
  await command(a, nameA, `@set BaseExp ${Math.ceil(state.self.nextBaseExp / 10)}`, event => event.type === "parameter" || event.type === "message")
  mark = a.count()
  a.session.pray()
  await a.until(onSelf(86, true), "Fury", mark)
})

test("real rAthena: two players whisper, and one fills storages and has them tidied", { timeout: 150000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const suffix = randomBytes(4).toString("hex")
  const [nameA, nameB] = [`BifrostU${suffix}`, `BifrostV${suffix}`]
  // A is an administrator, so that the test can hand it things to store.
  const a = await enter(t, token, nameA, { group: 99 })
  const b = await enter(t, token, nameB)
  t.after(() => setAccountGroup(nameA, 0))

  // Whispers: B to A, A back, and one to nobody.
  let mark = a.count()
  let markB = b.count()
  // The server takes nothing from a character that has not finished arriving, so B asks until A hears.
  let heard
  for (let attempt = 0; attempt < 12 && !heard; attempt++) {
    b.session.whisper(nameA, "psst, over here")
    await new Promise(resolve => setTimeout(resolve, 500))
    heard = a.events.slice(mark).find(event => event.type === "whisper")
  }
  assert.deepEqual(heard, { type: "whisper", from: nameB, text: "psst, over here" })
  await b.until(event => event.type === "whisperResult" && event.result === 0, "the server's word on it", markB)
  markB = b.count()
  mark = a.count()
  a.session.whisper(nameB, "I hear you")
  assert.equal((await b.until(event => event.type === "whisper", "A's answer", markB)).text, "I hear you")
  await a.until(event => event.type === "whisperResult" && event.result === 0, "the server's word on A's answer", mark)
  mark = a.count()
  a.session.whisper(`Nobody${suffix}`, "anyone?")
  assert.equal((await a.until(event => event.type === "whisperResult", "the server's word on nobody", mark)).result, 1)

  // Things to store: Jellopy, Red Potions and a second Knife.
  const state = a.follow()
  const got = id => event => event.type === "itemAdded" && event.item.id === id
  await command(a, nameA, "@item 909 30", got(909))
  await command(a, nameA, "@item 501 10", got(501))
  await command(a, nameA, "@item 1201 1", got(1201))
  const held = id => [...state.items.values()].filter(item => item.id === id && !item.equipped)
  const total = id => held(id).reduce((sum, item) => sum + item.count, 0)
  const [jellopy, potions, knives] = [total(909), total(501), total(1201)]
  assert.ok(jellopy >= 30 && potions >= 10 && knives >= 1)

  // Waits until the state says so; storages answer through the character server, so not at once.
  const settled = async (done, what) => {
    for (let waited = 0; waited < 8000; waited += 50) {
      if (done()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`Timed out waiting for ${what}.`)
  }
  const open = async number => {
    if (state.storage) {
      a.session.storageClose()
      await settled(() => !state.storage, "the storage closing")
    }
    a.session.storageOpen(number)
    await settled(() => state.storage?.ready && storageNumber(state.storage.name) === number, `storage ${number}`)
  }
  const store = async id => {
    const before = state.storage.count
    for (const item of held(id)) a.session.storagePut(item.index, item.count)
    await settled(() => total(id) === 0 && state.storage.count > before, `item ${id} going in`)
  }
  const stored = () => Object.fromEntries([...state.storage.items.values()].reduce((sums, item) => sums.set(item.id, (sums.get(item.id) ?? 0) + item.count), new Map()))

  // The extra storages are opened by whispering their number to the server's storage script.
  await open(9)
  assert.equal(state.storage.name, "Storage 9")
  assert.equal(state.storage.max > 0, true)
  await store(909)
  await store(1201)
  await open(4)
  await store(501)
  assert.deepEqual(stored(), { 501: potions })
  // Opening a storage must not have touched the bag's other things.
  assert.ok([...state.items.values()].some(item => item.equipped), "the bag still knows what is worn")

  // Tidying carries everything into the first storage and leaves the others empty.
  const weights = { 909: 10, 501: 70, 1201: 400 }
  const result = await tidyStorages({ state, session: a.session, count: 9, weightOf: id => weights[id] ?? 0 })
  assert.deepEqual(result, { moved: jellopy + potions + knives, reason: undefined })
  await open(1)
  assert.deepEqual(stored(), { 909: jellopy, 501: potions, 1201: knives })
  for (const number of [4, 9]) {
    await open(number)
    assert.equal(state.storage.items.size, 0, `storage ${number} is empty`)
  }
  assert.equal(total(909) + total(501) + total(1201), 0, "nothing was left in the bag")

  // Taking something out again, and closing.
  await open(1)
  const potion = [...state.storage.items.values()].find(item => item.id === 501)
  a.session.storageTake(potion.index, 3)
  await settled(() => total(501) === 3, "three potions coming out")
  assert.equal(stored()[501], potions - 3)
  a.session.storageClose()
  await settled(() => !state.storage, "the storage closing")
})

// The guild's storage is Bifrost's addition on Pre-Renewal: rathena/Dockerfile turns off OFFICIAL_GUILD_STORAGE (its
// guild skill is Renewal's) and rathena/npc/bifrost_storage.txt opens it in a town. rAthena lets in positions with
// the storage right, one member at a time (storage_guild_storageopen).
test("real rAthena: a guild's master and a member given the right share the guild storage", { timeout: 120000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const suffix = randomBytes(4).toString("hex")
  const [nameA, nameB] = [`BifrostG${suffix}`, `BifrostM${suffix}`]
  // A is an administrator, so that the test can found the guild without an Emperium and hand out potions.
  const a = await enter(t, token, nameA, { group: 99 })
  const b = await enter(t, token, nameB)
  t.after(() => setAccountGroup(nameA, 0))
  const stateA = a.follow()
  const stateB = b.follow()
  const settled = async (done, what) => {
    for (let waited = 0; waited < 8000; waited += 50) {
      if (done()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`Timed out waiting for ${what}.`)
  }
  // Asks for the guild storage until the server's storage script answers with a line (dispbottom, ZC_NPC_CHAT); it
  // ignores a character that is still arriving.
  const refused = async (player, pattern) => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const mark = player.count()
      player.session.guildStorageOpen()
      await new Promise(resolve => setTimeout(resolve, 500))
      if (player.events.slice(mark).some(event => event.type === "message" && pattern.test(event.text))) return
    }
    throw new Error(`The storage script never said ${pattern}.`)
  }

  await refused(b, /not in a guild/)
  await command(a, nameA, `@guild Hall${suffix}`, event => event.type === "guildBelong" && event.master)
  let mark = b.count()
  a.session.guildInvite(nameB)
  const invite = await b.until(event => event.type === "guildInvite", "the guild's invitation", mark)
  b.session.guildReply(invite.guildId, true)
  // A new member hears of its guild through ZC_GUILD_INFO; ZC_UPDATE_GDID only comes on arriving.
  await settled(() => stateB.guild?.id === invite.guildId, "joining the guild")
  await refused(b, /does not have the right/)

  // The master opens it: 600 slots, and named so that the client shows it as the guild's.
  a.session.guildStorageOpen()
  await settled(() => stateA.storage?.ready, "the guild storage opening")
  assert.equal(stateA.storage.name, "Guild Storage")
  assert.equal(stateA.storage.guild, true)
  assert.equal(stateA.storage.max, 600)
  await command(a, nameA, "@item 501 4", event => event.type === "itemAdded" && event.item.id === 501)
  const potion = [...stateA.items.values()].find(item => item.id === 501)
  a.session.storagePut(potion.index, 4)
  await settled(() => stateA.storage.count === 1, "the potions going in")

  // The master gives the member's position the storage right; the whole guild hears of the change.
  a.session.guildPage(1)
  a.session.guildPage(2)
  await settled(() => [...(stateA.guild.members.values())].some(member => member.name === nameB), "the member list")
  const position = [...stateA.guild.members.values()].find(member => member.name === nameB).position
  await settled(() => stateA.guild.positions.get(position)?.mode !== undefined && stateA.guild.positions.get(position)?.name, "the positions")
  const old = stateA.guild.positions.get(position)
  a.session.guildPositions([{ ...old, mode: old.mode | 0x100 }])
  await settled(() => (stateB.guild?.positions.get(position)?.mode ?? 0) & 0x100, "the member hearing of the new right")

  // One member at a time: while the master has it open, the member is turned away.
  await refused(b, /already open, or another guild member is using it/)
  a.session.storageClose()
  await settled(() => !stateA.storage, "the master closing it")
  b.session.guildStorageOpen()
  await settled(() => stateB.storage?.ready, "the member opening it")
  assert.equal(stateB.storage.guild, true)
  assert.deepEqual([...stateB.storage.items.values()].map(item => [item.id, item.count]), [[501, 4]])
  b.session.storageClose()
  await settled(() => !stateB.storage, "the member closing it")
})

test("real rAthena: the Trainer takes an ordinary player to 99 and 50 in another job", { timeout: 120000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostH${randomBytes(4).toString("hex")}`
  // An ordinary player: the Trainer asks for no rights. Helpers are off by default, so CI starts the stack with
  // BIFROST_HELPERS=on (.github/workflows/ci.yml).
  const novice = await enter(t, token, name)
  const state = novice.follow()
  const { session } = novice
  const trainer = await novice.until(event => event.type === "entity" && event.name === "Trainer", "the Trainer in Prontera")
  const said = from => novice.events.slice(from).filter(event => event.type === "npcSay").map(event => event.text).join(" ")
  // Turns the page and gives the list that follows it.
  const turn = async () => {
    const mark = novice.count()
    session.npcContinue(trainer.id)
    return novice.until(event => event.type === "npcMenu" && event.id === trainer.id, "the Trainer's list", mark)
  }
  // Picks an entry of a list by what it says; `then` is what the script does next: another list, or a page to read.
  const pick = async (menu, label, then) => {
    const index = menu.options.findIndex(option => (label instanceof RegExp ? label.test(option) : option === label))
    assert.ok(index >= 0, `the list has ${label}: ${menu.options.join(" | ")}`)
    const mark = novice.count()
    session.npcSelect(trainer.id, index + 1)
    const event = await novice.until(item => item.type === then && item.id === trainer.id, `what follows ${label}`, mark)
    return { event, mark }
  }

  let mark = novice.count()
  session.talkToNpc(trainer.id)
  await novice.until(event => event.type === "npcNext" && event.id === trainer.id, "the Trainer's greeting", mark)
  assert.match(said(mark), /You are a level 1 Novice, job level 1[.]/)

  // The highest levels a Novice can have.
  let step = await pick(await turn(), "The highest levels my job allows", "npcNext")
  assert.match(said(step.mark), /You are a level 99 Novice, job level 10[.]/)
  assert.deepEqual([state.self.level, state.self.jobLevel], [99, 10])

  // Another job, through the two lists: the kind of job, then the job. It comes with its highest levels.
  const kinds = await pick(await turn(), "Another job", "npcMenu")
  const jobs = await pick(kinds.event, "First jobs", "npcMenu")
  assert.equal(jobs.event.options.at(-1), "None after all")
  step = await pick(jobs.event, /^Swords?man$/, "npcNext")
  assert.match(said(step.mark), /Your job is now Swords?man/)
  assert.deepEqual([state.self.job, state.self.level, state.self.jobLevel], [1, 99, 50])
  // It went there as a player does: nine points from the Novice's job levels, 49 from the Swordsman's.
  assert.equal(state.self.skillPoints, 58)

  // A cart goes with the Pushcart skill, which a Swordsman does not have: the Trainer says so.
  const rides = await pick(await turn(), "A cart, a mount or a falcon", "npcMenu")
  step = await pick(rides.event, "A pushcart", "npcNext")
  assert.match(said(step.mark), /A cart goes with the Pushcart skill/)

  // A transcendent job up another road. The Trainer starts that road again from High Novice and walks it,
  // so the character has the points of every job on it.
  const late = await pick(await turn(), "Another job", "npcMenu")
  const trans = await pick(late.event, "Transcendent jobs", "npcMenu")
  step = await pick(trans.event, /^High Wizard$/, "npcNext")
  assert.match(said(step.mark), /Your job is now High Wizard/)
  assert.equal(state.self.job, 4010)

  // Leaving: the script says goodbye and closes, and the client answers the close.
  const goodbye = await pick(await turn(), "Nothing, thank you", "npcClose")
  assert.match(said(goodbye.mark), /Come back any time/)
  session.npcCancel(trainer.id)

  // The server says when the tabs of the Skill Tree open: for a High Wizard after the Novice's nine points
  // and the Mage's 49. The character has exactly those and its own job's.
  mark = novice.count()
  session.askSkillGates()
  await novice.until(event => event.type === "message" && event.text.startsWith("bifrost:gates"), "the answer about the skill tabs", mark)
  assert.deepEqual(state.skillGates, { job: 4010, steps: [
    { opens: "first", points: 9 }, { opens: "second", points: 49 },
  ] })
  assert.equal(state.self.skillPoints, 9 + 49 + state.self.jobLevel - 1)
  // The line is for the client, not for the chat.
  assert.equal(state.chat.some(line => line.text.startsWith("bifrost:gates")), false)

  // The supply sellers stand across the square: the one for Ninjas sells shuriken, kunai and their stones.
  const seller = await novice.until(event => event.type === "entity" && event.name === "Ninja Supplies", "the Ninja supply seller")
  mark = novice.count()
  session.talkToNpc(seller.id)
  await novice.until(event => event.type === "shopChoice" && event.id === seller.id, "the buy or sell question", mark)
  session.shopDeal(seller.id, false)
  const goods = await novice.until(event => event.type === "shopBuy", "the seller's goods", mark)
  const sold = new Set(goods.items.map(item => item.id))
  for (const id of [13250, 13255, 7521]) assert.ok(sold.has(id), `the seller has item ${id}`)
  session.shopClose()
})

test("a KVM finisher can collect the reward and queue again while the arena is closing", { timeout: 165000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const kvm = "KVM (Level 59 and below"
  const suffix = randomBytes(4).toString("hex")
  const name = `Kvm0${suffix}`
  const captain = await enter(t, token, name, { group: 99 })
  t.after(() => setAccountGroup(name, 0))
  const players = [captain]
  for (let i = 1; i < 10; i++) players.push(await enter(t, token, `Kvm${i}${suffix}`))
  // Once in CI an application right after the ten sign-ins went unanswered (the server logged nothing), so one
  // that gets no answer is sent again, as a player presses Join again. A late answer to the first one makes the
  // second come back "duplicate": the player is in the queue either way.
  for (const p of players) {
    let reply
    let attempt = 0
    for (; !reply; attempt++) {
      const mark = p.count()
      p.session.battlegroundJoin(kvm)
      reply = await p.until(e => e.type === "battlegroundApplied", "the KVM application", mark, 6000).catch(error => {
        if (attempt === 2) throw error
      })
    }
    const answers = attempt === 1 ? ["accepted"] : ["accepted", "duplicate"]
    assert.ok(answers.includes(reply.result), `KVM application: ${reply.result}`)
  }
  await Promise.all(players.map(async p => {
    const invite = await p.until(e => e.type === "battlegroundReady", "KVM admission")
    p.session.battlegroundAnswer(true, invite.name, invite.lobby)
  }))
  // kvm03.txt counts both teams when the preparation minute ends. Force a win at that point.
  await captain.until(e => e.type === "battlegroundScore" && e.lion === 5 && e.eagle === 5, "KVM to start", 0, 75000)
  // The team's own chat reaches the five of one side, the speaker among them, and nobody of the other.
  const marks = players.map(p => p.count())
  captain.session.teamSay(name, "left side")
  await captain.until(e => e.type === "teamChat" && e.text === `${name} : left side`, "the team's chat", marks[0])
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(players.filter((p, i) => p.events.slice(marks[i]).some(e => e.type === "teamChat")).length, 5)
  captain.session.say(name, "@doommap")
  const officer = await captain.until(e => e.type === "entity" && e.name?.startsWith("KVM Officer"), "the reward officer")
  const mark = captain.count()
  captain.session.talkToNpc(officer.id)
  await captain.until(e => e.type === "npcClose" && e.id === officer.id, "the KVM reward", mark)
  captain.session.npcCancel(officer.id)
  await captain.until(e => e.map === "prontera.gat", "the return to town", mark)
  const rejoin = captain.count()
  captain.session.battlegroundJoin(kvm)
  const reply = await captain.until(e => e.type === "battlegroundApplied", "the next application", rejoin)
  assert.equal(reply.result, "accepted")
  const next = await captain.until(e => e.type === "battlegroundQueue", "the next roster", rejoin)
  assert.equal(next.waiting, 1)
})

test("real rAthena walks the route the client works out for it", { timeout: 90000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostW${randomBytes(4).toString("hex")}`
  const walker = await enter(t, token, name)
  const start = walker.map.position
  // Prontera's square is open ground here, so the route is the search's own choice: for nine cells east
  // and four south it is four diagonal steps and then five straight ones. A shortest-path search could
  // just as well go straight first, which is where the character on screen used to part from the server.
  const goal = { x: start.x + 9, y: start.y - 4 }
  const route = findPath(() => true, 400, 400, start, goal)
  assert.deepEqual(route.slice(0, 5).map(cell => [cell.x - start.x, cell.y - start.y]), [[0, 0], [1, -1], [2, -2], [3, -3], [4, -4]])

  // The server takes nothing from a character that has not finished arriving: ask until it sets off.
  let mark = walker.count()
  let off
  for (let attempt = 0; attempt < 12 && !off; attempt++) {
    walker.session.move(goal.x, goal.y)
    await new Promise(resolve => setTimeout(resolve, 400))
    off = walker.events.slice(mark).find(event => event.type === "selfWalk")
  }
  assert.ok(off, "the character set off")
  assert.deepEqual(off.position, goal)

  // Part of the way there it is sent back; the server then says which cell it turns round on.
  mark = walker.count()
  walker.session.move(start.x, start.y)
  const turned = await walker.until(event => event.type === "selfWalk", "the character turning round", mark)
  const index = route.findIndex(cell => cell.x === turned.from.x && cell.y === turned.from.y)
  assert.ok(index > 0, `the server was on (${turned.from.x}, ${turned.from.y}), which is on the client's route`)
  // And it was on the diagonal part: a straight-first walk would have had it level with where it started.
  assert.equal(turned.from.y < start.y, true)
})
