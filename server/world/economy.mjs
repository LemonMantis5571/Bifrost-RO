// Markets spend existing bot Zeny and transfer real items through vending packets. No synthetic sales or currency.
import path from 'node:path'
import { readdir } from 'node:fs/promises'
import { readJson } from './store.mjs'
export async function loadMarketPrices(root){
  const folder=path.join(root,'.bifrost','locale','en','items'),prices={}
  for(const file of await readdir(folder).catch(()=>[]))if(/^\d+\.json$/.test(file)){
    const items=await readJson(path.join(folder,file),{})
    for(const item of Object.values(items))prices[item.id]={buy:item.price??0,sell:item.sell??0,weight:item.weight??0}
  }
  return prices
}
export function marketPurchase(offers,{prices,zeny,spent=0,inventory=new Map(),maxWeight=0,weight=0}){
  const budget=Math.min(10000-spent,Math.floor(zeny*0.02),5000)
  if(budget<1)return
  const needs=new Map([[501,20],[502,20],[503,10],[504,5],[505,3],[1750,100],[717,2],[601,3],[602,1]])
  for(const item of inventory.values())if(needs.has(item.id))needs.set(item.id,Math.max(0,needs.get(item.id)-item.count))
  const candidates=offers.filter(item=>{
    const price=prices[item.id]
    return price&&item.price>0&&item.price<=budget&&item.count>0&&((needs.get(item.id)??0)>0?item.price<=price.buy*1.2:item.price<=price.sell*0.8)
  }).sort((a,b)=>Number((needs.get(b.id)??0)>0)-Number((needs.get(a.id)??0)>0)||a.price-b.price)
  for(const item of candidates){
    const room=maxWeight>0?Math.floor((maxWeight*0.45-weight)/Math.max(1,prices[item.id].weight)):1
    const amount=Math.min(item.count,needs.get(item.id)??1,Math.floor(budget/item.price),Math.max(0,room))
    if(amount>0)return {index:item.index,amount,cost:amount*item.price,id:item.id}
  }
}
export function marketStock(items,prices){
  return items.map(item=>({...item,price:Math.max(1,Math.ceil((prices[item.id]?.buy??0)*0.75))})).filter(item=>prices[item.id]?.buy>0).slice(0,10)
}
