// Every window of the game (client/ui/), made once and kept by name in `windows`, with what each may do. They hear what
// happens from the state; what they ask for goes to the session or to the item actions.
import { lookOf } from "../render/look.mjs"
import { drawPortrait } from "../render/portrait.mjs"
import { uiSounds } from "../sounds.mjs"
import { ui } from "../strings.mjs"
import { createAuction } from "../ui/auction.mjs"
import { createBattleground } from "../ui/battleground.mjs"
import { createBooking } from "../ui/booking.mjs"
import { createBuyingBrowser, createBuyingStore, createSearchStore } from "../ui/buying-store.mjs"
import { createCart } from "../ui/cart.mjs"
import { createChatRoom } from "../ui/chatroom.mjs"
import { createCrafting } from "../ui/crafting.mjs"
import { createDeathWindow } from "../ui/death.mjs"
import { readDrag } from "../ui/drag.mjs"
import { createEmotions } from "../ui/emotions.mjs"
import { createGuild } from "../ui/guild.mjs"
import { createHomunculus } from "../ui/homunculus.mjs"
import { createEquipInspect, createSense } from "../ui/inspect.mjs"
import { createCardCompoundWindow, createEquipment, createIdentifyWindow, createInspectWindow, createInventory, createWarpWindow } from "../ui/inventory.mjs"
import { createItemHistory } from "../ui/item-history.mjs"
import { createLeveling } from "../ui/leveling.mjs"
import { createMail } from "../ui/mail.mjs"
import { createMercenary } from "../ui/mercenary.mjs"
import { createNpcWindow } from "../ui/npc.mjs"
import { createOptions } from "../ui/options.mjs"
import { createParty } from "../ui/party.mjs"
import { createPet } from "../ui/pet.mjs"
import { createQuests } from "../ui/quests.mjs"
import { createRanking } from "../ui/ranking.mjs"
import { createShop } from "../ui/shop.mjs"
import { createSkills } from "../ui/skills.mjs"
import { createStatus } from "../ui/status.mjs"
import { createStorage } from "../ui/storage.mjs"
import { createTrade } from "../ui/trade.mjs"
import { createShopBrowser, createVending } from "../ui/vending.mjs"
import { createWorldWindow } from "../ui/world.mjs"
import { createWhispers } from "../ui/whispers.mjs"
import { createWorldMap } from "../ui/worldmap.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "watching" | "invite" | "worldApi" | "assets" | "locale" | "state" | "canvas" | "cardWindow" | "scene" | "display" | "skins" | "keys" | "audio" | "game" | "windows" | "tell" | "questions" | "tracking" | "emblems" | "session" | "showEmotion" | "worldNavigation" | "skillbar" | "itemActions" | "requests" | "sendWhisper" | "toggles">} parts */
export function createWindows({
  watching, invite, worldApi, assets, locale, state, canvas, cardWindow, scene, display, skins, keys, audio,
  game, windows, tell, questions, tracking, emblems, session, showEmotion, worldNavigation, skillbar,
  itemActions, requests, sendWhisper, toggles,
}) {
  Object.assign(windows, {
    world: createWorldWindow({ state, session, locale, assets, api: worldApi, costumes: scene.costumes, selfLook: () => scene.selfLook, navigation: worldNavigation, onNotice: tell }),
    inventory: createInventory({
      state, locale, assets, onActivate: itemActions.activateItem, onMenu: itemActions.itemMenu, onInspect: itemActions.inspectItem, onShare: game.hud.linkItem,
      onHistory: () => windows.itemHistory.show(),
      onCompoundDrop: (cardIndex, equipIndex) => itemActions.compoundDirect(state.items.get(cardIndex), state.items.get(equipIndex)),
    }),
    equipment: createEquipment({
      state, locale, assets, session, onInspect: itemActions.inspectItem, onShare: game.hud.linkItem, onNotice: tell, requests,
      drawSelf: canvas => {
        const look = scene.selfLook ?? (game.character && lookOf(game.character, game.character.sex))
        if (look) drawPortrait(canvas, { assets, locale, look, costume: scene.costumes.current(state.characterId) }).catch(error => console.warn(error))
      },
    }),
    status: createStatus({ state, session, locale }),
    skills: createSkills({
      state, locale, assets, session, onUse: skill => { game.controls.aim(skill); canvas.focus() }, onShortcut: ({ id, name }) => skillbar.put({ id, name }), onAskGates: () => questions.ask("skillGates"),
    }),
    quests: createQuests({ state, locale, session, tracking, assets }),
    party: createParty({ state, locale, session, assets, toggles, onWhisper: name => windows.whispers.open(name), onNotice: tell, onBooking: () => windows.booking.open(), onSelectMember: id => game.controls?.selectActor(id), onFollow: id => game.controls?.follow(id), inSight: id => scene.actors.has(id) }),
    whispers: createWhispers({ state, locale, onSend: sendWhisper, inChat: name => game.hud.whisperTo(name), opens: friend => toggles.get(friend ? "chatFriends" : "chatStrangers"), onAlarm: () => { if (toggles.get("chatAlarm")) audio.play(uiSounds.click) }, onItemLink: cardWindow.open }),
    guild: createGuild({ state, locale, session, assets, emblems, onWhisper: name => windows.whispers.open(name), onNotice: tell }),
    battleground: createBattleground({ state, session, invite, onNotice: tell, spectating: watching }),
    leveling: createLeveling({ state, locale }),
    npc: createNpcWindow({ state, session, locale, assets }),
    shop: createShop({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    trade: createTrade({ state, locale, assets, session, onOffer: itemActions.offerItem, onInspect: itemActions.inspectItem }),
    inspect: createInspectWindow({ state, locale, assets, onCompoundCard: itemActions.startCompound, onCompoundDirect: itemActions.compoundDirect }),
    compound: createCardCompoundWindow({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    identify: createIdentifyWindow({ state, locale, assets, session }),
    warp: createWarpWindow({ state, locale, session }),
    death: createDeathWindow({ state, session, locale, assets }),
    options: createOptions({ audio, display, keys, skins }),
    emotions: createEmotions({ assets, keys, onEmote: showEmotion }),
    chatroom: createChatRoom({ state, session, locale, onItemLink: cardWindow.open }),
    cart: createCart({
      state, locale, assets,
      onTake: carted => itemActions.takeFromCart(carted),
      onPut: index => itemActions.putInCart(state.items.get(index)),
      onTakeFromStorage: index => itemActions.takeStorageToCart(state.storage?.items.get(index)),
      onInspect: itemActions.inspectItem, onShare: game.hud.linkItem,
    }),
    crafting: createCrafting({ state, locale, assets, session, onNotice: tell }),
    homunculus: createHomunculus({
      state, session, locale, assets,
      onCastSkill: sk => { game.controls.aim({ ...sk, id: sk.id, level: sk.level, kind: sk.kind }); canvas.focus() },
    }),
    pet: createPet({ state, session, locale }),
    ranking: createRanking({ session }),
    itemHistory: createItemHistory({ state, locale, assets, api: worldApi }),
    worldmap: createWorldMap({ state, locale, assets }),
    mercenary: createMercenary({
      state, session, locale, assets,
      onCastSkill: skill => { game.controls.aim({ ...skill, name: locale.skill(skill.id)?.name || skill.name }); canvas.focus() },
    }),
    equipInspect: createEquipInspect({ state, locale, assets, onInspect: itemActions.inspectItem }),
    sense: createSense({ state, locale }),
    vending: createVending({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    shopbrowse: createShopBrowser({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    buying: createBuyingStore({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    buyingbrowse: createBuyingBrowser({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    searchstore: createSearchStore({ state, locale, assets, session, worldApi, onInspect: itemActions.inspectItem }),
    auction: createAuction({ state, locale, assets, session, onInspect: itemActions.inspectItem }),
    mail: createMail({ state, locale, assets, session, onAttach: index => itemActions.attachToMail(state.items.get(index)), onInspect: itemActions.inspectItem }),
    booking: createBooking({ state, locale, session, onWhisper: name => windows.whispers.open(name) }),
    storage: createStorage({
      state, locale, assets, session, onTake: itemActions.takeFromStorage, onStore: index => itemActions.storeItem(state.items.get(index)),
      onStoreFromCart: index => itemActions.storeFromCart(state.cart?.items.get(index)),
      onTidy: itemActions.tidyAll, onInspect: itemActions.inspectItem, onShare: game.hud.linkItem, onNotice: tell,
    }),
  })
  // An item dragged from the storage or the cart onto the bag is taken out.
  windows.inventory.root.addEventListener("dragover", event => {
    if (["stored", "carted"].includes(readDrag(event)?.kind)) event.preventDefault()
  })
  windows.inventory.root.addEventListener("drop", event => {
    const payload = readDrag(event)
    if (payload?.kind === "stored") itemActions.takeFromStorage(state.storage?.items.get(payload.index))
    else if (payload?.kind === "carted") itemActions.takeFromCart(state.cart?.items.get(payload.index))
    else return
    event.preventDefault()
  })
  // The guide opens only when the host has it on; otherwise its key and /guide say so.
  const openGuide = windows.leveling.open
  windows.leveling.open = () => (state.leveling?.guide ? openGuide() : tell(ui.leveling.off))
}
