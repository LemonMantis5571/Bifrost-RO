// The player world API reuses game-proven capabilities. Content authoring stays behind the local admin server.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, stat } from 'node:fs/promises'
import { atomicJson } from './store.mjs'
import { randomBytes } from 'node:crypto'
import { gameQuery } from './database.mjs'
import path from 'node:path'
import { openMapCache } from '../mapcache.mjs'
import { worldStore, owns, companionSettings, readJson, readOwn } from './store.mjs'
import { buildCatalog, searchCatalog, atlasRoute } from './catalog.mjs'
import { createWardrobe } from './costumes.mjs'
import { itemHistory } from './items.mjs'
import { validateMod, buildModRuntime } from './mods.mjs'
import { companionOrders } from '../bots/social.mjs'
const execute=promisify(execFile)
async function nativeBootStamp(root){const {stdout:id}=await execute('docker',['compose','ps','-q','game'],{cwd:root});if(!/^[a-f0-9]{12,64}$/.test(id.trim()))throw new Error('The game container is not running');return (await execute('docker',['inspect','--format','{{.State.StartedAt}}',id.trim()],{cwd:root})).stdout.trim()}
const error=(status,message)=>Object.assign(new Error(message),{status})
async function body(request) {
  const chunks=[];let size=0
  for await(const chunk of request){size+=Buffer.byteLength(chunk);if(size>1200000)throw error(413,'Request too large');chunks.push(Buffer.from(chunk))}
  try{return JSON.parse(Buffer.concat(chunks).toString())}catch{throw error(400,'Invalid JSON')}
}
export function createWorldService({root,preferences,catalogBuilder=buildCatalog,query=statement=>gameQuery(root,statement),bootStamp=()=>nativeBootStamp(root)}) {
  const store=worldStore(root)
  const wardrobe=createWardrobe(store.folder)
  const buckets=new Map()
  let catalogPromise,catalogStamp
  const catalog=async()=>{
    const info=await stat(path.join(store.folder,'active.json')).catch(()=>undefined)
    const stamp=info?`${info.ino}:${info.mtimeMs}`:'none'
    if(stamp!==catalogStamp){catalogStamp=stamp;catalogPromise=undefined}
    return catalogPromise??=(async()=>{const settings=await store.read();const active=await readJson(path.join(store.folder,"active.json"),{mods:settings.mods});return catalogBuilder(root,{mods:Object.values(active.mods)})})()
  }
  async function actor(request){const ticket=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization??'')?.[1];if(!ticket)throw error(401,'Enter the game first');const identity=await preferences.verify(ticket);if(!identity.characterId)throw error(425,'Waiting for character verification');return identity}
  let reconciling
  async function reconcile(){
    if(reconciling)return reconciling
    reconciling=(async()=>{
      const config=await store.read()
      const pending=Object.entries(config.companions).filter(([,entry])=>entry.pending)
      if(!pending.length)return
      const codes=pending.map(([,entry])=>`'${entry.pending.code}'`).join(',')
      const rows=await query(`SELECT code,paid FROM bifrost_world_hires WHERE code IN (${codes}) AND consumed=0;`)
      const paid=new Set(rows.filter(row=>row[1]==='1').map(row=>row[0]))
      const consumed=[]
      await store.update(data=>{
        for(const [id] of pending){const entry=data.companions[id],invoice=entry?.pending;if(!invoice)continue
          if(paid.has(invoice.code)){
            entry.owner={accountId:invoice.accountId,characterId:invoice.characterId}
            entry.settings=companionSettings(entry.settings);entry.favorite??=false;entry.joinedAt=Date.now()
            consumed.push(invoice.code);delete entry.pending
          }else if(invoice.expires<Date.now())delete data.companions[id]
        }
      })
      if(consumed.length)await query(`UPDATE bifrost_world_hires SET consumed=1 WHERE code IN (${consumed.map(code=>`'${code}'`).join(',')});`)
    })()
    try{await reconciling}finally{reconciling=undefined}
  }
  // Twenty requests at once and two a second after that, for each account and each kind of request.
  function spend(key,message){
    const now=Date.now()
    const bucket=buckets.get(key)??{at:now,tokens:20}
    bucket.tokens=Math.min(20,bucket.tokens+(now-bucket.at)/500);bucket.at=now
    if(bucket.tokens<1)throw error(429,message)
    bucket.tokens--;buckets.set(key,bucket)
    if(buckets.size>2000)for(const [id,value] of buckets)if(now-value.at>60000)buckets.delete(id)
  }
  async function companionCommand(identity,input) {
    spend(`companion:${identity.accountId}`,'Too many companion commands; try again shortly')
    await reconcile()
    if(typeof input.bot!=='string'||!/^bot[a-z0-9_]{1,30}$/i.test(input.bot))throw error(400,'Invalid bot')
    const runtime=await store.snapshot()
    const configBefore=await store.read()
    const bot=runtime.at>Date.now()-15000?runtime.bots.find(bot=>bot.id===input.bot):undefined
    const action=input.action
    const offline=!bot
    if(offline&&(!['favorite','release','settings','bench'].includes(action)||!owns(configBefore.companions[input.bot],identity)))throw error(409,'This bot is not online')
    let paidReceipt
    if(action==='recruit'){
      const config=await store.read(),existing=config.companions[input.bot]
      if(existing?.owner&&!owns(existing,identity))throw error(403,'This companion belongs to another character')
      if(existing?.pending&&existing.pending.expires>Date.now()&&(existing.pending.accountId!==identity.accountId||existing.pending.characterId!==identity.characterId))throw error(409,'A recruitment is already pending')
      if(bot.leaderAccountId!==identity.accountId)throw error(409,'Invite the bot to your party first')
      const policy=config.companionPolicy??{}
      const fee=Math.min(1000000000,(policy.feePerLevel??0)*(bot.level??1))
      const item=policy.feeItem??0,count=policy.feeCount??0
      if((fee>0||item>0)&&!owns(existing,identity)){
        if(input.receipt){
          if(!/^[a-f0-9]{32}$/.test(input.receipt))throw error(400,'Invalid receipt')
          const rows=await query(`SELECT paid,consumed FROM bifrost_world_hires WHERE code='${input.receipt}' AND bot='${input.bot}' AND account_id=${identity.accountId} AND character_id=${identity.characterId} AND expires>=UNIX_TIMESTAMP();`)
          if(rows[0]?.[0]!=='1'||rows[0]?.[1]!=='0')throw error(409,'The hiring fee has not been paid')
          paidReceipt=input.receipt
        }else{
          const pending=await store.update(data=>{
            const current=data.companions[input.bot]
            if(current?.owner&&!owns(current,identity))throw error(403,'This companion belongs to another character')
            if(current?.pending&&current.pending.expires>Date.now()){
              if(current.pending.accountId!==identity.accountId||current.pending.characterId!==identity.characterId)throw error(409,'A recruitment is already pending')
              return current.pending
            }
            const pending={...identity,code:randomBytes(16).toString('hex'),expires:Date.now()+120000,fee,item,count}
            data.companions[input.bot]={...current,pending,identity:{name:bot.name,job:bot.job,jobId:bot.jobId,archetype:bot.archetype,level:bot.level,look:bot.look,equipped:bot.equipped}}
            return pending
          })
          await query(`INSERT IGNORE INTO bifrost_world_hires (code,account_id,character_id,bot,fee,item_id,item_count,expires) VALUES ('${pending.code}',${identity.accountId},${identity.characterId},'${input.bot}',${pending.fee},${pending.item},${pending.count},${Math.floor(pending.expires/1000)});`)
          return {paymentRequired:pending}
        }
      }
    }
    if(!['recruit','favorite','release','bench','summon','settings','order','returnItem','trade','equip','unequip'].includes(action))throw error(400,'Unknown companion action')
    const result=await store.update(async data=>{
      let entry=data.companions[input.bot]
      if(action==='recruit'){
        if(entry?.owner&&!owns(entry,identity))throw error(403,'This companion belongs to another character')
        if(bot.leaderAccountId!==identity.accountId)throw error(409,'Invite the bot to your party first')
        entry=data.companions[input.bot]={...entry,owner:{...identity},identity:{name:bot.name,job:bot.job,jobId:bot.jobId,archetype:bot.archetype,level:bot.level,look:bot.look,equipped:bot.equipped},favorite:false,settings:companionSettings(entry?.settings),joinedAt:Date.now()}
      }else if(!owns(entry,identity))throw error(403,'This is not your companion')
      if(action==='settings')entry.settings=companionSettings({...entry.settings,...input.settings})
      if(action==='favorite')entry.favorite=input.value===true
      if(action==='release')delete data.companions[input.bot]
      if(action==='bench')entry.benched=true
      if(action==='summon')entry.benched=false
      return {settings:entry?.settings??{}}
    })
    if(action==='order'&&!companionOrders.includes(input.order))throw error(400,'Invalid order')
    if(['returnItem','equip','unequip'].includes(action)&&(!Number.isInteger(input.index)||input.index<2||input.index>65535||!Number.isInteger(input.count??1)||(input.count??1)<1||(input.count??1)>30000))throw error(400,'Invalid item')
    if(paidReceipt)await query(`UPDATE bifrost_world_hires SET consumed=1 WHERE code='${paidReceipt}';`)
    if(offline)return {status:'done',message:'Saved for the companion’s next login'}
    const id=await store.command({actor:identity,bot:input.bot,action,order:input.order,index:input.index,count:input.count,...result})
    return {id,status:'pending'}
  }
  async function admin(method,input={}) {
    if(method==='GET')return {...await store.read(),runtime:await store.snapshot(),maps:await readJson(path.join(root,'.bifrost/locale/en/maps.json'),{})}
    if(input.action==='companionPolicy')return store.update(data=>{
      const policy={feePerLevel:Number(input.feePerLevel),feeItem:Number(input.feeItem),feeCount:Number(input.feeCount)}
      if(Object.values(policy).some(value=>!Number.isInteger(value)||value<0)||policy.feePerLevel>1000000||policy.feeItem>2147483647||policy.feeCount>30000)throw error(400,'Invalid hiring policy')
      data.companionPolicy=policy;return policy
    })
    if(input.action==='economy')return store.update(data=>{const rate=Number(input.customersPerHour);if(!Number.isInteger(rate)||rate<0||rate>60)throw error(400,'Invalid customer frequency');data.economy={enabled:input.enabled===true,customersPerHour:rate};return data.economy})
    if(input.action==='deleteMod'){
      await store.update(async data=>{delete data.mods[input.id];await buildModRuntime(root,Object.values(data.mods))})
    }else{
      const mod=validateMod(input.mod)
      await store.update(async data=>{const mods={...data.mods,[mod.id]:mod};await buildModRuntime(root,Object.values(mods));data.mods=mods})
    }
    return {saved:true,restartRequired:true}
  }
  return {
    store,admin,catalog,wardrobe,
    async activate(){
      const stamp=await bootStamp()
      const previous=await readOwn(path.join(store.folder,'active.json'),null)
      if(previous?.bootStamp===stamp)return {changed:false}
      const settings=await store.read()
      await cp(path.join(store.folder,'runtime'),path.join(store.folder,'active'),{recursive:true,force:true})
      await atomicJson(path.join(store.folder,'active.json'),{bootStamp:stamp,at:Date.now(),mods:settings.mods})
      catalogPromise=undefined
      return {changed:true}
    },
    async map(name){
      if(!/^[a-z0-9_@-]{1,24}$/.test(name??''))throw error(400,'Invalid map')
      const settings=await store.read()
      const custom=Object.values(settings.mods).flatMap(mod=>mod.maps??[]).find(map=>map.name===name)
      if(custom)return custom
      const cache=await openMapCache(['db/import/map_cache.dat','db/pre-re/map_cache.dat','db/map_cache.dat'].map(file=>path.join(root,'.bifrost/rathena',file)))
      const grid=await cache.cells(name)
      if(!grid)throw error(404,'Map is not in the server cache')
      return {name,width:grid.width,height:grid.height,cells:[...grid.cells],stock:true}
    },
    async prepare(){const data=await store.read();return buildModRuntime(root,Object.values(data.mods))},
    async handle(request,response,suffix,url){
      const reply=(status,value)=>{response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify(value))}
      try{
        if(request.method==='GET'&&suffix==='search')return reply(200,searchCatalog(await catalog(),{q:url.searchParams.get('q')??'',kind:url.searchParams.get('kind')??'',offset:Number(url.searchParams.get('offset')??0)}))
        if(request.method==='GET'&&suffix==='route')return reply(200,{route:atlasRoute((await catalog()).warps,url.searchParams.get('from'),url.searchParams.get('to'))})
        if(request.method==='GET'&&suffix==='quests')return reply(200,await readJson(path.join(store.folder,'active/quests.json'),{}))
        if(request.method==='GET'&&suffix==='news')return reply(200,{news:(await store.snapshot()).news.slice(-30)})
        if (request.method === 'GET' && suffix === 'costumes') return reply(200, await wardrobe.snapshot(url.searchParams.get('v')))
        if (request.method === 'GET' && /^costumes\/[a-f0-9]{64}$/.test(suffix)) {
          const image = await wardrobe.image(suffix.slice(9))
          if (!image) return reply(404,{error:'Costume unavailable.'})
          response.writeHead(200,{'Content-Type':'image/png','Cache-Control':'private, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'})
          return response.end(image)
        }
        const identity=await actor(request)
        if (request.method === 'POST' && suffix === 'costumes') return reply(200, await wardrobe.equip(identity, await body(request)))
        // Whose history it is comes from the ticket alone, so nobody reads another character's.
        if (request.method === 'GET' && suffix === 'items') {
          spend(`items:${identity.accountId}`, 'Too many item history requests; try again shortly')
          const [before, item, side] = ['before', 'item', 'side'].map(name => url.searchParams.get(name))
          return reply(200, await itemHistory(query, identity.characterId, { before, item, side }))
        }
        if(request.method==='GET'&&suffix==='companions'){
          await reconcile()
          const [data,runtime]=await Promise.all([store.read(),store.snapshot()])
          const online=runtime.at>Date.now()-15000?runtime.bots:[]
          // The Field Journal shows a bot's bag and skills only to its owner; for everyone else they are half of a long answer.
          const view=bot=>owns(data.companions[bot.id],identity)?{...bot,companion:data.companions[bot.id]}:{...bot,inventory:undefined,skills:[],companion:undefined}
          const bots=online.filter(bot=>!data.companions[bot.id]?.owner||owns(data.companions[bot.id],identity)).map(bot=>({...view(bot),online:true}))
          for(const [id,entry] of Object.entries(data.companions))if(owns(entry,identity)&&!bots.some(bot=>bot.id===id))bots.push({id,...entry.identity,name:entry.identity?.name??id,map:'offline',hp:0,maxHp:0,skills:[],online:false,companion:entry})
          return reply(200,{at:runtime.at,bots})
        }
        if(request.method==='POST'&&suffix==='companions')return reply(202,await companionCommand(identity,await body(request)))
        if(request.method==='GET'&&/^commands\/[a-f0-9-]{36}$/.test(suffix)){
          const outcome=await readJson(path.join(store.folder,'outbox',suffix.slice(9)+'.json'),{status:'pending',actor:identity})
          if(outcome.actor?.accountId!==identity.accountId||outcome.actor?.characterId!==identity.characterId)throw error(403,'Not your command')
          return reply(200,{status:outcome.status,message:outcome.message})
        }
        reply(404,{error:'Not found'})
      }catch(e){reply(e.status??400,{error:e.message})}
    },
  }
}
