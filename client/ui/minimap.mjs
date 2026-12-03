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
  const canvas = el("canvas", { width: size * 2, height: size * 2, title: ui.hud.minimapHint, "aria-label": ui.hud.minimap })
  const toggle = el("button", { class: "icon-btn", type: "button", textContent: "–", "aria-label": ui.hud.minimap, "aria-expanded": "true" })
  const root = el("section", { class: "minimap panel", "aria-label": ui.hud.minimap },
    el("div", { class: "head" }, el("div", {}, place, coords), toggle), canvas)
  toggle.addEventListener("click", () => {
    root.classList.toggle("collapsed")
    const open = !root.classList.contains("collapsed")
    toggle.textContent = open ? "–" : "+"
    toggle.setAttribute("aria-expanded", String(open))
  })

  let background
  let backgroundFor
  const context = canvas.getContext("2d")

  // Walkable ground light, everything else dark; drawn once per map.
  function paintBackground(gat) {
    const image = new ImageData(gat.width, gat.height)
    for (let y = 0; y < gat.height; y++) {
      for (let x = 0; x < gat.width; x++) {
        const type = gat.types[x + y * gat.width]
        const walkable = type === 0 || type === 2 || type === 3 || type === 4 || type === 6
        const water = type === 3
        const offset = (x + (gat.height - 1 - y) * gat.width) * 4
        image.data.set(water ? [60, 110, 170, 255] : walkable ? [150, 162, 182, 255] : [24, 30, 44, 255], offset)
      }
    }
    const canvasOf = new OffscreenCanvas(gat.width, gat.height)
    canvasOf.getContext("2d").putImageData(image, 0, 0)
    return canvasOf
  }

  // The map is shown whole, scaled to fit; cell (x, y) maps to these pixels.
  const layout = gat => {
    const scale = (size * 2) / Math.max(gat.width, gat.height)
    return { scale, offsetX: (size * 2 - gat.width * scale) / 2, offsetY: (size * 2 - gat.height * scale) / 2 }
  }

  function render() {
    place.textContent = state.map ? locale.mapName(state.map) : ""
    coords.textContent = state.map ? `${state.map} · ${state.position.x}, ${state.position.y}` : ""
    const gat = scene.gat
    if (!gat || root.classList.contains("collapsed")) return
    if (backgroundFor !== gat) {
      background = paintBackground(gat)
      backgroundFor = gat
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
    }
    // Every portal of the map from the host's table, and those in sight in case the table lacks one.
    const portal = cell => {
      dot(cell, "#3a0b08", 4.4)
      dot(cell, "#ff4a3d", 3.1)
    }
    for (const [x, y] of locale.warps(state.map)) portal({ x, y })
    const partyIds = new Set(state.party ? [...state.party.members.keys()] : [])
    for (const actor of scene.actors.values()) {
      if (actor.self || actor.dead) continue
      if (actor.portal) portal(actor.position(now))
      else if (actor.unseen) continue
      else if (actor.kind === "npc") dot(actor.position(now), "#7fe0ff", 2.6)
      else if (actor.kind === "monster") {
        if (isMvpMob(actor.job, actor.maxHp || actor.fullHp || 0)) {
          dot(actor.position(now), "#ffe15c", 6.2)
          dot(actor.position(now), "#d81b28", 4.0)
        } else {
          dot(actor.position(now), "#ff6f61", 2.2)
        }
      }
      else if (actor.kind === "player" && !partyIds.has(actor.id)) dot(actor.position(now), "#e9edf5", 2.4)
    }
    for (const member of state.party?.members.values() ?? []) {
      if (member.accountId === state.accountId || !member.online || member.map !== state.map || member.x === undefined) continue
      dot(member, "#8fd0ff", 4)
    }
    // Guild members on this map (ZC_NOTIFY_POSITION_TO_GUILDM is only sent for the same map), party members first.
    for (const [accountId, place] of state.guild?.places ?? []) {
      if (accountId === state.accountId || partyIds.has(accountId)) continue
      dot(place, "#b6f27a", 3.4)
    }
    // NPC Guide compass markers (0x0144).
    const wallNow = Date.now()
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
      const [bx, by] = point(state.bossMark)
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

  setInterval(() => { if (!root.closest("[hidden]")) render() }, 250)
  return { root, render }
}
