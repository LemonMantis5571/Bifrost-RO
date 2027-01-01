// The World Map, as the original client's: the install's picture of Midgard (worldmap.jpg) with every field
// and dungeon where the client's worldviewdata tables put it (worldmap.json, server/locale/worldmap.mjs).
// Pointing at a field names it with its monsters' levels; a dungeon's marker names its floors. The map the
// character stands on is marked. The key that opens it is Bifrost's (keys.mjs).
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const interfaceFolder = `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/`

/** A box on the picture as percentages of its size, so it stays in place however large the picture is drawn. */
export function boxStyle([x1, y1, x2, y2], width, height) {
  const percent = value => `${(value * 100).toFixed(3)}%`
  return {
    left: percent(x1 / width), top: percent(y1 / height),
    width: percent(Math.max(1, x2 - x1) / width), height: percent(Math.max(1, y2 - y1) / height),
  }
}

/** The line that names a field or a dungeon: its English name, then the levels its monsters are. */
export function placeLine(name, levels) {
  return levels ? ui.worldMap.withLevels(name, levels) : name
}

export function createWorldMap({ state, locale, assets }) {
  const w = ui.worldMap
  const picture = el("img", { class: "worldmap-picture", alt: w.title, draggable: false })
  const marks = el("div", { class: "worldmap-marks" })
  const stage = el("div", { class: "worldmap-stage" }, picture, marks)
  const caption = el("p", { class: "worldmap-caption", "aria-live": "polite" })
  const note = el("p", { class: "faint" })
  const dungeonsShown = el("input", { type: "checkbox", checked: true, onChange: () => { marks.dataset.dungeons = dungeonsShown.checked ? "on" : "off" } })
  const controls = el("label", { class: "worldmap-controls" }, dungeonsShown, el("span", { textContent: w.dungeons }))
  const win = createWindow({
    name: "worldmap", title: ui.windows.worldmap, x: 120, y: 60, width: 700,
    content: el("div", { class: "worldmap" }, stage, caption, controls, note),
    onOpen: () => { draw().catch(error => { note.textContent = error.message }) },
  })
  let table

  function point(line) {
    caption.textContent = line
  }

  async function draw() {
    table ??= await locale.worldMap()
    if (!table) {
      note.textContent = w.missing
      stage.hidden = true
      return
    }
    stage.hidden = false
    note.textContent = ""
    picture.src = assets.url(`${interfaceFolder}${table.image}`.toLowerCase())
    // A picture that cannot be had is not waited for: the places can still be pointed at and read.
    if (!picture.complete) await new Promise(resolve => {
      for (const end of ["load", "error"]) picture.addEventListener(end, resolve, { once: true })
    })
    const width = picture.naturalWidth || 1280
    const height = picture.naturalHeight || 1024
    const here = String(state.map ?? "").toLowerCase()
    const nodes = []
    for (const field of table.fields) {
      const line = placeLine(locale.mapName(field.map), field.levels)
      const node = el("button", {
        type: "button", class: `worldmap-field${field.map === here ? " here" : ""}`, title: line, "aria-label": line,
        style: boxStyle(field.box, width, height),
      })
      node.addEventListener("pointerenter", () => point(line))
      node.addEventListener("focus", () => point(line))
      nodes.push(node)
    }
    for (const dungeon of table.dungeons) {
      const inside = dungeon.maps.some(floor => floor.map === here)
      const floors = dungeon.maps.map(floor => placeLine(locale.mapName(floor.map), floor.levels))
      const line = w.dungeon(floors[0] ?? "", dungeon.levels, floors.length)
      const node = el("button", {
        type: "button", class: `worldmap-dungeon${inside ? " here" : ""}`, title: floors.join("\n"), "aria-label": line,
        style: boxStyle(dungeon.box, width, height),
      })
      node.addEventListener("pointerenter", () => point(line))
      node.addEventListener("focus", () => point(line))
      node.addEventListener("click", () => point(`${line}: ${floors.join(", ")}`))
      nodes.push(node)
    }
    marks.replaceChildren(...nodes)
    const where = table.fields.find(field => field.map === here) ?? table.dungeons.find(dungeon => dungeon.maps.some(floor => floor.map === here))
    point(where ? w.here(locale.mapName(here)) : w.elsewhere(locale.mapName(here)))
  }

  // Moving to another map moves the mark while the window is open.
  state.on("map", () => { if (win.isOpen) draw().catch(() => {}) })
  return win
}
