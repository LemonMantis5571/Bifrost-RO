// Tidying the storages: everything in the later storages is carried into the earlier ones, so the first
// fill up and the last come out empty. The server only moves items between a storage and the character's
// bag, and opens one storage at a time, so the bag is the cart: take what it can carry out of a later
// storage, open an earlier one, put it in, and so on.
//
// The planning is plain functions of what is in the bag and the storage. The runner at the bottom sends
// the requests and waits for the server to confirm each step; it never assumes a request worked.

// Items of these kinds do not stack: every one takes a slot of its own (armour, weapons, pet eggs, pet
// armour, shadow gear).
const single = new Set([4, 5, 7, 8, 12])
export const stacks = item => !single.has(item.kind)

/** The number a storage has in its name ("Storage 3" -> 3); the plain "Storage" of another server is 1. */
export function storageNumber(name) {
  const match = /(\d+)\s*$/.exec(name ?? "")
  return match ? Number(match[1]) : 1
}

/** The storage's items in the order the player chose: as stored, by name, or by kind and then name. */
export function inOrder(items, order, infoOf) {
  const byIndex = (a, b) => a.index - b.index
  const byName = (a, b) => infoOf(a.id).name.localeCompare(infoOf(b.id).name, "en") || byIndex(a, b)
  const kindOf = item => infoOf(item.id).type ?? ""
  if (order === "name") return [...items].sort(byName)
  if (order === "kind") return [...items].sort((a, b) => kindOf(a).localeCompare(kindOf(b), "en") || byName(a, b))
  return [...items].sort(byIndex)
}

/**
 * What to take out of a storage in one go: as much as the bag can carry and has slots for.
 * @param {object} options
 * @param {{index:number,id:number,count:number,kind:number}[]} options.stored  the storage's items
 * @param {(id:number) => number} options.weightOf  weight of one item, in the server's units (tenths)
 * @param {number} options.freeWeight  how much more the character can carry, same units
 * @param {number} options.freeSlots  empty slots in the bag
 * @param {Set<number>} options.held  ids of stackable items the bag already has a stack of
 * @returns {{index:number,id:number,amount:number}[]}
 */
export function planTrip({ stored, weightOf, freeWeight, freeSlots, held = new Set() }) {
  const trip = []
  const stacked = new Set(held)
  for (const item of [...stored].sort((a, b) => a.index - b.index)) {
    const needsSlot = !stacks(item) || !stacked.has(item.id)
    if (needsSlot && freeSlots < 1) continue
    const weight = Math.max(0, weightOf(item.id))
    const amount = weight > 0 ? Math.min(item.count, Math.floor(freeWeight / weight)) : item.count
    if (amount < 1) continue
    trip.push({ index: item.index, id: item.id, amount })
    freeWeight -= amount * weight
    if (needsSlot) freeSlots--
    if (stacks(item)) stacked.add(item.id)
  }
  return trip
}

/**
 * Which of the carried items fit into a storage: a stackable item that the storage already has needs no
 * slot, anything else needs one.
 * @template {{id:number,kind:number}} Item
 * @param {Item[]} carried
 * @param {{count:number,max:number,items:Map<number,{id:number,kind:number}>}} storage
 * @returns {{fits: Item[], left: Item[]}}
 */
export function planDeposit(carried, storage) {
  const present = new Set([...storage.items.values()].filter(stacks).map(item => item.id))
  let free = Math.max(0, storage.max - storage.count)
  /** @type {Item[]} */
  const fits = []
  /** @type {Item[]} */
  const left = []
  for (const item of carried) {
    const needsSlot = !stacks(item) || !present.has(item.id)
    if (needsSlot && free < 1) {
      left.push(item)
      continue
    }
    fits.push(item)
    if (needsSlot) free--
    if (stacks(item)) present.add(item.id)
  }
  return { fits, left }
}

export class TidyStopped extends Error {}

/**
 * Carries everything from the later storages into the earlier ones.
 * @param {object} options
 * @param {import("./state.mjs").GameState} options.state
 * @param {{storageOpen(n:number):void, storageClose():void, storageTake(i:number,a:number):void, storagePut(i:number,a:number):void}} options.session
 * @param {(id:number) => number} options.weightOf
 * @param {number} options.count  how many storages there are
 * @param {number} [options.bagSlots]  how many slots the bag has
 * @param {(ids:number[]) => Promise<void>} [options.prepare]  makes sure `weightOf` knows these items
 * @param {(step: {from:number,to:number,moved:number}) => void} [options.onProgress]
 * @param {() => boolean} [options.stopped]  returns true once the player has asked to stop
 * @param {number} [options.patience]  how long to wait for the server to confirm a step, in milliseconds
 * @returns {Promise<{moved:number, reason?: "bag"|"full"}>}  how many items changed storage, and why it stopped early if it did
 */
export async function tidyStorages({
  state, session, weightOf, count, bagSlots = 100, prepare = async (..._) => {}, onProgress = (..._) => {}, stopped = () => false, patience = 6000,
}) {
  // Resolves once `done()` holds; rejects if the server stays silent for too long.
  const until = (done, what) => /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
    if (done()) return resolve()
    const stop = []
    const finish = (settle, value) => {
      clearTimeout(timer)
      for (const off of stop) off()
      settle(value)
    }
    const check = () => { if (done()) finish(resolve) }
    const timer = setTimeout(() => finish(reject, new Error(what)), patience)
    stop.push(state.on("storage", check), state.on("inventory", check))
  }))

  async function open(number) {
    if (state.storage?.ready && storageNumber(state.storage.name) === number) return
    if (state.storage) {
      session.storageClose()
      await until(() => !state.storage, `Storage ${storageNumber(state.storage?.name)} did not close.`)
    }
    session.storageOpen(number)
    await until(() => state.storage?.ready && storageNumber(state.storage.name) === number, `The server did not open storage ${number}.`)
  }

  // What the bag gains is recorded as it arrives: which slot, which item, how many.
  let carried = []
  const offGain = state.on("inventory", gained => {
    if (gained?.index !== undefined && gained.count > 0) carried.push({ index: gained.index, id: gained.id, kind: gained.kind, amount: gained.count })
  })

  // Puts what is carried into the storage that is open, as far as it fits. Returns what did not fit.
  async function deposit() {
    const { fits, left } = planDeposit(carried, state.storage)
    const before = new Map(fits.map(item => [item.index, state.items.get(item.index)?.count ?? 0]))
    const sent = new Map()
    for (const item of fits) {
      sent.set(item.index, (sent.get(item.index) ?? 0) + item.amount)
      session.storagePut(item.index, item.amount)
    }
    await until(() => [...sent].every(([index, amount]) => (state.items.get(index)?.count ?? 0) <= before.get(index) - amount),
      "The server did not take the items into the storage.")
    carried = left
    return fits.reduce((sum, item) => sum + item.amount, 0)
  }

  let moved = 0
  let target = 1
  let reason
  try {
    for (let source = count; source > target; source--) {
      await open(source)
      while (source > target && state.storage.items.size > 0) {
        if (stopped()) throw new TidyStopped()
        await prepare([...state.storage.items.values()].map(item => item.id))
        const bag = [...state.items.values()]
        const trip = planTrip({
          stored: [...state.storage.items.values()], weightOf,
          freeWeight: state.self.maxWeight - state.self.weight, freeSlots: bagSlots - bag.length,
          held: new Set(bag.filter(item => stacks(item) && !item.equipped).map(item => item.id)),
        })
        if (!trip.length) {
          reason = "bag"
          break
        }
        const before = new Map(trip.map(take => [take.index, state.storage.items.get(take.index).count]))
        carried = []
        for (const take of trip) session.storageTake(take.index, take.amount)
        await until(() => trip.every(take => (state.storage?.items.get(take.index)?.count ?? 0) <= before.get(take.index) - take.amount),
          "The server did not hand the items over.")
        // Into the earliest storage with room; when that one is full, the next.
        while (carried.length && target < source) {
          await open(target)
          const put = await deposit()
          moved += put
          onProgress({ from: source, to: target, moved })
          if (carried.length) target++
        }
        // Back to where the items come from, for the next load. If no earlier storage has room any
        // more, what is still in the bag goes back in and the tidying is over.
        await open(source)
        if (carried.length) {
          reason = "full"
          await deposit()
          break
        }
      }
      if (reason) break
    }
  } catch (error) {
    // Whatever went wrong, nothing is left lying in the bag if the open storage will have it.
    if (carried.length && state.storage?.ready) {
      for (const item of planDeposit(carried, state.storage).fits) session.storagePut(item.index, item.amount)
    }
    throw error
  } finally {
    offGain()
  }
  return { moved, reason }
}
