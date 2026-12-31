// What the chat says when something the player asked for has happened or was refused: in the guild, the shops, the
// auction house, the cart, the booking board, the mail, the quests and the Rested EXP.
import { ui } from "../strings.mjs"
import { auctionAnswer } from "../ui/auction.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "scene" | "toggles" | "windows" | "tell">} parts */
export function tellFeedback({ state, scene, toggles, windows, tell }) {
  // What changed in the guild, for the chat log, and the character's own guild line under its name.
  state.on("guild", detail => {
    if (detail?.type === "online") {
      if (toggles.get("loginout")) tell(detail.online ? ui.guild.signedIn(detail.name) : ui.guild.signedOut(detail.name))
    } else if (detail?.type === "left" || detail?.type === "expelled") {
      if (detail.self) tell(detail.type === "expelled" ? ui.guild.youExpelled(detail.reason) : ui.guild.youLeft)
      else tell((detail.type === "expelled" ? ui.guild.expelled : ui.guild.left)(detail.name, detail.reason))
    } else if (detail?.type === "broken") tell(ui.guild.broken)
    const guild = state.guild
    scene.setSelfGuild(guild?.name
      ? { guildName: guild.name, guildPosition: state.guildPositionOf(guild.members.get(state.characterId)), guildId: guild.id, emblem: guild.emblem }
      : undefined)
  })
  state.on("searchStore", detail => {
    if (detail?.type === "pin") tell(ui.searchStore.pinNotice(detail.x, detail.y))
    else if (detail?.type === "failed") tell(ui.searchStore.failed[detail.reason] ?? ui.searchStore.failed[0])
  })
  state.on("shop", detail => {
    if (detail?.type === "cashResult") tell(detail.error === 0 ? ui.shop.buyResults[0] : ui.shop.cashFailed)
    else if (detail?.type === "mainCashResult") tell(detail.result === 0 ? ui.shop.buyResults[0] : ui.shop.cashFailed)
    else if (detail?.type === "marketResult") tell(detail.result === 0 ? ui.shop.buyResults[0] : ui.shop.marketFailed)
  })
  state.on("auction", detail => {
    const answer = auctionAnswer(detail)
    if (answer) tell(answer)
  })
  state.on("cart", detail => { if (detail?.type === "refused") tell(ui.cart.refused[detail.result] ?? ui.cart.refused[0]) })
  // The party booking board: what happened to this character's own entry.
  state.on("booking", detail => {
    const words = ui.booking
    if (detail?.type === "posted") tell(words.posted)
    else if (detail?.type === "postFailed") tell(words.postFailed[detail.result] ?? words.postFailed[1])
    else if (detail?.type === "takenDown") tell(words.takenDown)
    else if (detail?.type === "takeDownFailed") tell(words.takeDownFailed)
  })
  // Mail: what happened, told in the chat.
  state.on("mail", detail => {
    const words = ui.mail
    switch (detail?.type) {
      case "unread": if (!windows.mail.isOpen) tell(words.unread); break
      case "sent": tell(words.sent); break
      case "sendFailed": tell(words.sendFailed[detail.result] ?? words.sendFailed[1]); break
      case "noReceiver": tell(words.noReceiver); break
      case "writeRefused": tell(words.writeRefused); break
      case "attachFailed": tell(words.attachFailed[detail.result] ?? words.attachFailed[2]); break
      case "taken": tell(words.taken[detail.what]); break
      case "takeFailed": tell(words.takeFailed[detail.what]); break
      case "deleted": tell(words.deleted); break
      case "npcOnly": tell(words.npcOnly); break
    }
  })
  state.on("quests", detail => {
    for (const objective of detail?.done ?? []) tell(ui.quests.huntDone(objective.monster, objective.max))
  })
  // Rested EXP is told in the chat as it begins (at sign-in) and as it runs out.
  state.on("leveling", change => {
    if (!change) return
    const { before, after } = change
    if (!after.guide) windows.leveling.close()
    const pool = after.rested?.pool ?? 0
    if (!before && pool > 0) tell(ui.leveling.rested.start(pool.toLocaleString("en-US")))
    else if (before?.rested?.pool > 0 && after.rested && pool === 0) tell(ui.leveling.rested.ended)
  })
}
