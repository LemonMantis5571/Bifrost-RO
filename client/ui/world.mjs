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

export function createWorldWindow({state,session,locale,assets,api,navigation,onNotice=()=>{}}){
  const w=ui.world
  let tab='companions',selected,query='',roleFilter='all',jobFilter='',minLevel='',maxLevel='',sortBy='level-desc',kind='',page=0,bots=[],requestId=0
  const portraitCache=new Map()
  let observer
  const tabs=el('div',{class:'tabs'})
  const content=el('div',{class:'world-content'})
  const status=el('p',{class:'muted','aria-live':'polite'})
  const win=createWindow({name:'world',title:w.title,x:230,y:100,width:580,content:el('div',{},tabs,content,status),onOpen:()=>refresh()})
  const button=(label,action,extraClass='')=>el('button',{type:'button',class:`btn small${extraClass?` ${extraClass}`:''}`,textContent:label,onClick:()=>Promise.resolve(action()).catch(error=>status.textContent=error.message)})
  function renderTabs(){
    tabs.replaceChildren(...['companions','atlas','news'].map(name=>{
      const btn=button(w[name],()=>{tab=name;selected=undefined;refresh()})
      btn.setAttribute('aria-pressed',String(tab===name))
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
      if(tab==='news'){observer?.disconnect();const result=await api.request('news');content.replaceChildren(...result.news.slice().reverse().map(item=>el('article',{class:'world-card'},el('strong',{},item.bot),el('p',{},item.text),el('small',{class:'muted'},`${item.map} · ${new Date(item.at).toLocaleTimeString()}`))))}
    }catch(error){status.textContent=error.message}
  }
  setInterval(()=>{if(win.isOpen&&tab==='news')refresh(false)},10000)
  return Object.assign(win,{refresh})
}
