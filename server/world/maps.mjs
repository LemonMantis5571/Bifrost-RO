// Original map writers for Bifrost's terrain canvas. Layouts match our GAT/GND/RSW readers and rAthena mapcache.
import { deflateSync } from 'node:zlib'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
class Writer {
  parts=[]
  bytes(bytes){this.parts.push(Buffer.from(bytes));return this}
  text(text,n){const b=Buffer.alloc(n);b.write(text,0,n,'latin1');return this.bytes(b)}
  u8(n){return this.bytes([n])}
  u16(n){const b=Buffer.alloc(2);b.writeUInt16LE(n);return this.bytes(b)}
  i32(n){const b=Buffer.alloc(4);b.writeInt32LE(n);return this.bytes(b)}
  f32(n){const b=Buffer.alloc(4);b.writeFloatLE(n);return this.bytes(b)}
  finish(){return Buffer.concat(this.parts)}
}
export function writeGat(map){
  const w=new Writer().text('GRAT',4).u8(1).u8(2).i32(map.width).i32(map.height)
  for(let i=0;i<map.cells.length;i++){for(let k=0;k<4;k++)w.f32(-(map.heights?.[i]??0));w.i32(map.cells[i]?0:1)}
  return w.finish()
}
export function writeGnd(map){
  const width=map.width/2,height=map.height/2
  const w=new Writer().text('GRGN',4).u8(1).u8(7).i32(width).i32(height).f32(10).i32(1).i32(128).text(map.texture??'bw_grass.bmp',128)
  w.i32(0).i32(8).i32(8).i32(1).i32(2)
  for(let tile=0;tile<2;tile++){
    for(const n of [0,1,0,1,0,0,1,1])w.f32(n)
    w.u16(0).u16(0)
    for(const n of (tile?[100,115,100,255]:[255,255,255,255]))w.u8(n)
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*2*map.width+x*2
    for(const k of [i,i+1,i+map.width,i+map.width+1])w.f32(-(map.heights?.[k]??0))
    w.i32([i,i+1,i+map.width,i+map.width+1].every(k=>map.cells[k])?0:1).i32(0).i32(0)
  }
  return w.finish()
}
export function writeRsw(map){
  const w=new Writer().text('GRSW',4).u8(1).u8(7).text('',40).text(map.name+'.gnd',40).text(map.name+'.gat',40).text('',40)
  w.f32(1000).i32(45).i32(45)
  for(const n of [1,1,1,0.4,0.4,0.4,1])w.f32(n)
  w.i32(-500).i32(500).i32(-500).i32(500).i32(0)
  return w.finish()
}
export function writeMapCache(maps){
  const entries=maps.map(map=>{const bytes=deflateSync(Buffer.from(map.cells.map(c=>c?0:1)));return new Writer().text(map.name,12).u16(map.width).u16(map.height).i32(bytes.length).bytes(bytes).finish()})
  const size=8+entries.reduce((n,b)=>n+b.length,0)
  return new Writer().i32(size).u16(entries.length).u16(0).bytes(Buffer.concat(entries)).finish()
}
function grass(){
  const size=32,row=size*3,b=Buffer.alloc(54+size*row)
  b.write('BM');b.writeUInt32LE(b.length,2);b.writeUInt32LE(54,10);b.writeUInt32LE(40,14);b.writeInt32LE(size,18);b.writeInt32LE(size,22);b.writeUInt16LE(1,26);b.writeUInt16LE(24,28)
  for(let i=54;i<b.length;i+=3){const d=((i*17)^(i>>>2))%20;b[i]=60+d;b[i+1]=104+d;b[i+2]=58+d}
  return b
}
export async function buildMapAssets(folder,maps){
  const data=path.join(folder,'assets','data');await mkdir(path.join(data,'texture'),{recursive:true})
  await writeFile(path.join(data,'texture','bw_grass.bmp'),grass())
  for(const map of maps)for(const [suffix,bytes] of [['gat',writeGat(map)],['gnd',writeGnd(map)],['rsw',writeRsw(map)]])await writeFile(path.join(data,`${map.name}.${suffix}`),bytes)
  await writeFile(path.join(folder,'map_cache.dat'),writeMapCache(maps))
  await writeFile(path.join(folder,'maps.conf'),maps.map(map=>`map: ${map.name}`).join('\n')+'\n')
  await writeFile(path.join(folder,'map_index.txt'),maps.map(map=>map.name).join('\n')+'\n')
}

// Custom terrain can be republished while Node stays up. Cache by the atomic manifest's mtime, not by host start.
const liveManifests=new Map()
export async function customMapCells(root,name){
  if(!/^bw_[a-z0-9_]{1,8}$/.test(name??''))return undefined
  const file=path.join(root,'.bifrost/world/active/maps.json')
  const {stat,readFile}=await import('node:fs/promises')
  const info=await stat(file).catch(()=>undefined);if(!info)return undefined
  let cached=liveManifests.get(file)
  if(!cached||cached.stamp!==info.mtimeMs){cached={stamp:info.mtimeMs,promise:readFile(file,'utf8').then(JSON.parse)};liveManifests.set(file,cached)}
  const map=(await cached.promise).find(map=>map.name===name)
  return map?{width:map.width,height:map.height,cells:Uint8Array.from(map.cells)}:undefined
}
