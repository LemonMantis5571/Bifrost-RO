// Host-only PNG authoring. Imported packs contain data only and are checked again by the host.
import { outfitPosition } from "./costume-base.mjs"

const $ = id => document.getElementById(id)
const canvas = $("stage"), ctx = canvas.getContext("2d")
const status = text => { $("status").textContent = text }
const controls = ["slot","x","y","scale","directions","frames","interval"]
const flags = ["enabled","hideHeadgear","hideRobe"]
const images = new WeakMap()
let packs = [], guideFrames, draft, selected = 0, facing = 0, dirty = false, drag
const layer = () => draft?.layers[selected]
const run = fn => async e => { try { await fn(e) } catch (error) { status(error.message) } }
const discard = () => !dirty || confirm("Discard unpublished changes?")
async function request(input) {
  const response = await fetch("/api/world/costumes", {
    method:input ? "POST" : "GET",
    headers:{ Authorization:"Bearer " + (sessionStorage.getItem("bifrost-admin-token") ?? ""), "Content-Type":"application/json" },
    body:input && JSON.stringify(input),
  })
  const result = await response.json()
  if (!response.ok) throw Error(response.status === 401 ? "Open Admin and sign in first." : result.error)
  packs = result.packs
}
function image(item) {
  if (!images.has(item)) {
    const img = new Image()
    img.src = "data:image/png;base64," + item.png
    images.set(item,img)
  }
  return images.get(item)
}
function choice(label, active, sample, click) {
  const btn = document.createElement("button")
  btn.className = "choice"
  btn.setAttribute("aria-pressed",String(active))
  const thumb = document.createElement("canvas")
  thumb.width = thumb.height = 36
  if (sample) {
    const img = image(sample)
    img.decode().then(() => {
      const w = img.width / sample.frames, h = img.height / sample.directions
      const ratio = 34 / Math.max(w,h)
      thumb.getContext("2d").drawImage(img,0,0,w,h,18-w*ratio/2,18-h*ratio/2,w*ratio,h*ratio)
    }).catch(() => {})
  }
  btn.append(thumb,document.createTextNode(label))
  btn.onclick = click
  return btn
}
function refresh() {
  $("title").textContent = draft.name
  $("delete").hidden = !packs.some(p => p.id === draft.id)
  $("library").replaceChildren(...packs.map(p => choice(p.name + (p.enabled ? "" : " · Off"),p.id === draft.id,
    p.layers.find(l => l.slot === "crown" || l.slot === "head") ?? p.layers[0],() => { if (discard()) edit(p) })))
  if (!packs.length) $("library").textContent = "No published costumes yet."
  $("layers").replaceChildren(...draft.layers.map((l,i) => choice((i+1) + " · " + l.slot + " · " + l.frames + " × " + l.directions,
    i === selected,l,() => { selected = i; refresh() })))
  $("poseField").hidden = draft.base !== "outfit"
  $("options").hidden = !layer()
  if (layer()) for (const field of controls) $(field).value = layer()[field]
}
function edit(value) {
  draft = { base:"job", ...structuredClone(value) }
  selected = 0
  dirty = false
  for (const field of ["name","id","base"]) $(field).value = draft[field]
  for (const field of flags) $(field).checked = draft[field]
  refresh()
  status("")
}
for (const field of ["name","id","base",...flags]) $(field).oninput = () => {
  draft[field] = flags.includes(field) ? $(field).checked : $(field).value
  dirty = true
  refresh()
}
for (const field of controls) $(field).oninput = () => {
  layer()[field] = field === "slot" ? $(field).value : Number($(field).value)
  dirty = true
  if (["directions","frames","slot"].includes(field)) refresh()
}
function paint(t) {
  requestAnimationFrame(paint)
  if (!draft) return
  const full = draft.base === "outfit"
  const ground = { x:0, y:0 }
  const value = $("pose").value
  const column = value === "walk" ? 1 + Math.floor(t/125)%8 : Number(value)
  const neck = full ? outfitPosition(column,facing) : { x:0, y:-41 }
  const fallen = full && column === 15
  const crown = { x:neck.x, y:neck.y - (fallen ? 0 : 10) }
  const footY = full ? 606 : 600
  ctx.setTransform(6,0,0,6,384,footY)
  ctx.clearRect(-64,-footY/6,128,128)
  ctx.imageSmoothingEnabled = false
  const rear = facing >= 3 && facing <= 5
  function draw(slot) {
    for (const l of draft.layers) {
      if (l.slot !== slot || !(l.frames > 0) || !(l.scale > 0)) continue
      const img = image(l)
      if (!img.naturalWidth) continue
      const w = img.width / l.frames, h = img.height / l.directions
      const fullSheet = full && slot === "body" && l.frames === 16
      const x = fullSheet ? column : Math.floor(t / (l.interval || 250)) % l.frames
      const y = l.directions === 8 ? facing : 0
      const a = w*l.scale/100, b = h*l.scale/100
      const origin = slot === "feet" ? ground : slot === "crown" ? crown : neck
      if (fallen && fullSheet) ctx.drawImage(img,x*w,y*h,w,h,l.x-a/2,-b/2,a,b)
      else ctx.drawImage(img,x*w,y*h,w,h,l.x-a/2+origin.x,l.y-b/2+origin.y,a,b)
    }
  }
  function guide(part,path) {
    if (!$("guide").checked) return
    if (full && part === "body") return
    const item = guideFrames?.[facing]
    if (part === "head" && item) {
      const img = image(item)
      if (!img.naturalWidth) return
      ctx.save()
      ctx.translate(crown.x,crown.y)
      if (item.mirrored) ctx.scale(-1,1)
      ctx.drawImage(img,-item.w/2,-item.h/2,item.w,item.h)
      ctx.restore()
      return
    }
    ctx.save()
    ctx.translate(neck.x,neck.y)
    ctx.fillStyle = "#7789a7"
    ctx.strokeStyle = "#b4c8df"
    ctx.lineWidth = .35
    const shape = new Path2D(path)
    ctx.fill(shape)
    ctx.stroke(shape)
    ctx.restore()
  }
  draw("feet")
  if (!rear) draw("back")
  guide("body","M-6 -2 L-14 5 L-17 24 L-13 25 L-9 12 L-9 39 L-2 39 L0 25 L2 39 L9 39 L9 12 L13 25 L17 24 L14 5 L6 -2Z")
  draw("body")
  guide("head","M-16 -14 C-16 -37 16 -37 16 -14 C16 5 -16 5 -16 -14Z")
  if (rear) draw("back")
  draw("head")
  if (!fallen) draw("crown")
  draw("front")
}
requestAnimationFrame(paint)
function turn(step) {
  facing = (facing + step + 8) % 8
  $("facing").textContent = ["Front","Front left","Left","Back left","Back","Back right","Right","Front right"][facing]
}
turn(0)
$("left").onclick = () => turn(1)
$("right").onclick = () => turn(-1)
canvas.onpointerdown = e => {
  if (!layer()) return
  canvas.setPointerCapture(e.pointerId)
  drag = { x:layer().x,y:layer().y,clientX:e.clientX,clientY:e.clientY }
}
canvas.onpointermove = e => {
  if (!drag) return
  for (const key of ["x","y"]) {
    const pos = "client" + key.toUpperCase()
    const value = drag[key] + Math.round((e[pos]-drag[pos])*128/canvas.clientWidth)
    $(key).value = layer()[key] = Math.max(-128,Math.min(128,value))
  }
  dirty = true
}
canvas.onlostpointercapture = () => { drag = undefined }
const blank = () => ({ id:"look-"+Date.now().toString(36), name:"New costume", enabled:true, layers:[] })
$("new").onclick = () => { if (discard()) edit(blank()) }
$("remove").onclick = () => {
  draft.layers.splice(selected,1)
  selected = Math.max(0,selected-1)
  dirty = true
  refresh()
}
for (const action of ["add","replace"]) $(action).onchange = run(async e => {
  const files = Array.from(e.target.files)
  e.target.value = ""
  for (const file of files) {
    if (file.size > 1050000 || file.type !== "image/png") throw Error("Choose a PNG up to 1 MB.")
    if (action === "add" && draft.layers.length >= 8) throw Error("A costume can have up to eight layers.")
    const img = await createImageBitmap(file)
    if (img.width * img.height > 1048576) { img.close(); throw Error("Use a smaller image.") }
    const source = document.createElement("canvas")
    source.width = img.width
    source.height = img.height
    source.getContext("2d").drawImage(img,0,0)
    img.close()
    const png = source.toDataURL().split(",")[1]
    if (action === "add") {
      selected = draft.layers.length
      draft.layers.push({ png,slot:"head",x:0,y:-24,scale:100,frames:1,directions:1,interval:150 })
    } else draft.layers[selected] = { ...layer(),png }
    dirty = true
    refresh()
  }
})
$("import").onchange = run(async e => {
  const file = e.target.files[0]
  e.target.value = ""
  if (!file || !discard()) return
  if (file.size > 11999000) throw Error("Use a pack below 12 MB.")
  const p = JSON.parse(await file.text())
  if (!Array.isArray(p?.layers) || !p.layers.length || p.layers.length > 8 || p.layers.some(l =>
    typeof l?.png !== "string" || !l.png.startsWith("iVBORw0KGgo"))) throw Error("Invalid PNG costume pack.")
  edit({ enabled:true, ...p, layers:p.layers.map(l => ({
    x:0, y:0, scale:100, frames:1, directions:1, interval:150, ...l,
  })) })
  dirty = true
  status("Imported for preview. Publish to share this costume.")
})
$("export").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(draft)],{type:"application/json"}))
  const a = document.createElement("a")
  a.href = url
  a.download = draft.id + ".json"
  a.click()
  setTimeout(() => URL.revokeObjectURL(url),500)
}
$("save").onclick = run(async () => {
  if (packs.some(p => p.id === draft.id) && !confirm("Replace the existing costume with this ID?")) return
  await request({ action:"save",pack:draft })
  edit(packs.find(p => p.id === draft.id))
  status(draft.enabled ? "Published. Open Field Journal → Wardrobe to try it on." : "Saved and hidden from players.")
})
$("delete").onclick = run(async () => {
  if (!confirm("Delete this costume and remove it from all characters?")) return
  await request({ action:"delete",id:draft.id })
  edit(packs[0] ?? blank())
  status("Costume deleted.")
})
run(async () => {
  await request()
  const response = await fetch("/api/world/costumes/guide", {
    headers:{ Authorization:"Bearer " + sessionStorage.getItem("bifrost-admin-token") },
  })
  if (response.ok) guideFrames = (await response.json()).guide
  edit(packs[0] ?? blank())
  if (!packs.length) status("Add a PNG or import a costume pack to start a draft.")
})()
