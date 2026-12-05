// Bifrost's field journal combines companions, the server atlas and observed world news in one window.
import { ui } from '../strings.mjs'
import { el } from './dom.mjs'
import { createWindow } from './window.mjs'
import { ask } from './menu.mjs'
import { icon } from './icons.mjs'
export function createWorldWindow({state,session,locale,assets,api,navigation,onNotice=()=>{}}){
  const w=ui.world
  let tab='companions',selected,query='',kind='',page=0,bots=[],requestId=0
  const tabs=el('div',{class:'tabs'})
  const content=el('div',{class:'world-content'})
  const status=el('p',{class:'muted','aria-live':'polite'})
  const win=createWindow({name:'world',title:w.title,x:230,y:100,width:560,content:el('div',{},tabs,content,status),onOpen:()=>refresh()})
  const button=(label,action)=>el('button',{type:'button',class:'btn small',textContent:label,onClick:()=>Promise.resolve(action()).catch(error=>status.textContent=error.message)})
  function renderTabs(){tabs.replaceChildren(...['companions','atlas','news'].map(name=>button(w[name],()=>{tab=name;selected=undefined;refresh()})))}
  async function command(bot,action,extra={}){
    let result=await api.request('companions',{bot:bot.id,action,...extra})
    if(result.paymentRequired){
      const invoice=result.paymentRequired
      const accepted=await new Promise(resolve=>ask(w.hiringFee(invoice.fee,invoice.item,invoice.count),{accept:w.recruit,decline:w.cancel,onAccept:()=>resolve(true),onDecline:()=>resolve(false)}))
      if(!accepted){status.textContent=w.cancelled;return}
      if(state.npc)throw new Error(w.closeNpc)
      session.whisper('npc:BifrostWorldHire',`hire#${invoice.code}`)
      let paid=false
      for(let i=0;i<12;i++){
        await new Promise(resolve=>setTimeout(resolve,750))
        try{result=await api.request('companions',{bot:bot.id,action,...extra,receipt:invoice.code});paid=true;break}catch(error){if(i===11)throw error}
      }
      if(!paid)throw new Error(w.paymentFailed)
    }
    if(result.status==='done'){status.textContent=result.message;await refresh(false);return}
    status.textContent=w.pending
    for(let i=0;i<12;i++){
      await new Promise(resolve=>setTimeout(resolve,500))
      const reply=await api.request(`commands/${result.id}`)
      if(reply.status!=='pending'){status.textContent=reply.message;if(reply.status==='done')await refresh(false);return}
    }
    status.textContent=w.pending
  }
  async function ensureParty(bot){
    if(bot.online===false)throw new Error(w.noBots)
    if(!state.party)throw new Error(w.createParty)
    if(!state.party.members.get(state.accountId)?.leader)throw new Error(w.leaderOnly)
    if(bot.leaderAccountId!==state.accountId){
      session.partyInvite(bot.name)
      status.textContent=w.inviting
      for(let i=0;i<12;i++){await new Promise(resolve=>setTimeout(resolve,600));const result=await api.request('companions');const updated=result.bots.find(row=>row.id===bot.id);if(updated?.leaderAccountId===state.accountId)return updated}
      throw new Error(w.inviteFailed)
    }
    return bot
  }
  async function recruit(bot){await command(await ensureParty(bot),'recruit')}
  function settings(bot){
    const config=bot.companion.settings
    const controls=el('div',{class:'world-settings'})
    for(const [key,values] of Object.entries({stance:['balanced','aggressive','passive'],duty:['class','tank','support','attacker'],movement:['follow','stay','roam']})){
      const select=el('select',{class:'input','aria-label':w[key]},...values.map(value=>el('option',{value,textContent:w[value]??value})))
      select.value=config[key]??values[0];select.onchange=()=>command(bot,'settings',{settings:{[key]:select.value}}).catch(error=>status.textContent=error.message)
      controls.append(el('label',{},w[key],select))
    }
    for(const [key,fallback] of [['healAt',86],['restBelow',30],['restUntil',90]]){
      const input=el('input',{class:'input',type:'number',min:0,max:100,value:config[key]??fallback,'aria-label':w[key]})
      input.onchange=()=>command(bot,'settings',{settings:{[key]:Number(input.value)}}).catch(error=>status.textContent=error.message)
      controls.append(el('label',{},w[key],input))
    }
    const disabled=new Set(config.disabledSkills??[])
    const skills=el('details',{},el('summary',{},w.skills))
    for(const skill of bot.skills){const input=el('input',{type:'checkbox',checked:!disabled.has(skill.id)});input.onchange=()=>{input.checked?disabled.delete(skill.id):disabled.add(skill.id);command(bot,'settings',{settings:{disabledSkills:[...disabled]}}).catch(error=>status.textContent=error.message)};skills.append(el('label',{class:'world-skill'},input,locale.skill(skill.id)?.name??`Skill ${skill.id}`))}
    controls.append(skills)
    const gear=el('details',{},el('summary',{},w.gear),button(w.trade,()=>command(bot,'trade')))
    for(const item of bot.inventory??[]){const info=locale.item(item.id);const control=item.location?button(item.equipped?w.remove:w.wear,()=>command(bot,item.equipped?'unequip':'equip',{index:item.index})):null;gear.append(el('div',{class:'row'},control,info?.icon?icon(assets,info.icon):null,el('span',{},`${info?.name??`Item ${item.id}`} ×${item.count}${item.equipped?' [equipped]':''}`),button(w.returnItem,()=>command(bot,'returnItem',{index:item.index,count:1}))))}
    controls.append(gear)
    return controls
  }
  function renderCompanions(){
    const filter=query.trim().toLowerCase()
    const visible=bots.filter(bot=>`${bot.name} ${bot.job}`.toLowerCase().includes(filter)).sort((a,b)=>Number(Boolean(b.companion))-Number(Boolean(a.companion))||Number(Boolean(b.companion?.favorite))-Number(Boolean(a.companion?.favorite))||a.name.localeCompare(b.name))
    const search=el('input',{class:'input',placeholder:w.searchCompanions,value:query,'aria-label':w.searchCompanions})
    search.onchange=()=>{query=search.value;renderCompanions()}
    const list=el('div',{class:'world-list'})
    for(const bot of visible.slice(0,80)){
      const row=el('article',{class:'world-card'},el('strong',{},`${bot.name} · ${bot.job} ${bot.level}`),el('p',{class:'muted'},`${bot.map} · ${bot.goal??''} · ${bot.hp}/${bot.maxHp} HP`))
      if(bot.companion){
        row.append(button(bot.companion.favorite?w.unfavorite:w.favorite,()=>command(bot,'favorite',{value:!bot.companion.favorite})),button(bot.companion.benched?w.summon:w.bench,async()=>{if(bot.companion.benched){await command(bot,'summon');const ready=await ensureParty(bot);await command(ready,'order',{order:'follow'})}else await command(bot,'bench')}))
        for(const order of ['follow','stay','buff','heal','res','portal'])row.append(button(w[order]??order,()=>command(bot,'order',{order})))
        row.append(button(w.configure,async()=>{selected=selected===bot.id?undefined:bot.id;await locale.prepareItems((bot.inventory??[]).map(item=>item.id));renderCompanions()}),button(w.release,()=>command(bot,'release')))
        if(selected===bot.id)row.append(settings(bot))
      }else row.append(button(w.recruit,()=>recruit(bot)))
      list.append(row)
    }
    content.replaceChildren(search,list)
    if(!visible.length)list.append(el('p',{class:'muted'},w.noBots))
  }
  async function atlas(){
    const run=++requestId
    const result=await api.request(`search?q=${encodeURIComponent(query)}&kind=${kind}&offset=${page*40}`)
    if(run!==requestId||tab!=='atlas'||!win.isOpen)return
    const search=el('input',{class:'input',value:query,placeholder:w.searchAtlas,'aria-label':w.searchAtlas})
    search.onchange=()=>{query=search.value;page=0;atlas().catch(error=>status.textContent=error.message)}
    const types=el('select',{class:'input','aria-label':w.kind},...['','npc','monster','item','map'].map(value=>el('option',{value,textContent:w[value]??w.all})))
    types.value=kind;types.onchange=()=>{kind=types.value;page=0;atlas()}
    const itemIds=result.entries.filter(entry=>entry.kind==='item'&&entry.id).map(entry=>entry.id)
    if(itemIds.length)await locale.prepareItems(itemIds)
    if(run!==requestId||tab!=='atlas'||!win.isOpen)return
    const list=el('div',{class:'world-list'})
    for(const entry of result.entries){
      const itemIcon=entry.kind==='item'?locale.item(entry.id)?.icon:undefined
      const row=el('article',{class:'world-card'},itemIcon?icon(assets,itemIcon):null,button(`${entry.name} ${entry.id??entry.map??''}`,()=>details(entry)))
      if(entry.map)row.append(button(w.navigate,()=>navigation.navigate(entry)))
      list.append(row)
    }
    const next=button(w.next,()=>{page++;atlas()});next.disabled=(page+1)*40>=result.total
    const previous=button(w.previous,()=>{page=Math.max(0,page-1);atlas()});previous.disabled=page===0
    content.replaceChildren(search,types,el('p',{class:'muted'},`${result.total} ${w.results}`),list,previous,next,button(w.walk,()=>navigation.next()),button(w.clearRoute,()=>navigation.stop()))
    if(result.incompleteNpcIndex)status.textContent=w.npcIndexPending
    if(navigation.status)status.textContent=navigation.status
  }
  async function details(entry){
    const detail=el('article',{class:'world-card'},el('h3',{},entry.name))
    if(entry.kind==='item'){
      await locale.prepareItems([entry.id]);const item=locale.item(entry.id)
      if(item.icon)detail.append(icon(assets,item.icon))
      detail.append(el('p',{},(entry.description??[]).join('\n')),el('p',{},`${w.weight}: ${entry.weight??0}; ${w.price}: ${entry.price??0}`))
    }
    if(entry.kind==='monster'){
      detail.append(el('p',{},`Lv ${entry.level} · HP ${entry.hp} · ${entry.element} · ${entry.race} · ${entry.size}`))
      for(const drop of entry.drops??[])detail.append(button(`${drop.name}: ${drop.rate}%`,()=>{query=String(drop.id??drop.name);kind='item';page=0;atlas()}))
      for(const location of entry.locations??[])detail.append(button(`${location.map} ×${location.count}`,()=>navigation.navigate(location)))
    }
    if(entry.map)detail.append(button(w.navigate,()=>navigation.navigate(entry)))
    content.replaceChildren(button(w.back,()=>atlas()),detail)
  }
  async function refresh(clear=true){
    if(clear)status.textContent=''
    renderTabs()
    try{
      if(tab==='companions'){const result=await api.request('companions');bots=result.bots;state.companions=bots.filter(bot=>bot.companion&&!bot.companion.benched&&bot.online!==false);if(win.isOpen)renderCompanions()}
      if(tab==='atlas')await atlas()
      if(tab==='news'){const result=await api.request('news');content.replaceChildren(...result.news.slice().reverse().map(item=>el('article',{class:'world-card'},el('strong',{},item.bot),el('p',{},item.text),el('small',{class:'muted'},`${item.map} · ${new Date(item.at).toLocaleTimeString()}`))))}
    }catch(error){status.textContent=error.message}
  }
  setInterval(()=>{if(win.isOpen&&tab==='news')refresh(false)},10000)
  return Object.assign(win,{refresh})
}
