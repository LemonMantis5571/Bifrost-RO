// How the character and those around it show in the world: its bars and gear, its party, and who is friend or foe where
// sides fight each other.
import { sideOfCamp } from "../ui/spectate.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "scene" | "watching" | "askPartyVitals">} parts */
export function createAppearance({ state, scene, watching, askPartyVitals }) {
  const showVitals = () => {
    scene.setSelfHealth(state.self.hp, state.self.maxHp, state.self.sp, state.self.maxSp)
    scene.selfLevel = state.self.level ?? 0
  }
  state.on("self", showVitals)

  // The weapon and shield in the character's hands, from what the inventory says is worn (2 is the
  // weapon hand, 32 the shield hand; a two-handed weapon fills both).
  const showOwnGear = () => {
    if (!state.inventoryReady) return
    const worn = [...state.items.values()].filter(item => item.equipped)
    const weapon = worn.find(item => item.equipped & 2)
    const shield = worn.find(item => item.equipped & 32 && item !== weapon)
    scene.setSelfGear({ weapon: weapon?.id ?? 0, shield: shield?.id ?? 0 })
  }
  state.on("inventory", showOwnGear)

  // Battleground and War of Emperium sides on the name tags (Bifrost's own colours); the team of a character can arrive
  // before or after it appears.
  const showTeams = () => scene.setTeams(id => {
    // A spectator sees the two sides in their own colours; a player sees friend and foe.
    if (watching) {
      const side = sideOfCamp(state.battleground.camps, id)
      return side && `team-${side}`
    }
    return state.isEnemy(id) ? "enemy" : state.isTeammate(id) ? "ally" : undefined
  })
  state.on("battleground", showTeams)
  state.on("mapProperty", showTeams)
  state.on("guild", () => { if (state.mapProperty) showTeams() })
  state.on("entities", entity => { if (entity && (state.battleground.camp || state.mapProperty || watching)) showTeams() })

  // Someone new in the party has HP and SP the client does not know yet.
  let lastPartyMemberCount = 0
  state.on("party", () => {
    scene.setParty(state.party)
    if (state.mapProperty) showTeams()
    const count = state.party?.members.size ?? 0
    if (count > 0 && count !== lastPartyMemberCount) askPartyVitals()
    lastPartyMemberCount = count
  })

  return {
    /** Shows the character as it is now, on a map that has just come up. */
    showCharacter() {
      showOwnGear()
      showVitals()
      scene.setParty(state.party)
    },
  }
}
