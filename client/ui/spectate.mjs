// The spectator's panel (Bifrost's own): which arena to watch with how many are fighting there, the players of
// each side in view, and whom the camera follows (client/watch-session.mjs). The sides are told apart by their
// battleground team: the first team made is Guillaume's (the queue makes team A first), the other Croix's.
import { sides } from "../battlegrounds.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

export const watchedArenas = Object.freeze([
  { map: "bat_c01", label: "KVM (80+)" }, { map: "bat_c02", label: "KVM (60–79)" }, { map: "bat_c03", label: "KVM (59 and below)" },
  { map: "bat_a01", label: "Tierra Gorge" }, { map: "bat_a02", label: "Tierra Gorge (2)" },
  { map: "bat_b01", label: "Flavius" }, { map: "bat_b02", label: "Flavius (2)" }, { map: "bat_room", label: "Lobby" },
])

/** "a" for Guillaume's team and "b" for Croix's, from the teams seen so far; undefined for anyone else. */
export function sideOfCamp(camps, id) {
  const camp = camps.get(id)
  if (!camp) return undefined
  const first = Math.min(...camps.values())
  return camp === first ? "a" : "b"
}

export function createSpectatePanel({ state, session }) {
  let counts = {}
  let following = ""
  const arenaList = el("div", { class: "spectate-arenas" })
  const teams = el("div", { class: "spectate-teams" })
  const status = el("p", { class: "spectate-status", "aria-live": "polite" })
  const auto = el("button", {
    type: "button", class: "btn small", textContent: ui.spectate.followAction,
    onClick: () => {
      following = ""
      session.watchArena(state.map)
      render()
    },
  })
  const root = el("aside", { class: "spectate panel", "aria-label": ui.spectate.title },
    el("div", { class: "spectate-head" }, el("strong", { textContent: ui.spectate.title }),
      el("a", { class: "spectate-play", href: "/", textContent: ui.spectate.play })),
    status, arenaList, el("div", { class: "spectate-follow" }, auto), teams)

  function render() {
    const here = state.map
    arenaList.replaceChildren(...watchedArenas.map(arena => {
      const players = counts[arena.map]
      return el("button", {
        type: "button", class: `btn small${arena.map === here ? " primary" : ""}`,
        textContent: players === undefined ? arena.label : `${arena.label} · ${players}`,
        onClick: () => {
          following = ""
          session.watchArena(arena.map)
        },
      })
    }))
    status.textContent = !here ? ui.spectate.connecting : following ? ui.spectate.following(following) : ui.spectate.watching(watchedArenas.find(arena => arena.map === here)?.label ?? here)
    const { camps } = state.battleground
    const fighters = [...state.entities.values()].filter(entity => entity.kind === 0 && entity.id !== state.accountId && entity.name)
    const column = side => el("div", { class: `spectate-team team-${side}` },
      el("strong", { textContent: side === "a" ? sides.lion : sides.eagle }),
      ...fighters.filter(entity => sideOfCamp(camps, entity.id) === side).map(entity => el("button", {
        type: "button", class: `link${entity.dead ? " dead" : ""}${entity.name === following ? " on" : ""}`, textContent: entity.name,
        onClick: () => {
          following = entity.name
          session.follow(entity.name)
          render()
        },
      })))
    teams.replaceChildren(column("a"), column("b"))
    auto.hidden = !following
  }

  let queued = 0
  const later = () => {
    if (queued) return
    queued = setTimeout(() => { queued = 0; render() }, 400)
  }
  state.on("entities", later)
  state.on("battleground", later)
  // The counts are asked for again now and then, since matches start and end.
  setInterval(() => session.askArenas(), 15000)
  render()
  return { root, render, setCounts(arenas) { counts = arenas; render() } }
}
