// The chat's slash commands: the original client's, and a few of Bifrost's own (/worldmap, /guide, /savechat, /help).
// client/chat-commands.mjs reads what was typed; this is what it does.
import { defaultVolumes } from "../audio.mjs"
import { parseSlash } from "../chat-commands.mjs"
import { effectModes } from "../display.mjs"
import { emotionCommand } from "../emotions.mjs"
import { itemLinkText } from "../item-links.mjs"
import { preferences as localStorage } from "../preferences.mjs"
import { spriteDirection } from "../render/actor.mjs"
import { ui } from "../strings.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "scene" | "display" | "keys" | "toggles" | "audio" | "game" | "windows" | "tell" | "session" | "sendWhisper" | "showEmotion" | "expTracker">} parts */
export function createCommands({
  locale, state, scene, display, keys, toggles, audio, game, windows, tell, session, sendWhisper, showEmotion, expTracker,
}) {
  // Which way /doridori turned the head last (1 right, 2 left), so the next one turns it the other way.
  let doriHead = 0
  let lastMusicVolume = defaultVolumes.music
  let lastEffectsVolume = defaultVolumes.effects

  function handleSlashCommand(raw) {
    const cmd = raw.trim().toLowerCase()
    if (cmd === "/sit") {
      if (!state.self.dead) session.sit(true)
      return true
    }
    if (cmd === "/stand") {
      if (!state.self.dead) session.sit(false)
      return true
    }
    if (cmd === "/memo") {
      session.rememberWarp()
      return true
    }
    if (cmd === "/where") {
      const pos = scene.selfCell ? { x: Math.round(scene.selfCell.x), y: Math.round(scene.selfCell.y) } : state.position
      tell(`${locale.mapName(state.map)} (${state.map} ${pos.x}, ${pos.y})`)
      return true
    }
    if (cmd === "/clear") {
      game.hud.clearChat()
      return true
    }
    if (cmd === "/guide") {
      windows.leveling.open()
      return true
    }
    // The original client's battle mode: Q to O and A to L press the skill bar's third and fourth rows
    // (client/keys.mjs). Bifrost also takes /bm.
    if (cmd === "/battlemode" || cmd === "/bm") {
      tell(keys.setBattleMode(!keys.battleMode) ? ui.notices.battleModeOn : ui.notices.battleModeOff)
      return true
    }
    // The original client's /bangbang and /bingbing turn the character one step one way or the other where it
    // stands (CZ_CHANGE_DIRECTION2), with the head facing straight ahead.
    if (cmd === "/bangbang" || cmd === "/bingbing") {
      const self = scene.actors.get(state.accountId)
      if (!self || state.self.dead) return true
      const facing = (spriteDirection(self.direction) + (cmd === "/bangbang" ? 1 : 7)) % 8
      session.turn(facing, 0)
      scene.handle({ type: "turn", id: state.accountId, direction: facing })
      return true
    }
    // The original client's /doridori shakes the head left and right where the character stands. Sitting, it
    // asks rAthena for the head-shaking recovery bonus, which only a Super Novice, or a resting Taekwon, Star
    // Gladiator or Soul Linker, gets (clif_parse_NoviceDoriDori).
    if (cmd === "/doridori") {
      const self = scene.actors.get(state.accountId)
      if (!self || state.self.dead) return true
      const facing = spriteDirection(self.direction)
      doriHead = doriHead === 1 ? 2 : 1
      // rAthena tells only the others (clif_changed_dir, AREA_WOS), so the head turns here too.
      session.turn(facing, doriHead)
      self.headDir = doriHead
      setTimeout(() => {
        session.turn(facing, 0)
        if (!self.path) self.headDir = 0
      }, 250)
      if (state.self.sitting) session.doridori()
      return true
    }
    // Bifrost's own command for the World Map, beside its key.
    if (cmd === "/worldmap") {
      windows.worldmap.toggle()
      return true
    }
    if (cmd === "/fog") {
      // The original client's switch for the map's fog.
      scene.showFog(scene.fogShown === false)
      tell(scene.fogShown ? ui.fog.on : ui.fog.off)
      return true
    }
    if (cmd === "/eq" || cmd === "/equip") {
      session.setShowEquip(!state.showEquip)
      return true
    }
    if (cmd === "/bgm" || cmd === "/music") {
      const cur = audio.volumes.music
      if (cur > 0) {
        lastMusicVolume = cur
        audio.set("music", 0)
        tell(ui.commands.musicOff)
      } else {
        audio.set("music", lastMusicVolume || defaultVolumes.music)
        tell(ui.commands.musicOn)
      }
      return true
    }
    if (cmd === "/sound") {
      const cur = audio.volumes.effects
      if (cur > 0) {
        lastEffectsVolume = cur
        audio.set("effects", 0)
        tell(ui.commands.soundOff)
      } else {
        audio.set("effects", lastEffectsVolume || defaultVolumes.effects)
        tell(ui.commands.soundOn)
      }
      return true
    }
    if (cmd === "/effect" || cmd === "/effects") {
      const cur = display.settings.effects ?? "full"
      const next = effectModes[(effectModes.indexOf(cur) + 1) % effectModes.length]
      display.set("effects", next)
      tell(ui.commands.effects(ui.display.effectChoices[next] ?? next))
      return true
    }
    if (cmd === "/ns" || cmd === "/noshift") {
      const on = game.controls.setNoShift(!game.controls.noShift)
      tell(on ? ui.commands.noShiftOn : ui.commands.noShiftOff)
      return true
    }
    if (cmd === "/exp" || cmd === "/exp reset") {
      if (cmd === "/exp reset") {
        expTracker.reset(state.self)
        tell(ui.commands.expReset)
      } else {
        tell(expTracker.summary())
      }
      return true
    }
    return originalCommand(raw)
  }

  // The original client's chat commands for parties, guilds, friends and whispers, and a few of Bifrost's own
  // (/friend, /guildinvite, /savechat, /help). A command that needs a name and has none says how it is typed.
  function originalCommand(raw) {
    const typed = parseSlash(raw)
    if (!typed) return emotionLine(raw)
    const { command, argument: name } = typed
    const needs = usage => {
      if (name) return true
      tell(ui.commands.usage(usage))
      return false
    }
    switch (command) {
      // The original client's ranking commands, each opening the Ranking window on its ranking.
      case "blacksmith":
      case "alchemist":
      case "taekwon":
      case "pk":
        windows.ranking.show(command)
        return true
      // The original client has a second name for some of its commands: /player, /music, /report and /h.
      case "who":
      case "player":
        session.userCount()
        return true
      // The original client's volumes, from 0 to 127: /v for the effects, /bv for the music. Without a number they say
      // where they stand.
      case "v":
      case "bv": {
        const which = command === "v" ? "effects" : "music"
        if (/^\d+$/.test(name)) audio.set(which, Math.min(127, Number(name)) / 127)
        else if (name) return needsVolume(command)
        tell(ui.commands.volume[which](Math.round(audio.volumes[which] * 127)))
        return true
      }
      case "pvpinfo":
        session.pvpInfo(game.character?.id ?? 0, state.accountId)
        return true
      case "organize":
        if (needs("/organize and the party's name")) session.partyCreate(name)
        return true
      case "invite":
        if (needs("/invite and a character's name")) session.partyInvite(name)
        return true
      case "leave":
        if (state.party) session.partyLeave()
        else if (game.character?.name) session.say(game.character.name, "@leave")
        else tell(ui.party.none)
        return true
      case "duel":
        if (game.character?.name) session.say(game.character.name, "@duel")
        return true
      case "duelinvite":
        if (needs("/duelinvite and a character's name") && game.character?.name) session.say(game.character.name, `@invite ${name}`)
        return true
      case "accept":
        if (game.character?.name) session.say(game.character.name, "@accept")
        return true
      case "reject":
        if (game.character?.name) session.say(game.character.name, "@reject")
        return true
      case "duelleave":
        if (game.character?.name) session.say(game.character.name, "@leave")
        return true
      case "expel": {
        if (!needs("/expel and a party member's name")) return true
        const member = [...(state.party?.members.values() ?? [])].find(entry => entry.name.toLowerCase() === name.toLowerCase())
        if (member) session.partyExpel(member.accountId, member.name)
        else tell(state.party ? ui.chat.whisperFailed[1](name) : ui.party.none)
        return true
      }
      case "guild":
        if (!name) windows.guild.open()
        else if (state.guild) tell(ui.guild.createFailed[1])
        else session.guildCreate(name)
        return true
      case "guildinvite":
        if (!needs("/guildinvite and a character's name")) return true
        if (state.guild) session.guildInvite(name)
        else tell(ui.guild.none)
        return true
      case "breakguild":
        if (!needs("/breakguild and your guild's name")) return true
        if (state.guild) session.guildBreak(name)
        else tell(ui.guild.none)
        return true
      case "emblem": {
        const hidden = document.documentElement.dataset.emblems !== "off"
        document.documentElement.dataset.emblems = hidden ? "off" : "on"
        try { localStorage.setItem("bifrost.emblems", hidden ? "off" : "on") } catch { /* private mode */ }
        tell(hidden ? ui.commands.emblemsOff : ui.commands.emblemsOn)
        return true
      }
      case "friend":
        if (needs("/friend and a character's name")) {
          session.friendAdd(name)
          tell(ui.friends.asked(name))
        }
        return true
      // The original client's /deal asks for a trade by name, which finds someone in a crowd. The server wants both within
      // two cells of each other and says so when they are not (trade_traderequest).
      case "deal": {
        if (!needs("/deal and the name of a player near you")) return true
        const other = [...state.entities.values()].find(entity => entity.kind === 0 && entity.id !== state.accountId && entity.name?.toLowerCase() === name.toLowerCase())
        if (!other) {
          tell(ui.commands.notNear(name))
          return true
        }
        if (state.trade) return true
        state.requestTrade({ name: other.name, level: other.level ?? "?" })
        session.tradeRequest(other.id)
        return true
      }
      // The original client's /hi greets every friend who is online, with these words or its own.
      case "hi": {
        const online = [...state.friends.values()].filter(friend => friend.online)
        for (const friend of online) sendWhisper(friend.name, name || ui.commands.hi)
        if (!online.length) tell(ui.commands.hiNobody)
        return true
      }
      case "ex":
        if (!name) session.whisperBlockList()
        else {
          game.lastBlocked = name
          session.whisperBlock(name, false)
        }
        return true
      case "in":
        if (needs("/in and a character's name")) {
          game.lastBlocked = name
          session.whisperBlock(name, true)
        }
        return true
      case "exall":
        session.whisperBlockAll(false)
        return true
      case "inall":
        session.whisperBlockAll(true)
        return true
      case "savechat":
      case "report": {
        // The day by the player's own clock, as the lines tell their time. toISOString gives the day in UTC.
        const now = new Date()
        const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("-")
        const lines = state.chat.map(entry => `[${new Date(entry.time).toLocaleTimeString()}] ${entry.from ? `${entry.from}: ` : entry.to ? `> ${entry.to}: ` : ""}${itemLinkText(entry.text, locale)}`)
        const link = Object.assign(document.createElement("a"), {
          href: URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" })),
          download: `chat-${state.self.name || "bifrost"}-${day}.txt`,
        })
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        tell(ui.commands.chatSaved)
        return true
      }
      case "help":
      case "h":
      case "?":
        tell(ui.commands.help)
        return true
      case "emotion":
        windows.emotions.open()
        return true
      case "chat":
        windows.chatroom.open()
        return true
      case "mail":
        windows.mail.open()
        return true
      case "booking":
        windows.booking.open()
        return true
      case "cashshop":
        session.mainCashShopOpen()
        session.mainCashShopList()
        return true
      case "weather": {
        const next = !display.settings.weather
        display.set("weather", next)
        tell(next ? ui.weather.on : ui.weather.off)
        return true
      }
      // The original client's battlefield chat: what is typed next goes to one's own team.
      case "battlechat": {
        const on = game.hud.toggleTeamChat()
        tell(on === undefined ? ui.battleground.noTeam : on ? ui.battleground.teamChatOn : ui.battleground.teamChatOff)
        return true
      }
      case "q":
        if (state.chatRoom) session.chatRoomLeave()
        else tell(ui.chatRoom.none)
        return true
      case "aura":
      case "camera":
      case "itemsnap":
      case "loginout":
      case "mineffect":
      case "miss":
      case "monsterhp":
      case "notalkmsg":
      case "notalkmsg2":
      case "notrade":
      case "skillfail":
      case "skillsnap":
      case "snap":
      case "showname":
        tell(ui.commands[command](toggles.flip(command)))
        return true
      case "wi":
      case "window":
        tell(ui.commands.window(toggles.flip("window")))
        return true
      default:
        return emotionLine(raw)
    }
  }

  function needsVolume(command) {
    tell(ui.commands.usage(`/${command} and a number from 0 to 127`))
    return true
  }

  // /!, /ok, /lv2 and the rest: a face over the character's head. False for a line that is no emotion.
  function emotionLine(raw) {
    const emotion = emotionCommand(raw)
    if (emotion === undefined) return false
    showEmotion(emotion)
    return true
  }

  return { handleSlashCommand }
}
