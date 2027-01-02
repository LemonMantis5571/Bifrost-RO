// What happens in the character's party, guild and friends list, who is online, and who may whisper to it.
import { ui } from "../strings.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "toggles" | "game" | "windows" | "tell" | "questions" | "emblems" | "session" | "whisperAnswered">} parts */
export function createCompany({ state, toggles, game, windows, tell, questions, emblems, session, whisperAnswered }) {
  // The friends the server lists at sign-in are reported online right after; only later changes are told.
  let friendsListedAt = -Infinity
  // The guild's member list is asked for once a sign-in, for the character's own position under its name.
  let guildListed = false

  return {
    mannerResult(event) {
      // 5 (a point received) is told by the 0x014b that follows it, with the giver's name.
      const line = { 0: ui.manner.given, 3: ui.manner.gmBlock, 4: ui.manner.spamBlock }[event.result]
      if (line) tell(line)
    },
    mannerGiven(event) {
      tell(event.muted ? ui.manner.mutedBy(event.by) : ui.manner.unmutedBy(event.by))
    },
    // Not from the server: the character has left the game, and the next one starts afresh.
    leftGame() {
      guildListed = false
      friendsListedAt = -Infinity
    },
    partyCreated(event) {
      if (event.result === 0) {
        tell(ui.party.created(state.party?.name ?? ""))
        windows.party.open()
      } else {
        tell(ui.party.createFailed[event.result] ?? ui.party.createFailed[1])
      }
    },
    partyInviteResult(event) {
      const message = ui.party.inviteResults[event.result]
      tell(message ? message(event.name) : ui.party.inviteFailed(event.name))
    },
    partyOption(event) {
      if (event.expShare === 2) tell(ui.party.evenShareRefused)
    },
    partyLeader(event) {
      const next = state.party?.members.get(event.to)
      if (next) tell(event.to === state.accountId ? ui.party.youLead : ui.party.newLeader(next.name))
    },
    whisperResult(event) {
      whisperAnswered(event.result)
    },
    battlegroundQueue(event) {
      if (event.name) questions.ask("battleground", "queue", event.name, event.waiting)
    },
    battlegroundReady(event) {
      if (event.name) questions.ask("battleground", "ready", event.name)
    },
    partyLeave(event) {
      if (event.result > 1) return
      if (event.accountId === state.accountId) tell(ui.party.youLeft)
      else tell(event.result === 1 ? ui.party.expelled(event.name) : ui.party.left(event.name))
    },
    guildCreated(event) {
      if (event.result === 0) {
        tell(ui.guild.created)
        windows.guild.open()
      } else tell(ui.guild.createFailed[event.result] ?? ui.guild.createFailed[2])
    },
    guildBelong() {
      if (!guildListed) {
        guildListed = true
        try {
          session.guildPage(1)
          // The allies: rAthena names them only when asked for this page (clif_guild_allianceinfo), and a siege
          // needs them to tell friend from foe.
          session.guildPage(0)
        } catch { /* asked again when the window opens */ }
      }
    },
    guildInviteResult(event) {
      tell(ui.guild.inviteResults[event.result] ?? ui.guild.inviteResults[1])
    },
    guildBroken(event) {
      if (event.result !== 0) tell(ui.guild.breakFailed[event.result] ?? ui.guild.breakFailed[1])
    },
    guildNotice(event) {
      if (event.subject || event.notice) tell(ui.guild.noticeLine(event.subject, event.notice))
    },
    guildAllyResult(event) {
      tell(ui.guild.allyResults[event.result] ?? ui.guild.allyResults[1])
      if (event.result === 2) session.guildPage(0)
    },
    guildOppositionResult(event) {
      tell(ui.guild.oppositionResults[event.result] ?? ui.guild.oppositionResults[3])
      if (event.result === 0) session.guildPage(0)
    },
    guildEmblem(event) {
      emblems.receive(event)
    },
    friends() {
      friendsListedAt = performance.now()
    },
    friendAdded(event) {
      tell((ui.friends.results[event.result] ?? ui.friends.results[1])(event.name))
    },
    friendOnline(event) {
      if (performance.now() - friendsListedAt > 5000 && event.name && toggles.get("loginout")) tell(event.online ? ui.friends.signedIn(event.name) : ui.friends.signedOut(event.name))
    },
    userCount(event) {
      tell(ui.commands.who(event.count))
    },
    whisperBlock(event) {
      if (event.result !== 0) tell(ui.commands.blockFailed[event.result] ?? ui.commands.blockFailed[1])
      else if (event.all) tell(event.allow ? ui.commands.unblockedAll : ui.commands.blockedAll)
      else tell(event.allow ? ui.commands.unblocked(game.lastBlocked) : ui.commands.blocked(game.lastBlocked))
    },
    whisperBlockList(event) {
      tell(ui.commands.blockList(event.names))
    },
  }
}
