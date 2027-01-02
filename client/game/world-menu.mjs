// The menu a right click (or a long touch) opens in the world: on an item, a monster, an NPC, another player, or the
// character's own companions and itself.
import { ui } from "../strings.mjs"
import { openMenu } from "../ui/menu.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "game" | "windows" | "tell" | "session">} parts */
export function createWorldMenu({ state, game, windows, tell, session }) {
  // A right click in the world.
  function worldMenu(target, x, y) {
    if (target.kind === "item") return openMenu(x, y, [{ label: ui.world.pickUp, action: () => game.controls.take(target.item) }], target.item.name)
    if (target.kind !== "actor") return
    const { actor } = target
    const name = actor.name.split("#")[0]
    if (actor.kind === "npc") return openMenu(x, y, [{ label: ui.party.talk(name), action: () => game.controls.talk(actor.id) }], name)
    if (!actor.dead && ((actor.kind === "monster" && !state.isOwnDefender(actor.id)) || (actor.kind === "player" && !actor.self && state.isEnemy(actor.id)))) {
      const homun = state.homunculus
      return openMenu(x, y, [
        { label: ui.world.attack(name), action: () => game.controls.attack(actor) },
        actor.kind === "monster" && homun?.gid && !homun.vaporized && homun.alive !== false && {
          label: ui.homunculus.attack(name), action: () => session.homunAttack(homun.gid, actor.id, true),
        },
        actor.kind === "monster" && state.mercenary?.gid && {
          label: ui.mercenary.attack(name), action: () => session.homunAttack(state.mercenary.gid, actor.id, true),
        },
        actor.kind === "player" && { label: ui.inspectEquip.view, action: () => session.inspectEquipment(actor.id) },
      ], name)
    }
    // The player's own mercenary: its window, calling it back and letting it go.
    if (actor.kind === "mercenary" && state.mercenary?.gid === actor.id) {
      return openMenu(x, y, [
        { label: ui.windows.mercenary, action: () => windows.mercenary.open() },
        { label: ui.mercenary.follow, action: () => session.homunFollow(actor.id) },
      ], name)
    }
    // The player's own pet: the original client's pet menu.
    if (actor.kind === "pet" && state.pet?.gid === actor.id) {
      return openMenu(x, y, [
        { label: ui.windows.pet, action: () => windows.pet.open() },
        { label: ui.pet.feed, action: () => session.petFeed() },
        { label: ui.pet.perform, action: () => session.petPerform() },
        state.pet.accessory && { label: ui.pet.unequip, action: () => session.petUnequip() },
        { label: ui.pet.returnEgg, action: () => session.petReturn() },
      ], name)
    }
    // On the character itself: sitting, which has a key on a keyboard and nothing else on a phone.
    if (actor.self) {
      if (state.self.dead) return
      return openMenu(x, y, [{ label: state.self.sitting ? ui.world.standUp : ui.world.sitDown, action: () => session.sit(!state.self.sitting) }], state.self.name)
    }
    if (actor.kind !== "player") return
    const entity = state.entities.get(actor.id)
    const partyLeader = !state.party || state.party.members.get(state.accountId)?.leader
    const guild = state.guild
    // Adoption: rAthena's pc_try_adopt wants a married asker of level 70 or more and a Novice or first job
    // in the asker's party; the server checks the rest (marriage, rings) and says why it refuses.
    const adoptable = state.party?.members.has(actor.id) && (state.self.level ?? 0) >= 70 && (entity?.job ?? actor.look?.job) <= 6
    openMenu(x, y, [
      { label: ui.world.whisper(name), action: () => windows.whispers.open(name) },
      // A finger has no Shift and right click, and Firefox keeps that for itself.
      { label: ui.world.followPlayer(name), action: () => game.controls.follow(actor.id) },
      { label: ui.inspectEquip.view, action: () => session.inspectEquipment(actor.id) },
      !state.trade && {
        label: ui.trade.request(name), action: () => {
          state.requestTrade({ name, level: entity?.level ?? "?" })
          session.tradeRequest(actor.id)
        },
      },
      partyLeader && !state.party?.members.has(actor.id) && {
        label: ui.party.invitePlayer(name), action: () => {
          if (!state.party) return tell(ui.party.none)
          session.partyInvite(name)
        },
      },
      // A guild's master, or a member whose position may invite (the 0x01 right), asks a player from outside it.
      guild && (guild.master || guild.mode & 0x01) && !actor.guildId && {
        label: ui.guild.invitePlayer(name), action: () => session.guildInvite(name),
      },
      guild?.master && actor.guildId && actor.guildId !== guild.id && { label: ui.guild.allyPlayer(name), action: () => session.guildAlly(actor.id) },
      guild?.master && actor.guildId && actor.guildId !== guild.id && { label: ui.guild.opposePlayer(name), action: () => session.guildOppose(actor.id) },
      // pc_try_adopt refuses without a word when a parent's Wedding Ring (2634 or 2635) is not worn.
      adoptable && { label: ui.adoption.adopt(name), action: () => {
        const ring = [...state.items.values()].some(item => (item.id === 2634 || item.id === 2635) && item.equipped)
        if (ring) session.adoptRequest(actor.id)
        else tell(ui.adoption.ring)
      } },
      ![...state.friends.values()].some(entry => entry.name === name) && {
        label: ui.friends.addPlayer(name), action: () => {
          session.friendAdd(name)
          tell(ui.friends.asked(name))
        },
      },
    ], name)
  }

  return { worldMenu }
}
