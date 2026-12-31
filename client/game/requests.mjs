// What other players ask of this one, each a question at the edge of the screen: a trade, a party, a guild, an alliance, a
// friendship, an adoption; and how a trade goes on from there.
import { ui } from "../strings.mjs"
import { ask } from "../ui/menu.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "toggles" | "requests" | "tell" | "session">} parts */
export function createRequests({ state, toggles, requests, tell, session }) {
  // A trade request /notrade turned down, whose answer from the server is not told again.
  let refusedQuietly = false

  return {
    adoptAsk(event) {
      requests.push(ask(ui.adoption.ask(event.name), {
        accept: ui.adoption.accept, decline: ui.adoption.decline,
        onAccept: () => session.adoptReply(event.account, event.partner, true),
        onDecline: () => session.adoptReply(event.account, event.partner, false),
      }))
    },
    adoptRefused(event) {
      tell(ui.adoption.refused[event.reason] ?? ui.adoption.refused[0])
    },
    tradeRequest(event) {
      if (toggles.get("notrade")) {
        session.tradeReply(false)
        state.dropTrade()
        tell(ui.commands.tradeRefused(event.name))
        refusedQuietly = true
        return
      }
      const request = ask(ui.trade.asks(event.name, event.level), {
        accept: ui.trade.accept, decline: ui.trade.decline,
        onAccept: () => session.tradeReply(true),
        onDecline: () => {
          session.tradeReply(false)
          state.dropTrade()
        },
      })
      requests.push(request)
    },
    tradeReply(event) {
      // The server also answers the one who refused; after a /notrade refusal that has been said already.
      if (event.result === 4 && refusedQuietly) {
        refusedQuietly = false
        return
      }
      if (event.result !== 3) tell(ui.trade.replies[event.result] ?? ui.trade.failed)
    },
    tradeItemAck(event) {
      if (event.result !== 0) tell(ui.trade.addFailed[event.result] ?? ui.trade.failed)
    },
    tradeCancelled() {
      tell(ui.trade.cancelled)
    },
    tradeDone(event) {
      tell(event.ok ? ui.trade.done : ui.trade.failed)
    },
    partyInvite(event) {
      const request = ask(ui.party.asks(event.name), {
        accept: ui.party.accept, decline: ui.party.decline,
        onAccept: () => session.partyReply(event.partyId, true),
        onDecline: () => session.partyReply(event.partyId, false),
      })
      requests.push(request)
    },
    guildInvite(event) {
      requests.push(ask(ui.guild.asks(event.name), {
        accept: ui.guild.accept, decline: ui.guild.decline,
        onAccept: () => session.guildReply(event.guildId, true),
        onDecline: () => session.guildReply(event.guildId, false),
      }))
    },
    guildAllyRequest(event) {
      requests.push(ask(ui.guild.allyAsks(event.name), {
        accept: ui.guild.allyAccept, decline: ui.guild.decline,
        onAccept: () => session.guildAllyReply(event.accountId, true),
        onDecline: () => session.guildAllyReply(event.accountId, false),
      }))
    },
    friendRequest(event) {
      requests.push(ask(ui.friends.asks(event.name), {
        accept: ui.friends.accept, decline: ui.friends.decline,
        onAccept: () => session.friendReply(event.accountId, event.charId, true),
        onDecline: () => session.friendReply(event.accountId, event.charId, false),
      }))
    },
  }
}
