// The host-only canvas edits a validated content model, with native files produced by the server.
const $=id=>document.getElementById(id)
const token=sessionStorage.getItem('bifrost-admin-token')??''
let data,pack,terrain,painting=false
const color={npcs:'#facc15',monsters:'#f87171',warps:'#38bdf8',shops:'#c084fc'}
const message=text=>{$('status').textContent=text}
async function api(path='',body){const response=await fetch('/api/world'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const value=await response.json();if(!response.ok)throw new Error(value.error??'Request failed');return value}
const run=fn=>async event=>{try{await fn(event)}catch(error){message(error.message)}}
function fresh(id='my-world'){return{id,name:'My world',enabled:true,maps:[],npcs:[],monsters:[],warps:[],shops:[]}}
function showPack(value){pack=structuredClone(value);$('pack-id').value=pack.id;$('pack-name').value=pack.name;$('enabled').checked=pack.enabled!==false;paint()}
async function refresh(){data=await api();$('packs').replaceChildren(...Object.values(data.mods).map(pack=>new Option(pack.name,pack.id)));$('maps').replaceChildren(...Object.entries(data.maps??{}).map(([name,title])=>new Option(`${title} (${name})`,name)));$('hire-zeny').value=data.companionPolicy?.feePerLevel??0;$('hire-item').value=data.companionPolicy?.feeItem??0;$('hire-count').value=data.companionPolicy?.feeCount??0;$('market').checked=data.economy.enabled;$('customers').value=data.economy.customersPerHour;$('population').textContent=`${data.runtime.bots.length} bots; snapshot ${data.runtime.at?new Date(data.runtime.at).toLocaleTimeString():'not available'}`;if(!pack)showPack(Object.values(data.mods)[0]??fresh())}
function paint(){
 const canvas=$('map'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,640,640);if(!terrain||!pack)return
 const image=ctx.createImageData(terrain.width,terrain.height)
 for(let y=0;y<terrain.height;y++)for(let x=0;x<terrain.width;x++){const i=y*terrain.width+x,at=((terrain.height-1-y)*terrain.width+x)*4;const h=Math.max(-30,Math.min(30,terrain.heights?.[i]??0));image.data.set(terrain.cells[i]?[83+h,125+h,78+h,255]:[35,41,53,255],at)}
 const off=document.createElement('canvas');off.width=terrain.width;off.height=terrain.height;off.getContext('2d').putImageData(image,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(off,0,0,640,640)
 const rows=[]
 for(const key of ['npcs','monsters','warps','shops'])for(const [index,entry] of pack[key].entries())if(entry.map===terrain.name){const px=(entry.x+0.5)/terrain.width*640,py=(terrain.height-entry.y-0.5)/terrain.height*640;ctx.fillStyle=color[key];ctx.beginPath();ctx.arc(px,py,5,0,Math.PI*2);ctx.fill();ctx.font='12px sans-serif';ctx.fillText(entry.name??entry.id??entry.to,px+7,py);const button=document.createElement('button');button.textContent=`Remove ${entry.name??entry.id??entry.to} (${entry.x},${entry.y})`;button.onclick=()=>{pack[key].splice(index,1);paint()};rows.push(button)}
 $('entities').replaceChildren(...rows)
}
function coordinate(event){const rect=$('map').getBoundingClientRect();return{x:Math.max(0,Math.min(terrain.width-1,Math.floor((event.clientX-rect.left)/rect.width*terrain.width))),y:Math.max(0,Math.min(terrain.height-1,terrain.height-1-Math.floor((event.clientY-rect.top)/rect.height*terrain.height)))}}
function canvasAction(event){if(!terrain)return;const {x,y}=coordinate(event);$('coords').textContent=`${terrain.name}: ${x}, ${y}`;if(!painting)return;$('x').value=x;$('y').value=y;const tool=$('tool').value;if(['walk','block','raise','lower'].includes(tool)){if(terrain.stock){message('Create new terrain before painting; stock maps are preserved.');return}const i=y*terrain.width+x;if(tool==='walk'||tool==='block')terrain.cells[i]=tool==='walk'?1:0;else{terrain.heights??=Array(terrain.cells.length).fill(0);terrain.heights[i]=Math.max(-100,Math.min(100,terrain.heights[i]+(tool==='raise'?1:-1)))}paint()}}
$('map').onpointerdown=event=>{painting=true;$('map').setPointerCapture(event.pointerId);canvasAction(event)};$('map').onpointermove=canvasAction;$('map').onpointerup=()=>painting=false;$('map').onpointercancel=()=>painting=false
$('packs').onchange=()=>{terrain=undefined;showPack(data.mods[$('packs').value])}
$('new-pack').onclick=()=>{terrain=undefined;showPack(fresh('world-'+Date.now().toString(36)))}
$('load-map').onclick=run(async()=>{const name=$('map-name').value;terrain=pack.maps.find(map=>map.name===name)??await api('/map?name='+encodeURIComponent(name));paint()})
$('new-map').onclick=()=>{const id='bw_'+Date.now().toString(36).slice(-7);terrain={name:id,width:64,height:64,cells:Array(4096).fill(1),texture:'bw_grass.bmp'};pack.maps.push(terrain);$('map-name').value=id;paint();message('New 64 × 64 terrain. Add an incoming warp on an existing map to reach it.')}
$('entity').onsubmit=event=>{event.preventDefault();if(!terrain){message('Open a map first.');return}const map=terrain.name,x=+$('x').value,y=+$('y').value,tool=$('tool').value,name=$('name').value,sprite=+$('sprite').value;let entry,key
 if(tool==='npc'){key='npcs';entry={map,x,y,name,sprite,text:$('dialogue').value};if($('quest').checked)entry.quest={item:+$('quest-item').value,count:+$('quest-count').value,rewardItem:+$('reward-item').value,rewardCount:+$('reward-count').value,exp:+$('reward-exp').value}}
 if(tool==='monster'){key='monsters';entry={map,x,y,id:+$('item').value,count:+$('count').value,respawn:60000}}
 if(tool==='warp'){key='warps';const [toX,toY]=$('to-pos').value.split(',').map(Number);entry={map,x,y,to:$('to').value,toX,toY}}
 if(tool==='shop'){key='shops';entry={map,x,y,name,sprite,items:[{id:+$('item').value,price:+$('count').value}]}}
 if(!entry){message('Choose an NPC, monster, warp or shop tool.');return}pack[key].push(entry);paint()}
$('save').onclick=run(async()=>{pack.id=$('pack-id').value;pack.name=$('pack-name').value;pack.enabled=$('enabled').checked;await api('',{mod:pack});message('Pack saved. Restart the game server from Admin when players are ready.');await refresh()})
$('delete').onclick=run(async()=>{if(!confirm('Delete this content pack? Its quests and locations will be unavailable after a restart.'))return;await api('',{action:'deleteMod',id:pack.id});pack=undefined;terrain=undefined;await refresh();message('Pack removed from the next server start.')})
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=pack.id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$('import').onchange=run(async()=>{const file=$('import').files[0];if(file.size>1200000)throw new Error('Pack is too large');const input=JSON.parse(await file.text());await api('',{mod:input});pack=undefined;await refresh();message('Pack imported and validated; restart to activate it.')})
$('save-market').onclick=run(async()=>{await api('',{action:'economy',enabled:$('market').checked,customersPerHour:+$('customers').value});message('Economy settings saved. World bots apply them within a few seconds.')})
$('save-hiring').onclick=run(async()=>{await api('',{action:'companionPolicy',feePerLevel:+$('hire-zeny').value,feeItem:+$('hire-item').value,feeCount:+$('hire-count').value});message('Hiring policy saved.')})
refresh().catch(error=>message(error.message))
