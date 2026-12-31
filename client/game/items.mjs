// What the player does with an item from the bag, the cart, the storage or a menu: use or wear it, offer it in a trade,
// put it away, drop it, mail it, put a card into it, or press its slot of the skill bar.
import { TidyStopped, tidyStorages } from "../storage-tidy.mjs"
import { ui } from "../strings.mjs"
import { reviveTokenIds } from "../ui/death.mjs"
import { cardKind, gear, itemDisplayName, petArmorKind, usable, wearLocation } from "../ui/inventory.mjs"
import { askAmount, openMenu } from "../ui/menu.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "game" | "windows" | "tell" | "nameOf" | "session" | "skillbar">} parts */
export function createItemActions({ locale, state, game, windows, tell, nameOf, session, skillbar }) {
  // ---- what items do ----

  async function offerItem(item) {
    const trade = state.trade
    if (trade?.phase !== "open" || trade.mine.locked || item.equipped) return
    await locale.prepareItems([item.id])
    const amount = await askAmount(ui.inventory.offerHow(nameOf(item.id)), item.count)
    if (!amount) return
    state.offerToTrade(item.index, amount)
    session.tradeAdd(item.index, amount)
  }

  async function dropItem(item) {
    if (item.equipped) return
    await locale.prepareItems([item.id])
    const amount = await askAmount(ui.inventory.dropHow(nameOf(item.id)), item.count, { initial: 1 })
    if (amount) session.drop(item.index, amount)
  }

  // ---- the cart ----

  async function putInCart(item) {
    if (!item || item.equipped || !state.cart) return
    await locale.prepareItems([item.id])
    const amount = item.count > 1 ? await askAmount(ui.cart.putHow(nameOf(item.id)), item.count) : 1
    if (amount && state.cart) session.cartPut(item.index, amount)
  }

  async function takeFromCart(carted) {
    if (!carted || !state.cart) return
    await locale.prepareItems([carted.id])
    const amount = carted.count > 1 ? await askAmount(ui.cart.takeHow(nameOf(carted.id)), carted.count) : 1
    if (amount && state.cart) session.cartTake(carted.index, amount)
  }

  // ---- mail ----

  async function attachToMail(item) {
    if (!item || item.equipped || !windows.mail.writing) return
    await locale.prepareItems([item.id])
    const amount = item.count > 1 ? await askAmount(ui.mail.attachHow(nameOf(item.id)), item.count) : 1
    if (amount && windows.mail.writing) session.mailAttach(item.index, amount)
  }

  // ---- storage ----

  async function takeFromStorage(stored) {
    if (game.tidying || !stored) return
    await locale.prepareItems([stored.id])
    const amount = stored.count > 1 ? await askAmount(ui.storage.takeHow(nameOf(stored.id)), stored.count) : 1
    if (amount && state.storage) session.storageTake(stored.index, amount)
  }

  async function storeItem(item) {
    if (game.tidying || !item || item.equipped || !state.storage) return
    await locale.prepareItems([item.id])
    const amount = item.count > 1 ? await askAmount(ui.storage.storeHow(nameOf(item.id)), item.count) : 1
    if (amount && state.storage) session.storagePut(item.index, amount)
  }

  async function storeFromCart(carted) {
    if (game.tidying || !carted || !state.storage || !state.cart) return
    await locale.prepareItems([carted.id])
    const amount = carted.count > 1 ? await askAmount(ui.storage.storeHow(nameOf(carted.id)), carted.count) : 1
    if (amount && state.storage && state.cart) session.cartToStorage(carted.index, amount)
  }

  async function takeStorageToCart(stored) {
    if (game.tidying || !stored || !state.storage || !state.cart) return
    await locale.prepareItems([stored.id])
    const amount = stored.count > 1 ? await askAmount(ui.cart.putHow(nameOf(stored.id)), stored.count) : 1
    if (amount && state.storage && state.cart) session.storageToCart(stored.index, amount)
  }

  // Carries everything from the later storages into the earlier ones; pressed again, it stops.
  async function tidyAll() {
    if (game.tidying) {
      game.tidying.stop = true
      return
    }
    const run = (game.tidying = { stop: false })
    const { tidying: words } = ui.storage
    windows.storage.setBusy(words.start)
    try {
      const result = await tidyStorages({
        state, session, count: locale.storages, prepare: ids => locale.prepareItems(ids),
        weightOf: id => Math.round((locale.item(id).weight ?? 0) * 10), stopped: () => run.stop,
        onProgress: step => windows.storage.setBusy(words.step(step.from, step.to, step.moved)),
      })
      tell(result.reason === "bag" ? words.bag(result.moved) : result.reason === "full" ? words.full(result.moved) : words.done(result.moved))
    } catch (error) {
      tell(error instanceof TidyStopped ? words.stopped : words.failed(error.message))
    } finally {
      game.tidying = undefined
      windows.storage.setBusy("")
      // The result is in the first storage, so that is the one to show.
      windows.storage.show(1)
    }
  }

  function startCompound(card) {
    if (!card || card.kind !== cardKind) return
    state.startCardCompound(card.index)
    session.cardTargets(card.index)
  }

  function compoundDirect(card, equip) {
    if (!card || !equip || card.kind !== cardKind || equip.equipped) return
    session.cardCompound(card.index, equip.index)
  }

  function inspectItem(info, item) {
    windows.inspect?.show(info, item)
  }

  function activateItem(item) {
    if (state.trade?.phase === "open") return offerItem(item)
    if (state.storage) return storeItem(item)
    if (state.cart && windows.cart.isOpen && !item.equipped) return putInCart(item)
    if (windows.mail.writing && !item.equipped) return attachToMail(item)
    if (reviveTokenIds.has(item.id)) {
      if (state.self.dead) session.autoRevive()
      return
    }
    if (item.kind === cardKind) return startCompound(item)
    if (item.equipped) session.unequip(item.index)
    else if (usable.has(item.kind)) session.use(item.index)
    else if (item.kind === petArmorKind) session.equip(item.index, 0)
    else if (gear.has(item.kind) && wearLocation(item, locale.item(item.id))) session.equip(item.index, wearLocation(item, locale.item(item.id)))
  }

  function itemMenu(item, x, y) {
    const info = locale.item(item.id)
    const action = reviveTokenIds.has(item.id)
      ? (state.self.dead ? ui.inventory.use : undefined)
      : item.kind === cardKind ? ui.inventory.compound : item.equipped ? ui.inventory.unequip : usable.has(item.kind) ? ui.inventory.use : item.kind === petArmorKind || (gear.has(item.kind) && wearLocation(item, info)) ? ui.inventory.equip : undefined
    openMenu(x, y, [
      { label: ui.inventory.inspect, action: () => inspectItem(info, item) },
      action && { label: action, action: () => activateItem(item) },
      (usable.has(item.kind) || gear.has(item.kind)) && {
        label: ui.inventory.toBar, action: () => skillbar.put({ id: item.id, name: info.name, skill: false }),
      },
      state.trade?.phase === "open" && !item.equipped && { label: ui.inventory.offer, action: () => offerItem(item) },
      state.storage && !item.equipped && { label: ui.storage.store, action: () => storeItem(item) },
      state.cart && !item.equipped && { label: ui.cart.put, action: () => putInCart(item) },
      windows.mail.writing && !item.equipped && { label: ui.mail.attach, action: () => attachToMail(item) },
      // The original client's favorites tab (CZ_INVENTORY_TAB): an item moves there and back.
      !item.equipped && { label: item.favorite ? ui.inventory.unfavorite : ui.inventory.favorite, action: () => session.setFavorite(item.index, !item.favorite) },
      { label: ui.inventory.historyOf, action: () => windows.itemHistory.show(item.id) },
      !item.equipped && { label: ui.inventory.drop, danger: true, action: () => dropItem(item) },
    ], itemDisplayName(info, item))
  }

  // A skill bar slot: a skill is aimed (or used at once on oneself), an item used or worn.
  async function useHotkey(key) {
    if (state.self.dead) return
    if (key.skill) {
      const known = state.skills.get(key.id)
      if (!known?.level) return tell(ui.skills.failed(locale.skill(key.id).name))
      game.controls.aim({ id: key.id, level: Math.min(known.level, key.count || known.level), kind: known.kind, range: known.range, name: locale.skill(key.id).name })
      return
    }
    await locale.prepareItems([key.id])
    const item = [...state.items.values()].find(entry => entry.id === key.id && !entry.equipped)
      ?? [...state.items.values()].find(entry => entry.id === key.id)
    if (!item) return tell(ui.skillbar.missing(nameOf(key.id)))
    if (usable.has(item.kind)) session.use(item.index)
    else if (item.equipped) session.unequip(item.index)
    else if (gear.has(item.kind)) session.equip(item.index, wearLocation(item, locale.item(item.id)))
  }

  return {
    offerItem, dropItem, putInCart, takeFromCart, attachToMail, takeFromStorage, storeItem, storeFromCart,
    takeStorageToCart, tidyAll, startCompound, compoundDirect, inspectItem, activateItem, itemMenu, useHotkey,
  }
}
