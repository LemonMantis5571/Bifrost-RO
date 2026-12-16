// Bifrost world rules use synthetic players, map cells and packet events.
import assert from "node:assert/strict"
import test from "node:test"
import { campaign } from "../bots/guilds.mjs"
import { observeConquest, partners } from "../bots/strategy.mjs"
import { careerJob, promotion, train, trainingGround } from "../bots/careers.mjs"
import { spawnCell } from "../bots/provision.mjs"
import { battleLine, expeditionGround, levelingParty, squadAction } from "../bots/squads.mjs"
import { shop, kafra } from "../bots/services.mjs"
import { batchCharacterStatements, huntZones, jobs, skills } from "../bots/builds.mjs"
import { marketEvent, marketTick, purchaseReceipt } from "../bots/market.mjs"
import { workshopEvent, workshopTick, workshopTrip } from "../bots/workshop.mjs"
import { marketBook, marketPurchase, marketStock } from "../world/economy.mjs"
import { createLife, memoryGreeting, remember } from "../world/life.mjs"

const now = 1000000
const chief = guildId => ({ guildId, guildSize: 3, life: createLife("Chief" + guildId) })
test("guild strength changes partners and a stolen castle interrupts an alliance for a week", () => {
  const chiefs = [1,2,3].map(chief)
  const [a,b,c] = chiefs
  assert.ok(partners(a,c,chiefs,now))
  a.guildSize = 10
  assert.ok(partners(b,c,chiefs,now))
  assert.ok(!partners(a,c,chiefs,now))
  observeConquest(chiefs, [0,b.guildId], [0,c.guildId], now)
  assert.equal(c.life.campaigns.captures, 1)
  assert.equal(b.life.campaigns.grudges[3].castle, 1)
  assert.ok(!partners(b,c,chiefs,now))
  assert.ok(partners(b,c,chiefs,now + 7 * 86400000))
  observeConquest(chiefs, [0,3], [0,3], now)
  assert.equal(c.life.campaigns.captures, 1)
})

test("campaigns use different approaches, coordinate attacks, take revenge and defend home", () => {
  const choose = (owners, id, opts) => campaign(owners, id, new Set([9]), new Set(), opts)
  const empty = [0,0,0,0,0]
  assert.equal(new Set([1,2,3].map(id => choose(empty,id).map)).size, 3)
  assert.equal(choose(empty,2,{ rally: 4 }).map, "prtg_cas05")
  const record = { grudges: { 4: { at: now, castle: 3 } } }
  assert.equal(choose([0,0,0,4,0],1,{ record, now }).map, "prtg_cas04")
  assert.equal(choose([0,0,0,4,1],1,{ record, now }).action, "defend")
  assert.equal(choose([0,0,9,0,0],1,{ strength: 3 }).action, "defend")
  assert.equal(choose([0,0,9,0,0],1,{ strength: 9 }).action, "siege")
})

const prices = { 909: { buy: 6, sell: 3, weight: 1 }, 1201: { buy: 50, sell: 25, weight: 10 } }
const offers = [{ id: 909, index: 4, price: 5, count: 30 }, { id: 1201, index: 5, price: 1000, count: 1 }]
test("merchants undercut live local rivals, respect the resale floor and protect favorites", () => {
  const book = marketBook()
  book.observe(1,"geffen",offers,now)
  assert.equal(book.prices("geffen",1,now).size, 0)
  assert.equal(book.prices("prontera",2,now).size, 0)
  const stock = competitors => marketStock([offers[0], { ...offers[1], favorite: true }], prices, competitors)
  assert.deepEqual(stock(book.prices("geffen",2,now)), [{ ...offers[0], price: 4 }])
  assert.equal(stock(new Map([[909,2]]))[0].price, 4)
  assert.equal(stock(book.prices("geffen",2,now+120000))[0].price, 5)
})

test("equipment goals beat supplies only within budget, and receipts count exactly once", () => {
  const bot = { inventory: new Map(), marketConfig: { enabled: true }, marketPrices: prices, zeny: 40000,
    marketSpent: 0, marketBrowsing: 77, units: new Map(), plan: {}, job: {}, session: { vendingBuy(...args) { bot.sent = args } } }
  marketEvent(bot,{ type:"vendingList", owner:77, shopId:3, items:offers },now,marketBook(),() => [1201])
  assert.deepEqual(bot.sent,[77,3,[{ index:5, amount:1 }]])
  purchaseReceipt(bot, offers[0], now)
  assert.equal(bot.marketSpent,0)
  purchaseReceipt(bot, offers[1], now)
  purchaseReceipt(bot, offers[1], now)
  assert.equal(bot.marketSpent,1000)
  const opts = { prices, zeny:20000, weight:10, maxWeight:1000, materials:[[909,10]], goals:[1201], inventory:new Map([[1,{id:909,count:3}]]) }
  assert.equal(marketPurchase(offers,opts).amount,7)
  assert.equal(marketPurchase(offers,{ ...opts, competing:new Map([[909,4]]) }), undefined)
})

test("a merchant setting up shop starts nothing else until its cart is there, and gives up on one that never comes", () => {
  const sent = []
  const bot = {
    job: { name: "Blacksmith" }, plan: {}, map: "prontera", position: { x: 150, y: 150 }, accountId: 9, random: () => 0.5, life: undefined,
    marketConfig: { enabled: true }, marketPrices: prices, marketShops: new Map(), marketCart: new Map(), marketStockIds: new Set(),
    marketNext: 0, marketSetupUntil: 0, marketCartAsked: 0, marketHasCart: false, units: new Map(), questLog: new Map(),
    inventory: new Map([[1, { index: 1, id: 909, kind: 3, count: 30 }]]),
    session: { whisper: (...args) => sent.push(args), cartPut: () => sent.push(["cartPut"]), useSkill() {} },
  }
  const hooks = { keep: () => new Set(), occupied: () => [], walk() {}, stopped: () => true }
  const tick = at => marketTick(bot, at, hooks)
  assert.equal(tick(now), true)
  assert.deepEqual(sent, [["npc:BifrostBotWorld", "cart"]])
  // A false here let the bot's turn go on to an errand, which sold the goods or took it out of town.
  assert.equal(tick(now + 1200), true, "the cart is on its way")
  marketEvent(bot, { type: "cartInfo" }, now + 2000)
  assert.equal(tick(now + 5000), true)
  assert.deepEqual(sent.at(-1), ["cartPut"])
  assert.equal(tick(now + 6000), true, "the shop opens in a moment")
  assert.equal(tick(now + 9500), false)
  // No cart after three requests.
  Object.assign(bot, { marketHasCart: false, marketNext: 0, marketSetupUntil: 0 })
  const asked = [0, 5000, 10000, 15000].map(after => tick(now + 100000 + after))
  assert.deepEqual(asked, [true, true, true, false])
  assert.equal(tick(now + 116000), false)
})

test("an NPC sale records actual proceeds and keeps reserved goods out of the offer", async () => {
  const inventory = new Map([[1,{ index:1, id:909, kind:3, count:30 }], [2,{ index:2, id:998, kind:3, count:2 }]])
  const replies = [{ type:"shopChoice" }, { type:"shopSell", items:[{ index:1 },{ index:2 }] },
    { type:"shopResult" }, { type:"shopChoice" }, { type:"shopBuy", items:[] }]
  const bot = {
    inventory, questLog:new Map(), life:createLife("Smith"), zeny:300, random:()=>0,
    async until(matches) {
      const packet = replies.shift()
      assert.ok(matches(packet))
      return packet
    },
    session: {
      talkToNpc() {}, shopDeal() {}, shopClose() {},
      shopSell(items) {
        assert.deepEqual(items,[{ index:1, amount:30 }])
        bot.zeny += 90
      },
    },
  }
  await shop(bot,{ id:5 },false,undefined,{ keep:()=>new Set([998]), pause:()=>{}, gearPlan:()=>{} })
  assert.equal(replies.length,0)
  assert.equal(bot.life.earnings,90)
})

test("Kafra saves update the bot home only after acknowledgement", async () => {
  const bot = { plan:{}, map:"geffen" }
  let saved = 0
  for (const text of ["Unavailable", "Your position has been saved."]) {
    await kafra(bot,{ id:5 },"save",{ talk:async()=>({ text }), saveSoon:()=>saved++ })
  }
  assert.equal(saved,1)
  assert.equal(bot.plan.saveMap,"geffen")
})

test("workshop trips require real ingredients and leave hired companions alone", () => {
  const bot = { plan:{}, job:{ name:"Alchemist" }, marketConfig:{ enabled:true }, map:"geffen",
    weight:10, maxWeight:1000, inventory:new Map([[1,{ id:507,count:1,favorite:true }]]) }
  assert.equal(workshopTrip(bot,now),false)
  bot.inventory.get(1).favorite = false
  assert.equal(workshopTrip(bot,now),true)
  bot.companion = { owner:{} }
  assert.equal(workshopTrip(bot,now),false)
})

test("a workshop requires stock, a skill and a matching recipe from the map server", () => {
  const sent = []
  const bot = { plan:{}, marketConfig:{ enabled:true }, map:"prontera", enteredMapAt:0, weight:10, maxWeight:1000,
    job:{ name:"Blacksmith" }, learnedSkills:new Map([[94,5]]), inventory:new Map([[1,{ index:1, id:612,count:1 }]]),
    session:{ use:id=>sent.push(id), makeItem:id=>sent.push(id) } }
  assert.equal(workshopTick(bot,now),undefined)
  bot.inventory.set(2,{ id:1002,count:1 })
  assert.ok(workshopTick(bot,now+60000))
  workshopEvent(bot,{ type:"makableItems",items:[{ itemId:998 }] },now+60200)
  assert.deepEqual(sent,[1,998])
  bot.party = {}
  workshopEvent(bot,{ type:"makableItems",items:[{ itemId:998 }] },now+60400)
  assert.equal(sent.at(-1),0)
})

test("apprentices obey level gates, spend real points and keep established jobs untouched", () => {
  assert.equal(batchCharacterStatements([], [{ bot:{ career:"agile" }, charId:12 }]), "")
  assert.equal(promotion(7,98,50,"Knight"), undefined)
  assert.equal(promotion(12,99,49,"Assassin"), undefined)
  assert.equal(promotion(12,99,50,"Assassin"), "rebirth")
  assert.equal(promotion(4001,1,10,"Assassin"), "thief")
  assert.equal(promotion(4013,99,70,"Assassin"), undefined)
  assert.equal(trainingGround(1,huntZones).map,"prt_fild08")
  const plan = { job:"Knight", career:"sturdy", level:1 }
  const sent = []
  const bot = { plan, job:careerJob(plan,0,{}), jobLevel:1, enteredMapAt:0, training:{ str:1, agi:1, statusPoints:2, skillPoints:1 },
    learnedSkills:new Map(), inventory:new Map(), session:{ addStat:s=>sent.push(s), addSkillPoint:s=>sent.push(s) } }
  assert.equal(bot.job.name,"Novice")
  train(bot,now)
  assert.deepEqual(sent,["str",1])
  assert.equal(careerJob({},0,jobs[0]),jobs[0])
})

function member(name, archetype, level) {
  return { plan:{ name,level }, job:{ archetype }, life:createLife(name) }
}
test("party recruitment respects the full shared EXP span and favors balanced dungeon parties", () => {
  const lead = member("A","caster",60)
  const tank = member("B","tank",59)
  const healer = member("C","support",68)
  const excluded = member("D","melee",50)
  const group = [lead,...levelingParty(lead,[excluded,tank,healer])]
  assert.deepEqual(group,[lead,healer,tank])
  const zones = [{ kind:"field", level:59, cost:1 },{ kind:"dungeon", level:60, cost:4 }]
  assert.equal(expeditionGround(group,zones,()=>0).kind,"dungeon")
  assert.equal(expeditionGround([lead],zones,()=>0).kind,"field")
})

test("a loyal companion remembers an expedition across reload and distinguishes a rival", () => {
  const life = createLife("Scout")
  for (const [i,kind] of ["rescued","expedition","rescued"].entries()) remember(life,{ kind,who:"Fern",map:"gl_prison" },now+i)
  remember(life,{ kind:"rival",who:"Reed" },now+5)
  const saved = createLife("Scout",JSON.parse(JSON.stringify(life)))
  assert.equal(saved.relationships.Fern.bond,"loyal")
  assert.match(memoryGreeting(saved,"Fern"),/gl_prison/)
  assert.match(memoryGreeting(saved,"Reed"),/rematch/)
})

test("spawns and frontline positions avoid walls and occupied cells", () => {
  const grid = { width:24,height:24,cells:new Uint8Array(24*24) }
  grid.cells[18*24+14] = 1
  assert.deepEqual(spawnCell(grid,{ x:12,y:12 },()=>0),{ x:14,y:18 })
  grid.cells.fill(1)
  const anchor = { x:12,y:12 }, enemy = { x:18,y:12 }
  assert.equal(battleLine(grid,anchor,enemy,"support",[]).x,8)
  assert.equal(battleLine(grid,anchor,enemy,"tank",[{ x:15,y:12 }]).y,10)
})

test("party members yield duplicate control spells and retreat when critically hurt", () => {
  const grid = { width:24,height:24,cells:new Uint8Array(24*24).fill(1) }
  const ctx = { self:{ accountId:1,position:{ x:10,y:10 },hp:1000,maxHp:1000,sp:100,maxSp:100 },
    job:jobs.find(job=>job.name==="Blacksmith"), grid, now, map:"prt_fild08", stance:"aggressive",
    party:{ name:"Party",members:new Map() }, units:new Map([2,3,4].map(id=>[id,{ id,kind:5,job:1002,position:{ x:11,y:8+id } }])),
    inventory:new Map(), cooldowns:new Map(), statuses:new Map(), aggroTargets:new Map(), learnedSkills:new Map([[skills.hammerFall,5]]) }
  const claims = new Map()
  assert.equal(squadAction(ctx,claims,now)?.skill,skills.hammerFall)
  assert.notEqual(squadAction(ctx,claims,now+1)?.skill,skills.hammerFall)
  assert.equal(squadAction(ctx,claims,now+3000)?.skill,skills.hammerFall)
  ctx.self.hp = 200
  ctx.learnedSkills = new Map([[1,9]])
  assert.equal(squadAction(ctx,claims,now)?.type,"move")
})
