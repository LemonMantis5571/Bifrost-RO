// The atlas is indexed once from Bifrost's English tables and the host's active Pre-Renewal databases.
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { readDatabase } from '../locale/util.mjs'
import { monsterFacts, parseSpawns } from '../locale/leveling.mjs'
import { readJson } from './store.mjs'
export function parseNpcLocations(text) {
  const result = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^([\w@-]+),(\d+),(\d+),\d+\s+(script|shop|cashshop|duplicate\([^)]*\))\s+([^\t]+)\t/.exec(line)
    if (m) result.push({ kind: 'npc', map: m[1], x: +m[2], y: +m[3], name: m[5].split('#')[0].trim() })
  }
  return result
}
export async function activeNpcFiles(root, entry = 'npc/pre-re/scripts_main.conf', seen = new Set()) {
  const relative = entry.replaceAll('\\','/')
  if (relative.startsWith('/') || relative.split('/').includes('..') || seen.has(relative)) return []
  seen.add(relative)
  let text
  try { text = await readFile(path.join(root, relative), 'utf8') } catch (error) { if (error.code === 'ENOENT') return []; throw error }
  const result = [{ file: relative, text }]
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:npc|import):\s*([^\s/][^\r\n]*)/.exec(line)
    if (match) result.push(...await activeNpcFiles(root, match[1].split('//')[0].trim(), seen))
  }
  return result
}
export async function buildCatalog(root, { extraNpcs = '', mods = [] } = {}) {
  const locale = path.join(root, '.bifrost', 'locale', 'en')
  const source = path.join(root, '.bifrost', 'rathena')
  const [leveling, maps, warps, mobs, files] = await Promise.all([
    readJson(path.join(locale,'leveling.json'),{spots:[],monsters:{}}), readJson(path.join(locale,'maps.json'),{}),
    readJson(path.join(locale,'warps.json'),{}), readDatabase(source,'mob_db.yml'), activeNpcFiles(source),
  ])
  const items = {}
  for (const file of await readdir(path.join(locale,'items')).catch(()=>[])) if (/^\d+\.json$/.test(file)) {
    Object.assign(items, await readJson(path.join(locale,'items',file),{}))
  }
  const byAegis = new Map(Object.values(items).map(item=>[item.aegis,item.id]))
  const monsters = Object.fromEntries(mobs.map(mob=>[mob.Id,{ id:mob.Id, kind:'monster', ...monsterFacts(mob),
    drops:[...(mob.Drops??[]),...(mob.MvpDrops??[])].map(drop=>({id:byAegis.get(drop.Item),name:drop.Item,rate:drop.Rate/100})), locations:[] }]))
  for (const spot of leveling.spots??[]) for (const [id,count] of spot.monsters??[]) monsters[id]?.locations.push({map:spot.map,count})
  const npcs = [...files.flatMap(file=>parseNpcLocations(file.text)), ...parseNpcLocations(extraNpcs)]
  for (const mod of mods) {
    if(mod.enabled===false)continue
    for(const map of mod.maps??[])maps[map.name]=`${mod.name}: ${map.name}`
    for (const mob of mod.monsters??[]) if (monsters[mob.id]) monsters[mob.id].locations.push({map:mob.map,count:mob.count})
    for (const npc of [...mod.npcs??[],...mod.shops??[]]) npcs.push({...npc,kind:'npc'})
    for (const warp of mod.warps??[]) (warps[warp.map]??=[]).push([warp.x,warp.y,warp.to])
  }
  const entries = [...Object.values(items).map(item=>({kind:'item',id:item.id,name:item.name,category:item.category,price:item.price,weight:item.weight,description:item.description})),
    ...Object.values(monsters), ...npcs, ...Object.entries(maps).map(([map,name])=>({kind:'map',map,name}))]
  return { version:1, entries, warps, maps, incompleteNpcIndex:files.length===0 }
}
export function searchCatalog(catalog, {q='',kind='',offset=0,limit=40}={}) {
  const terms=String(q).toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0,8)
  const entries=catalog.entries.filter(entry=>(!kind||entry.kind===kind)&&terms.every(term=>`${entry.name} ${entry.id??''} ${entry.map??''}`.toLowerCase().includes(term)))
  return {total:entries.length, entries:entries.slice(Math.max(0,offset), Math.max(0,offset)+Math.min(100,Math.max(1,limit))), incompleteNpcIndex:catalog.incompleteNpcIndex}
}
export function atlasRoute(warps, from, to) {
  if(from===to)return []
  const queue=[from], visited=new Map([[from,null]])
  for(let at=0;at<queue.length;at++)for(const [x,y,next] of warps[queue[at]]??[]) {
    if(visited.has(next))continue
    visited.set(next,{map:queue[at],x,y,to:next});queue.push(next)
    if(next===to){const route=[];for(let map=to;map!==from;){const step=visited.get(map);route.unshift(step);map=step.map}return route}
  }
  return null
}
