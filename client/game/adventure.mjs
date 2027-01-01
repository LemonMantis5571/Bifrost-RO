// What happens to the character itself and its companions: levels, deaths, skills that fail, pets, rankings and quests.
import { rankings } from "../protocol.mjs"
import { ui } from "../strings.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "windows" | "tell" | "nameOf" | "tracking" | "session" | "toggles">} parts */
export function createAdventure({ locale, state, windows, tell, nameOf, tracking, session, toggles }) {
  // A ranking names its characters by number; the names asked for after it fill it in.
  const showRanking = event => windows.ranking.handle(event)

  return {
    ranking: showRanking,
    characterName: showRanking,
    showEquip(event) {
      if (event.changed) tell(event.open ? ui.inspectEquip.shown : ui.inspectEquip.hidden)
    },
    petCaptured(event) {
      tell(event.success ? ui.pet.tamed : ui.pet.notTamed)
    },
    petFed(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => {
        tell(event.success ? ui.pet.fed(nameOf(event.itemId)) : ui.pet.noFood(nameOf(event.itemId)))
      })
    },
    homunFed(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => {
        tell(event.success ? ui.homunculus.fed(nameOf(event.itemId)) : ui.homunculus.noFood(nameOf(event.itemId)))
      })
    },
    petState(event) {
      // The pet's unit is named on every map entered, without its details: those are asked for.
      if (event.kind === 0 && state.pet && !state.pet.name) session.petStatus()
      // An accessory put on or taken off comes as a look, not an item: the item is asked for.
      if (event.kind === 3 && event.id === state.pet?.gid) session.petStatus()
    },
    mapRefused(event) {
      tell(ui.notices.mapRefused[event.reason] ?? ui.notices.mapRefused[0])
    },
    divorced(event) {
      tell(ui.notices.divorced(event.name))
    },
    skillMessage(event) {
      const line = ui.notices.skillMessages[event.message]
      if (line) tell(line)
    },
    rankingPoints(event) {
      const kind = rankings[event.ranking]
      if (kind) tell(ui.ranking.gained(ui.ranking.tabs[kind], event.points, event.total))
    },
    talkieBox(event) {
      if (event.text) tell(event.text)
    },
    clientMessage(event) {
      const text = locale.message(event.id, event.value)
      tell(event.skill ? `${locale.skill(event.skill).name}: ${text}` : text)
    },
    memoResult(event) {
      tell(event.result === 0 ? ui.inventory.memoSaved : ui.inventory.memoFailed)
    },
    pvpInfo(event) {
      tell(ui.commands.pvpInfo(event.won, event.lost, event.points))
    },
    skillFailed(event) {
      const { basicNeeded, failures, failed } = ui.skills
      // Cause 0 names a Basic Skill limit only when the skill is Basic Skill itself (rAthena's clif_skill_fail: the
      // number is "only used when skill id = NV_BASIC and cause = 0"); for any other skill it is a plain failure,
      // such as Final Strike without Ninja Aura.
      if (toggles.get("skillfail")) tell(event.cause === 0 && event.skill === 1 ? basicNeeded[event.detail] ?? failed(locale.skill(event.skill).name)
        : failures[event.cause] ?? failed(locale.skill(event.skill).name))
      windows.crafting.skillFailed(event.skill)
    },
    levelUp(event) {
      if (event.id === state.accountId) tell(event.job ? ui.combat.jobLevelUp(state.self.jobLevel) : ui.combat.baseLevelUp(state.self.level))
    },
    vanish(event) {
      if (event.id === state.accountId && event.reason === 1) tell(ui.combat.died)
    },
    quests(event) {
      if (event.replace) tracking.seed(event.quests)
      if (event.added) {
        for (const quest of event.quests) {
          tracking.set(quest.id, true)
          tell(ui.quests.added(locale.quest(quest.id).title))
        }
      }
    },
  }
}
