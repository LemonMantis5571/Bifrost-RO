// World systems are verified against native file readers and real ownership, inventory and routing boundaries.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir,mkdtemp,readdir,readFile,rm,stat,utimes,writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createLife,remember,chooseLifeGoal,memoryGreeting } from '../world/life.mjs'
import { validateMod,compileNpc,buildModRuntime } from '../world/mods.mjs'
import { writeGat,writeGnd,writeRsw,writeMapCache } from '../world/maps.mjs'
import { parseGat } from '../../client/formats/gat.mjs'
import { parseGnd } from '../../client/formats/gnd.mjs'
import { parseRsw } from '../../client/formats/rsw.mjs'
import { readMapCacheIndex,walkableCells } from '../mapcache.mjs'
import { worldStore,atomicJson,companionSettings } from '../world/store.mjs'
import { marketPurchase,marketStock } from '../world/economy.mjs'
import { searchCatalog,atlasRoute,parseNpcLocations } from '../world/catalog.mjs'
import { createWorldService } from '../world/service.mjs'
import { createWorldWorker } from '../world/worker.mjs'
const map={name:'bw_meadow',width:8,height:8,cells:Array(64).fill(1),texture:'bw_grass.bmp'}
const mod={id:'test-world',name:'Test world',maps:[map],npcs:[{name:'Farmer',map:'bw_meadow',x:2,y:2,sprite:90,text:'Bring supplies.',quest:{item:909,count:3}}]}
async function temporary(t){const root=await mkdtemp(path.join(os.tmpdir(),'bifrost-world-'));t.after(()=>rm(root,{recursive:true,force:true}));return root}
test('terrain generation agrees with the client and the native walkability cache',()=>{
 const terrain={...map,cells:map.cells.map((v,i)=>i===0?0:v)}
 const gat=parseGat(writeGat(terrain));assert.equal(gat.width,8);assert.equal(gat.types[0],1);assert.equal(gat.types[1],0)
 const gnd=parseGnd(writeGnd(terrain));assert.equal(gnd.width,4);assert.equal(gnd.surfaces.up.length,16)
 const rsw=parseRsw(writeRsw(terrain),gnd);assert.equal(rsw.files.gnd,'bw_meadow.gnd')
 const cache=writeMapCache([terrain]);const entry=readMapCacheIndex(cache,'test').get(terrain.name)
 assert.deepEqual([...walkableCells(cache.subarray(entry.offset,entry.offset+entry.length),8,8)],terrain.cells)
})
test('packs reject traversal, invalid dimensions and injected script delimiters',()=>{
 assert.throws(()=>validateMod({...mod,id:'../outside'}))
 assert.throws(()=>validateMod({...mod,maps:[{...map,width:9}]}))
 assert.throws(()=>validateMod({...mod,maps:[{...map,name:'prontera'}]}))
 assert.throws(()=>validateMod({...mod,npcs:[{...mod.npcs[0],map:'x\nscript'}]}))
 const generated=compileNpc([{...mod,npcs:[{...mod.npcs[0],text:'"; atcommand "@item 501"; //'}]}])
 assert.ok(generated.includes('mes "\\"; atcommand \\"@item 501\\"; //";')||generated.includes('\\"@item'))
 assert.ok(generated.includes('countitem(909) < 3'))
 assert.ok(generated.indexOf('checkweight(')<generated.indexOf('delitem '))
})
test('native packs build into their own namespace and do not overwrite stock assets',async t=>{
 const root=await temporary(t);const result=await buildModRuntime(root,[mod]);assert.deepEqual(result.maps,['bw_meadow'])
 await assert.rejects(buildModRuntime(root,[mod,{...mod,id:'another'}]),/same map/)
})
test('memories are bounded, persistent and never invent a remembered rescue',()=>{
 const life=createLife('Mira');assert.equal(memoryGreeting(life,'Bryan'),undefined)
 remember(life,{kind:'party',who:'Bryan',map:'prontera'},1)
 assert.match(memoryGreeting(life,'Bryan'),/travel together/)
 for(let i=0;i<100;i++)remember(life,{kind:'discovery',map:'prt_fild08'},i*31000)
 assert.equal(life.memories.length,32)
 assert.equal(createLife('Mira',JSON.parse(JSON.stringify(life))).aspiration,life.aspiration)
 assert.equal(chooseLifeGoal(life,{name:'Mira',bagFull:true},4000000),'market')
 const until=life.goalUntil;assert.equal(chooseLifeGoal(life,{name:'Mira',bagFull:false},4000001),'market');assert.equal(life.goalUntil,until)
})
test('market customers reject inflated prices and spend only real affordable funds',()=>{
 const prices={501:{buy:50,sell:25,weight:70},909:{buy:4,sell:2,weight:10}}
 assert.equal(marketPurchase([{id:501,price:10000,count:1,index:2}],{prices,zeny:100000}),undefined)
 assert.equal(marketPurchase([{id:501,price:50,count:20,index:2}],{prices,zeny:0}),undefined)
 const buy=marketPurchase([{id:501,price:50,count:20,index:2}],{prices,zeny:10000,maxWeight:10000});assert.equal(buy.cost,200)
 assert.equal(marketPurchase([{id:501,price:50,count:1,index:2}],{prices,zeny:10000,maxWeight:100,weight:90}),undefined)
 assert.equal(marketPurchase([{id:501,price:50,count:1,index:2}],{prices,zeny:10000,spent:10000}),undefined)
 assert.equal(marketStock([{id:909,index:2,amount:5}],prices)[0].price,3)
})
test('atlas searches every query term and routes directed server portals',()=>{
 const catalog={entries:[{kind:'monster',id:1002,name:'Poring'},{kind:'npc',name:'Kafra',map:'prontera'}]}
 assert.equal(searchCatalog(catalog,{q:'poring 1002'}).total,1)
 assert.equal(searchCatalog(catalog,{q:'poring 1003'}).total,0)
 assert.deepEqual(atlasRoute({a:[[1,2,'b']],b:[[3,4,'c']]},'a','c').map(s=>s.to),['b','c'])
 assert.equal(atlasRoute({a:[[1,2,'b']]},'b','a'),null)
 assert.equal(parseNpcLocations('// prontera,1,1,4\tscript\tFake\t90,{end;}').length,0)
 assert.equal(parseNpcLocations('prontera,1,2,4\tscript\tKafra#town\t90,{end;}')[0].name,'Kafra')
})
test('serialized updates preserve parallel players and capability identity owns commands',async t=>{
 const root=await temporary(t),store=worldStore(root)
 await Promise.all(Array.from({length:20},(_,i)=>store.update(data=>{data['n'+i]=i})))
 assert.equal((await store.read()).n19,19)
 await atomicJson(path.join(store.folder,'runtime.json'),{at:Date.now(),news:[],bots:[{id:'botmira',leaderAccountId:1,inventory:[{id:501}]}]})
 let identity={accountId:1,characterId:11}
 const service=createWorldService({root,preferences:{verify:async()=>identity},catalogBuilder:async()=>({entries:[],warps:{}})})
 const request=(method,value)=>Object.assign((async function*(){if(value)yield Buffer.from(JSON.stringify(value))})(),{method,headers:{authorization:'Bearer '+'a'.repeat(64)}})
 const response=()=>({status:0,writeHead(status){this.status=status},end(text){this.value=JSON.parse(text)}})
 const first=response();await service.handle(request('POST',{action:'recruit',bot:'botmira',actor:{accountId:9,characterId:99}}),first,'companions',new URL('http://x'))
 assert.equal(first.status,202)
 assert.equal((await store.read()).companions.botmira.owner.characterId,11)
 identity={accountId:1,characterId:12}
 const denied=response();await service.handle(request('POST',{action:'settings',bot:'botmira',settings:{stance:'passive'}}),denied,'companions',new URL('http://x'));assert.equal(denied.status,403)
 assert.throws(()=>companionSettings({restBelow:80,restUntil:60}))
})

test('paid hiring receipts survive an interrupted UI and cannot be redeemed by another character',async t=>{
 const root=await temporary(t),store=worldStore(root)
 await store.update(data=>{data.companionPolicy={feePerLevel:10,feeItem:0,feeCount:0}})
 await atomicJson(path.join(store.folder,'runtime.json'),{at:Date.now(),news:[],bots:[{id:'botmira',name:'Mira',level:50,job:'Priest',leaderAccountId:1}]})
 let paid=false,consumed=false,issued
 let hiringActor={accountId:1,characterId:11}
 const service=createWorldService({root,preferences:{verify:async()=>hiringActor},query:async sql=>{
   if(sql.startsWith('SELECT code,paid'))return issued&&!consumed?[[issued,paid?'1':'0']]:[]
   if(sql.startsWith('INSERT IGNORE')){issued=/'([a-f0-9]{32})'/.exec(sql)[1];return []}
   if(sql.startsWith('UPDATE')){consumed=true;return []}
   return []
 }})
 const request=value=>Object.assign((async function*(){if(value)yield Buffer.from(JSON.stringify(value))})(),{method:value?'POST':'GET',headers:{authorization:'Bearer '+'a'.repeat(64)}})
 const response=()=>({writeHead(status){this.status=status},end(text){this.value=JSON.parse(text)}})
 const first=response();await service.handle(request({action:'recruit',bot:'botmira'}),first,'companions',new URL('http://x'))
 assert.equal(first.status,202);assert.equal(first.value.paymentRequired.fee,500)
 const retry=response();await service.handle(request({action:'recruit',bot:'botmira'}),retry,'companions',new URL('http://x'))
 assert.equal(retry.value.paymentRequired.code,first.value.paymentRequired.code)
 hiringActor={accountId:2,characterId:22}
 const stolen=response();await service.handle(request({action:'recruit',bot:'botmira',receipt:issued}),stolen,'companions',new URL('http://x'))
 assert.equal(stolen.status,409)
 hiringActor={accountId:1,characterId:11}
 paid=true
 await store.update(data=>{data.companions.botmira.pending.expires=0})
 const recovered=response();await service.handle(request(),recovered,'companions',new URL('http://x'))
 assert.equal(recovered.value.bots[0].companion.owner.characterId,11)
 assert.equal(consumed,true)
 assert.equal((await store.read()).companions.botmira.pending,undefined)
})

test('saved companions remain visible and configurable while their bot process is stopped',async t=>{
 const root=await temporary(t),store=worldStore(root)
 await store.update(data=>{data.companions.botmira={owner:{accountId:1,characterId:11},settings:{},identity:{name:'Mira',job:'Priest',level:50}}})
 const service=createWorldService({root,preferences:{verify:async()=>({accountId:1,characterId:11})}})
 const response=()=>({writeHead(status){this.status=status},end(text){this.value=JSON.parse(text)}})
 const request=value=>Object.assign((async function*(){if(value)yield Buffer.from(JSON.stringify(value))})(),{method:value?'POST':'GET',headers:{authorization:'Bearer '+'a'.repeat(64)}})
 const list=response();await service.handle(request(),list,'companions',new URL('http://x'))
 assert.equal(list.value.bots[0].name,'Mira');assert.equal(list.value.bots[0].online,false)
 const settings=response();await service.handle(request({bot:'botmira',action:'settings',settings:{stance:'passive'}}),settings,'companions',new URL('http://x'))
 assert.equal(settings.value.status,'done');assert.equal((await store.read()).companions.botmira.settings.stance,'passive')
})

test('damaged world files are set aside and the host starts without them',async t=>{
 const root=await temporary(t),store=worldStore(root)
 const warned=t.mock.method(console,'warn',()=>{})
 await mkdir(store.folder,{recursive:true})
 for(const name of ['settings.json','active.json','lives.json'])await writeFile(path.join(store.folder,name),'{"companions":{"botmira":')
 const service=createWorldService({root,preferences:{},bootStamp:async()=>'boot-1',catalogBuilder:async()=>({entries:[],warps:{}})})
 await service.prepare()
 assert.deepEqual(await service.activate(),{changed:true})
 assert.deepEqual((await store.read()).companions,{})
 const worker=await createWorldWorker({root,bots:[]})
 await worker.stop()
 const kept=(await readdir(store.folder)).filter(name=>name.includes('.damaged-')).map(name=>name.split('.damaged-')[0])
 assert.deepEqual(kept.sort(),['active.json','lives.json','settings.json'])
 assert.equal(warned.mock.callCount(),3)
})

test('prepared terrain stays inactive until the native game has actually restarted',async t=>{
 const root=await temporary(t),store=worldStore(root)
 let stamp='boot-1'
 const service=createWorldService({root,preferences:{},bootStamp:async()=>stamp,catalogBuilder:async(_root,options)=>({entries:options.mods,warps:{}})})
 await service.prepare();await service.activate()
 await service.admin('POST',{mod})
 const {customMapCells}=await import('../world/maps.mjs')
 assert.equal(await customMapCells(root,'bw_meadow'),undefined)
 assert.equal((await service.catalog()).entries.length,0)
 assert.equal((await service.activate()).changed,false)
 stamp='boot-2';await service.activate()
 assert.equal((await customMapCells(root,'bw_meadow')).width,8)
 assert.equal((await service.catalog()).entries[0].id,mod.id)
 const active=await import('node:fs/promises').then(fs=>fs.readFile(path.join(store.folder,'active/npc.txt'),'utf8'))
 assert.match(active,/setquest \d+/)
 assert.equal(active.includes(String.fromCharCode(92,34)+'BW'),false)
})

test('the snapshot of the bots is written only while somebody looks, and an unchanged one only gets a new date',async t=>{
 const root=await temporary(t),store=worldStore(root),file=path.join(store.folder,'runtime.json')
 let hp=100
 // The worker's own timer never runs; the test takes its turns.
 t.mock.timers.enable({apis:['setInterval']})
 const worker=await createWorldWorker({root,bots:[{plan:{username:'botmira',name:'Mira'},worldView:()=>({id:'botmira',hp})}]})
 t.mock.timers.reset()
 t.after(()=>worker.stop())
 // A clock a minute behind the file system's, so that every file written here counts as new until it is aged.
 t.mock.timers.enable({apis:['Date'],now:Date.now()-60000})
 const age=(name,ms)=>{const at=new Date(Date.now()-ms);return utimes(path.join(store.folder,name),at,at)}
 await worker.tick()
 assert.equal(JSON.parse(await readFile(file,'utf8')).bots[0].hp,100,'one is written at the start')
 hp=90
 for(let i=0;i<6;i++){t.mock.timers.tick(5000);await worker.tick()}
 assert.equal(JSON.parse(await readFile(file,'utf8')).bots[0].hp,100,'nobody has looked yet')
 // The first look finds the one of the start, which is old by now, and waits for the bots' next turn.
 await age('runtime.json',30000)
 const first=store.snapshot()
 const asked=path.join(store.folder,'runtime.asked')
 while(!await stat(asked).catch(()=>undefined))await new Promise(resolve=>setTimeout(resolve,5))
 await worker.tick()
 assert.equal((await first).bots[0].hp,90)
 hp=100
 t.mock.timers.tick(5000);await worker.tick()
 assert.equal((await store.snapshot()).bots[0].hp,100)
 const text=await readFile(file,'utf8')
 // Nothing has changed five seconds later: the file is not written again, but it counts as fresh.
 t.mock.timers.tick(5000)
 await age('runtime.json',12000);await worker.tick()
 assert.equal(await readFile(file,'utf8'),text)
 assert.ok(Math.abs((await stat(file)).mtimeMs-Date.now())<2000)
 hp=50
 t.mock.timers.tick(5000);await worker.tick()
 assert.equal((await store.snapshot()).bots[0].hp,50)
 // Half a minute after the last look the writing stops.
 hp=1
 t.mock.timers.tick(5000);await age('runtime.asked',31000);await worker.tick()
 assert.equal(JSON.parse(await readFile(file,'utf8')).bots[0].hp,50)
})

test('a look at an old snapshot waits for a fresh one, but not again and again while no bots run',async t=>{
 const root=await temporary(t),store=worldStore(root),file=path.join(store.folder,'runtime.json')
 await mkdir(store.folder,{recursive:true})
 await atomicJson(file,{at:1,news:[],bots:[{id:'old'}]})
 const old=new Date(Date.now()-60000);await utimes(file,old,old)
 const look=store.snapshot()
 setTimeout(()=>atomicJson(file,{at:Date.now(),news:[],bots:[{id:'new'}]}),300)
 assert.equal((await look).bots[0].id,'new')
 await atomicJson(file,{at:1,news:[],bots:[{id:'old'}]})
 await utimes(file,old,old)
 await store.snapshot({waitMs:300})
 const started=performance.now()
 const stale=await store.snapshot({waitMs:5000})
 assert.ok(performance.now()-started<1000)
 assert.ok(stale.at<Date.now()-15000,'the bots count as away')
})

test("only a bot's owner is sent its bag and skills",async t=>{
 const root=await temporary(t),store=worldStore(root)
 const view=id=>({id,name:id,level:50,job:'Priest',inventory:[{id:501}],skills:[{id:28}]})
 await atomicJson(path.join(store.folder,'runtime.json'),{at:Date.now(),news:[],bots:[view('mine'),view('free')]})
 await store.update(data=>{data.companions.mine={owner:{accountId:1,characterId:11},settings:{},identity:{name:'mine',job:'Priest',level:50}}})
 const service=createWorldService({root,preferences:{verify:async()=>({accountId:1,characterId:11})}})
 const reply={writeHead(status){this.status=status},end(text){this.value=JSON.parse(text)}}
 await service.handle(Object.assign((async function*(){})(),{method:'GET',headers:{authorization:'Bearer '+'a'.repeat(64)}}),reply,'companions',new URL('http://x'))
 const [mine,free]=['mine','free'].map(id=>reply.value.bots.find(bot=>bot.id===id))
 assert.deepEqual([mine.inventory,mine.skills],[[{id:501}],[{id:28}]])
 assert.deepEqual([free.inventory,free.skills],[undefined,[]])
})
