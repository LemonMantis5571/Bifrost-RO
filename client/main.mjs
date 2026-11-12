// Bifrost's browser client: sign in through the host's bridge, choose a character and play.
import initCodec, { decodeLoginReply, encodeLogin } from "/wasm/bifrost_wasm.js"
import { Assets } from "./assets.mjs"
import { Locale } from "./i18n.mjs"
import { Scene } from "./render/scene.mjs"
import { GameSession } from "./session.mjs"
import { GameState } from "./state.mjs"
import { ui } from "./strings.mjs"
import { createHud } from "./ui/hud.mjs"
import { createEquipment, createInventory } from "./ui/inventory.mjs"
import { createNpcWindow } from "./ui/npc.mjs"
import { createScreens } from "./ui/screens.mjs"
import { createQuests } from "./ui/quests.mjs"
import { createSkills } from "./ui/skills.mjs"
import { createStatus } from "./ui/status.mjs"

const boot = document.getElementById("boot")
const uiRoot = document.getElementById("ui")
const canvas = document.getElementById("stage")

// Opening a new invite link in a tab that already runs Bifrost only changes the hash, so start over with it.
addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("invite")) location.reload()
})

const fail = message => {
  boot.hidden = false
  boot.textContent = message
}

async function start() {
  const invite = new URLSearchParams(location.hash.slice(1)).get("invite")
  if (!/^[a-f0-9]{32}$/.test(invite ?? "")) return fail(ui.inviteMissing)
  history.replaceState(null, "", location.pathname + location.search)

  const assets = new Assets(invite)
  const [locale, codec] = await Promise.all([Locale.load(invite), initCodec().then(() => ({ encodeLogin, decodeLoginReply }))])
  if (!(await assets.bytes("data/prontera.gat"))) return fail(ui.inviteInvalid)

  const state = new GameState()
  const labels = document.createElement("div")
  labels.className = "name-tags"
  uiRoot.append(labels)
  let scene
  try {
    scene = new Scene(canvas, assets, locale, labels)
  } catch (error) {
    console.error(error)
    return fail(ui.errors.webglMissing)
  }

  let screens
  let character
  let entering
  const windows = {}

  const session = new GameSession(codec, event => {
    switch (event.type) {
      case "error":
        leaveGame()
        screens.showLogin(event.message, true)
        break
      case "status":
        screens.setStatus(event.message)
        break
      case "characters":
        screens.showCharacters(event.characters, event.canCreate, event.message)
        break
      case "map":
        enterMap(event)
        break
      default:
        state.apply(event)
        scene.handle(event)
        if (event.type === "entity" && event.kind !== 0 && !event.name) session.askName(event.id)
        if (event.type === "selfWalk") state.position = event.position
        if (event.type === "clientMessage") state.addChat({ channel: "system", text: locale.message(event.id) })
    }
  })

  async function enterMap(event) {
    const token = (entering = Symbol())
    state.accountId = session.accountId
    state.apply({ type: "changeMap", map: event.map })
    state.position = event.position
    boot.hidden = false
    boot.textContent = ui.loading
    screens.hide()
    try {
      await scene.enter({
        map: state.map, position: event.position, character, accountId: session.accountId,
        progress: message => { if (entering === token) boot.textContent = message },
      })
    } catch (error) {
      console.error(error)
      if (entering !== token) return
      session.close()
      leaveGame()
      screens.showLogin(`${ui.errors.mapFailed} ${error.message}`, true)
      return
    }
    if (entering !== token) return
    boot.hidden = true
    hud.show()
    canvas.focus()
  }

  function leaveGame() {
    entering = undefined
    scene.stop()
    hud?.hide()
    for (const window of Object.values(windows)) window.close()
    boot.hidden = true
    state.reset()
  }

  screens = createScreens(uiRoot, {
    onLogin(username, password) {
      screens.busy(ui.login.connecting)
      try {
        session.connect(invite, username, password)
      } catch (error) {
        screens.showLogin(error.message, true)
      }
    },
    onSelect(entry) {
      character = entry
      state.reset(session.accountId)
      state.chooseCharacter(entry)
      session.select(entry.slot)
    },
    onCreate(name) {
      try {
        session.create(name)
        screens.setStatus(ui.characters.creating)
      } catch (error) {
        screens.setStatus(error.message, true)
      }
    },
    onDisconnect() {
      session.close()
      leaveGame()
      screens.showLogin()
    },
  })

  const hud = createHud(uiRoot, {
    state, locale, windows,
    onChat: text => session.say(state.self.name, text),
  })
  Object.assign(windows, {
    inventory: createInventory({ state, locale, assets, session }),
    equipment: createEquipment({ state, locale, assets, session }),
    status: createStatus({ state, session }),
    skills: createSkills({ state, locale, assets, session }),
    quests: createQuests({ state, locale }),
    npc: createNpcWindow({ state, session }),
  })
  uiRoot.append(...Object.values(windows).map(window => window.root))

  canvas.addEventListener("click", event => {
    const target = scene.pick(event.clientX, event.clientY)
    if (!target) return
    if (target.kind === "actor" && target.actor.kind === "npc") session.talkToNpc(target.actor.id)
    else if (target.kind === "cell") session.move(target.x, target.y)
    else if (target.kind === "actor") session.move(Math.round(target.actor.cell.x), Math.round(target.actor.cell.y))
  })

  addEventListener("keydown", event => {
    if (hud.chatFocused) return
    const shortcuts = { e: "inventory", q: "equipment", a: "status", s: "skills", u: "quests" }
    if (event.altKey && shortcuts[event.key.toLowerCase()]) {
      event.preventDefault()
      windows[shortcuts[event.key.toLowerCase()]].toggle()
    } else if (event.key === "Enter" && !hud.root.hidden) {
      event.preventDefault()
      hud.focusChat()
    }
  })

  setInterval(() => {
    const cell = scene.selfCell
    if (!cell || hud.root.hidden) return
    const next = { x: Math.round(cell.x), y: Math.round(cell.y) }
    if (next.x !== state.position.x || next.y !== state.position.y) {
      state.position = next
      hud.renderLocation()
    }
  }, 250)

  // A read-only view for automated checks; it never changes game state.
  window.bifrost = {
    state, scene, locale,
    snapshot: () => ({
      map: state.map, position: state.position, self: state.self, skills: [...state.skills.values()],
      items: [...state.items.values()], actors: [...scene.actors.values()].map(actor => ({
        id: actor.id, name: actor.name, kind: actor.kind, cell: actor.position(performance.now()),
      })),
      chat: state.chat.map(entry => entry.text),
    }),
  }

  boot.hidden = true
  screens.showLogin()
}

start().catch(error => {
  console.error(error)
  fail(`${ui.startFailed} ${error.message}`)
})
