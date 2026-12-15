// Exercise Bifrost attachments on synthetic sprites and check texture lifetimes without a browser.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createCostumes, costumeLayer, costumeOrder } from "../render/costumes.mjs"
import { crownAnchor, outfitAnchor, outfitPose } from "../render/costume-base.mjs"
import { Actor } from "../render/actor.mjs"
import { Camera } from "../render/camera.mjs"
import { decodeMapPacket } from "../map-events.mjs"

const layer = { slot:"head", x:1, y:-16, scale:50, directions:8, frames:4, interval:100, image:"test" }

test("costume art follows the body anchor, facing, clock or action progress",()=>{
  const at = {x:4,y:-49}
  assert.deepEqual(costumeLayer(layer,at,5,650),{sprType:0,sprIndex:22,x:5,y:-65,scaleX:0.5,scaleY:0.5})
  assert.equal(costumeLayer({...layer,interval:0},at,0,1000,6,8).sprIndex,3)
  assert.equal(costumeLayer({...layer,slot:"feet"},at,2,0).y,-16)
  const parts = ["body","head","headTop","robe","weapon"]
  const back = { slot:"back" }, tunic = { slot:"body" }
  const costume = { layers:[layer,back,tunic],hideRobe:true,hideHeadgear:true }
  assert.deepEqual(costumeOrder(parts,costume,0),[back,"body",tunic,"head","weapon",layer])
  assert.deepEqual(costumeOrder(parts,costume,4),["body",tunic,"head","weapon",back,layer])
  assert.equal(costumeOrder(parts),parts)
})

test("a hidden native hat returns on removal and a costume never enlarges the hit box",()=>{
  const frame = {layers:[{x:0,y:-10,sprIndex:0}],anchors:[{x:0,y:-20}],eventId:-1}
  const sheet = () => ({act:{events:[],actions:Array(104).fill({frames:[frame],interval:150})},
    frameRect:l=>({idx:l.sprIndex,width:10,height:10,u0:0,u1:1,v0:0,v1:1})})
  const body = sheet(), headTop = sheet(), custom = sheet()
  const actor = new Actor({id:1,kind:"player",direction:0,cell:{x:5,y:6},sheets:{body,headTop}})
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const draw = costume => actor.quads(camera,()=>0,150,costume).map(q=>q.sheet)
  assert.deepEqual(draw(),[body,headTop])
  const reach = actor.spriteReach
  assert.deepEqual(draw({layers:[{...layer,sheet:custom}],hideHeadgear:true}),[body,custom])
  assert.equal(actor.spriteReach,reach)
  assert.ok(actor.costumeTop>actor.spriteTop)
  assert.deepEqual(draw(),[body,headTop])
  assert.equal(actor.costumeTop,0)
})

test("the custom outfit follows movement and combat while the head and cap stay together", () => {
  const rear = { anchors:[{x:11,y:-73}], layers:[{x:0,y:-67,sprIndex:1}] }
  const outfit = {...layer,slot:"body",frames:16,interval:0,x:0,y:28}
  for (const [action,index,column] of [["idle",0,0],["sit",0,9],["pick",1,10],["hurt",0,11],
    ["attack",1,12],["attack",6,13],["cast",0,14],["die",0,15]]) {
    const pose = outfitPose(action,index,8,4)
    const head = crownAnchor(outfitAnchor(pose,rear),rear)
    assert.equal(head.x,pose.x)
    assert.equal(head.y,pose.y-(action==="die"?0:10))
    const frame = costumeLayer(outfit,null,4,180,index,8,pose)
    assert.equal(frame.sprIndex,4*16+column)
  }
  assert.deepEqual(Array.from({length:8},(_,i)=>outfitPose("walk",i,8).column),[1,2,3,4,5,6,7,8])
})

test("a full outfit replaces only job clothing and preserves targeting and equipped combat layers", () => {
  const frame = { layers:[{ x:0, y:-25, sprIndex:0 }], anchors:[{ x:0,y:-35 }], eventId:-1 }
  const sheet = (width=20) => ({
    act:{ events:[], actions:Array(104).fill({ frames:[frame], interval:100 }) },
    frameRect:l=>({ idx:l.sprIndex, width, height:30, u0:0, v0:0, u1:1, v1:1 }),
  })
  const body=sheet(), head=sheet(), weapon=sheet(), shield=sheet(), dress=sheet(64), hat=sheet()
  const actor = new Actor({ id:1, kind:"player", cell:{x:5,y:6}, direction:0, sheets:{body,head,weapon,shield} })
  const camera=new Camera()
  camera.yaw=0
  camera.update()
  const pack={base:"outfit", layers:[{...layer,slot:"body",frames:16,sheet:dress},{...layer,slot:"crown",sheet:hat}]}
  const draw=costume=>actor.quads(camera,()=>0,100,costume)
  const clothed=draw(pack)
  assert.deepEqual(clothed.map(q=>q.sheet),[dress,head,weapon,shield,hat])
  const bounds=[actor.spriteTop,actor.spriteReach]
  assert.deepEqual(draw().map(q=>q.sheet),[body,head,weapon,shield])
  assert.deepEqual([actor.spriteTop,actor.spriteReach],bounds)
  assert.equal(actor.sheets.body,body)
  actor.cast(0,500)
  assert.equal(draw(pack).find(q=>q.sheet===dress).rect.idx,14)
})

test("costume textures are loaded on demand, shared between wearers and freed on removal",async()=>{
  const deleted = []
  let loads = 0
  let snapshot = {version:"1",packs:[{id:"hat",layers:[{...layer}]}],worn:{7:"hat",8:"hat"}}
  const costumes = createCostumes({deleteTexture:t=>deleted.push(t)},{request:async()=>snapshot},"host",async()=>({texture:++loads}))
  await costumes.sync()
  assert.equal(loads,0)
  await Promise.all([costumes.preview("hat"),costumes.preview("hat")])
  assert.equal(costumes.current(7),costumes.current(8))
  assert.equal(loads,1)
  const hat = costumes.current(7)
  snapshot = {version:"2",packs:[{id:"hat",layers:[{...layer}]}],worn:{7:"hat"}}
  await costumes.sync()
  assert.equal(costumes.current(7),hat)
  assert.equal(costumes.current(8),undefined)
  snapshot = {version:"3",packs:[],worn:{}}
  await costumes.sync()
  assert.deepEqual(deleted,[1])
  assert.equal(costumes.current(7),undefined)
})

test("nearby players use the character id on all three entity packets",()=>{
  for (const packet of [0x09fd,0x09fe,0x09ff]) {
    const bytes = new Uint8Array(110)
    const data = new DataView(bytes.buffer)
    data.setUint32(5,2000002,true)
    data.setUint32(9,150002,true)
    assert.equal(decodeMapPacket(packet,bytes).characterId,150002)
  }
})
