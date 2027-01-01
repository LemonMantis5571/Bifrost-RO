// Character deletion, party options & leader transfer, storage-cart transfers, guild storage log,
// Buying Stores, Universal Catalog Search, Cash/Market Shops, Auction House, Map Weather, and GRF cursors.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import {
  PacketStream, auctionBid, auctionCancel, auctionCancelReg, auctionClose, auctionMyInfo, auctionRegister, auctionSearch, auctionSetItem,
  buyingStoreBrowse, buyingStoreCancel, buyingStoreClose, buyingStoreOpen, buyingStoreSell,
  cartToStorage, cashShopBuy, deleteCharacterAccept, deleteCharacterCancel, deleteCharacterReserve,
  lengths, mainCashShopBuy, mainCashShopClose, mainCashShopList, mainCashShopOpen,
  marketShopBuy, marketShopClose, npcNumber, partyDelegateLeader, partyOption, readCharacters,
  searchStore, searchStoreClick, searchStoreClose, searchStoreNextPage, storageToCart, view,
} from "../protocol.mjs"
import { WeatherSystem, weatherForMap } from "../render/weather.mjs"
import { GameState } from "../state.mjs"
import { gameCursorActions } from "../ui/cursors.mjs"

function bytes(size, write) {
  const out = new Uint8Array(size)
  write(view(out), out)
  return out
}

function writeAscii(out, at, text) {
  for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i)
}

test("character deletion packets and DelRevDate slot parsing follow rAthena 20220406", () => {
  const res = deleteCharacterReserve(150042)
  assert.equal(res.length, 6)
  assert.equal(view(res).getUint16(0, true), 0x0827)
  assert.equal(view(res).getUint32(2, true), 150042)

  const acc = deleteCharacterAccept(150042, "000000")
  assert.equal(acc.length, 12)
  assert.equal(view(acc).getUint16(0, true), 0x0829)
  assert.equal(view(acc).getUint32(2, true), 150042)
  assert.equal(new TextDecoder().decode(acc.subarray(6, 12)), "000000")

  const can = deleteCharacterCancel(150042)
  assert.equal(can.length, 6)
  assert.equal(view(can).getUint16(0, true), 0x082b)
  assert.equal(view(can).getUint32(2, true), 150042)

  assert.equal(lengths.char.get(0x0828), 14)
  assert.equal(lengths.char.get(0x082a), 10)
  assert.equal(lengths.char.get(0x082c), 10)

  // Character slot is 175 bytes; name sits at +108 and DelRevDate sits at offset +158.
  const payload = new Uint8Array(27 + 175)
  const dv = view(payload)
  dv.setUint32(27, 150042, true)
  writeAscii(payload, 27 + 108, "Turquita")
  dv.setInt32(27 + 158, 3600, true)
  const [ch] = readCharacters(payload, 27)
  assert.equal(ch.id, 150042)
  assert.equal(ch.name, "Turquita")
  assert.equal(ch.deleteDate, 3600)
})

test("party options, leader transfer, storage-cart transfers, and guild storage log", () => {
  const opt = partyOption({ expShare: 1, itemPickup: 1, itemShare: 1 })
  assert.equal(opt.length, 8)
  assert.equal(view(opt).getUint16(0, true), 0x07d7)
  assert.equal(view(opt).getUint32(2, true), 1)
  assert.equal(opt[6], 1)
  assert.equal(opt[7], 1)

  const del = partyDelegateLeader(2000005)
  assert.equal(del.length, 6)
  assert.equal(view(del).getUint16(0, true), 0x07da)
  assert.equal(view(del).getUint32(2, true), 2000005)

  const decodedOpt = decodeMapPacket(0x07d8, bytes(8, (d, b) => {
    d.setUint16(0, 0x07d8, true)
    d.setUint32(2, 1, true)
    b[6] = 1
    b[7] = 1
  }))
  assert.deepEqual(decodedOpt, { type: "partyOption", expShare: 1, itemPickup: true, itemShare: true })

  const state = new GameState()
  state.accountId = 1
  state.apply({ type: "party", name: "Squad", members: [{ accountId: 1, name: "Alice", leader: true, online: true }] })
  state.apply(decodedOpt)
  assert.deepEqual(state.party.options, { expShare: true, itemPickup: true, itemShare: true })

  const c2s = cartToStorage(4, 25)
  assert.equal(view(c2s).getUint16(0, true), 0x0129)
  assert.equal(view(c2s).getUint16(2, true), 4)
  assert.equal(view(c2s).getUint32(4, true), 25)

  const s2c = storageToCart(9, 10)
  assert.equal(view(s2c).getUint16(0, true), 0x0128)
  assert.equal(view(s2c).getUint16(2, true), 9)
  assert.equal(view(s2c).getUint32(4, true), 10)

  // ZC_ACK_GUILDSTORAGE_LOG (0x09da): 8-byte header + 93-byte entry.
  const logPacket = bytes(8 + 93, (d, b) => {
    d.setUint16(0, 0x09da, true)
    d.setUint16(2, 8 + 93, true)
    d.setUint16(4, 1, true)
    d.setUint16(6, 0, true)
    d.setUint32(8, 77, true)
    d.setUint32(8 + 4, 504, true)
    d.setInt32(8 + 8, 5, true)
    b[8 + 12] = 0
    writeAscii(b, 8 + 44, "Turquita")
    writeAscii(b, 8 + 68, "2026-12-08 10:00")
  })
  const logEvent = decodeMapPacket(0x09da, logPacket)
  assert.equal(logEvent.type, "guildStorageLog")
  assert.equal(logEvent.entries.length, 1)
  assert.equal(logEvent.entries[0].name, "Turquita")
  assert.equal(logEvent.entries[0].itemId, 504)
  assert.equal(logEvent.entries[0].amount, 5)
  assert.equal(logEvent.entries[0].action, "take")
})

test("buying store protocol, decoding, and state lifecycle", () => {
  const open = buyingStoreOpen("Buying Blue Herbs", 500000, [{ id: 510, amount: 100, price: 2500 }])
  assert.equal(view(open).getUint16(0, true), 0x0811)
  assert.equal(open.length, 99)
  assert.equal(view(open).getUint32(4, true), 500000)
  assert.equal(open[8], 1)
  assert.equal(view(open).getUint32(89, true), 510)
  assert.equal(view(open).getUint16(93, true), 100)
  assert.equal(view(open).getUint32(95, true), 2500)

  assert.equal(view(buyingStoreCancel()).getUint16(0, true), 0x0811)
  assert.equal(view(buyingStoreClose()).getUint16(0, true), 0x0815)
  assert.equal(view(buyingStoreBrowse(99)).getUint16(0, true), 0x0817)

  const sell = buyingStoreSell(99, 7, [{ index: 12, id: 510, amount: 5 }])
  assert.equal(view(sell).getUint16(0, true), 0x0819)
  assert.equal(sell.length, 20)
  assert.equal(view(sell).getUint32(4, true), 99)
  assert.equal(view(sell).getUint32(8, true), 7)
  assert.equal(view(sell).getInt16(12, true), 12)
  assert.equal(view(sell).getUint32(14, true), 510)
  assert.equal(view(sell).getUint16(18, true), 5)

  const state = new GameState()
  state.openingBuyingShop("Buying Blue Herbs")
  state.apply(decodeMapPacket(0x0810, bytes(3, (d, b) => { d.setUint16(0, 0x0810, true); b[2] = 5 })))
  assert.deepEqual(state.buying, { phase: "setup", slots: 5 })

  const opened = decodeMapPacket(0x0813, bytes(12 + 11, (d, b) => {
    d.setUint16(0, 0x0813, true)
    d.setUint16(2, 23, true)
    d.setUint32(4, 2000001, true)
    d.setUint32(8, 500000, true)
    d.setUint32(12, 2500, true)
    d.setUint16(16, 100, true)
    b[18] = 3
    d.setUint32(19, 510, true)
  }))
  state.apply(opened)
  assert.equal(state.buying.phase, "open")
  assert.equal(state.buying.zenyLimit, 500000)
  assert.equal(state.buying.items[0].id, 510)

  const update = decodeMapPacket(0x09e6, bytes(24, d => {
    d.setUint16(0, 0x09e6, true)
    d.setUint32(2, 510, true)
    d.setUint16(6, 10, true)
    d.setUint32(8, 25000, true)
    d.setUint32(12, 475000, true)
    d.setUint32(16, 150001, true)
  }))
  state.apply(update)
  assert.equal(state.buying.zenyLimit, 475000)
  assert.equal(state.buying.items[0].count, 90)
  assert.equal(state.buying.purchases.length, 1)
})

test("search store, cash/market shops, and auction house packets and state", () => {
  const q = searchStore({ searchType: 0, minPrice: 1000, maxPrice: 50000, items: [504, 522] })
  assert.equal(view(q).getUint16(0, true), 0x0835)
  assert.equal(q.length, 15 + 8)
  assert.equal(q[13], 2)
  assert.equal(view(q).getUint32(15, true), 504)
  assert.equal(view(searchStoreNextPage()).getUint16(0, true), 0x0838)
  assert.equal(view(searchStoreClose()).getUint16(0, true), 0x083b)
  assert.equal(view(searchStoreClick(10, 20)).getUint16(0, true), 0x083c)

  const state = new GameState()
  state.apply(decodeMapPacket(0x083a, bytes(5, (d, b) => { d.setUint16(0, 0x083a, true); d.setUint16(2, 0, true); b[4] = 10 })))
  assert.equal(state.searchStore.uses, 10)
  const res = decodeMapPacket(0x0b64, bytes(7 + 142, (d, b) => {
    d.setUint16(0, 0x0b64, true)
    d.setUint16(2, 149, true)
    b[4] = 1
    b[5] = 0
    b[6] = 9
    d.setUint32(7, 42, true)
    d.setUint32(11, 2000009, true)
    writeAscii(b, 15, "Cheap Pots")
    d.setUint32(95, 504, true)
    b[99] = 0
    d.setUint32(100, 1200, true)
    d.setUint16(104, 50, true)
    b[147] = 0
  }))
  state.apply(res)
  assert.equal(state.searchStore.results.length, 1)
  assert.equal(state.searchStore.results[0].title, "Cheap Pots")
  assert.equal(state.searchStore.results[0].price, 1200)

  state.apply(decodeMapPacket(0x083d, bytes(6, d => { d.setUint16(0, 0x083d, true); d.setInt16(2, 155, true); d.setInt16(4, 180, true) })))
  assert.equal(state.minimapMarks.get(-900).x, 155)
  assert.equal(state.minimapMarks.get(-900).y, 180)

  // Cash Shop & Market Shop.
  assert.equal(view(cashShopBuy(50, [{ id: 12210, amount: 2 }])).getUint16(0, true), 0x0288)
  assert.equal(view(mainCashShopOpen()).getUint16(0, true), 0x0844)
  assert.equal(view(mainCashShopList()).getUint16(0, true), 0x08c9)
  assert.equal(view(mainCashShopBuy(0, [{ id: 12210, amount: 1, tab: 2 }])).getUint16(0, true), 0x0848)
  assert.equal(view(mainCashShopClose()).getUint16(0, true), 0x084a)
  assert.equal(view(marketShopBuy([{ id: 501, amount: 3 }])).getUint16(0, true), 0x09d6)
  assert.equal(view(marketShopClose()).getUint16(0, true), 0x09d8)

  state.apply(decodeMapPacket(0x0287, bytes(12 + 13, (d, b) => {
    d.setUint16(0, 0x0287, true)
    d.setUint16(2, 25, true)
    d.setUint32(4, 1500, true)
    d.setUint32(8, 200, true)
    d.setUint32(12, 300, true)
    d.setUint32(16, 250, true)
    b[20] = 2
    d.setUint32(21, 12210, true)
  })))
  assert.equal(state.shop.mode, "cash")
  assert.equal(state.shop.cashPoints, 1500)
  assert.equal(state.shop.items[0].id, 12210)

  state.apply(decodeMapPacket(0x0b7a, bytes(4 + 19, (d, b) => {
    d.setUint16(0, 0x0b7a, true)
    d.setUint16(2, 23, true)
    d.setUint32(4, 501, true)
    b[8] = 0
    d.setUint32(9, 50, true)
    d.setUint32(13, 20, true)
    d.setUint16(17, 70, true)
    d.setUint32(19, 0, true)
  })))
  assert.equal(state.shop.mode, "market")
  assert.equal(state.shop.items[0].qty, 20)

  // Auction House.
  assert.equal(view(auctionCancelReg(1)).getUint16(0, true), 0x024b)
  assert.equal(view(auctionSetItem(3, 1)).getUint16(0, true), 0x024c)
  assert.equal(view(auctionRegister(10000, 50000, 24)).getUint16(0, true), 0x024d)
  assert.equal(view(auctionCancel(9)).getUint16(0, true), 0x024e)
  assert.equal(view(auctionBid(9, 20000)).getUint16(0, true), 0x024f)
  assert.equal(view(auctionSearch({ type: 1, text: "Knife", page: 1 })).getUint16(0, true), 0x0251)
  assert.equal(view(auctionMyInfo(0)).getUint16(0, true), 0x025c)
  assert.equal(view(auctionClose(9)).getUint16(0, true), 0x025d)

  state.apply(decodeMapPacket(0x025f, bytes(6, d => { d.setUint16(0, 0x025f, true); d.setUint32(2, 0, true) })))
  assert.equal(state.auction.open, true)
  state.apply(decodeMapPacket(0x0252, bytes(12 + 83, (d, b) => {
    d.setUint16(0, 0x0252, true)
    d.setUint16(2, 95, true)
    d.setUint32(4, 1, true)
    d.setUint32(8, 1, true)
    d.setUint32(12, 88, true)
    writeAscii(b, 16, "SellerA")
    d.setUint16(40, 1201, true)
    d.setUint32(42, 4, true)
    d.setUint16(46, 1, true)
    b[48] = 1
    b[50] = 7
    d.setUint32(59, 50000, true)
    d.setUint32(63, 100000, true)
  })))
  assert.equal(state.auction.items.length, 1)
  assert.equal(state.auction.items[0].auctionId, 88)
  assert.equal(state.auction.items[0].refine, 7)
})

test("the answer to ending an auction early is four bytes, and what follows it is read from the right place", () => {
  // rAthena sends ZC_AUCTION_ACK_MY_SELL_STOP under the number of the request (clif_Auction_close).
  const both = bytes(7, d => { d.setUint16(0, 0x025d, true); d.setUint16(2, 1, true); d.setUint16(4, 0x0250, true); d.setUint8(6, 2) })
  const packets = [...new PacketStream(lengths.map).push(both)]
  assert.deepEqual(packets.map(({ id, bytes: packet }) => decodeMapPacket(id, packet)), [
    { type: "auctionEnded", result: 1 }, { type: "auctionResult", result: 2 },
  ])
})

test("another kind of weather falls beside that of the map, until the next map", () => {
  const gl = new Proxy({}, { get: () => () => ({}) })
  const weather = new WeatherSystem(gl), camera = { target: [0, 0, 0], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
  weather.setMap("xmas")
  const snow = weather.quads(camera, 1000).length
  weather.add("sakura")
  weather.add("sakura")
  assert.deepEqual(weather.kinds, ["snow", "sakura"])
  assert.ok(weather.quads(camera, 1000).length > snow)
  weather.enabled = false
  assert.equal(weather.quads(camera, 1000).length, 0)
  weather.setMap("prontera")
  assert.deepEqual(weather.kinds, [])
})

test("map weather table and original GRF cursor action map cover classic maps and states", () => {
  assert.equal(weatherForMap("xmas"), "snow")
  assert.equal(weatherForMap("amatsu.gat"), "sakura")
  assert.equal(weatherForMap("pay_fild08"), "leaves")
  assert.equal(weatherForMap("niflheim"), "rain")
  assert.equal(weatherForMap("yuno"), "clouds")
  assert.equal(weatherForMap("morocc"), "sand")
  assert.equal(weatherForMap("ve_fild03"), "sand")
  assert.equal(weatherForMap("prontera"), undefined)

  assert.equal(gameCursorActions.default.action, 0)
  assert.equal(gameCursorActions.talk.action, 1)
  assert.equal(gameCursorActions.talk.frame, 2)
  assert.equal(gameCursorActions.attack.action, 5)
  assert.equal(gameCursorActions.pickup.action, 9)
  assert.equal(gameCursorActions.aim.action, 10)
})

test("an amount too large for its packet goes out as the largest there is, never as another one", () => {
  // Cut to 32 bits, 5,000,000,000 becomes 705,032,704, which a rich bidder would have paid.
  const typed = 5000000000, largest = 0x7fffffff
  assert.equal(view(npcNumber(7, typed)).getInt32(6, true), largest)
  assert.equal(view(npcNumber(7, -typed)).getInt32(6, true), -0x80000000)
  assert.equal(view(auctionBid(9, typed)).getUint32(6, true), largest)
  const lot = view(auctionRegister(typed, typed, 24))
  assert.deepEqual([lot.getUint32(2, true), lot.getUint32(6, true)], [largest, largest])
})
