// The Party Booking window (/booking, and its button in the Party window): the board where parties look for
// members, as the original client's party booking (the 2009 board rAthena keeps in party.cpp). A party posts its
// level, where it hunts and up to six jobs it wants; others search by their own level and a place or a job, and
// whisper the one who posted. The server tells everyone at once of new entries, changed jobs and entries taken
// down. An entry lasts until it is taken down or its poster signs out.
import { bookingJobLimit, bookingJobs, bookingMapId, bookingMapName, bookingPageSize } from "../booking.mjs"
import { ui } from "../strings.mjs"
import { el, keepFocus } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createBooking({ state, locale, session, onWhisper }) {
  const words = ui.booking
  // Where parties hunt: the fields and dungeons of the leveling guide's data, read once.
  let places = []
  // What the player last searched for, and what is being posted or edited.
  const filter = { level: 0, map: 0, job: -1 }
  // What stands in the search fields but was not searched for yet: the board redraws whenever anyone posts.
  let typed
  let draft
  const content = el("div", { class: "booking-window" })
  const win = createWindow({
    name: "booking", title: ui.windows.booking, x: Math.max(20, Math.round(innerWidth / 2 - 260)), y: 90, width: 520, content,
    onOpen: async () => {
      if (!places.length) places = await placesToHunt()
      filter.level ||= state.self.level
      search()
      render()
    },
  })

  async function placesToHunt() {
    const guide = await locale.leveling().catch(() => undefined)
    const names = new Set(guide?.spots?.map(spot => spot.map) ?? [])
    const maps = locale.mapList()
    return [...names].filter(name => maps.includes(name)).map(name => ({ name, id: bookingMapId(maps, name), label: locale.mapName(name) }))
      .sort((a, b) => a.label.localeCompare(b.label, "en"))
  }

  function search(from = 0) {
    if (!from) state.clearBooking()
    session.bookingSearch({ ...filter, from, count: bookingPageSize })
  }

  const mapOf = id => {
    const name = bookingMapName(locale.mapList(), id)
    return name ? locale.mapName(name) : words.anywhere
  }
  const jobsOf = jobs => (jobs.length ? jobs.map(job => locale.jobName(job)).join(", ") : words.anyJob)
  const ago = posted => {
    const minutes = Math.max(0, Math.round((Date.now() / 1000 - posted) / 60))
    return minutes < 60 ? words.minutesAgo(minutes) : words.hoursAgo(Math.round(minutes / 60))
  }

  function select(options, value, label, name) {
    const choose = el("select", { name, class: "input small", "aria-label": label },
      ...options.map(option => el("option", { value: option.value, textContent: option.label, selected: option.value === value })))
    choose.addEventListener("keydown", event => event.stopPropagation())
    return choose
  }
  const placeOptions = () => [{ value: 0, label: words.anywhere }, ...places.map(place => ({ value: place.id, label: place.label }))]
  const jobOptions = anyLabel => [{ value: -1, label: anyLabel }, ...bookingJobs.map(job => ({ value: job, label: locale.jobName(job) }))]

  function searchForm() {
    const { level: atLevel, map, job: forJob } = typed ?? filter
    const level = el("input", { name: "searchLevel", class: "input num small", type: "number", min: 0, max: 99, value: atLevel, "aria-label": words.yourLevel })
    level.addEventListener("keydown", event => event.stopPropagation())
    const place = select(placeOptions(), map, words.place, "searchPlace")
    const job = select(jobOptions(words.anyJob), forJob, words.job, "searchJob")
    // rAthena matches a place or a job, not both at once: choosing one clears the other.
    place.addEventListener("change", () => { if (Number(place.value)) job.value = "-1" })
    job.addEventListener("change", () => { if (Number(job.value) >= 0) place.value = "0" })
    const keep = () => { typed = { level: level.value, map: Number(place.value), job: Number(job.value) } }
    level.addEventListener("input", keep)
    for (const choose of [place, job]) choose.addEventListener("change", keep)
    return el("form", {
      class: "booking-search",
      onSubmit: event => {
        event.preventDefault()
        Object.assign(filter, { level: Math.max(0, Math.min(99, Math.floor(Number(level.value)) || 0)), map: Number(place.value), job: Number(job.value) })
        typed = undefined
        search()
      },
    },
    el("label", { class: "field" }, el("span", { textContent: words.yourLevel }), level),
    el("label", { class: "field" }, el("span", { textContent: words.place }), place),
    el("label", { class: "field" }, el("span", { textContent: words.job }), job),
    el("button", { class: "btn primary small", type: "submit", textContent: words.search }))
  }

  function own() {
    const mine = state.booking.ads.get(state.booking.mine)
    const editing = draft ?? { level: mine?.level ?? state.self.level, map: mine?.map ?? bookingMapId(locale.mapList(), state.map), jobs: [...(mine?.jobs ?? [])] }
    const jobs = Array.from({ length: bookingJobLimit }, (_, slot) => select(jobOptions(words.noJob), editing.jobs[slot] ?? -1, words.wanted(slot + 1), `job${slot}`))
    const chosenJobs = () => jobs.map(choose => Number(choose.value)).filter(job => job >= 0)
    // What is chosen is kept while the board redraws under it (others post and take down all the time).
    const wanted = () => jobs.map(entry => Number(entry.value))
    if (mine) {
      for (const choose of jobs) choose.addEventListener("change", () => { draft = { ...editing, jobs: wanted() } })
      return el("section", { class: "booking-own" },
        el("h4", { textContent: words.yourEntry }),
        el("p", { textContent: words.entryLine(mine.level, mapOf(mine.map)) }),
        el("div", { class: "booking-jobs" }, ...jobs),
        el("div", { class: "actions" },
          el("button", { class: "btn small", type: "button", textContent: words.saveJobs, onClick: () => session.bookingUpdate(chosenJobs()) }),
          el("button", { class: "btn danger small", type: "button", textContent: words.takeDown, onClick: () => session.bookingDelete() })))
    }
    const level = el("input", { name: "postLevel", class: "input num small", type: "number", min: 1, max: 99, value: editing.level, "aria-label": words.partyLevel })
    level.addEventListener("keydown", event => event.stopPropagation())
    const place = select(placeOptions(), editing.map, words.place, "postPlace")
    const keep = () => { draft = { level: Number(level.value), map: Number(place.value), jobs: wanted() } }
    level.addEventListener("input", keep)
    for (const choose of [place, ...jobs]) choose.addEventListener("change", keep)
    return el("section", { class: "booking-own" },
      el("h4", { textContent: words.post }),
      el("div", { class: "booking-post" },
        el("label", { class: "field" }, el("span", { textContent: words.partyLevel }), level),
        el("label", { class: "field" }, el("span", { textContent: words.place }), place)),
      el("div", { class: "booking-jobs" }, ...jobs),
      el("div", { class: "actions" },
        el("span", { class: "faint", textContent: words.postHint }),
        el("button", {
          class: "btn primary small", type: "button", textContent: words.postButton,
          onClick: () => session.bookingRegister(Math.max(1, Math.min(99, Math.floor(Number(level.value)) || state.self.level)), Number(place.value), chosenJobs()),
        })))
  }

  function render() {
    if (!win.isOpen) return
    const ads = [...state.booking.ads.values()].filter(ad => ad.index !== state.booking.mine).sort((a, b) => b.index - a.index)
    const rows = ads.length
      ? el("ul", { class: "booking-list" }, ...ads.map(ad => el("li", {},
        el("div", { class: "who" }, el("strong", { textContent: ad.name }), el("span", { class: "muted", textContent: words.entryLine(ad.level, mapOf(ad.map)) })),
        el("div", { class: "wants", textContent: words.wants(jobsOf(ad.jobs)) }),
        el("div", { class: "row" }, el("span", { class: "faint", textContent: ago(ad.posted) }),
          ad.name !== state.self.name ? el("button", { class: "btn small", type: "button", textContent: words.whisper, onClick: () => onWhisper(ad.name) }) : null))))
      : el("p", { class: "empty-note", textContent: words.empty })
    keepFocus(content, () => content.replaceChildren(...[searchForm(), rows,
      state.booking.more && el("div", { class: "actions" }, el("button", { class: "btn small", type: "button", textContent: words.more, onClick: () => search(Math.max(...state.booking.ads.keys()) + 1) })),
      own()].filter(Boolean)))
  }

  state.on("booking", detail => {
    if (detail?.type === "posted" || detail?.type === "takenDown") draft = undefined
    render()
  })
  return win
}
