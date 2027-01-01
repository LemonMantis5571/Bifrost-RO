// File IPC connects the existing bot process to the host without per-bot HTTP servers or database polling.
import { readdir, unlink, stat, utimes } from 'node:fs/promises'
import path from 'node:path'
import { loadMarketPrices } from './economy.mjs'
import { askedForMs, atomicJson, modifiedAt, readJson, readOwn } from './store.mjs'
import { botGuildIds } from '../bots/guilds.mjs'
export async function createWorldWorker({root,bots,log=(..._)=>{},onTopology=(..._)=>{}}) {
  const folder=path.join(root,'.bifrost','world')
  const lives=await readOwn(path.join(folder,'lives.json'),{})
  const prices=await loadMarketPrices(root)
  const news=[]
  let busy=false,stopped=false,ticks=0,topologyKey,publishedAt=0
  // Writes a file only when its text differs from what this process last wrote there; an unchanged one gets a new date.
  const written=new Map()
  async function publish(name,value,extra={}){
    const file=path.join(folder,name),text=JSON.stringify(value)
    if(written.get(name)===text&&await utimes(file,new Date(),new Date()).then(()=>true,()=>false))return
    await atomicJson(file,{...extra,...value})
    written.set(name,text)
  }
  const settings=()=>readJson(path.join(folder,'settings.json'),{companions:{},economy:{enabled:false}})
  async function tick(){
    if(busy||stopped)return
    busy=true
    try{
      const config=await settings()
      const active=await readJson(path.join(folder,'active.json'),{mods:config.mods??{}})
      const key=JSON.stringify(Object.values(active.mods).filter(mod=>mod.enabled!==false).map(mod=>mod.warps??[]))
      if(key!==topologyKey){onTopology(active.mods);topologyKey=key}
      for(const bot of bots){bot.marketConfig=config.economy;bot.marketPrices=prices;bot.worldPulse?.(config.companions[bot.plan.username],lives[bot.plan.username])}
      const names=(await readdir(path.join(folder,'inbox')).catch(()=>[])).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n))
      const incoming=await Promise.all(names.map(async name=>({name,command:await readJson(path.join(folder,'inbox',name),null)})))
      for(const {name,command} of incoming.filter(row=>row.command).sort((a,b)=>a.command.at-b.command.at || (a.command.sequence??0)-(b.command.sequence??0)).slice(0,30)){
        const file=path.join(folder,'inbox',name)
        let outcome
        try{
          if(Date.now()-command.at>60000)throw new Error('Command expired; try again')
          const bot=bots.find(bot=>bot.plan.username===command.bot)
          if(!bot)throw new Error('Bot disconnected')
          const current=config.companions[command.bot]
          if(current?.owner&&(current.owner.accountId!==command.actor.accountId||current.owner.characterId!==command.actor.characterId))throw new Error('Companion ownership changed')
          const message=await bot.worldCommand(command)
          outcome={status:'done',message:message??'Order received'}
        }catch(error){outcome={status:'failed',message:error.message}}
        await atomicJson(path.join(folder,'outbox',name),{...outcome,actor:command.actor,at:Date.now()})
        await unlink(file)
      }
      if(++ticks%5===0){
        for(const bot of bots){if(bot.life)lives[bot.plan.username]=bot.life;while(bot.worldNews?.length){const item=bot.worldNews.shift();news.push({...item,bot:bot.plan.name,at:Date.now()})}}
        news.splice(0,Math.max(0,news.length-60))
        if(ticks%60===0)await publish('lives.json',lives)
      }
      // The snapshot is for whoever looks (store.mjs `snapshot`): at once for the first look, then every five seconds.
      // While nobody does, its text is not kept either. One is written at the start all the same: a first look that
      // found no file at all would take it that no bots run, and the Field Journal would say so.
      const now=Date.now()
      if(publishedAt&&now-await modifiedAt(path.join(folder,'runtime.asked'))>askedForMs)written.delete('runtime.json')
      else if(now-publishedAt>=4500){
        publishedAt=now
        // A bot's guild is marked as one of Bifrost's bot guilds, or a player's guild it was invited into.
        const botGuilds=botGuildIds(bots)
        const views=bots.map(bot=>bot.worldView?.()).filter(Boolean).map(view=>view.guildId?{...view,botGuild:botGuilds.has(view.guildId)}:view)
        await publish('runtime.json',{bots:views,news},{at:now})
      }
      if(ticks%60===0){
        const files=await readdir(path.join(folder,'outbox')).catch(()=>[])
        for(const name of files){const file=path.join(folder,'outbox',name);const info=await stat(file);if(info.mtimeMs<Date.now()-86400000)await unlink(file)}
      }
    }catch(error){log(`World worker: ${error.message}`)}finally{busy=false}
  }
  const timer=setInterval(tick,1000);timer.unref?.()
  return { tick, async stop(){stopped=true;clearInterval(timer);for(const bot of bots)if(bot.life)lives[bot.plan.username]=bot.life;await atomicJson(path.join(folder,'lives.json'),lives)} }
}
