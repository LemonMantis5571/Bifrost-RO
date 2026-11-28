// Authoritative Pre-Renewal MVP monster IDs (from rAthena db/pre-re/mob_db.yml where MvpExp > 0).
export const mvpMobIds = new Set([
  1038, 1039, 1046, 1059, 1086, 1087, 1112, 1115, 1147, 1150, 1157, 1159, 1190,
  1251, 1252, 1272, 1312, 1373, 1389, 1399, 1418, 1492, 1502, 1511, 1583, 1623,
  1630, 1646, 1647, 1648, 1649, 1650, 1651, 1658, 1685, 1688, 1708, 1719, 1734,
  1751, 1768, 1779, 1785, 1832, 1871, 1874, 1885, 1917, 1980, 2022, 2068,
])

export const isMvpMob = (job, maxHp = 0) => mvpMobIds.has(job) || maxHp >= 100000
