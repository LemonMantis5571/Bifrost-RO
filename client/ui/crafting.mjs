// Rich crafting modal for Arrow Crafting and Create Elemental Converter (0x01ad), Blacksmith Forging / Alchemist
// Pharmacy (0x018d) and cooking kits (0x025a): displays item icons, live bag stock counts, and optional batch
// crafting (Craft x1 / x5) instead of clicking the skill repeatedly as in the original client.
//
// rAthena takes one choice from each list: clif_parse_SelectArrow, clif_parse_ProduceMix and clif_parse_Cooking in
// src/map/clif.cpp all end with clif_menuskill_clear. To craft again, the window uses the skill, hammer or kit that
// opened the list once more and answers the new list, so every item costs what it costs by hand.
import { bagCount } from "../homunculus-ai.mjs"
import { nothingChosen } from "../protocol.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { createWindow } from "./window.mjs"

export { bagCount }

const arrowCrafting = 147 // AC_MAKINGARROW
const pharmacy = 228 // AM_PHARMACY
const createConverter = 1007 // SA_CREATECON
// Create Elemental Converter lists what it makes, in the packet that lists Arrow Crafting's materials.
const converters = new Set([12114, 12115, 12116, 12117])
// Items whose script opens a list (`produce` and `cooking` in db/pre-re/item_db_usable.yml): the Mini Furnace, the
// Iron, Golden and Oridecon Hammers, and the five cooking kits. Each use takes one of them.
const tools = new Set([612, 613, 614, 615, 12125, 12126, 12127, 12128, 12129])
// The pause before the skill or tool is used again, and how long its new list may take. rAthena keeps quiet about a
// skill used before the character's last one is over, which takes longer the slower they attack (canact_tick in
// unit_set_attackdelay, unit.cpp; clif_skill_fail, clif.cpp), so within that time the skill is used again after every pause.
const pause = 550
const patience = 4000

export function createCrafting({ state, locale, assets, session, onNotice }) {
  const body = el("div", { class: "craft-window" })
  const win = createWindow({
    name: "crafting", title: ui.crafting.choose,
    x: Math.max(20, Math.round(innerWidth / 2 - 200)), y: 120, width: 400, content: body,
    onClose: () => {
      stopBatch()
      if (asked) asked.unwanted = true
      if (current && !current.answered && state.map === current.map) answer()
      current = undefined
    },
  })

  // The list on show: { mode: "arrow" | "converter" | "make" | "cook", kind (cook's own number), entries, map,
  // opener: what opened it ({ skill } or { tool }), answered: whether the server got a choice from it }
  let current
  // A list this window asked for: { entry: what to craft from it, unwanted: the window closed meanwhile, timer }
  let asked
  let batchTimer
  let batchRemaining = 0
  let activeEntry

  function openerOf(mode) {
    const skill = { arrow: arrowCrafting, converter: createConverter }[mode]
      ?? (mode === "make" && state.skills.get(pharmacy)?.level ? pharmacy : undefined)
    if (skill) return { skill }
    const tool = state.items.get(session.lastUsedItem)?.id
    return tools.has(tool) ? { tool } : undefined
  }

  // How many more lists the opener can bring: a skill any number (the server checks its cost), a tool one each.
  const listsLeft = () => (current.opener?.skill ? Infinity : current.opener ? bagCount(state.items, current.opener.tool) : 0)

  // What the bag holds of each item, and whether it still has what the last craft took from it: a tool used without
  // materials is spent on an empty list.
  let before = new Map()
  const holdings = () => {
    const held = new Map()
    for (const { id, count } of state.items.values()) held.set(id, (held.get(id) ?? 0) + count)
    return held
  }
  function canRepeat() {
    const held = holdings()
    return [...before].every(([id, count]) => (held.get(id) ?? 0) >= count - (held.get(id) ?? 0))
  }

  /**
   * The answer the server waits for: an entry of the list, or nothing.
   * @param {{ itemId: number, materials?: any }} [entry]
   */
  function answer({ itemId, materials } = { itemId: nothingChosen.item }) {
    if (current.mode === "arrow" || current.mode === "converter") session.craftArrows(itemId)
    else if (current.mode === "cook") session.cookItem(current.kind, itemId)
    else if (materials) session.makeItem(itemId, materials)
    else session.makeItem(itemId)
    current.answered = true
  }

  function stopBatch(message) {
    clearTimeout(batchTimer)
    batchTimer = undefined
    batchRemaining = 0
    activeEntry = undefined
    if (asked) asked.entry = undefined
    if (message) onNotice?.(message)
    render()
  }

  function forgetAsked() {
    clearTimeout(asked?.timer)
    asked = undefined
  }

  function craftOne() {
    before = holdings()
    answer(activeEntry)
    batchRemaining--
    if (batchRemaining > 0) batchTimer = setTimeout(() => (canRepeat() ? askAgain() : stopBatch(ui.crafting.noMaterials)), pause)
    else {
      activeEntry = undefined
      // Without a way to bring a new list, buttons left on this one would do nothing.
      if (!listsLeft()) return win.close()
    }
    render()
  }

  function askAgain() {
    if (!current || state.map !== current.map) return stopBatch()
    const { opener } = current
    const useSkill = () => session.useSkill(opener.skill, state.skills.get(opener.skill)?.level || 1, state.accountId)
    if (opener?.skill) useSkill()
    else {
      const tool = opener && [...state.items.values()].find(item => item.id === opener.tool)
      if (!tool) return stopBatch(ui.crafting.noMaterials)
      session.use(tool.index)
    }
    forgetAsked()
    asked = { entry: activeEntry }
    const wait = waited => {
      asked.timer = setTimeout(() => {
        const waiting = asked.entry
        if (waited + pause < patience) {
          if (waiting && opener?.skill) useSkill()
          return wait(waited + pause)
        }
        asked = undefined
        if (waiting) stopBatch(ui.crafting.stopped)
      }, pause)
    }
    wait(0)
  }

  function startCraft(entry, times) {
    stopBatch()
    activeEntry = entry
    batchRemaining = Math.max(1, times)
    if (current.answered) askAgain()
    else craftOne()
    render()
  }

  async function openList(mode, entries, kind) {
    const { entry: wanted, unwanted } = asked ?? {}
    forgetAsked()
    current = { mode, kind, entries, map: state.map, opener: openerOf(mode), answered: false }
    // rAthena waits for an answer only when it listed something, but for a cooking kit always (clif_cooking_list).
    if (!entries.length && mode !== "cook") current.answered = true
    if (unwanted || (!entries.length && !win.isOpen)) {
      if (!current.answered) answer()
      current = undefined
      if (!unwanted) onNotice?.(ui.crafting.nothing)
      return
    }
    if (wanted) {
      const entry = entries.find(({ itemId }) => itemId === wanted.itemId)
      if (!entry) return stopBatch(ui.crafting.noMaterials)
      activeEntry = entry
      return craftOne()
    }
    stopBatch()
    win.setTitle(mode === "arrow" ? "Arrow Crafting" : ui.crafting.choose)
    const ids = entries.flatMap(entry => [entry.itemId, ...(entry.materials ?? []).filter(Boolean)])
    await locale.prepareItems(ids).catch(() => {})
    win.open()
    render()
  }

  function render() {
    if (!win.isOpen || !current) return
    const { mode, entries } = current
    const status = batchRemaining > 0
      ? el("div", { class: "craft-batch-bar" },
        el("span", { textContent: `Crafting... ${batchRemaining} left` }),
        el("button", { type: "button", class: "btn small danger", textContent: "Stop", onClick: () => stopBatch(ui.crafting.stopped) }))
      : null
    const lists = listsLeft() + (current.answered ? 0 : 1)

    const rows = entries.map(entry => {
      const info = locale.item(entry.itemId)
      const stock = mode === "arrow" ? bagCount(state.items, entry.itemId) : undefined
      const mats = (entry.materials ?? []).filter(Boolean).map(id => `${locale.item(id).name} (${bagCount(state.items, id)})`)
      const batch = Math.min(5, lists, stock ?? 5)
      const iconNode = info?.icon ? icon(assets, info.icon, "craft-icon") : el("span", { class: "craft-icon" })
      return el("div", { class: "craft-row" },
        iconNode,
        el("div", { class: "craft-meta" },
          el("strong", { textContent: info?.name || `Item #${entry.itemId}` }),
          mode === "arrow"
            ? el("span", { class: "faint", textContent: `In bag: ${stock}` })
            : mats.length ? el("span", { class: "faint", textContent: mats.join(" · ") }) : null),
        el("div", { class: "craft-btns" },
          el("button", {
            type: "button", class: "btn small primary", textContent: "Craft",
            disabled: batchRemaining > 0 || batch < 1,
            onClick: () => startCraft(entry, 1),
          }),
          batch > 1 ? el("button", {
            type: "button", class: "btn small", textContent: `\u00d7${batch}`,
            disabled: batchRemaining > 0,
            onClick: () => startCraft(entry, batch),
          }) : null))
    })

    body.replaceChildren(
      ...[status].filter(Boolean),
      el("div", { class: "craft-list scroll" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: "No craftable items available." })])),
    )
  }

  state.on("inventory", () => { if (win.isOpen && current) render() })
  state.on("map", () => {
    forgetAsked()
    if (current && state.map !== current.map) { stopBatch(); win.close() }
  })

  return Object.assign(win, {
    openArrowMaterials: itemIds => openList(itemIds.some(id => converters.has(id)) ? "converter" : "arrow", itemIds.map(itemId => ({ itemId }))),
    openRecipes: items => openList("make", items),
    openDishes: (kind, itemIds) => openList("cook", itemIds.map(itemId => ({ itemId })), kind),
    // The skill used again for a batch was refused (no SP, too heavy): its reason is already in the chat.
    skillFailed(skill) {
      if (!asked?.entry || current?.opener?.skill !== skill) return
      forgetAsked()
      stopBatch()
    },
    stopBatch,
  })
}
