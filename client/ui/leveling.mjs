// The "Where to Level" window (Bifrost's own, which a host turns on in the admin page): the fields and dungeons
// that suit the character's level, a few at a time, each with the monsters to hunt, what hurts them, whether
// they attack on sight and how to get there from Prontera. The ranking is client/leveling.mjs's; the places
// are the game server's own (leveling.json). Rested EXP is shown at the top while the character has some.
import { elementName, elementTip, raceName, rankSpots, routeSteps, targetLevels } from "../leveling.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const fewPlaces = 3
const manyPlaces = 10
const maxLevel = 99

export function createLeveling({ state, locale }) {
  const words = ui.leveling
  const heading = el("h3", { class: "lv-heading" })
  const lower = el("button", { type: "button", class: "btn small lv-step", textContent: "‹", title: words.lower, "aria-label": words.lower, onClick: () => step(-1) })
  const higher = el("button", { type: "button", class: "btn small lv-step", textContent: "›", title: words.higher, "aria-label": words.higher, onClick: () => step(1) })
  const kinds = el("div", { class: "tabs lv-kinds", role: "tablist" })
  const rested = el("p", { class: "lv-rested", hidden: true })
  const list = el("div", { class: "lv-list" })
  const more = el("button", { type: "button", class: "btn small wide lv-more", onClick: () => { expanded = !expanded; render() } })
  const win = createWindow({
    name: "leveling", title: ui.windows.leveling, hint: ui.windows.shortcuts.leveling, x: 380, y: 90, width: 360,
    content: el("div", { class: "lv-window" }, el("div", { class: "lv-head" }, lower, heading, higher), kinds, rested, list, more),
    onOpen: () => {
      level = state.self.level || 1
      characterLevel = level
      expanded = false
      render()
    },
  })

  // The level the guide shows (the character's at first; the arrows look at others) and which places.
  let level = 1
  let kind = ""
  let expanded = false
  let data

  function step(direction) {
    level = Math.max(1, Math.min(maxLevel, level + direction))
    expanded = false
    render()
  }

  function renderKinds() {
    kinds.replaceChildren(...Object.entries(words.kinds).map(([key, label]) => {
      const value = key === "all" ? "" : key
      return el("button", {
        type: "button", role: "tab", textContent: label, "aria-selected": String(kind === value),
        onClick: () => { kind = value; expanded = false; render() },
      })
    }))
  }

  function renderRested() {
    const pool = state.leveling?.rested?.pool ?? 0
    rested.hidden = !(pool > 0)
    rested.textContent = pool > 0 ? words.rested.banner(pool.toLocaleString("en-US")) : ""
  }

  function route(spot) {
    if (spot.map === state.map) return el("p", { class: "lv-route", textContent: words.here })
    const steps = routeSteps(spot.route, map => locale.mapName(map)).map(hop => words[hop.by]?.(hop.name, hop.count) ?? hop.name)
    return el("p", { class: "lv-route" }, el("span", { class: "muted", textContent: `${words.from} ` }), steps.join(" › "))
  }

  function card(spot) {
    const tip = elementTip(spot)
    const band = targetLevels(level)
    return el("article", { class: `lv-spot${spot.dangerous ? " dangerous" : ""}`, dataset: { map: spot.map } },
      el("header", { class: "lv-spot-head" },
        el("strong", {}, locale.mapName(spot.map), el("span", { class: "lv-code muted", textContent: ` ${spot.map}` })),
        el("span", { class: `lv-kind ${spot.kind}`, textContent: words.kind[spot.kind] })),
      el("p", { class: "lv-band muted", textContent: words.targets(band.from, band.to) }),
      el("ul", { class: "lv-monsters" }, ...spot.targets.slice(0, 4).map(monster => el("li", {},
        el("span", { class: "lv-monster", textContent: words.monster(monster.name, monster.level) }),
        el("span", { class: "lv-count muted", textContent: words.count(monster.count) }),
        el("span", { class: "lv-traits muted", textContent: words.traits(elementName(monster.element), raceName(monster.race), monster.size) }),
        monster.aggressive ? el("span", { class: "lv-aggressive", textContent: words.aggressive }) : null))),
      tip ? el("p", { class: "lv-tip", textContent: words.tip(tip.element, tip.weakness) }) : null,
      spot.dangerous ? el("p", { class: "lv-warn", textContent: words.dangerous }) : spot.passive ? el("p", { class: "lv-tip muted", textContent: words.passive }) : null,
      route(spot))
  }

  async function render() {
    if (!win.isOpen) return
    heading.textContent = words.intro(level)
    lower.disabled = level <= 1
    higher.disabled = level >= maxLevel
    renderKinds()
    renderRested()
    if (!data) {
      list.replaceChildren(el("p", { class: "muted", textContent: words.loading }))
      more.hidden = true
      data = await locale.leveling()
      if (!win.isOpen) return
    }
    if (!data.spots.length) {
      list.replaceChildren(el("p", { class: "empty-note", textContent: words.missing }))
      more.hidden = true
      return
    }
    const spots = rankSpots(data, level, { kind: kind || undefined, limit: manyPlaces })
    const shown = expanded ? spots : spots.slice(0, fewPlaces)
    list.replaceChildren(...(shown.length ? shown.map(card) : [el("p", { class: "empty-note", textContent: words.none })]))
    more.hidden = spots.length <= fewPlaces
    more.textContent = expanded ? words.fewer : words.more
  }

  state.on("leveling", () => renderRested())
  // A level gained while the window is open moves it along, unless the player is looking at another level.
  let characterLevel = 0
  state.on("self", () => {
    const now = state.self.level
    if (now === characterLevel) return
    const following = level === characterLevel
    characterLevel = now
    if (win.isOpen && following) {
      level = now
      render()
    }
  })
  return win
}
