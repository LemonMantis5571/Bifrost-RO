// The map card in the top right corner: the map's name, the character's cell and a small map drawn from
// the map's own walkability data, with the character, party members, NPCs and monsters on it, and a red
// dot on every warp portal: the ways out of the map.
import { isMvpMob } from "../mvp.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

const size = 220

export function createMinimap({ state, locale, scene, onWalk }) {
  const place = el("div", { class: "place" })
  const coords = el("div", { class: "coords" })
  const hoverTag = el("div", { class: "minimap-hover", hidden: true })
  const canvas = el("canvas", { width: size * 2, height: size * 2, title: ui.hud.minimapHint, "aria-label": ui.hud.minimap })
  const toggle = el("button", { class: "icon-btn", type: "button", textContent: "–", "aria-label": ui.hud.minimap, "aria-expanded": "true" })
  const root = el("section", { class: "minimap panel", "aria-label": ui.hud.minimap },
    el("div", { class: "head" }, el("div", {}, place, coords), toggle), canvas, hoverTag)
  toggle.addEventListener("click", () => {
    root.classList.toggle("collapsed")
    const open = !root.classList.contains("collapsed")
    toggle.textContent = open ? "–" : "+"
    toggle.setAttribute("aria-expanded", String(open))
  })

  let background
  let backgroundFor
  let backgroundMode = ""
  let pins = []
  const context = canvas.getContext("2d")

  // Walkable ground light, everything else dark (translucent in Classic & Night modes); drawn once per map.
  function paintBackground(gat, mode) {
    const image = new ImageData(gat.width, gat.height)
    for (let y = 0; y < gat.height; y++) {
      for (let x = 0; x < gat.width; x++) {
        const type = gat.types[x + y * gat.width]
        const walkable = type === 0 || type === 2 || type === 3 || type === 4 || type === 6
        const water = type === 3
        const offset = (x + (gat.height - 1 - y) * gat.width) * 4
        let colour
        if (mode === "classic") {
          colour = water ? [52, 110, 192, 210] : walkable ? [164, 202, 122, 218] : [14, 24, 52, 112]
        } else if (mode === "night") {
          colour = water ? [44, 96, 166, 218] : walkable ? [126, 144, 174, 212] : [9, 12, 20, 132]
        } else {
          colour = water ? [60, 110, 170, 255] : walkable ? [150, 162, 182, 255] : [24, 30, 44, 255]
        }
        image.data.set(colour, offset)
      }
    }
    const canvasOf = new OffscreenCanvas(gat.width, gat.height)
    canvasOf.getContext("2d")?.putImageData(image, 0, 0)
    return canvasOf
  }

  // The map is shown whole, scaled to fit; cell (x, y) maps to these pixels.
  const layout = gat => {
    const scale = (size * 2) / Math.max(gat.width, gat.height)
    return { scale, offsetX: (size * 2 - gat.width * scale) / 2, offsetY: (size * 2 - gat.height * scale) / 2 }
  }

  function render() {
    const wallNow = Date.now()
    // rAthena sends ZC_BOSS_INFO (0x0293) every 1s while SC_BOSSMAPINFO is active; drop stale marks if ticks stop.
    if (state.bossMark && wallNow - state.bossMark.updatedAt > 6000) state.bossMark = undefined
    place.textContent = state.map ? locale.mapName(state.map) : ""
    const bossTag = state.bossMark ? ` · MVP ${state.bossMark.x}, ${state.bossMark.y}` : ""
    coords.textContent = state.map ? `${state.map} · ${state.position.x}, ${state.position.y}${bossTag}` : ""
    canvas.title = state.map ? `${place.textContent} (${state.map} ${state.position.x}, ${state.position.y}${bossTag}) — ${ui.hud.minimapHint}` : ui.hud.minimapHint
    const gat = scene.gat
    if (!gat || root.classList.contains("collapsed")) return
    const ds = typeof document !== "undefined" ? document.documentElement?.dataset : undefined
    const mode = ds?.skinEra === "classic" && ds?.skin === "on" ? "classic" : ds?.theme === "night" ? "night" : "original"
    if (backgroundFor !== gat || backgroundMode !== mode) {
      background = paintBackground(gat, mode)
      backgroundFor = gat
      backgroundMode = mode
    }
    const { scale, offsetX, offsetY } = layout(gat)
    const point = cell => [offsetX + (cell.x + 0.5) * scale, offsetY + (gat.height - cell.y - 0.5) * scale]
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingEnabled = false
    context.drawImage(background, offsetX, offsetY, gat.width * scale, gat.height * scale)
    const now = performance.now()
    const dot = (cell, colour, radius) => {
      const [x, y] = point(cell)
      context.fillStyle = colour
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.fill()
      return [x, y]
    }
    pins = []
    const addPin = (px, py, label, priority = 1) => pins.push({ x: px, y: py, label, priority })
    // Every portal of the map from the host's table, and those in sight in case the table lacks one.
    const portal = (cell, to) => {
      const [px, py] = dot(cell, "#3a0b08", 4.4)
      dot(cell, "#ff4a3d", 3.1)
      if (to) addPin(px, py, `Warp → ${locale.mapName(to)}`, 2)
    }
    for (const [x, y, to] of locale.warps(state.map)) portal({ x, y }, to)
    const partyIds = new Set(state.party ? [...state.party.members.keys()] : [])
    const companionNames = new Set((state.companions ?? []).filter(b => b.map === state.map).map(b => b.name))
    let visibleBoss
    for (const actor of scene.actors.values()) {
      if (actor.self || actor.dead) continue
      if (actor.portal) portal(actor.position(now))
      else if (actor.unseen) continue
      else if (actor.kind === "npc") {
        const [px, py] = dot(actor.position(now), "#7fe0ff", 2.6)
        if (actor.name) addPin(px, py, actor.name, 1)
      }
      else if (actor.kind === "monster") {
        if (isMvpMob(actor.job, actor.maxHp || actor.fullHp || 0)) {
          const pos = actor.position(now)
          if (state.bossMark && (!actor.name || actor.name === state.bossMark.name)) visibleBoss = pos
          const [px, py] = dot(pos, "#ffe15c", 6.2)
          dot(pos, "#d81b28", 4.0)
          addPin(px, py, `MVP: ${actor.name || "Boss"}`, 5)
        } else {
          dot(actor.position(now), "#ff6f61", 2.2)
        }
      }
      else if (actor.kind === "player" && !partyIds.has(actor.id)) dot(actor.position(now), "#e9edf5", 2.4)
    }
    for (const member of state.party?.members.values() ?? []) {
      if (member.accountId === state.accountId || !member.online || member.map !== state.map || member.x === undefined) continue
      const isCompanion = companionNames.has(member.name)
      const [px, py] = point(member)
      if (isCompanion) {
        context.save()
        context.fillStyle = "#5eead4"
        context.strokeStyle = "#083344"
        context.lineWidth = 1.6
        context.beginPath()
        context.moveTo(px, py - 5)
        context.lineTo(px + 5, py)
        context.lineTo(px, py + 5)
        context.lineTo(px - 5, py)
        context.closePath()
        context.fill()
        context.stroke()
        context.restore()
        addPin(px, py, `Companion: ${member.name}`, 4)
      } else {
        dot(member, "#8fd0ff", 4)
        addPin(px, py, `Party: ${member.name}`, 3)
      }
    }
    // Guild members on this map (ZC_NOTIFY_POSITION_TO_GUILDM is only sent for the same map), party members first.
    for (const [accountId, place] of state.guild?.places ?? []) {
      if (accountId === state.accountId || partyIds.has(accountId)) continue
      const [px, py] = dot(place, "#b6f27a", 3.4)
      const gName = state.guild?.members?.get?.(accountId)?.name
      if (gName) addPin(px, py, `Guild: ${gName}`, 2)
    }
    // NPC Guide compass markers (0x0144).
    for (const [id, mark] of state.minimapMarks ?? []) {
      if (wallNow > mark.until) { state.minimapMarks.delete(id); continue }
      const [mx, my] = point(mark)
      const pulse = 5 + Math.sin(now / 160) * 2
      context.strokeStyle = mark.color || "#ffe066"
      context.lineWidth = 2.5
      context.beginPath()
      context.arc(mx, my, pulse, 0, Math.PI * 2)
      context.stroke()
    }
    if (state.navigationMark?.map === state.map) {
      const [x,y]=point(state.navigationMark)
      context.save()
      context.strokeStyle="#63f5df";context.fillStyle="#63f5df";context.lineWidth=3
      context.beginPath();context.arc(x,y,7,0,Math.PI*2);context.stroke()
      context.fillText("NAV",x+10,y-5)
      context.restore()
    }
    // Convex Mirror boss tracker (0x0293 ZC_BOSS_INFO): pulsing golden-red radar beacon + "MVP" label.
    if (state.bossMark) {
      const target = visibleBoss ?? state.bossMark
      const [bx, by] = point(target)
      addPin(bx, by, `MVP: ${state.bossMark.name} (${Math.round(target.x)}, ${Math.round(target.y)})`, 6)
      if (visibleBoss) {
        coords.textContent = `${state.map} · ${state.position.x}, ${state.position.y} · MVP ${Math.round(visibleBoss.x)}, ${Math.round(visibleBoss.y)}`
      }
      const phase = (now % 1100) / 1100
      context.save()
      // Expanding radar pulse ring
      context.strokeStyle = `rgba(255, 220, 80, ${Math.max(0, 1 - phase)})`
      context.lineWidth = 3
      context.beginPath()
      context.arc(bx, by, 6 + phase * 18, 0, Math.PI * 2)
      context.stroke()
      // Bold gold-rimmed crimson crosshair diamond
      context.fillStyle = "#ff2b3a"
      context.strokeStyle = "#ffe56b"
      context.lineWidth = 2.5
      context.beginPath()
      context.moveTo(bx, by - 8)
      context.lineTo(bx + 8, by)
      context.lineTo(bx, by + 8)
      context.lineTo(bx - 8, by)
      context.closePath()
      context.fill()
      context.stroke()
      // Crisp "MVP" tag beside the beacon
      context.font = "900 13px sans-serif"
      context.textAlign = "center"
      context.lineWidth = 3.5
      context.strokeStyle = "rgba(10, 10, 16, 0.92)"
      const labelY = by > 24 ? by - 12 : by + 22
      context.strokeText("MVP", bx, labelY)
      context.fillStyle = "#ffe56b"
      context.fillText("MVP", bx, labelY)
      context.restore()
    }
    // The character: a gold arrow pointing where the camera looks.
    const self = scene.selfCell
    if (self) {
      const [x, y] = point(self)
      context.save()
      context.translate(x, y)
      context.rotate(-scene.camera.yaw)
      context.fillStyle = "#f2c35b"
      context.strokeStyle = "#2a1c02"
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(0, -9)
      context.lineTo(6.5, 7)
      context.lineTo(0, 3.5)
      context.lineTo(-6.5, 7)
      context.closePath()
      context.stroke()
      context.fill()
      context.restore()
    }
  }

  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || !pins.length) return
    const rect = canvas.getBoundingClientRect()
    const px = ((event.clientX - rect.left) / rect.width) * canvas.width
    const py = ((event.clientY - rect.top) / rect.height) * canvas.height
    let best
    for (const pin of pins) {
      const dist = Math.hypot(px - pin.x, py - pin.y)
      if (dist <= 18 && (!best || pin.priority > best.priority || (pin.priority === best.priority && dist < best.dist))) {
        best = { ...pin, dist }
      }
    }
    if (best) {
      hoverTag.textContent = best.label
      hoverTag.hidden = false
    } else {
      hoverTag.hidden = true
    }
  })
  canvas.addEventListener("pointerleave", () => { hoverTag.hidden = true })

  canvas.addEventListener("click", event => {
    const gat = scene.gat
    if (!gat) return
    const rect = canvas.getBoundingClientRect()
    const { scale, offsetX, offsetY } = layout(gat)
    const px = ((event.clientX - rect.left) / rect.width) * canvas.width
    const py = ((event.clientY - rect.top) / rect.height) * canvas.height
    const x = Math.floor((px - offsetX) / scale)
    const y = gat.height - 1 - Math.floor((py - offsetY) / scale)
    if (scene.isWalkable(x, y)) onWalk(x, y)
  })

  state.on("boss", () => { if (!root.closest("[hidden]")) render() })
  setInterval(() => { if (!root.closest("[hidden]")) render() }, 250)
  return { root, render }
}
