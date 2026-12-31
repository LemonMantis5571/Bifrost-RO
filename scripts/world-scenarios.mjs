// Scripted test players exercise the real map server. All seeding happens offline in a disposable database.
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import * as codec from "../client/login-codec.mjs"
import { GameSession } from "../client/session.mjs"
import { train } from "../server/bots/careers.mjs"
import { talkNpc } from "../server/bots/dialogue.mjs"
import { batchAccountStatements, batchCharacterStatements, batchLoadoutStatements, skills } from "../server/bots/builds.mjs"
import { workshopEvent, workshopTick } from "../server/bots/workshop.mjs"
import { marketPurchase } from "../server/world/economy.mjs"

export async function worldScenarios(sql, token) {
  const salt = randomBytes(3).toString("hex")
  const sessions = []
  function seed(job, i, items, career, spawn = { map: "prontera", x: 160, y: 185 }) {
    const name = "Probe" + salt + i
    const bot = { username: "bot" + name, password: randomBytes(8).toString("hex"), name, sex: "M",
      role: "wanderer", level: 99, hair: 1, hairColor: 1, job, career: career && "agile" }
    const [[account]] = sql(batchAccountStatements([bot]) + " SELECT account_id FROM login WHERE userid='" + bot.username + "';")
    const [[id]] = sql(batchCharacterStatements([{ bot, accountId: account, spawn }], [])
      + " SELECT char_id FROM `char` WHERE account_id=" + account + ";")
    sql(batchLoadoutStatements([{ bot, charId: id }]) +
      "CREATE TABLE IF NOT EXISTS bifrost_world_bots (account_id INT PRIMARY KEY); INSERT INTO bifrost_world_bots VALUES (" + account + ");" +
      items.map(([item,n]) => "INSERT INTO inventory (char_id,nameid,amount,identify) VALUES (" + [id,item,n,1].join(",") + ");").join("") +
      (career ? "UPDATE `char` SET class=" + career[0] + ",base_level=" + career[1] + ",job_level=" + career[2] + " WHERE char_id=" + id + ";" : ""))
    return bot
  }
  async function login(plan) {
    const events = []
    const p = { plan, events, random: Math.random, inventory: new Map(), learnedSkills: new Map(), job: { name: plan.job },
      marketConfig: { enabled: true }, worldNews: [], weight: 0, maxWeight: 100000, zeny: 5000000 }
    const session = p.session = new GameSession(codec, e => {
      events.push(e)
      if (e.type === "characters") session.select(0)
      if (e.type === "map") { p.map = e.map.replace(/[.]gat$/, ""); p.enteredMapAt = Date.now(); p.accountId = session.accountId }
      if (e.type === "entity" && e.name === "Bifrost Hall") p.hall = e.id
      if (e.type === "inventoryItems" && e.inventory === 0) for (const item of e.items) p.inventory.set(item.index, item)
      if (e.type === "itemAdded") p.inventory.set(e.item.index, e.item)
      if (e.type === "itemRemoved") {
        const item = p.inventory.get(e.index)
        if (item && (item.count -= e.count) <= 0) p.inventory.delete(e.index)
      }
      if (e.type === "skills") for (const sk of e.skills) p.learnedSkills.set(sk.id, sk.level)
      if (p.busyDialog && e.type.startsWith("npc")) { p.npcQueue.push(e); p.npcWake?.() }
      if (e.type === "makableItems" || e.type === "itemAdded" || e.type === "makingResult") workshopEvent(p, e, Date.now())
    })
    sessions.push(session)
    p.wait = async (type, predicate = (..._) => true, since = 0, ms = 7000) => {
      const expires = Date.now() + ms
      while (Date.now() < expires) {
        const found = events.slice(since).find(e => e.type === type && predicate(e))
        if (found) return found
        await sleep(80)
      }
      const hints = events.slice(since).filter(e => ["error","message","makingResult","npcSay","npcMenu","makableItems","skillFailed","changeMap","storageCount","inventoryStart","partyOption"].includes(e.type))
      throw Error(plan.name + " missing " + type + " " + JSON.stringify(hints.slice(-6)))
    }
    p.talk = (...menus) => talkNpc(p, () => false, p.hall, menus)
    session.connect(token, plan.username, plan.password)
    await p.wait("map")
    return p
  }
  const pass = text => console.log("PASS", text)
  try {
    const roles = [seed("Lord Knight", 0, [[714,1],[909,10]]), seed("Blacksmith", 1, [[1002,20],[612,20],[613,15],[909,200]]),
      seed("Alchemist", 2, [[507,15],[1093,15],[7134,15],[7144,1]]), seed("High Priest", 3, [])]
    const [customer, smith, brewer, priest] = await Promise.all(roles.map(login))
    await sleep(3500)
    assert.ok(customer.hall, "Hall visible at Prontera")
    const a = customer.session
    const order = await customer.talk(/Workshop/, /Commission an/, /Iron/)
    assert.match(order.text, /on the board/)
    async function craft(bot, id) {
      // Native success rolls consume ingredients on failure. Retry only actual failures.
      for (let retry = 0; retry < 12; retry++) {
        const mark = bot.events.length
        bot.workshopAt = 0
        const started = workshopTick(bot, Date.now())
        if (!started) console.log(bot.map, [...bot.inventory.values()].map(item => [item.id,item.count]))
        assert.ok(started, "craft attempt " + id)
        await bot.wait("makableItems", () => true, mark)
        await sleep(1100)
        const result = bot.events.slice(mark).find(e => e.type === "makingResult")
        if (bot.deliver === id) {
          assert.equal(result?.ok, true)
          return
        }
        assert.equal(result?.ok, false, "An accepted craft should deliver an item")
        await sleep(1700)
      }
      throw Error("All attempts failed for " + id)
    }
    await craft(smith, 998)
    for (let n = 0; n < 6; n++) {
      const mark = smith.events.length
      smith.workshopAt = 0
      workshopTick(smith, Date.now())
      await smith.wait("message", e => /Commission delivered/.test(e.text), mark)
      const claim = await customer.talk(/Workshop/, /Keep waiting/)
      if (claim.text.includes("is ready")) break
      assert.ok(n < 5, "funded commission")
      await craft(smith,998)
    }
    pass("smelting and funded commission settlement")
    assert.match((await customer.talk(/Workshop/, /Commission an/, /Forged Knife/)).text, /on the board/)
    for (let n = 0; n < 10; n++) {
      await craft(smith, 998)
      smith.deliver = undefined
      const mark = smith.events.length
      smith.workshopAt = 0
      workshopTick(smith,Date.now())
      const result = await smith.wait("makingResult", () => true, mark)
      await sleep(1200)
      if (!result.ok) continue
      const paidAt = smith.events.length
      smith.workshopAt = 0
      workshopTick(smith,Date.now())
      await smith.wait("message",e => /Commission delivered/.test(e.text), paidAt)
      break
    }
    assert.match((await customer.talk(/Workshop/, /Keep waiting/)).text, /is ready/)
    pass("commissioned forged equipment")
    await craft(brewer, 501)
    pass("Pharmacy")
    smith.session.whisper("npc:BifrostBotWorld", "cart")
    await smith.wait("cartInfo")
    await sleep(600)
    smith.session.cartPut([...smith.inventory.values()].find(i => i.id === 909).index, 10)
    const { item } = await smith.wait("cartAdded", e => e.item.id === 909)
    smith.session.move(156, 170)
    a.move(157, 170)
    await sleep(3700)
    smith.session.useSkill(skills.vending, 10, smith.accountId)
    await smith.wait("vendingSetup")
    smith.session.vendingOpen("Foundry", [{ index: item.index, amount: 10, price: 3 }])
    await customer.wait("vendingSign", e => e.owner === smith.accountId)
    a.vendingBrowse(smith.accountId)
    const list = await customer.wait("vendingList")
    const buy = marketPurchase(list.items, { prices: {909:{buy:4,sell:2,weight:10}}, zeny: 5000, maxWeight: 30000, materials:[[909,10]] })
    assert.equal(buy.amount,10)
    a.vendingBuy(list.owner,list.shopId,[{index:buy.index,amount:buy.amount}])
    await smith.wait("vendingSold")
    await customer.wait("itemAdded", e => e.item.id === 909)
    smith.session.vendingClose()
    pass("vending payment and materials arriving")
    a.move(160, 185)
    smith.session.move(160, 185)
    await sleep(3600)
    a.guildCreate("Hall" + salt)
    await customer.wait("guildBelong", e => e.guildId > 0)
    await sleep(800)
    await customer.talk(/Guild headquarters/, /Post recruitment/)
    await customer.wait("message", e => e.text.includes("Recruitment notice"))
    await customer.talk(/Guild headquarters/, /Contribute/)
    await customer.wait("message", e => e.text.includes("guild EXP"))
    await customer.talk(/Guild headquarters/, /Open guild/)
    await customer.wait("storageCount", e => e.max === 600)
    a.storageClose()
    await customer.wait("storageClosed")
    pass("headquarters, recruitment, supplies and guild storage")
    const scout = await login(seed("Sniper", 10, [], undefined, { map: "gef_fild07", x: 185, y: 192 }))
    await sleep(2500)
    const start = scout.events.length
    const status = await customer.talk(/Regional watch/)
    assert.match(status.text, /invasion|region is safe|watch is quiet/)
    await sleep(900)
    const raiders = new Set(scout.events.slice(start).filter(e => e.type === "entity" && e.kind === 5 && e.job === 1007).map(e => e.id))
    assert.ok(raiders.size >= 12, "regional watch spawned 12 raiders, saw " + raiders.size)
    for (const id of raiders) {
      const from = scout.events.length
      scout.session.attack(id)
      await scout.wait("vanish", e => e.reason === 1 && e.id === id, from)
      await sleep(300)
    }
    const chest = await scout.wait("entity", e => e.name?.startsWith("Watch Chest"))
    scout.session.move(194,192)
    await sleep(2600)
    scout.session.talkToNpc(chest.id)
    await scout.wait("itemAdded", e => e.item.id === 603)
    await sleep(350)
    scout.session.talkToNpc(chest.id)
    await scout.wait("message", e => e.text.includes("No treasure"))
    pass("regional watch, invasion clearance, single treasure claim")
    for (const [lead, ally, mode, map] of /** @type {[any, any, RegExp, string][]} */ ([[customer, priest, /Thanatos/, "thana_boss"], [brewer, smith, /Satan/, "moc_fild21"]])) {
      lead.session.partyCreate("Hall" + lead.plan.name)
      await lead.wait("partyCreated", e => e.result === 0)
      await sleep(600)
      lead.session.partyInvite(ally.plan.name)
      const invite = await ally.wait("partyInvite")
      ally.session.partyReply(invite.partyId,true)
      await ally.wait("party")
      await sleep(500)
      lead.session.partyOption({expShare:true,itemShare:true,itemPickup:true})
      await ally.wait("partyOption", e => e.expShare === 1)
      await lead.talk(/Party challenges/,mode)
      const entered = await lead.wait("map", e => e.map.includes(map))
      await ally.talk(/Party challenges/,mode)
      await ally.wait("map",e=>e.map === entered.map)
      await lead.wait("entity", e => e.job === (map === "thana_boss" ? 1708 : 1916))
      pass("shared EXP, private " + entered.map + " and guardian spawn")
    }
    const cases = [
      [0,1,10,1], [1,45,40,7], [7,99,50,4001], [4001,1,10,4002], [4002,45,40,4008],
      [0,1,10,6], [6,45,40,12], [12,99,50,4001], [4001,1,10,4007], [4007,45,40,4013],
    ]
    const pupils = await Promise.all(cases.map((c,i) => login(seed(i < 5 ? "Knight" : "Assassin", i+11, [], c))))
    await sleep(3200)
    await Promise.all(pupils.map(async (p,i) => {
      p.job.id = cases[i][0]
      p.plan.level = cases[i][1]
      p.jobLevel = cases[i][2]
      train(p, Date.now())
      const result = await p.wait("message", e => e.text.startsWith("bifrost:career "))
      assert.equal(Number(result.text.split(" ")[1]), cases[i][3])
      if (i % 5 === 2) assert.match(result.text,/4001 1 1$/)
    }))
    pass("both five-stage careers including rebirth at seeded level gates")
  } finally {
    for (const session of sessions) session.close()
  }
}
