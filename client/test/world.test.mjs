// The journal's channel retains capability identity only in memory; navigation uses ordinary movement.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ui } from '../strings.mjs'
import { filterCompanions, jobMeta, noGuild } from '../ui/class-icons.mjs'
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

test('class metadata maps every Pre-Renewal job to a role, emblem and numeric job id', () => {
  assert.deepEqual(jobMeta('Sniper'), { icon: 'bow', role: 'ranged', id: 4012 })
  assert.deepEqual(jobMeta('Champion'), { icon: 'fist', role: 'melee', id: 4016 })
  assert.deepEqual(jobMeta('High Priest'), { icon: 'cross', role: 'support', id: 4009 })
  assert.deepEqual(jobMeta('Paladin'), { icon: 'shield', role: 'tank', id: 4015 })
  assert.equal(jobMeta('Sniper', 'support').role, 'support')
})

test('the Night menu follows the character panel as it grows to show session EXP', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')
  // Both panels stay in the flow, so a second line in the purse also moves the menu down.
  assert.match(css, /:root\[data-theme="night"\] \.character-card-hud,\s*:root\[data-theme="night"\] \.dock\s*\{[^}]*position:\s*relative/)
  assert.doesNotMatch(css, /:root\[data-theme="night"\] \.character-card-hud\s*\{[^}]*\bheight:/)
  assert.match(css, /:root\[data-skin="on"\] \.character-card-hud \.exp-rate \{ display: none; \}/)
})

test("a narrow screen keeps the player's HP and SP clear of the bar of the monster being fought", () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')
  const narrow = css.slice(css.indexOf('@media (max-width: 725px)'))
  const top = look => Number(new RegExp(`:root\\[${look}\\] \\.target-frame \\{[^}]*top: (\\d+)px`).exec(narrow)?.[1])
  // Measured in the game: the SP bar ends 91 pixels down in the Night look and 80 in the two original ones.
  assert.ok(top('data-theme') > 91, 'under SP in the Night look')
  assert.ok(top('data-skin="on"') > 80, 'under SP in the original looks')
  // The rules weigh the same as each look's own place for the bar, so they only win by coming after it.
  assert.ok(css.indexOf('@media (max-width: 725px)') > css.lastIndexOf('.target-frame { top:'))
})

test('companion filtering supports job, min/max level, role chips, text search, and level sorting while pinning party members', () => {
  const roster = [
    { name: 'Jules', job: 'High Priest', level: 82, map: 'prontera', companion: { favorite: false } },
    { name: 'Amara', job: 'High Priest', level: 97, map: 'prt_fild06' },
    { name: 'Calyn', job: 'High Priest', level: 74, map: 'prontera' },
    { name: 'Arlo', job: 'Sniper', level: 99, map: 'yuno' },
    { name: 'Bram', job: 'Paladin', level: 92, map: 'rachel' },
  ]
  // Default level-desc keeps recruited Jules first, then sorts remaining by level high -> low.
  assert.deepEqual(filterCompanions(roster).map(b => b.name), ['Jules', 'Arlo', 'Amara', 'Bram', 'Calyn'])
  // Filter by exact job + minLevel.
  assert.deepEqual(
    filterCompanions(roster, { job: 'High Priest', minLevel: 80 }).map(b => b.name),
    ['Jules', 'Amara'],
  )
  // Filter by level range (min and max) + level-asc sort.
  assert.deepEqual(
    filterCompanions(roster, { minLevel: 75, maxLevel: 95, sort: 'level-asc' }).map(b => b.name),
    ['Jules', 'Bram'],
  )
  // Role filter (dps -> Sniper) and name sort.
  assert.deepEqual(filterCompanions(roster, { role: 'dps' }).map(b => b.name), ['Arlo'])
  assert.deepEqual(filterCompanions(roster, { sort: 'name' }).map(b => b.name), ['Jules', 'Amara', 'Arlo', 'Bram', 'Calyn'])
})

test('companions can be filtered and found by guild, or by having none', () => {
  const roster = [
    { name: 'Aldric', job: 'Lord Knight', level: 99, guild: 'Amber Owls', botGuild: true },
    { name: 'Brin', job: 'Sniper', level: 90, guild: 'Amber Owls', botGuild: true },
    { name: 'Cassia', job: 'Paladin', level: 95, guild: 'My Player Guild', botGuild: false },
    { name: 'Dara', job: 'Priest', level: 70 },
  ]
  assert.deepEqual(filterCompanions(roster, { guild: 'Amber Owls' }).map(b => b.name), ['Aldric', 'Brin'])
  assert.deepEqual(filterCompanions(roster, { guild: noGuild }).map(b => b.name), ['Dara'])
  assert.deepEqual(filterCompanions(roster, { query: 'player guild' }).map(b => b.name), ['Cassia'])
})
