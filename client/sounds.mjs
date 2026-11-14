// Which of the game's sound files (data/wav/) goes with what happens. Monsters carry their own sounds in
// their animation files, and maps name theirs; what is listed here is what the original game keeps in its
// program: weapons, players' voices, a few interface sounds. Skills name theirs in skill-effects.mjs.
//
// Some files have Korean names; they are spelled with code points so this source stays free of Korean text.
const word = (...points) => String.fromCodePoint(...points)

export const uiSounds = {
  click: `${word(0xbc84, 0xd2bc, 0xc18c, 0xb9ac)}.wav`, // "button sound"
  cancel: `${word(0xcde8, 0xc18c)}.wav`, // "cancel"
  levelUp: "levelup.wav",
  jobLevelUp: "effect/st_job_level_up.wav",
  cast: "effect/ef_beginspell.wav",
  potion: "se_drink_potion.wav",
  equip: "se_equip_item_01.wav",
  unequip: "se_equip_item_02.wav",
}

// Weapon kinds as the server numbers them: 0 bare hand, 1 dagger, 2 sword, 3 two-handed sword, 4 spear,
// 5 two-handed spear, 6 axe, 7 two-handed axe, 8 mace, 9 two-handed mace, 10 rod, 11 bow, 12 knuckle,
// 13 instrument, 14 whip, 15 book, 16 katar, 17 revolver, 18 rifle, 19 gatling gun, 20 shotgun,
// 21 grenade launcher, 22 huuma shuriken, 23 two-handed staff.
const swings = {
  0: "attack_fist.wav", 1: "attack_short_sword.wav", 2: "attack_sword.wav", 3: "attack_twohand_sword.wav",
  4: "attack_spear.wav", 5: "attack_spear.wav", 6: "attack_axe.wav", 7: "attack_axe.wav", 8: "attack_mace.wav",
  9: "attack_mace.wav", 10: "attack_rod.wav", 11: "attack_bow.wav", 12: "attack_fist.wav", 13: "attack_mace.wav",
  14: "attack_whip.wav", 15: "attack_book.wav", 16: "attack_katar.wav", 22: "attack_short_sword.wav", 23: "attack_rod.wav",
}
const fists = ["_hit_fist1.wav", "_hit_fist2.wav", "_hit_fist3.wav", "_hit_fist4.wav"]
const hits = {
  1: "_hit_dagger.wav", 2: "_hit_sword.wav", 3: "_hit_sword.wav", 4: "_hit_spear.wav", 5: "_hit_spear.wav",
  6: "_hit_axe.wav", 7: "_hit_axe.wav", 8: "_hit_mace.wav", 9: "_hit_mace.wav", 10: "_hit_rod.wav", 11: "_hit_arrow.wav",
  13: "_hit_mace.wav", 14: "_hit_mace.wav", 15: "_hit_mace.wav", 16: "_hit_dagger.wav",
  17: `_hit_${word(0xad8c, 0xcd1d)}.wav`, // pistol
  18: `_hit_${word(0xb77c, 0xc774, 0xd50c)}.wav`, // rifle
  19: `_hit_${word(0xac1c, 0xd2c0, 0xb9c1, 0xd55c, 0xbc1c)}.wav`, // gatling gun, one shot
  20: `_hit_${word(0xc0f7, 0xac74)}.wav`, // shotgun
  21: `_hit_${word(0xadf8, 0xb808, 0xb124, 0xc774, 0xb4dc, 0xb7f0, 0xccd0)}.wav`, // grenade launcher
  22: "_hit_dagger.wav", 23: "_hit_rod.wav",
}

/** The sound of swinging a weapon of this kind; a gun makes its sound when the shot lands. */
export const swingSound = kind => swings[kind]

/** The sound of a weapon of this kind landing. Bare hands have four; `pick` (0 to 1) chooses. */
export const hitSound = (kind, pick = Math.random()) => hits[kind] ?? fists[Math.min(3, Math.floor(pick * 4))]

// The first job each job grew from, which is what players' voices and the sound of their clothing go by.
const families = ["novice", "swordman", "magician", "archer", "acolyte", "merchant", "thief"]
// Jobs 0 to 25 in the server's order, as indexes into `families`; the reborn (4001+) and baby (4023+) jobs
// repeat this order.
const classic = [0, 1, 2, 3, 4, 5, 6, 1, 4, 2, 5, 3, 6, 1, 1, 4, 2, 6, 5, 3, 3, 1, 0, 0, 0, 0]
// Third jobs 4054 to 4079: six jobs, the same six reborn, then seven more, twice.
const third = [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2, 3, 3, 4, 5, 6, 1, 2, 3, 3, 4, 5, 6]

export function jobFamily(job) {
  if (job >= 4054 && job <= 4079) return families[third[job - 4054]]
  const base = job >= 4023 && job <= 4045 ? job - 4023 : job >= 4001 && job <= 4022 ? job - 4001 : job
  return families[classic[base] ?? 0]
}

const female = sex => sex === "Female" || sex === 0

/** A player's cry when hurt ("damage") or falling ("die"). Men share one voice; women's differ by job. */
export function voiceSound(kind, job, sex) {
  return female(sex) ? `${kind}_${jobFamily(job)}_female.wav` : `${kind}_male.wav`
}

// What a blow sounds like on what a player wears. The original decides this in its program; this goes by
// job: plate for the sword jobs, leather for archers and thieves, cloth for the rest.
const worn = { swordman: "player_metal.wav", archer: "player_wooden_male.wav", thief: "player_wooden_male.wav" }
export const armorSound = job => worn[jobFamily(job)] ?? "player_clothes.wav"

/** Every file named here, for checking against an installation. */
export function listedSounds() {
  const voices = ["damage", "die"].flatMap(kind => [voiceSound(kind, 0, "Male"), ...families.map((_, index) => voiceSound(kind, index, "Female"))])
  return [...new Set([...Object.values(uiSounds), ...Object.values(swings), ...Object.values(hits), ...fists, ...voices, ...Object.values(worn), "player_clothes.wav"])]
}
