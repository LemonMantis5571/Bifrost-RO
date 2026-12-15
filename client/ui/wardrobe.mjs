// The Field Journal previews an outfit locally. Only Wear or Remove changes the host's saved choice.
import { ui } from "../strings.mjs"
import { drawPortrait } from "../render/portrait.mjs"
import { el } from "./dom.mjs"

export function showWardrobe({ content, status, state, costumes, selfLook, assets, locale, button, api }) {
  const w = ui.world
  const packs = costumes.list()
  if (!packs.length) {
    content.replaceChildren(el("p", { class:"muted", textContent:w.noCostumes }))
    return
  }
  const id = state.characterId
  let selected = costumes.selected(id) ?? packs[0].id
  let facing = 0, generation = 0, busy = false, ready = false
  const canvas = el("canvas", { width:304, height:286 })
  const caption = el("strong")
  const badge = el("span", { class:"wardrobe-badge" })
  const list = el("div", { class:"wardrobe-list" })
  const wear = button(w.costumeWear, () => save(selected), "primary")
  const remove = button(w.costumeRemove, () => save(null))
  const rotate = (label, symbol, step) => el("button", { class:"btn small", title:label, "aria-label":label,
    textContent:symbol, onClick:() => { facing = (facing + step + 8) % 8; preview() } })
  const entries = packs.map(pack => el("button", { class:"wardrobe-choice", textContent:pack.name,
    onClick:() => { selected = pack.id; status.textContent = ""; preview() } }))
  list.append(...entries)
  const panel = el("div", { class:"wardrobe-panel" },
    el("div", { class:"wardrobe-stage" }, canvas, el("div", { class:"wardrobe-spin" },
      rotate(w.costumeLeft,"‹",-1), caption, rotate(w.costumeRight,"›",1))),
    el("div", { class:"wardrobe-options" }, badge, list, el("div",{class:"wardrobe-actions"},wear,remove)))
  content.replaceChildren(panel,el("p",{class:"muted",textContent:w.costumeHint}))

  function controls() {
    const current = costumes.selected(id)
    wear.disabled = busy || !ready || current === selected || !api.authenticated
    remove.disabled = busy || !current || !api.authenticated
    badge.textContent = current === selected ? w.costumeWorn : w.costumePreview
    entries.forEach((entry,i) => entry.setAttribute("aria-pressed",String(packs[i].id === selected)))
  }

  async function preview() {
    const run = ++generation
    ready = false
    controls()
    const pack = await costumes.preview(selected)
    if (generation !== run || !panel.isConnected) return
    const staging = el("canvas",{width:canvas.width,height:canvas.height})
    const ctx = canvas.getContext("2d")
    const intervals = pack?.layers.filter(l => l.frames > 1 && l.interval).map(l => l.interval) ?? []
    caption.textContent = pack?.name ?? ""
    async function paint() {
      if (generation !== run || !panel.getClientRects().length) return
      const drawn = pack && await drawPortrait(staging, {
        assets, locale, look:selfLook(), direction:facing, costume:pack, time:performance.now(),
      }).catch(() => false)
      if (generation !== run || !panel.isConnected) return
      ctx.clearRect(0,0,canvas.width,canvas.height)
      if (!drawn) { status.textContent = w.costumeError; return }
      ctx.drawImage(staging,0,0)
      if (!ready) { ready = true; controls() }
      if (intervals.length) setTimeout(paint, Math.min(...intervals))
    }
    await paint()
  }

  async function save(value) {
    if (busy || id !== state.characterId) return
    busy = true
    controls()
    try {
      await costumes.wear(value)
      status.textContent = value ? w.costumeSaved : w.costumeReset
      await preview()
    } finally { busy = false; controls() }
  }
  preview()
}
