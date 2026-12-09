// Bifrost's field journal combines companions, the server atlas and observed world news in one window.
import { ui } from '../strings.mjs'
import { el } from './dom.mjs'
import { createWindow } from './window.mjs'
import { ask } from './menu.mjs'
import { icon } from './icons.mjs'
import { drawPortrait } from '../render/portrait.mjs'
import { classIcon, filterCompanions, jobMeta, matchesCompanionRole, parseLevelBound } from './class-icons.mjs'

const SLOT_ORDER = [0x0002, 0x0020, 0x0100, 0x0200, 0x0001, 0x0010, 0x0004, 0x0040, 0x0008, 0x0080, 0x0400, 0x0800, 0x1000]
const slotRank = loc => {
  const index = SLOT_ORDER.findIndex(bit => (loc & bit) !== 0)
  return index === -1 ? SLOT_ORDER.length : index
}

const pct = (value, max) => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0)

const WORLD_SVG_NS = 'http://www.w3.org/2000/svg'
const WORLD_ICONS = {
  companions: 'M6 2.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Zm5 .9a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM2 12.6c0-2 1.8-3.4 4-3.4s4 1.4 4 3.4v.9H2v-.9Zm8.7-2.6c1.8.2 3.3 1.2 3.3 2.8v.7h-2.9v-.9c0-1-.3-1.9-.9-2.6h.5Z',
  atlas: 'M8 1.6a6.4 6.4 0 1 0 0 12.8A6.4 6.4 0 0 0 8 1.6Zm0 1.4a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm2.6 2.4L9 9l-3.6 1.6L7 7l3.6-1.6ZM8 7.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4Z',
  news: 'M3.2 2.2h8.6a1.4 1.4 0 0 1 1.4 1.4v8.8a1.4 1.4 0 0 1-1.4 1.4H4.2a2 2 0 0 1-2-2V3.6a1.4 1.4 0 0 1 1-1.4Zm1.5 2.4V6h6.4V4.6H4.7Zm0 2.7v1.4h6.4V7.3H4.7Zm0 2.7v1.4h4.2V10H4.7Z',
  npc: 'M8 2.2a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM3.4 13c0-2.2 2.1-3.8 4.6-3.8s4.6 1.6 4.6 3.8v.8H3.4V13Z',
  monster: 'M8 1.7c-3 0-5.2 2.1-5.2 4.9 0 1.6.7 2.9 1.8 3.7v2.1c0 .5.4.9.9.9h5c.5 0 .9-.4.9-.9v-2.1c1.1-.8 1.8-2.1 1.8-3.7 0-2.8-2.2-4.9-5.2-4.9ZM6 7.8a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Zm4 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Z',
  item: 'M5.4 2.2h5.2l-.9 2.1H6.3l-.9-2.1ZM4 5.3h8c1.1 0 2 .9 2 2v4.3c0 1.4-1.1 2.4-2.5 2.4h-7C3.1 14 2 13 2 11.6V7.3c0-1.1.9-2 2-2Z',
  map: 'M2 3.4 6 2l4 1.4L14 2v10.6L10 14l-4-1.4L2 14V3.4Zm4.6.4v7.6l2.8 1V4.8l-2.8-1Z',
  pin: 'M8 1.7a4.3 4.3 0 0 0-4.3 4.3c0 3 4.3 8.3 4.3 8.3s4.3-5.3 4.3-8.3A4.3 4.3 0 0 0 8 1.7Zm0 5.8a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2Z',
  clock: 'M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8Zm0 1.5a4.7 4.7 0 1 1 0 9.4 4.7 4.7 0 0 1 0-9.4Zm-.7 1.6v3.5l2.5 1.5.7-1.1-1.9-1.1V4.9H7.3Z',
  sword: 'M12.9 2.1 13.9 3.1 7.4 9.6 8.9 11.1 7.9 12.1 6.3 10.5 4.2 12.6 3.2 11.6 5.3 9.5 3.7 7.9 4.7 6.9 6.2 8.4Z',
  crown: 'M2.2 11.8 1.6 4.6 5.2 7.2 8 3.2 10.8 7.2 14.4 4.6 13.8 11.8H2.2Zm0 1.4h11.6v1.2H2.2v-1.2Z',
  star: 'M8 1.5 9.9 5.5 14.2 6.1 11.1 9.1 11.8 13.4 8 11.4 4.2 13.4 4.9 9.1 1.8 6.1 6.1 5.5 8 1.5Z',
  coin: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm0 1.6a4.4 4.4 0 1 1 0 8.8 4.4 4.4 0 0 1 0-8.8Zm-.7 2v4.8h1.4V5.6H7.3Z',
  back: 'M9.8 3.2 4.8 8l5 4.8-1.1 1.1L2.6 8l6.1-5.9 1.1 1.1Z',
}

function wGlyph(name, className = 'world-ico') {
  const svg = document.createElementNS(WORLD_SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', className)
  const path = document.createElementNS(WORLD_SVG_NS, 'path')
  path.setAttribute('fill', 'currentColor')
  path.setAttribute('d', WORLD_ICONS[name] ?? WORLD_ICONS.atlas)
  svg.append(path)
  return svg
}

function newsCategory(text = '') {
  const lower = text.toLowerCase()
  if (/\bmvp\b|boss|slain|defeated/.test(lower)) return { icon: 'crown', tone: 'mvp', label: 'MVP' }
  if (/level|job|rebirth|transcend|changed to/.test(lower)) return { icon: 'star', tone: 'level', label: 'Milestone' }
  if (/first time|reached|discovered|entered|arrived/.test(lower)) return { icon: 'atlas', tone: 'explore', label: 'Discovery' }
  if (/hunt|quest|bounty|slay/.test(lower)) return { icon: 'sword', tone: 'hunt', label: 'Hunt' }
  if (/bought|sold|vending|market|zeny|shop|trade/.test(lower)) return { icon: 'coin', tone: 'trade', label: 'Market' }
  return { icon: 'news', tone: 'story', label: 'Chronicle' }
}

export function createWorldWindow({state,session,locale,assets,api,navigation,onNotice=()=>{}}){
  const w=ui.world
  let tab='companions',selected,query='',roleFilter='all',jobFilter='',minLevel='',maxLevel='',sortBy='level-desc',kind='',page=0,bots=[],requestId=0
  const portraitCache=new Map()
  let observer
  const tabs=el('div',{class:'tabs world-tabs'})
  const content=el('div',{class:'world-content'})
  const status=el('p',{class:'muted','aria-live':'polite'})
  const win=createWindow({name:'world',title:w.title,x:230,y:100,width:580,content:el('div',{},tabs,content,status),onOpen:()=>refresh()})
  const button=(label,action,extraClass='')=>el('button',{type:'button',class:`btn small${extraClass?` ${extraClass}`:''}`,textContent:label,onClick:()=>Promise.resolve(action()).catch(error=>status.textContent=error.message)})
  function renderTabs(){
    tabs.replaceChildren(...['companions','atlas','news'].map(name=>{
      const btn=el('button',{
        type:'button',role:'tab',class:'world-tab','aria-selected':String(tab===name),'aria-pressed':String(tab===name),
        onClick:()=>{tab=name;selected=undefined;refresh()},
      },wGlyph(name,'world-ico tab-ico'),el('span',{textContent:w[name]}))
      return btn
    }))
  }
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
  function lookFor(bot){
    const meta=jobMeta(bot.job,bot.archetype)
    if(bot.look)return bot.look
    return {job:bot.jobId??meta.id,sex:'Male',hair:1,hairColor:0,clothesColor:0,weapon:0,shield:0,headTop:0,headMid:0,headBottom:0,robe:0}
  }
  function equippedOf(bot){
    const list=bot.equipped?.length?bot.equipped:(bot.inventory??[]).filter(item=>item.equipped).map(item=>({id:item.id,refine:item.refine??0,location:item.equipped}))
    return [...list].sort((a,b)=>slotRank(a.location)-slotRank(b.location))
  }
  function paintBust(canvas,bot){
    const look=lookFor(bot)
    const key=JSON.stringify(look)
    const cached=portraitCache.get(key)
    if(cached){
      const ctx=canvas.getContext('2d')
      ctx.clearRect(0,0,canvas.width,canvas.height)
      ctx.imageSmoothingEnabled=false
      ctx.drawImage(cached,0,0,canvas.width,canvas.height)
      canvas.classList.add('ready')
      return
    }
    drawPortrait(canvas,{assets,locale,look,direction:0,crop:'bust'}).then(ok=>{
      if(!ok)return
      canvas.classList.add('ready')
      if(portraitCache.size>160)portraitCache.delete(portraitCache.keys().next().value)
      const snap=document.createElement('canvas')
      snap.width=canvas.width;snap.height=canvas.height
      snap.getContext('2d').drawImage(canvas,0,0)
      portraitCache.set(key,snap)
    }).catch(()=>{})
  }
  function paintGearStrip(strip,items){
    strip.replaceChildren()
    for(const item of items){
      const info=locale.item(item.id)
      if(!info?.icon)continue
      const label=`${item.refine>0?`+${item.refine} `:''}${info.name??`Item ${item.id}`}`
      const slot=el('span',{class:'companion-gear-slot',title:label},
        icon(assets,info.icon),
        item.refine>0?el('b',{class:'companion-gear-ref',textContent:`+${item.refine}`}):null)
      strip.append(slot)
    }
    strip.hidden=!strip.childElementCount
  }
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
  function renderCompanionCards(list, countBadge, clearBtn){
    observer?.disconnect()
    const run=++requestId
    const visible=filterCompanions(bots,{query,role:roleFilter,job:jobFilter,minLevel,maxLevel,sort:sortBy})
    const hasFilter=Boolean(query.trim()||roleFilter!=='all'||jobFilter||parseLevelBound(minLevel)!==undefined||parseLevelBound(maxLevel)!==undefined)
    if(countBadge)countBadge.textContent=visible.length===bots.length?`${bots.length}`:`${visible.length} / ${bots.length}`
    if(clearBtn)clearBtn.hidden=!hasFilter
    const shown=visible.slice(0,80)
    const pendingDraw=new WeakMap()
    const useObserver=typeof IntersectionObserver==='function'
    observer=useObserver?new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue
        const draw=pendingDraw.get(entry.target)
        if(draw){pendingDraw.delete(entry.target);observer.unobserve(entry.target);draw()}
      }
    },{root:content,rootMargin:'140px'}):undefined

    const equipStrips=[]
    const equipItemIds=new Set()
    const cards=[]
    for(const bot of shown){
      const meta=jobMeta(bot.job,bot.archetype)
      const hpShare=pct(bot.hp??0,bot.maxHp??0)
      const spShare=pct(bot.sp??0,bot.maxSp??0)
      const hpTone=bot.dead||bot.online===false?'dead':hpShare<30?'low':hpShare<65?'mid':'ok'
      const portraitCanvas=el('canvas',{class:'companion-portrait',width:112,height:112,'aria-hidden':'true'})
      const portraitWrap=el('div',{class:`companion-avatar role-${meta.role}${bot.online===false?' offline':''}`},
        el('span',{class:'companion-avatar-fallback'},classIcon(bot.job,{size:24})),
        portraitCanvas,
        el('span',{class:`companion-class-badge role-${meta.role}`,title:bot.job},classIcon(bot.job,{size:12})))

      const favBtn=bot.companion?el('button',{
        type:'button',
        class:`companion-fav${bot.companion.favorite?' active':''}`,
        title:bot.companion.favorite?w.unfavorite:w.favorite,
        'aria-label':bot.companion.favorite?w.unfavorite:w.favorite,
        textContent:bot.companion.favorite?'★':'☆',
        onClick:()=>command(bot,'favorite',{value:!bot.companion.favorite}).catch(error=>status.textContent=error.message),
      }):null

      const stateLabel=bot.online===false?'offline':bot.companion?.benched?'off duty':bot.dead?'down':bot.goal||''
      const headLine=el('div',{class:'companion-head'},
        el('strong',{class:'companion-name',textContent:bot.name}),
        favBtn,
        el('span',{class:`companion-job-pill role-${meta.role}`},classIcon(bot.job,{size:11}),`${bot.job} ${bot.level}`),
        el('span',{class:'companion-loc'},bot.map??'',stateLabel?el('span',{class:`companion-goal goal-${stateLabel.replace(/\s+/g,'-')}`,textContent:stateLabel}):null))

      const hpBar=el('div',{class:'companion-meter hp',title:`HP ${bot.hp??0} / ${bot.maxHp??0}`},
        el('div',{class:`companion-meter-fill ${hpTone}`,style:{width:`${hpShare}%`}}),
        el('span',{class:'companion-meter-text',textContent:`${(bot.hp??0).toLocaleString('en-US')} / ${(bot.maxHp??0).toLocaleString('en-US')}`}))
      const spBar=(bot.maxSp??0)>0?el('div',{class:'companion-meter sp',title:`SP ${bot.sp??0} / ${bot.maxSp??0}`},
        el('div',{class:'companion-meter-fill sp',style:{width:`${spShare}%`}}),
        el('span',{class:'companion-meter-text',textContent:`${(bot.sp??0).toLocaleString('en-US')} / ${(bot.maxSp??0).toLocaleString('en-US')}`})):null
      const meters=el('div',{class:'companion-meters'},hpBar,spBar)

      const gearItems=equippedOf(bot)
      const gearStrip=el('div',{class:'companion-gear',hidden:true})
      if(gearItems.length){
        for(const item of gearItems)equipItemIds.add(item.id)
        equipStrips.push({strip:gearStrip,items:gearItems})
      }

      const infoCol=el('div',{class:'companion-info'},headLine,meters,gearStrip)
      const topRow=el('div',{class:'companion-top'},portraitWrap,infoCol,!bot.companion?el('div',{class:'companion-cta'},button(w.recruit,()=>recruit(bot),'primary')):null)

      const card=el('article',{class:`world-card companion-card${bot.companion?' recruited':''}${bot.companion?.benched?' benched':''}`},topRow)
      if(bot.companion){
        const orders=el('div',{class:'companion-actions'},
          ...['follow','stay','buff','heal','res','portal'].map(order=>button(w[order]??order,()=>command(bot,'order',{order}))))
        const manage=el('div',{class:'companion-manage'},
          button(bot.companion.benched?w.summon:w.bench,async()=>{if(bot.companion.benched){await command(bot,'summon');const ready=await ensureParty(bot);await command(ready,'order',{order:'follow'})}else await command(bot,'bench')}),
          button(w.configure,async()=>{selected=selected===bot.id?undefined:bot.id;await locale.prepareItems((bot.inventory??[]).map(item=>item.id));renderCompanions()},selected===bot.id?'active':''),
          button(w.release,()=>command(bot,'release'),'danger'))
        card.append(el('div',{class:'companion-controls'},orders,manage))
        if(selected===bot.id)card.append(settings(bot))
      }

      const draw=()=>paintBust(portraitCanvas,bot)
      if(observer){pendingDraw.set(card,draw);observer.observe(card)}else draw()
      cards.push(card)
    }

    list.replaceChildren(...cards)
    if(!shown.length)list.append(el('p',{class:'muted'},w.noBots))
    if(equipItemIds.size){
      locale.prepareItems([...equipItemIds]).then(()=>{
        if(run!==requestId||tab!=='companions')return
        for(const {strip,items} of equipStrips)paintGearStrip(strip,items)
      }).catch(()=>{})
    }
  }
  function renderCompanions(){
    const list=el('div',{class:'world-list companion-list'})
    const countBadge=el('span',{class:'companion-count'})
    const clearBtn=el('button',{type:'button',class:'companion-clear',textContent:'Clear',hidden:true})
    const updateCards=()=>renderCompanionCards(list,countBadge,clearBtn)

    const search=el('input',{class:'input',placeholder:w.searchCompanions,value:query,'aria-label':w.searchCompanions})
    search.oninput=()=>{query=search.value;updateCards()}
    const searchRow=el('div',{class:'companion-search-row'},search,countBadge,clearBtn)

    // Job selector built from all distinct jobs currently in the roster, sorted alphabetically with counts.
    const jobCounts=new Map()
    for(const bot of bots){if(bot.job)jobCounts.set(bot.job,(jobCounts.get(bot.job)??0)+1)}
    const jobNames=[...jobCounts.keys()].sort((a,b)=>a.localeCompare(b))
    if(jobFilter&&!jobCounts.has(jobFilter))jobFilter=''
    const jobSelect=el('select',{class:'input companion-job-select','aria-label':'Filter by job'},
      el('option',{value:'',textContent:'All jobs'}),
      ...jobNames.map(name=>el('option',{value:name,textContent:`${name} (${jobCounts.get(name)})`})))
    jobSelect.value=jobFilter

    const minInput=el('input',{class:'input companion-lv-input',type:'number',min:1,max:99,placeholder:'Min',value:minLevel,'aria-label':'Minimum level'})
    const maxInput=el('input',{class:'input companion-lv-input',type:'number',min:1,max:99,placeholder:'Max',value:maxLevel,'aria-label':'Maximum level'})
    minInput.oninput=()=>{minLevel=minInput.value;updateCards()}
    maxInput.oninput=()=>{maxLevel=maxInput.value;updateCards()}
    const levelRange=el('div',{class:'companion-level-range'},
      el('span',{class:'companion-lv-label',textContent:'Lv'}),minInput,el('span',{class:'companion-lv-sep',textContent:'–'}),maxInput)

    const sortSelect=el('select',{class:'input companion-sort-select','aria-label':'Sort companions'},
      el('option',{value:'level-desc',textContent:'Lv: High → Low'}),
      el('option',{value:'level-asc',textContent:'Lv: Low → High'}),
      el('option',{value:'name',textContent:'Name: A → Z'}))
    sortSelect.value=sortBy
    sortSelect.onchange=()=>{sortBy=sortSelect.value;updateCards()}

    const filters=[
      ['all','All'],
      ['recruited','Party'],
      ['tank','Tank'],
      ['support','Support'],
      ['dps','DPS'],
    ]
    const filterRow=el('div',{class:'companion-filters'})
    const renderFilters=()=>{
      filterRow.replaceChildren(...filters.map(([key,label])=>{
        const count=key==='all'?bots.length:bots.filter(b=>matchesCompanionRole(b,key)).length
        const chip=el('button',{type:'button',class:`companion-chip${roleFilter===key?' active':''}`,'aria-pressed':String(roleFilter===key),textContent:`${label} (${count})`,onClick:()=>{
          roleFilter=key
          if(jobFilter&&key!=='all'&&key!=='recruited'&&!matchesCompanionRole({job:jobFilter},key)){jobFilter='';jobSelect.value=''}
          renderFilters();updateCards()
        }})
        return chip
      }))
    }
    jobSelect.onchange=()=>{
      jobFilter=jobSelect.value
      if(jobFilter&&roleFilter!=='all'&&roleFilter!=='recruited'&&!matchesCompanionRole({job:jobFilter},roleFilter)){roleFilter='all';renderFilters()}
      updateCards()
    }
    clearBtn.onclick=()=>{
      query='';roleFilter='all';jobFilter='';minLevel='';maxLevel=''
      search.value='';jobSelect.value='';minInput.value='';maxInput.value=''
      renderFilters();updateCards()
    }
    renderFilters()
    const controlsRow=el('div',{class:'companion-filter-controls'},jobSelect,levelRange,sortSelect)
    content.replaceChildren(el('div',{class:'companion-toolbar'},searchRow,controlsRow,filterRow),list)
    updateCards()
  }
  async function atlas(){
    observer?.disconnect()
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
    const list=el('div',{class:'world-list atlas-list'})
    for(const entry of result.entries){
      const itemIcon=entry.kind==='item'?locale.item(entry.id)?.icon:undefined
      const badge=itemIcon
        ? el('span',{class:'atlas-badge kind-item'},icon(assets,itemIcon))
        : el('span',{class:`atlas-badge kind-${entry.kind??'map'}`},wGlyph(entry.kind??'map','world-ico'))
      const subBits=[
        entry.kind?(w[entry.kind]??entry.kind):'',
        entry.id?`#${entry.id}`:'',
        entry.level?`Lv.${entry.level}`:'',
        entry.map?entry.map:'',
      ].filter(Boolean)
      const mainBtn=el('button',{type:'button',class:'atlas-main',onClick:()=>details(entry)},
        el('strong',{class:'atlas-name',textContent:entry.name}),
        subBits.length?el('span',{class:'atlas-sub',textContent:subBits.join(' · ')}):null)
      const navBtn=entry.map?el('button',{type:'button',class:'btn small atlas-nav',onClick:()=>navigation.navigate(entry)},
        wGlyph('pin','world-ico tiny'),el('span',{textContent:w.navigate})):null
      list.append(el('article',{class:'world-card atlas-card'},badge,mainBtn,navBtn))
    }
    const next=button(w.next,()=>{page++;atlas()});next.disabled=(page+1)*40>=result.total
    const previous=button(w.previous,()=>{page=Math.max(0,page-1);atlas()});previous.disabled=page===0
    const toolbar=el('div',{class:'atlas-toolbar'},search,types,el('span',{class:'atlas-count',textContent:`${result.total} ${w.results}`}))
    const foot=el('div',{class:'atlas-foot'},
      el('div',{class:'atlas-pager'},previous,next),
      el('div',{class:'atlas-route-actions'},
        el('button',{type:'button',class:'btn small',onClick:()=>navigation.next()},wGlyph('atlas','world-ico tiny'),el('span',{textContent:w.walk})),
        button(w.clearRoute,()=>navigation.stop())))
    content.replaceChildren(toolbar,list,foot)
    if(result.incompleteNpcIndex)status.textContent=w.npcIndexPending
    if(navigation.status)status.textContent=navigation.status
  }
  async function details(entry){
    const itemIcon=entry.kind==='item'?(await locale.prepareItems([entry.id]),locale.item(entry.id)?.icon):undefined
    const headBadge=itemIcon
      ? el('span',{class:'atlas-badge lg kind-item'},icon(assets,itemIcon))
      : el('span',{class:`atlas-badge lg kind-${entry.kind??'map'}`},wGlyph(entry.kind??'map','world-ico'))
    const detail=el('article',{class:'world-card atlas-detail'},
      el('div',{class:'atlas-detail-head'},headBadge,el('div',{},
        el('h3',{textContent:entry.name}),
        el('span',{class:'muted small',textContent:[w[entry.kind]??entry.kind,entry.id?`#${entry.id}`:'',entry.map??''].filter(Boolean).join(' · ')}))))
    if(entry.kind==='item'){
      detail.append(el('p',{class:'atlas-desc',textContent:(entry.description??[]).join('\n')}),
        el('div',{class:'atlas-chips'},
          el('span',{class:'atlas-chip',textContent:`${w.weight}: ${entry.weight??0}`}),
          el('span',{class:'atlas-chip',textContent:`${w.price}: ${(entry.price??0).toLocaleString('en-US')}z`})))
    }
    if(entry.kind==='monster'){
      detail.append(el('div',{class:'atlas-chips'},
        el('span',{class:'atlas-chip',textContent:`Lv ${entry.level}`}),
        el('span',{class:'atlas-chip',textContent:`HP ${(entry.hp??0).toLocaleString('en-US')}`}),
        el('span',{class:'atlas-chip',textContent:entry.element}),
        el('span',{class:'atlas-chip',textContent:entry.race}),
        el('span',{class:'atlas-chip',textContent:entry.size})))
      if(entry.drops?.length){
        detail.append(el('div',{class:'atlas-section'},
          el('h4',{textContent:'Drops'}),
          el('div',{class:'atlas-pill-grid'},...entry.drops.map(drop=>el('button',{type:'button',class:'btn small atlas-drop-btn',onClick:()=>{query=String(drop.id??drop.name);kind='item';page=0;atlas()}},
            wGlyph('item','world-ico tiny'),el('span',{textContent:`${drop.name} (${drop.rate}%)`}))))))
      }
      if(entry.locations?.length){
        detail.append(el('div',{class:'atlas-section'},
          el('h4',{textContent:'Spawns'}),
          el('div',{class:'atlas-pill-grid'},...entry.locations.map(location=>el('button',{type:'button',class:'btn small atlas-loc-btn',onClick:()=>navigation.navigate(location)},
            wGlyph('pin','world-ico tiny'),el('span',{textContent:`${location.map} ×${location.count}`}))))))
      }
    }
    if(entry.map)detail.append(el('button',{type:'button',class:'btn primary small atlas-nav',onClick:()=>navigation.navigate(entry)},wGlyph('pin','world-ico tiny'),el('span',{textContent:w.navigate})))
    const backBtn=el('button',{type:'button',class:'btn small atlas-back',onClick:()=>atlas()},wGlyph('back','world-ico tiny'),el('span',{textContent:w.back}))
    content.replaceChildren(backBtn,detail)
  }
  async function refresh(clear=true){
    if(clear)status.textContent=''
    renderTabs()
    try{
      if(tab==='companions'){const result=await api.request('companions');bots=result.bots;state.companions=bots.filter(bot=>bot.companion&&!bot.companion.benched&&bot.online!==false);if(win.isOpen)renderCompanions()}
      if(tab==='atlas')await atlas()
      if(tab==='news'){
        observer?.disconnect()
        const result=await api.request('news')
        const cards=result.news.slice().reverse().map(item=>{
          const cat=newsCategory(item.text)
          const timeStr=new Date(item.at).toLocaleTimeString()
          return el('article',{class:`world-card news-card tone-${cat.tone}`},
            el('span',{class:`news-badge tone-${cat.tone}`,title:cat.label},wGlyph(cat.icon,'world-ico')),
            el('div',{class:'news-body'},
              el('div',{class:'news-head'},
                el('strong',{class:'news-bot',textContent:item.bot}),
                el('span',{class:`news-kind tone-${cat.tone}`,textContent:cat.label}),
                el('span',{class:'news-time'},wGlyph('clock','world-ico tiny'),el('span',{textContent:timeStr}))),
              el('p',{class:'news-text',textContent:item.text}),
              item.map?el('span',{class:'news-map'},wGlyph('pin','world-ico tiny'),el('span',{textContent:item.map})):null))
        })
        content.replaceChildren(el('div',{class:'world-list news-list'},...(cards.length?cards:[el('p',{class:'muted',textContent:'No recent chronicle events yet.'})])))
      }
    }catch(error){status.textContent=error.message}
  }
  setInterval(()=>{if(win.isOpen&&tab==='news')refresh(false)},10000)
  return Object.assign(win,{refresh})
}
