import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { test } from "node:test"
import { provisionAccount, setAccountGroup } from "../../scripts/account.mjs"
import { startWeb } from "../../server/web.mjs"
import { approachCell } from "../controls.mjs"
import * as loginCodec from "../login-codec.mjs"
import { GameSession } from "../session.mjs"

const root = path.resolve(import.meta.dirname, "../..")
const executable = path.join(root, "host", "bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")

async function startBridge(t) {
  const token = randomBytes(16).toString("hex")
  // The web side only needs to serve the client here; the game files are not involved.
  const web = await startWeb({
    assets: { read: async () => undefined }, client: path.join(root, "client"),
    locale: path.join(root, ".bifrost", "locale"), token,
  })
  t.after(() => web.close())
  const child = spawn(executable, [
    "-listen", "127.0.0.1:0", "-token", token, "-web-upstream", `127.0.0.1:${web.address().port}`,
  ], { cwd: root, stdio: ["ignore", "pipe", "inherit"] })
  t.after(() => child.kill())
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Bridge did not start.")), 5000)
    const finish = (error, result) => {
      clearTimeout(timeout)
      if (error) reject(error)
      else resolve(result)
    }
    let output = ""
    child.stdout.on("data", chunk => {
      output += chunk
      const match = output.match(/^listening ([^ ]+) token ([^ \r\n]+)/m)
      if (match) finish(null, { url: new URL(`http://${match[1]}/`), token: match[2] })
    })
    child.once("error", finish)
    child.once("exit", code => finish(new Error(`Bridge exited with status ${code}.`)))
  })
}

function player(t) {
  const events = []
  let wait
  const session = new GameSession(loginCodec, event => {
    events.push(event)
    wait?.()
  })
  t.after(() => session.close())
  function until(predicate, description, start = 0) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        wait = undefined
        reject(new Error(`Timed out waiting for ${description}.`))
      }, 14000)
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
  return { session, until, events, count: () => events.length }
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

test("real rAthena lets a player walk up to a monster and fight it to the death", { timeout: 120000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const name = `BifrostC${randomBytes(4).toString("hex")}`
  // An administrator, so that the test can put a Poring next to the character.
  const fighter = await enter(t, token, name, { group: 99 })
  t.after(() => setAccountGroup(name, 0))
  const self = fighter.map.accountId
  let cursor = fighter.count()
  // The server ignores commands until the character has finished arriving, so ask until a Poring is there.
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
      await new Promise(resolve => setTimeout(resolve, 900))
      fighter.session.attack(poring.id)
    }
  }
  assert.ok(blows.some(damage => damage > 0), "at least one blow landed")
  assert.equal(health.at(-1), 0)
  assert.deepEqual(health, health.toSorted((a, b) => b - a), "the Poring's health only went down")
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
  b.session.partyLeave()
  const left = await a.until(event => event.type === "partyLeave" && event.accountId === b.map.accountId, "B leaving", markA)
  assert.equal(left.result, 0)
})
