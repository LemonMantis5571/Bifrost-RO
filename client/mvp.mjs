// @ts-check
// Authoritative Pre-Renewal MVP monster IDs (from rAthena db/pre-re/mob_db.yml where MvpExp > 0).
export const mvpMobIds = new Set([
  1038, 1039, 1046, 1059, 1086, 1087, 1112, 1115, 1147, 1150, 1157, 1159, 1190,
  1251, 1252, 1272, 1312, 1373, 1389, 1399, 1418, 1492, 1502, 1511, 1583, 1623,
  1630, 1646, 1647, 1648, 1649, 1650, 1651, 1658, 1685, 1688, 1708, 1719, 1734,
  1751, 1768, 1779, 1785, 1832, 1871, 1874, 1885, 1917, 1980, 2022, 2068,
])

// What a guild's castle is held with, in rAthena's castle scripts (npc/guild/agit_main.txt, npc/guild2/agit_main_se.txt):
// the guardians, the Emperium, the War of Emperium 2 guardians, its barricades and its Guardian Stones.
export const castleDefenders = new Set([1285, 1286, 1287, 1288, 1899, 1900, 1905, 1906, 1907, 1908])

// A castle's defences are no bosses, though its defence level takes many of them past the hit points of one.
export const isMvpMob = (job, maxHp = 0) => mvpMobIds.has(job) || (maxHp >= 100000 && !castleDefenders.has(job))

// rAthena tells a monster's health to whoever hit it, but not on the maps of npc/mapflag/hidemobhpbar.txt: the castles
// and the PvP rooms. `struck` counts the player's own hits (client/render/scene.mjs). When a few of them brought no
// word of its health, it is not known, and no bar may claim that the monster is still whole.
export const healthUntold = actor => !(actor.maxHp > 0) && (actor.struck ?? 0) >= 3

// Bifrost uses the same MVP rule as the top target frame, including before the first hit.
export function monsterHealth(actor, watched) {
  const known = actor.maxHp > 0
  const boss = isMvpMob(actor.job, known ? actor.maxHp : actor.fullHp)
  const shown = !actor.dead && !healthUntold(actor) && (boss || watched || (known && actor.hp < actor.maxHp))
  return { boss, shown, share:known ? actor.hp / actor.maxHp : 1 }
}
