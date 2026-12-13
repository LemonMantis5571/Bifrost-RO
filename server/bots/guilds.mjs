// Bifrost's independent guilds use the player's guild packets. The server owns membership,
// diplomacy, skill points and castle possession. Only the founder nominations belong to Bifrost.
import { quote } from "./builds.mjs"
import { packedBotEmblem } from "./emblems.mjs"
import { emperiumSpots } from "./castles.mjs"
import { isCastleMap } from "./siege.mjs"

const banners = ["Amber Owls", "Frost Hounds", "Sunlit Vale", "Winter Court"]
const approval = 10000 // GD_APPROVAL in rAthena db/pre-re/guild_skill_tree.yml.
const seatCount = count => count < 24 ? 0 : count < 48 ? 3 : 4

export function guildFounders(roster, companions, query) {
  const count = seatCount(roster.length)
  if (!count) return new Map()
  const rows = query("CREATE TABLE IF NOT EXISTS bifrost_guild_founders (seat TINYINT PRIMARY KEY, char_id INT UNIQUE, account_id INT UNIQUE);" +
    "SELECT c.char_id,c.account_id,l.userid,c.guild_id,f.seat FROM `char` c JOIN login l ON l.account_id=c.account_id " +
    "LEFT JOIN bifrost_guild_founders f ON f.char_id=c.char_id AND f.account_id=c.account_id " +
    "WHERE c.char_num=0 AND l.userid IN (" + roster.map(plan => quote(plan.username)).join(",") + ");")
  const byUser = new Map(rows.map(row => [row[2].toLowerCase(), row]))
  const founders = new Map()
  const candidates = []
  for (const plan of roster) {
    const row = byUser.get(plan.username.toLowerCase())
    if (!row) continue
    if (row[4] !== "NULL") founders.set(plan.username, Number(row[4]))
    else if (!Number(row[3]) && !companions?.[plan.username] && plan.role !== "buffer") candidates.push(row)
  }
  // Keep seats reserved for temporarily benched founders, including when the host reduces the roster.
  const occupied = new Set(query("SELECT seat FROM bifrost_guild_founders;").map(([seat]) => Number(seat)))
  const claims = []
  for (let seat = 0; seat < count && candidates.length; seat++) {
    if (occupied.has(seat)) continue
    const [character, account] = candidates.shift()
    claims.push(`(${seat},${Number(character)},${Number(account)})`)
  }
  if (claims.length) {
    const assigned = query("INSERT IGNORE INTO bifrost_guild_founders (seat,char_id,account_id) VALUES " + claims.join(",") +
      "; SELECT account_id,seat FROM bifrost_guild_founders;")
    const seats = new Map(assigned.map(([account, seat]) => [account, Number(seat)]))
    for (const plan of roster) {
      const seat = seats.get(byUser.get(plan.username.toLowerCase())?.[1])
      if (seat !== undefined) founders.set(plan.username, seat)
    }
  }
  return founders
}

export function parseWar(text) {
  if (text === "bifrost:war 0") return { active: false, owners: [] }
  const match = /^bifrost:war 1((?: \d+){5})$/.exec(text)
  if (match) return { active: true, owners: match[1].trim().split(" ").map(Number) }
}

export function campaign(owners, guildId, allies, rivals) {
  // Defend our own holdings, then help an ally. Prefer challenging a rival over an empty castle.
  const own = owners.indexOf(guildId)
  const ally = owners.findIndex(id => id && allies.has(id))
  const rival = owners.findIndex(id => id && rivals.has(id))
  const target = [own, ally, rival, owners.indexOf(0), 0].find(index => index >= 0)
  const map = "prtg_cas0" + (target + 1)
  return { action: target === own || target === ally ? "defend" : "siege", map, point: emperiumSpots[map], automatic: true }
}

const independent = bot => !bot.worldTrade && !bot.companion?.owner && !bot.companion?.pending && !bot.party && !bot.session.idle
const available = bot => independent(bot) && !bot.dead && !bot.busyDialog && !bot.marketOpen && !bot.touchedNpc
const master = bot => bot?.guildId && bot.guildMaster && bot.guildName === banners[bot.guildSeat]
/** The guilds that Bifrost's bot founders lead, by guild id: a bot that joined a player's guild is not in one. */
export const botGuildIds = bots => new Set(bots.filter(bot => bot.guildSeat !== undefined && master(bot)).map(bot => bot.guildId))
const item = (bot, id) => [...bot.inventory.values()].find(entry => entry.id === id && entry.count && !entry.favorite)
const sameSide = (a, b) => a % 2 === b % 2

export function createGuilds(bots, founders) {
  const seats = new Set(founders.values())
  let war, pollAt = 0
  // The roster fills during sign-in. Only scan for founders again when the roster changes.
  let rosterSize = -1, officers = []
  function leaders() {
    if (bots.length !== rosterSize) {
      officers = bots.filter(bot => founders.has(bot.plan.username))
      rosterSize = bots.length
    }
    return officers
  }
  const announce = (bot, text) => bot.worldNews.push({ kind: "guild", map: bot.map, text })

  function onEvent(bot, event, now = Date.now()) {
    if (event.type === "message" && event.channel === "system" && bot.warRequestedUntil > now) {
      const status = parseWar(event.text)
      if (status) {
        bot.warRequestedUntil = 0
        war = { ...status, expires: now + 30000 }
      }
    }
    if (event.type === "guildAllyRequest") {
      const partner = leaders().find(other => other.accountId === event.accountId)
      if (master(bot) && master(partner) && independent(bot) && independent(partner)
        && sameSide(bot.guildSeat, partner.guildSeat) && event.name === partner.guildName) {
        bot.session.guildAllyReply(event.accountId, true)
      }
    }
    if (event.type === "guildBelong" && bot.invitationUntil && bot.guildId && leaders().some(leader => master(leader) && leader.guildId === bot.guildId)) {
      bot.invitationUntil = 0
      announce(bot, "joined " + bot.guildName + ".")
    }
    if (!founders.has(bot.plan.username)) return
    if (event.type === "guildCreated" && event.result === 2) bot.charterTaken = true
    if (!master(bot)) return
    if (event.type === "guildSkills") {
      const skill = event.skills.find(skill => skill.id === approval)
      bot.approved = Boolean(skill?.level)
      bot.guildPoints = event.points
    }
    if (event.type === "guildMembers") bot.guildSize = event.members.length
    if (event.type === "guildRelations") {
      const previous = bot.knownRelations ?? new Set()
      for (const relation of event.relations) {
        if (!previous.has(relation.guildId) && bot.knownRelations) {
          announce(bot, bot.guildName + (relation.relation === 1 ? " declared a rivalry with " : " allied with ") + relation.name + ".")
        }
      }
      bot.knownRelations = new Set(event.relations.map(r => r.guildId))
      bot.guildRivals = new Set(event.relations.filter(r => r.relation === 1).map(r => r.guildId))
    }
  }

  function manage(leader, chiefs, now) {
    if (!available(leader) || leader.charterTaken || leader.errand || now < leader.enteredMapAt + 3000) return
    const seat = leader.guildSeat
    if (!leader.guildId) {
      if (now < (leader.foundingAt ?? 0)) return
      const stone = item(leader, 714)
      leader.foundingAt = now + (stone ? 60000 : 12000)
      if (stone) leader.session.guildCreate(banners[seat])
      else leader.session.whisper("npc:BifrostGuilds", "charter")
      return
    }
    if (!master(leader)) return
    if (leader.reportedGuild !== leader.guildId) {
      leader.reportedGuild = leader.guildId
      announce(leader, "leads " + leader.guildName + ".")
    }
    // A bot guild without an emblem gets its own (bots/emblems.mjs), so its members stand out in the world. The
    // guild refresh below reports the new version; until then the upload is tried again at most once a minute.
    if (leader.guildEmblem === 0 && now >= (leader.emblemAt ?? 0)) {
      leader.emblemAt = now + 60000
      leader.session.guildEmblemUpload(packedBotEmblem(seat))
      leader.guildRefresh = now + 3000
      return
    }
    if (now >= (leader.guildRefresh ?? 0)) {
      leader.session.guildMenu()
      for (const page of [0, 1, 3]) leader.session.guildPage(page)
      leader.guildRefresh = now + (leader.approved ? 30000 : 5000)
      return
    }
    if (!leader.approved && leader.guildPoints !== undefined) {
      const union = item(leader, 658)
      if (leader.guildPoints > 0) leader.session.addSkillPoint(approval)
      else if (union) leader.session.use(union.index)
      leader.guildPoints = undefined
      return
    }
    if ((war?.active && now < war.expires) || !leader.guildRivals || !leader.guildSize) return
    // Alternate banners form opposing coalitions. Requests are made only between authenticated bot masters.
    if (now >= (leader.diplomacyAt ?? 0)) {
      for (const other of chiefs) {
        if (other === leader || !master(other) || !available(other) || leader.guildAllies.has(other.guildId)
          || leader.guildRivals.has(other.guildId)) continue
        if (sameSide(seat, other.guildSeat)) {
          if (seat > other.guildSeat) continue
          leader.session.guildAlly(other.accountId)
        } else leader.session.guildOppose(other.accountId)
        leader.diplomacyAt = now + 12000
        leader.guildRefresh = now + 4000
        return
      }
    }
    const limit = Math.min(10, Math.floor(bots.length / (2 * seats.size)))
    if (leader.guildSize >= limit || now < (leader.recruitAt ?? 0)) return
    const team = bots.filter(bot => bot.guildId === leader.guildId)
    const roles = new Set(team.map(bot => bot.job.archetype))
    const free = bots.filter(bot => !bot.guildId && !founders.has(bot.plan.username) && available(bot) && !bot.errand
      && !bot.guildOrder && bot.plan.role !== "buffer" && now >= (bot.invitationUntil ?? 0))
    const recruit = free.find(bot => !roles.has(bot.job.archetype)) ?? free[0]
    if (!recruit) return
    recruit.invitationUntil = now + 30000
    leader.session.guildInvite(recruit.plan.name)
    leader.guildRefresh = now + 3000
    leader.recruitAt = now + 10000
  }

  function tick(now = Date.now()) {
    const chiefs = leaders()
    if (now >= pollAt) {
      const scout = chiefs.find(bot => available(bot) && now >= bot.enteredMapAt + 3000)
      if (scout) {
        scout.warRequestedUntil = now + 5000
        scout.session.whisper("npc:BifrostGuilds", "war")
        pollAt = now + 10000
      }
    }
    for (const leader of chiefs) manage(leader, chiefs, now)
    const commands = new Map()
    if (war?.active && now < war.expires) {
      for (const chief of chiefs) {
        if (!master(chief) || !chief.approved || !independent(chief) || chief.declinedWar) continue
        const order = campaign(war.owners, chief.guildId, chief.guildAllies, chief.guildRivals ?? new Set())
        commands.set(chief.guildId, order)
        if (chief.lastCampaign !== order.action + order.map) {
          chief.lastCampaign = order.action + order.map
          announce(chief, "ordered " + chief.guildName + " to " + order.action + " " + order.map + ".")
        }
      }
    }
    for (const bot of bots) {
      if (bot.guildOrder && !bot.guildOrder.automatic) continue
      const command = commands.get(bot.guildId)
      if (!war?.active) {
        bot.lastCampaign = undefined
        bot.declinedWar = false
      }
      const canMuster = !bot.errand || ["gear", "quest"].includes(bot.errand.kind)
      if (command && !bot.declinedWar && independent(bot) && canMuster && !bot.marketOpen && !bot.busyDialog && !bot.touchedNpc) {
        if (bot.guildOrder?.map !== command.map || bot.guildOrder.action !== command.action) bot.campaignOrder(command)
      } else if (bot.guildOrder?.automatic && (!command || !independent(bot))) {
        const retreat = !war?.active && independent(bot) && (isCastleMap(bot.map) || bot.map === "prt_gld")
        if (!retreat) bot.campaignOrder(undefined)
        else if (bot.guildOrder.action !== "retreat") bot.campaignOrder({ automatic: true, action: "retreat", map: "prontera", point: { x: 156, y: 185 } })
      }
    }
  }
  // Recruits can enter a castle before their own guild page has refreshed.
  const chiefFor = id => leaders().find(leader => master(leader) && leader.guildId === id)
  return { tick, onEvent, isBotGuild: id => Boolean(chiefFor(id)), alliesFor: id => chiefFor(id)?.guildAllies }
}
