// The parts a running game is made of, as client/main.mjs puts them together and hands them to the modules of
// client/game/. Each module names the ones it takes.
import type { Assets } from "../assets.mjs"
import type { createAudio } from "../audio.mjs"
import type { createComboGate } from "../combos.mjs"
import type { createDisplay } from "../display.mjs"
import type { createExpTracker } from "../exp-tracker.mjs"
import type { createKeys } from "../keys.mjs"
import type { createQuestTracking } from "../quest-tracking.mjs"
import type { createToggles } from "../toggles.mjs"
import type { createEmblems } from "../guild-emblems.mjs"
import type { GameSession } from "../session.mjs"
import type { GameState } from "../state.mjs"
import type { Locale } from "../i18n.mjs"
import type { Scene } from "../render/scene.mjs"
import type { createSkillbar } from "../ui/skillbar.mjs"
import type { createCardWindow } from "../ui/card-window.mjs"
import type { createItemObtained } from "../ui/item-obtained.mjs"
import type { createWorldClient } from "../world-api.mjs"
import type { createWorldNavigation } from "../world-navigation.mjs"
import type { createItemActions } from "./items.mjs"
import type { createServerQuestions } from "./questions.mjs"

/** What the page has only later, or only for a while. */
export interface Later {
  /** The screens before the game (client/ui/screens.mjs). */
  screens: any
  /** The interface that is always on screen (client/ui/hud.mjs). */
  hud: any
  /** What the mouse and the keys do in the world (client/controls.mjs). */
  controls: any
  /** The character chosen to play, as the character server listed it. */
  character: any
  /** Marks the map being entered until it is on screen, so that an earlier one still loading gives way. */
  entering: symbol | undefined
  /** While the storages are being tidied: `stop` set to true ends it after the load in hand. */
  tidying: { stop: boolean } | undefined
  /** The name /ex or /in was typed with: the server answers without it. */
  lastBlocked: string
}

export interface Parts {
  /** Asks the server for the party's HP and SP, while in a party. */
  askPartyVitals: () => void
  assets: Assets
  audio: ReturnType<typeof createAudio>
  /** Keeps a combo skill pressed before its window opens. */
  comboGate: ReturnType<typeof createComboGate>
  display: ReturnType<typeof createDisplay>
  emblems: ReturnType<typeof createEmblems>
  expTracker: ReturnType<typeof createExpTracker>
  game: Later
  /** The host's invite: the token of this page's links to it. */
  invite: string
  itemActions: ReturnType<typeof createItemActions>
  keys: ReturnType<typeof createKeys>
  locale: Locale
  /** An item's name by its number. */
  nameOf: (id: number) => string
  /** The notice of an item just obtained, with its picture (client/ui/item-obtained.mjs). */
  obtained: ReturnType<typeof createItemObtained>
  /** What only Bifrost's own scripts on the server can tell. */
  questions: ReturnType<typeof createServerQuestions>
  /** The questions at the edge of the screen, for the character they were asked of: they go when it leaves the game. */
  requests: { dismiss: () => void }[]
  scene: Scene
  /** Whispers to a player by name, and says why when that cannot be. */
  sendWhisper: (name: string, text: string) => void
  session: GameSession
  /** Shows an emotion over the character's head, by its number (client/emotions.mjs). */
  showEmotion: (id: number) => void
  skillbar: ReturnType<typeof createSkillbar>
  state: GameState
  /** Saves a picture of the game, or of the whole page (client/game/capture.mjs). */
  takeScreenshot: (withWindows?: boolean) => void
  /** Says something to the player in the chat. */
  tell: (text: string) => void
  toggles: ReturnType<typeof createToggles>
  tracking: ReturnType<typeof createQuestTracking>
  worldApi: ReturnType<typeof createWorldClient>
  worldNavigation: ReturnType<typeof createWorldNavigation>
  /** Whether this is a spectator's page, without a character of its own (client/watch-session.mjs). */
  watching: boolean
  /** What became of the last whisper, by the server's result. */
  whisperAnswered: (result: number) => void
  /** The install's interface skins to choose from (client/game/theme.mjs). */
  skins: Promise<any[]>
  /** Opens a card's window from a link in the chat (client/ui/card-window.mjs). */
  cardWindow: ReturnType<typeof createCardWindow>
  /** The canvas the world is drawn on. */
  canvas: HTMLElement
  /** The windows by name (client/ui/). */
  windows: Record<string, any>
}
