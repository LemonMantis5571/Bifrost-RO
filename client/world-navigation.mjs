// Navigation guides the player's ordinary movement through server portals; it never teleports a character.
export function createWorldNavigation({state,api,walk,mark=(..._)=>{},notify=(..._)=>{}}) {
  // `rest` counts the seconds until a route that could not be asked for is asked for again.
  let goal,route,map,revision=0,busy=false,rest=0
  async function update(){
    if(!goal||busy||!state.map)return
    if(map!==state.map){
      if(rest>0){rest--;return}
      busy=true;const run=++revision
      try{const result=await api.request(`route?from=${encodeURIComponent(state.map)}&to=${encodeURIComponent(goal.map)}`);if(run!==revision)return;route=result.route;map=state.map}
      catch(error){
        // The last map's route says nothing about this one.
        if(run===revision){route=undefined;state.navigationMark=undefined;rest=10;notify(error.message)}
        return
      }finally{busy=false}
    }
    if(!goal)return
    if(state.map===goal.map&&!goal.coordinatesKnown){goal=undefined;state.navigationMark=undefined;notify('Destination map reached.');return}
    const step=state.map===goal.map?goal:route?.[0]
    state.navigationMark=step?{map:state.map,x:step.x,y:step.y}:undefined
    if(step&&state.map===goal.map&&Math.hypot(state.position.x-step.x,state.position.y-step.y)<=2){goal=undefined;state.navigationMark=undefined;notify('Destination reached.')}
  }
  const timer=setInterval(update,1000)
  return {
    async navigate(value){if(!value?.map)return;revision++;rest=0;state.navigationMark=undefined;goal={map:value.map,x:value.x??0,y:value.y??0,coordinatesKnown:Number.isFinite(value.x)&&Number.isFinite(value.y)};map=undefined;await update();if(state.navigationMark)mark(state.navigationMark)},
    next(){if(state.navigationMark)walk(state.navigationMark)},
    stop(){revision++;goal=undefined;state.navigationMark=undefined},
    get status(){return !goal?'':route===null?`No known portal route to ${goal.map}. Check a Warper or ship.`:state.map===goal.map?`${goal.map}: ${goal.x}, ${goal.y}`:`${route?.map(step=>step.to).join(' > ')??'Finding route…'}`},
    update,
    close(){clearInterval(timer);this.stop()},
  }
}
