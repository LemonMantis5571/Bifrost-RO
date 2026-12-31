// A picture of the game in plain data, for the automated checks that watch it (window.bifrost.snapshot).
import { itemLinkText } from "../item-links.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "scene" | "locale">} parts */
export function snapshot({ state, scene, locale }) {
  return {
    map: state.map, position: state.position, self: state.self, skills: [...state.skills.values()],
    items: [...state.items.values()], actors: [...scene.actors.values()].map(actor => ({
      id: actor.id, name: actor.name, partyName: actor.partyName || "", kind: actor.kind, cell: actor.position(performance.now()),
      action: actor.action, hp: actor.hp, maxHp: actor.maxHp, sp: actor.sp, maxSp: actor.maxSp,
    })),
    groundItems: [...scene.groundItems.values()].map(item => ({ id: item.id, name: item.name, count: item.count, x: item.x, y: item.y })),
    floaters: scene.floaters.map(floater => floater.element.textContent),
    chat: state.chat.map(entry => itemLinkText(entry.text, locale)),
    shop: state.shop, trade: state.trade, hotkeys: state.hotkeys,
    statuses: [...state.statuses.values()].map(status => ({ ...status, name: locale.status(status.id).name })),
    storage: state.storage && { name: state.storage.name, count: state.storage.count, max: state.storage.max, ready: state.storage.ready, items: [...state.storage.items.values()] },
    party: state.party && { name: state.party.name, members: [...state.party.members.values()] },
    quests: [...state.quests.values()],
    guild: state.guild && { ...state.guild, members: [...state.guild.members.values()], positions: [...state.guild.positions.values()], places: [...state.guild.places] },
    friends: [...state.friends.values()],
  }
}
