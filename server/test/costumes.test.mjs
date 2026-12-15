// Self-contained Bifrost costume packs use synthetic pixels. No installed game files are needed.
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { encodePng } from "../png.mjs"
import { createWardrobe, validateCostume } from "../world/costumes.mjs"
import { createWorldService } from "../world/service.mjs"

const png = encodePng({width:4,height:8,rgba:Buffer.alloc(128,128)}).toString("base64")
const layer = { slot:"head", png, frames:2, directions:8 }
const pack = { id:"blue", name:"Blue", layers:[layer] }

async function folder(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(),"bifrost-costumes-"))
  t.after(() => rm(dir,{recursive:true,force:true}))
  return dir
}

test("the editor accepts only bounded PNG layers and equally sized cells", () => {
  const result = validateCostume({...pack,script:"ignored",layers:[{...layer,url:"ignored"}]})
  assert.equal(result.script,undefined)
  assert.equal(result.layers[0].url,undefined)
  assert.equal(result.layers[0].scale,100)
  assert.equal(result.layers[0].interval,150)
  for (const invalid of [{slot:"armor"},{png:"not-a-png"},{png:"YQ=="},{frames:3},{directions:2},
    {frames:0},{x:999},{scale:-1},{interval:1}]) {
    assert.throws(()=>validateCostume({...pack,layers:[{...layer,...invalid}]}))
  }
  for (const invalid of [{id:"../blue"},{layers:[]},{layers:Array(9).fill(layer)}])
    assert.throws(()=>validateCostume({...pack,...invalid}))
  const large = Buffer.from(png,"base64")
  large.writeUInt32BE(1000000,16)
  assert.throws(()=>validateCostume({...pack,layers:[{...layer,png:large.toString("base64")}]}),/dimensions/)
})

test("full outfits require body art and preserve the separate crown attachment", () => {
  const old = validateCostume(pack)
  assert.equal(old.base,"job")
  const custom = {...pack,base:"outfit",layers:[{...layer,slot:"body"},{...layer,slot:"crown"}]}
  const result = validateCostume(custom)
  assert.equal(result.base,"outfit")
  assert.deepEqual(result.layers.map(l=>l.slot),["body","crown"])
  assert.throws(()=>validateCostume({...pack,base:"outfit"}),/body/)
  assert.throws(()=>validateCostume({...pack,base:"other"}),/base/)
})

test("published sheets are hashed once, survive restart and stop being served when hidden", async t => {
  const dir = await folder(t)
  const wardrobe = createWardrobe(dir)
  await wardrobe.admin({action:"save",pack})
  const view = await wardrobe.snapshot()
  const publicLayer = view.packs[0].layers[0]
  assert.equal(publicLayer.png,undefined)
  assert.deepEqual(await wardrobe.image(publicLayer.image),Buffer.from(png,"base64"))
  assert.deepEqual(await wardrobe.snapshot(view.version),{version:view.version})
  await Promise.all([11,12].map(characterId => wardrobe.equip({ characterId },{id:"blue"})))
  const reloaded = createWardrobe(dir)
  assert.deepEqual((await reloaded.snapshot()).worn,{11:"blue",12:"blue"})
  await wardrobe.admin({action:"save",pack:{...pack,enabled:false}})
  assert.deepEqual((await reloaded.snapshot()).worn,{})
  assert.equal(await wardrobe.image(publicLayer.image),undefined)
  await assert.rejects(wardrobe.equip({characterId:13},{id:"blue"}),/unavailable/)
  await wardrobe.admin({action:"delete",id:"blue"})
  await wardrobe.admin({action:"save",pack})
  assert.deepEqual((await wardrobe.snapshot()).worn,{})
})

test("only the authenticated character can wear or remove a host costume",async t => {
  const root = await folder(t)
  const service = createWorldService({root,preferences:{verify:async()=>({accountId:7,characterId:41})}})
  await service.wardrobe.admin({action:"save",pack})
  async function call(value,auth=true,suffix="costumes") {
    const request = Object.assign((async function*(){if(value)yield Buffer.from(JSON.stringify(value))})(),{
      method:value?"POST":"GET",headers:auth?{authorization:"Bearer "+"a".repeat(64)}:{},
    })
    const response = { writeHead(status){this.status=status}, end(data){this.body=Buffer.isBuffer(data)?data:JSON.parse(data)} }
    await service.handle(request,response,suffix,new URL("http://localhost/"))
    return response
  }
  assert.equal((await call({id:"blue"},false)).status,401)
  const {body} = await call({id:"blue",characterId:42})
  assert.deepEqual(body.worn,{41:"blue"})
  const sheet = await call(undefined,false,"costumes/"+body.packs[0].layers[0].image)
  assert.deepEqual(sheet.body,Buffer.from(png,"base64"))
  assert.deepEqual((await call({id:null})).body.worn,{})
})
