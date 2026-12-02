// Storage: the packets, what the game state keeps, the order items are shown in, and tidying several
// storages into the first ones (against a small stand-in for the server).
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { lengths, storageClose, storagePut, storageTake } from "../protocol.mjs"
import { GameState } from "../state.mjs"
import { TidyStopped, inOrder, planDeposit, planTrip, stacks, storageNumber, tidyStorages } from "../storage-tidy.mjs"

const hex = bytes => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join(" ")

test("putting in, taking out and closing are the packets rAthena expects", () => {
  assert.equal(hex(storagePut(7, 30)), "64 03 07 00 1e 00 00 00")
  assert.equal(hex(storageTake(2, 1)), "65 03 02 00 01 00 00 00")
  // Not 0x00f7: that id has meant something else since 2005, and the server ends the session over it.
  assert.equal(hex(storageClose()), "93 01")
})

test("the storage's own notices are decoded", () => {
  const added = new Uint8Array(58)
  added.set([0x44, 0x0b, 0x03, 0x00, 0x1e, 0x00, 0x00, 0x00, 0x8d, 0x03, 0x00, 0x00, 0x03, 0x01])
  added[56] = 4
  assert.equal(lengths.map.get(0x0b44), added.length)
  assert.deepEqual(decodeMapPacket(0x0b44, added), {
    type: "storageAdded", item: { index: 3, count: 30, id: 909, kind: 3, identified: true, equipped: 0, location: 0, refine: 4, cards: [0, 0, 0, 0] },
  })
  assert.deepEqual(decodeMapPacket(0x00f6, Uint8Array.of(0xf6, 0x00, 0x03, 0x00, 0x0a, 0x00, 0x00, 0x00)), { type: "storageRemoved", index: 3, amount: 10 })
  assert.deepEqual(decodeMapPacket(0x00f2, Uint8Array.of(0xf2, 0x00, 0x05, 0x00, 0x58, 0x02)), { type: "storageCount", count: 5, max: 600 })
  assert.deepEqual(decodeMapPacket(0x00f8, Uint8Array.of(0xf8, 0x00)), { type: "storageClosed" })
  const start = Uint8Array.of(0x08, 0x0b, 0x0f, 0x00, 0x02, ...Buffer.from("Storage 3"), 0x00)
  assert.deepEqual(decodeMapPacket(0x0b08, start), { type: "inventoryStart", inventory: 2, name: "Storage 3" })
})

const potion = { index: 1, id: 501, count: 31, kind: 0 }
const knife = { index: 2, id: 1201, count: 1, kind: 5 }

test("a storage's list fills the storage and leaves the bag alone", () => {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "inventoryStart", inventory: 0 })
  state.apply({ type: "inventoryItems", inventory: 0, items: [{ index: 2, id: 909, count: 5, kind: 3 }] })
  state.apply({ type: "inventoryEnd", inventory: 0 })
  let told = 0
  state.on("storage", () => told++)

  state.apply({ type: "inventoryStart", inventory: 2, name: "Storage 2" })
  state.apply({ type: "inventoryItems", inventory: 2, items: [potion, knife] })
  assert.equal(state.storage.ready, false)
  state.apply({ type: "inventoryEnd", inventory: 2 })
  state.apply({ type: "storageCount", count: 2, max: 600 })
  assert.deepEqual([...state.items.values()].map(item => item.id), [909], "the bag is untouched")
  assert.equal(state.inventoryReady, true)
  assert.deepEqual({ name: state.storage.name, ready: state.storage.ready, count: state.storage.count, max: state.storage.max }, { name: "Storage 2", ready: true, count: 2, max: 600 })

  state.apply({ type: "storageAdded", item: { index: 1, id: 501, count: 4, kind: 0 } })
  assert.equal(state.storage.items.get(1).count, 35)
  state.apply({ type: "storageRemoved", index: 1, amount: 5 })
  assert.equal(state.storage.items.get(1).count, 30)
  state.apply({ type: "storageRemoved", index: 2, amount: 1 })
  assert.equal(state.storage.items.has(2), false)
  // A cart's list (1) is neither the bag's nor a storage's: it is the cart's.
  state.apply({ type: "inventoryStart", inventory: 1, name: "" })
  assert.equal(state.items.size, 1)
  assert.equal(state.storage.items.size, 1)
  assert.ok(state.cart)
  state.apply({ type: "storageClosed" })
  assert.equal(state.storage, undefined)
  assert.ok(told >= 6)
})

test("a storage is known by the number in its name", () => {
  assert.equal(storageNumber("Storage 9"), 9)
  assert.equal(storageNumber("Storage 12 "), 12)
  assert.equal(storageNumber("Storage"), 1)
  assert.equal(storageNumber(undefined), 1)
})

test("items are shown as stored, by name, or by kind and then name", () => {
  const info = { 501: { name: "Red Potion", type: "Healing Item" }, 909: { name: "Jellopy", type: "Etc Item" }, 1201: { name: "Knife", type: "Weapon" }, 512: { name: "Apple", type: "Healing Item" } }
  const items = [{ index: 4, id: 501 }, { index: 1, id: 1201 }, { index: 3, id: 909 }, { index: 2, id: 512 }]
  const ids = order => inOrder(items, order, id => info[id]).map(item => item.id)
  assert.deepEqual(ids("stored"), [1201, 512, 909, 501])
  assert.deepEqual(ids("name"), [512, 909, 1201, 501])
  assert.deepEqual(ids("kind"), [909, 512, 501, 1201])
  assert.deepEqual(items.map(item => item.index), [4, 1, 3, 2], "the list itself is not reordered")
})

test("one load takes what the bag can carry and has slots for", () => {
  const stored = [
    { index: 1, id: 909, count: 100, kind: 3 }, { index: 2, id: 1201, count: 1, kind: 5 }, { index: 3, id: 1201, count: 1, kind: 5 },
    { index: 4, id: 501, count: 50, kind: 0 },
  ]
  const weightOf = id => ({ 909: 10, 1201: 400, 501: 70 })[id]
  assert.equal(stacks(stored[0]), true)
  assert.equal(stacks(stored[1]), false)
  // Plenty of room: everything.
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 99999, freeSlots: 50 }).map(take => take.amount), [100, 1, 1, 50])
  // Weight runs out part of the way through a stack; lighter things after it still go.
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 650, freeSlots: 50 }), [{ index: 1, id: 909, amount: 65 }])
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 1470, freeSlots: 50 }), [
    { index: 1, id: 909, amount: 100 }, { index: 2, id: 1201, amount: 1 }, { index: 4, id: 501, amount: 1 },
  ])
  // One slot: one thing, unless the bag already holds a stack of it.
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 99999, freeSlots: 1 }).map(take => take.index), [1])
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 99999, freeSlots: 0, held: new Set([501]) }), [{ index: 4, id: 501, amount: 50 }])
  assert.deepEqual(planTrip({ stored, weightOf, freeWeight: 5, freeSlots: 50 }), [])
})

test("a load goes into a storage as far as it has slots; stacks it already has need none", () => {
  const carried = [{ id: 909, kind: 3 }, { id: 1201, kind: 5 }, { id: 501, kind: 0 }, { id: 1201, kind: 5 }]
  const storage = { count: 599, max: 600, items: new Map([[1, { id: 501, kind: 0 }]]) }
  const { fits, left } = planDeposit(carried, storage)
  assert.deepEqual(fits.map(item => item.id), [909, 501])
  assert.deepEqual(left.map(item => item.id), [1201, 1201])
  assert.equal(planDeposit(carried, { count: 0, max: 600, items: new Map() }).left.length, 0)
})

// ---- tidying, against a stand-in for the server ----

// Storages hold { id, count, kind } by slot; the "server" answers every request with the events the real
// one sends, a moment later.
function world({ storages, bag = [], maxWeight = 20000, weights = { 909: 10, 501: 70, 1201: 400 }, slots = 600, refuseOpen = new Set() }) {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "inventoryStart", inventory: 0 })
  state.apply({ type: "inventoryItems", inventory: 0, items: bag.map((item, index) => ({ index: index + 2, equipped: 0, location: 0, ...item })) })
  state.apply({ type: "inventoryEnd", inventory: 0 })
  state.apply({ type: "parameter", values: { weight: bag.reduce((sum, item) => sum + weights[item.id] * item.count, 0), maxWeight } })
  const stores = storages.map(items => new Map(items.map((item, index) => [index + 1, { ...item }])))
  let open
  let nextBagIndex = bag.length + 2
  const log = []
  const later = run => setTimeout(run, 0)
  const weigh = change => state.apply({ type: "parameter", values: { weight: state.self.weight + change } })
  const count = () => state.apply({ type: "storageCount", count: stores[open].size, max: slots })
  const session = {
    storageOpen(number) {
      log.push(`open ${number}`)
      if (refuseOpen.has(number) || open !== undefined) return
      later(() => {
        open = number - 1
        state.apply({ type: "inventoryStart", inventory: 2, name: `Storage ${number}` })
        state.apply({ type: "inventoryItems", inventory: 2, items: [...stores[open]].map(([index, item]) => ({ index, ...item })) })
        state.apply({ type: "inventoryEnd", inventory: 2 })
        count()
      })
    },
    storageClose() {
      later(() => {
        open = undefined
        state.apply({ type: "storageClosed" })
      })
    },
    storageTake(index, amount) {
      later(() => {
        const item = stores[open].get(index)
        const weight = weights[item.id] * amount
        if (!item || amount > item.count || state.self.weight + weight > state.self.maxWeight) return // the server refuses silently
        item.count -= amount
        if (!item.count) stores[open].delete(index)
        log.push(`take ${amount}x${item.id} from ${open + 1}`)
        const held = stacks(item) && [...state.items.values()].find(other => other.id === item.id)
        state.apply({ type: "storageRemoved", index, amount })
        state.apply({ type: "itemAdded", item: { index: held ? held.index : nextBagIndex++, id: item.id, count: amount, kind: item.kind, equipped: 0, location: 0 } })
        weigh(weight)
        count()
      })
    },
    storagePut(index, amount) {
      later(() => {
        const item = state.items.get(index)
        if (!item || amount > item.count) return
        const present = stacks(item) && [...stores[open]].find(([, other]) => other.id === item.id)
        if (!present && stores[open].size >= slots) return // full
        const slot = present ? present[0] : Math.max(0, ...stores[open].keys()) + 1
        if (present) present[1].count += amount
        else stores[open].set(slot, { id: item.id, count: amount, kind: item.kind })
        log.push(`put ${amount}x${item.id} into ${open + 1}`)
        state.apply({ type: "itemRemoved", index, count: amount })
        state.apply({ type: "storageAdded", item: { index: slot, id: item.id, count: amount, kind: item.kind } })
        weigh(-weights[item.id] * amount)
        count()
      })
    },
  }
  const contents = () => stores.map(store => Object.fromEntries([...store.values()].reduce((sums, item) => sums.set(item.id, (sums.get(item.id) ?? 0) + item.count), new Map())))
  return { state, session, log, contents, weightOf: id => weights[id] }
}

const jellopy = count => ({ id: 909, count, kind: 3 })
const potions = count => ({ id: 501, count, kind: 0 })
const blade = () => ({ id: 1201, count: 1, kind: 5 })

test("tidying carries the later storages into the first and leaves them empty", async () => {
  const { state, session, contents, weightOf } = world({ storages: [[potions(5)], [], [blade()], [jellopy(40), potions(10), blade()]], bag: [jellopy(3)] })
  const steps = []
  const result = await tidyStorages({ state, session, weightOf, count: 4, patience: 500, onProgress: step => steps.push(`${step.from}>${step.to}:${step.moved}`) })
  assert.deepEqual(result, { moved: 52, reason: undefined })
  assert.deepEqual(contents(), [{ 501: 15, 909: 40, 1201: 2 }, {}, {}, {}])
  assert.deepEqual(steps, ["4>1:51", "3>1:52"])
  // What the player carried before is still in the bag, and nothing else.
  assert.deepEqual([...state.items.values()].map(item => [item.id, item.count]), [[909, 3]])
})

test("a bag that cannot carry a whole storage makes several trips", async () => {
  const { state, session, contents, weightOf, log } = world({ storages: [[], [jellopy(250)]], maxWeight: 1000 })
  const result = await tidyStorages({ state, session, weightOf, count: 2, patience: 500 })
  assert.deepEqual(result, { moved: 250, reason: undefined })
  assert.deepEqual(contents(), [{ 909: 250 }, {}])
  assert.deepEqual(log.filter(line => line.startsWith("take")), ["take 100x909 from 2", "take 100x909 from 2", "take 50x909 from 2"])
})

test("when the first storage is full the next one fills, and what fits nowhere goes back", async () => {
  // Two slots per storage; the first already holds two different things.
  const filled = world({ storages: [[potions(1), blade()], [], [jellopy(5), blade(), blade(), blade()]], slots: 2 })
  const result = await tidyStorages({ state: filled.state, session: filled.session, weightOf: filled.weightOf, count: 3, patience: 500 })
  assert.deepEqual(result, { moved: 6, reason: "full" })
  assert.deepEqual(filled.contents(), [{ 501: 1, 1201: 1 }, { 909: 5, 1201: 1 }, { 1201: 2 }])
  assert.equal(filled.state.items.size, 0, "nothing stayed in the bag")
})

test("a bag too full to carry anything stops the tidying with nothing moved", async () => {
  const { state, session, contents, weightOf } = world({ storages: [[], [blade()]], bag: [jellopy(10)], maxWeight: 150 })
  assert.deepEqual(await tidyStorages({ state, session, weightOf, count: 2, patience: 500 }), { moved: 0, reason: "bag" })
  assert.deepEqual(contents(), [{}, { 1201: 1 }])
})

test("a server that does not open a storage ends the tidying with an error, not a hang", async () => {
  const { state, session, weightOf } = world({ storages: [[], [jellopy(1)]], refuseOpen: new Set([2]) })
  await assert.rejects(tidyStorages({ state, session, weightOf, count: 2, patience: 100 }), /did not open storage 2/)
})

test("stopping takes effect before the next load, with everything in a storage", async () => {
  const { state, session, contents, weightOf } = world({ storages: [[], [jellopy(250)]], maxWeight: 1000 })
  let loads = 0
  const run = tidyStorages({ state, session, weightOf, count: 2, patience: 500, stopped: () => ++loads > 1 })
  await assert.rejects(run, TidyStopped)
  assert.deepEqual(contents(), [{ 909: 100 }, { 909: 150 }])
  assert.equal(state.items.size, 0)
})

test("the guild's storage is told from the account's own storages by the name rAthena lists it under", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "inventoryStart", inventory: 2, name: "Guild Storage" })
  state.apply({ type: "inventoryItems", inventory: 2, items: [{ index: 1, id: 714, count: 2, kind: 3 }] })
  state.apply({ type: "inventoryEnd", inventory: 2 })
  assert.equal(state.storage.guild, true)
  assert.equal(state.storage.items.get(1).id, 714)
  state.apply({ type: "storageClosed" })
  state.apply({ type: "inventoryStart", inventory: 2, name: "Storage 2" })
  assert.equal(state.storage.guild, false)
})
