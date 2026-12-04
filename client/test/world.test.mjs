// The journal's channel retains capability identity only in memory; navigation uses ordinary movement.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ui } from '../strings.mjs'
import { createWorldClient } from '../world-api.mjs'
import { createWorldNavigation } from '../world-navigation.mjs'

test('client/strings.mjs has no duplicate top-level ui keys and exposes both Field Journal and world-action labels', () => {
  const src = readFileSync(new URL('../strings.mjs', import.meta.url), 'utf8')
  const seen = new Set()
  for (const line of src.split(/\r?\n/)) {
    const match = /^  ([A-Za-z0-9_]+)\s*:/.exec(line)
    if (!match) continue
    assert.equal(seen.has(match[1]), false, `duplicate ui key: ${match[1]}`)
    seen.add(match[1])
  }
  for (const key of ['title', 'companions', 'atlas', 'news', 'recruit', 'bench', 'configure', 'release', 'pickUp', 'sitDown', 'standUp']) {
    assert.equal(typeof ui.world[key], 'string', `expected ui.world.${key} to be a string`)
  }
  assert.equal(typeof ui.world.attack, 'function')
  assert.equal(typeof ui.world.whisper, 'function')
})
test('public atlas requests and authenticated commands use the same bounded channel',async()=>{
 const requests=[]
 const client=createWorldClient('invite',{fetcher:async(url,options)=>{requests.push({url,options});return{ok:true,json:async()=>({ok:true})}}})
 await client.request('search?q=Poring');assert.equal(requests[0].options.headers.Authorization,undefined)
 client.authenticate('ticket');await client.request('companions',{bot:'botmira',action:'bench'})
 assert.equal(requests[1].options.headers.Authorization,'Bearer ticket')
 assert.equal(requests[1].options.method,'POST')
 client.authenticate(undefined);await client.request('news');assert.equal(requests[2].options.headers.Authorization,undefined)
})
test('routes mark the next portal, replan on map changes, and stop at map-only destinations',async t=>{
 const state={map:'a',position:{x:1,y:1}},moves=[],notices=[]
 const navigator=createWorldNavigation({state,api:{request:async()=>({route:[{map:'a',x:5,y:6,to:'b'}]})},walk:point=>moves.push(point),notify:text=>notices.push(text)})
 t.after(()=>navigator.close())
 await navigator.navigate({map:'b'})
 assert.deepEqual(state.navigationMark,{map:'a',x:5,y:6})
 navigator.next();assert.equal(moves[0].x,5)
 state.map='b';await navigator.update();assert.equal(state.navigationMark,undefined);assert.ok(notices.includes('Destination map reached.'))
})
test('late route answers after cancellation cannot restore the marker',async t=>{
 let finish
 const state={map:'a',position:{x:0,y:0}}
 const navigator=createWorldNavigation({state,api:{request:()=>new Promise(resolve=>{finish=resolve})},walk(){}})
 t.after(()=>navigator.close())
 const request=navigator.navigate({map:'b',x:9,y:9});navigator.stop();finish({route:[{map:'a',x:2,y:2,to:'b'}]});await request
 assert.equal(state.navigationMark,undefined)
})
