// A single authenticated channel serves the atlas and companion controls; credentials remain in memory.
export function createWorldClient(invite,{fetcher=globalThis.fetch}={}) {
  let ticket
  return {
    authenticate(value){ticket=value},
    get authenticated(){return Boolean(ticket)},
    async request(path,body){
      const response=await fetcher(`/world/${invite}/${path}`,{method:body===undefined?'GET':'POST',headers:{...(ticket?{Authorization:`Bearer ${ticket}`} : {}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})
      const value=await response.json()
      if(!response.ok)throw new Error(value.error??`Request failed (${response.status})`)
      return value
    },
  }
}
