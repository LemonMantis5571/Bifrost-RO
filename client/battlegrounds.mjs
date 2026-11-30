// The Pre-Renewal battlegrounds a character can queue for, as rAthena's db/battleground_db.yml names them. The
// queue packet carries the name, so it is copied exactly, including rAthena's missing ")" on the lowest KVM.
// Team sizes are the official ones (Bifrost's db/import/battleground_db.yml caps rAthena's queue to them).
export const battlegrounds = Object.freeze([
  { name: "KVM (Level 80 and up)", kind: "kvm", minLevel: 80, maxLevel: 0, teamSize: 5, map: "bat_c01" },
  { name: "KVM (Level 60~79)", kind: "kvm", minLevel: 60, maxLevel: 79, teamSize: 5, map: "bat_c02" },
  { name: "KVM (Level 59 and below", kind: "kvm", minLevel: 0, maxLevel: 59, teamSize: 5, map: "bat_c03" },
  { name: "Tierra Gorge", kind: "tierra", minLevel: 80, maxLevel: 0, teamSize: 10, map: "bat_a01" },
  { name: "Flavius", kind: "flavius", minLevel: 80, maxLevel: 0, teamSize: 10, map: "bat_b01" },
])

export const battlegroundNamed = name => battlegrounds.find(bg => bg.name === name)

// Whether a character of `level` may queue for `bg` (rAthena's bg_queue_check_joinable).
export const levelAllows = (bg, level) => level >= bg.minLevel && (!bg.maxLevel || level <= bg.maxLevel)

// The battleground maps themselves: a character there cannot queue for another one.
export const isBattlegroundMap = map => /^bat_[abc]0\d$/i.test(String(map ?? "").replace(/\.gat$/i, ""))

// KVM's score is how many of each side still stand: the first number is Guillaume's team, the second Croix's
// (bg_updatescore in npc/battleground/kvm/kvm01.txt).
export const sides = Object.freeze({ lion: "Guillaume", eagle: "Croix" })
