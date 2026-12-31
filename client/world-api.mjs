// A single authenticated channel serves the atlas and companion controls; credentials remain in memory.
export function createWorldClient(invite,{fetcher=globalThis.fetch}={}) {
  let ticket
  return {
    authenticate(value){ticket=value},
    get authenticated(){return Boolean(ticket)},
    async request(path,body){
      const response=await fetcher(`/world/${invite}/${path}`,{method:body===undefined?'GET':'POST',headers:{...(ticket?{Authorization:`Bearer ${ticket}`} : {}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})
      // A proxy in front of the host answers for it with a page of its own when the host is down.
      const value=await response.json().catch(()=>undefined)
      if(!response.ok)throw new Error(value?.error??`Request failed (${response.status})`)
      if(value===undefined)throw new Error('The host sent an answer that cannot be read.')
      return value
    },
  }
}
