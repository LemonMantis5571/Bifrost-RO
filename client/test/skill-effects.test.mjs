// How skills look and sound (client/skill-effects.mjs): which share the look of another, and what the original client shows.
import assert from "node:assert/strict"
import { test } from "node:test"
import { skillLook, specialEffects } from "../skill-effects.mjs"

// A mercenary's skills, each with the player's skill it looks and sounds like.
const alike = [
  [8201, 5], // Bash
  [8202, 7], // Magnum Break
  [8203, 62], // Bowling Bash
  [8204, 356], // Parrying
  [8205, 252], // Reflect Shield
  [8206, 359], // Frenzy
  [8207, 46], // Double Strafe
  [8208, 47], // Arrow Shower
  [8210, 116], // Land Mine
  [8211, 119], // Sandman
  [8212, 121], // Freezing Trap
  [8213, 124], // Remove Trap
  [8214, 148], // Arrow Repel
  [8215, 382], // Focused Arrow Strike
  [8216, 56], // Pierce
  [8217, 57], // Brandish Spear
  [8218, 397], // Spiral Pierce
  [8219, 257], // Defending Aura
  [8220, 249], // Guard
  [8221, 255], // Sacrifice
  [8222, 74], // Magnificat
  [8223, 60], // Two-Hand Quicken
  [8232, 6], // Provoke
  [8234, 30], // Decrease AGI
  [8236, 76], // Lex Divina
  [8238, 73], // Kyrie Eleison
  [8239, 34], // Blessing
  [8240, 29], // Increase AGI
]

test("a mercenary's skills look and sound as a player's do", () => {
  for (const [mercenary, player] of alike) {
    assert.ok(skillLook(player), `${player} shows something`)
    assert.equal(skillLook(mercenary), skillLook(player), `${mercenary} is ${player}`)
  }
})

// The effects a skill shows that have a number in the original client (SkillUseEffect.js, PlaySkillEffect.js and GroundSkillEffect.js of
// roBrowserLegacy's src/Renderer/Effects/Skill): on who uses it, on its target, or where it is aimed at.
const numbered = {
  88: { targetShows: 28 }, // Frost Nova
  149: { targetShows: 310 }, // Sand Attack
  219: { selfShows: 227 }, // Snatch
  304: { selfShows: 848 }, // Amp
  306: { selfShows: 845 }, // Lullaby
  307: { selfShows: 842 }, // Mr. Kim A Rich Man
  308: { selfShows: 844 }, // Eternal Chaos
  309: { selfShows: 842 }, // Drum on the Battlefield
  310: { selfShows: 842 }, // Ring of Nibelungen
  311: { selfShows: 845 }, // Loki's Veil
  312: { selfShows: 842 }, // Into the Abyss
  313: { selfShows: 842 }, // Invulnerable Siegfried
  317: { selfShows: 843 }, // Dissonance
  319: { selfShows: 844 }, // A Whistle
  320: { selfShows: 840 }, // Assassin Cross of Sunset
  321: { selfShows: 843 }, // A Poem of Bragi
  322: { selfShows: 841 }, // The Apple of Idun
  325: { selfShows: 843 }, // Ugly Dance
  327: { selfShows: 844 }, // Humming
  328: { selfShows: 844 }, // Please Don't Forget Me
  329: { selfShows: 840 }, // Fortune's Kiss
  330: { selfShows: 840 }, // Service for You
  335: { targetShows: 253 }, // I Look up to You
  364: { targetShows: 379 }, // Soul Drain
  403: { selfShows: 505 }, // Memorize
  408: { targetShows: 408 }, // Baby
  425: { selfShows: 461 }, // Mild Wind
  431: { selfShows: [488, 543] }, // Comfort of the Sun
  432: { selfShows: [488, 543] }, // Comfort of the Moon
  433: { selfShows: [488, 543] }, // Comfort of the Stars
  434: { targetShows: 543 }, // Hatred of the Sun, Moon and Stars
  445: { targetShows: 503 }, // Alchemist Spirit
  447: { targetShows: 503 }, // Monk Spirit
  448: { targetShows: 503 }, // Star Gladiator Spirit
  449: { targetShows: 503 }, // Sage Spirit
  450: { targetShows: 503 }, // Crusader Spirit
  451: { targetShows: 503 }, // Super Novice Spirit
  452: { targetShows: 503 }, // Knight Spirit
  453: { targetShows: 503 }, // Wizard Spirit
  454: { targetShows: 503 }, // Priest Spirit
  455: { targetShows: 503 }, // Bard & Dancer Spirit
  456: { targetShows: 503 }, // Rogue Spirit
  457: { targetShows: 503 }, // Assassin Spirit
  458: { targetShows: 503 }, // Blacksmith Spirit
  460: { targetShows: 503 }, // Hunter Spirit
  461: { targetShows: 503 }, // Soul Linker Spirit
  462: { targetShows: [543, 590] }, // Kaizel
  463: { targetShows: 543 }, // Kaahi
  464: { targetShows: 542 }, // Kaupe
  465: { targetShows: 542 }, // Kaite
  471: { targetShows: 427 }, // Eske
  472: { targetShows: [254, 261] }, // Eska
  479: { targetShows: 500 }, // Full Chemical Protection
  482: { targetShows: 521 }, // Double Casting
  483: { groundShows: 223 }, // Ganbantein
  485: { targetShows: 518 }, // Cart Termination
  487: { selfShows: 843 }, // Longing for Freedom
  489: { targetShows: 500 }, // Tarot Card of Fate
  491: { selfShows: 58 }, // Plant Cultivation
  494: { targetShows: 503 }, // 1st Job Spirit
  504: { selfShows: 625 }, // Madness Canceller
  505: { selfShows: 626 }, // Adjustment
  517: { selfShows: 626 }, // Gatling Fever
  693: { targetShows: 699 }, // Party Flee
  1002: { selfShows: 599 }, // Shrink
  8004: { selfShows: 505 }, // Mental Change
  8012: { targetShows: 567 }, // S.B.R.44
}

test("a skill shows the numbered effects of the original client", () => {
  for (const [skill, shows] of Object.entries(numbered)) {
    const { selfShows, targetShows, groundShows } = skillLook(Number(skill))
    assert.deepEqual({ selfShows, targetShows, groundShows }, { selfShows: undefined, targetShows: undefined, groundShows: undefined, ...shows }, `skill ${skill}`)
    for (const id of Object.values(shows).flat()) assert.ok(specialEffects[id], `effect ${id}`)
  }
})

// What a skill sounds like, where its effects do not say it already.
const heard = {
  425: "effect/t_\uBC14\uB78C\uBC29\uCD9C", // Mild Wind
  434: "effect/t_\uB4F1\uB85D", // Hatred of the Sun, Moon and Stars
  462: "effect/priest_resurrection", // Kaizel
  464: "effect/t_\uCE58\uC789", // Kaupe
  465: "effect/t_\uB9C8\uBC95\uBC18\uC0AC", // Kaite
  471: "effect/t_\uACF5\uACA9\uB825", // Eske
  472: "effect/t_\uBC29\uC5B4\uD615", // Eska
  482: "effect/\uB9C8\uBC95\uB825 \uC99D\uD3ED", // Double Casting
  487: "effect/ac_concentration", // Longing for Freedom
  489: "effect/priest_slowpoison", // Tarot Card of Fate
  493: "effect/t_\uD53C\uB9C1", // Taekwon Mission
}

test("a skill has the sound of the original client", () => {
  for (const [skill, sound] of Object.entries(heard)) assert.equal(skillLook(Number(skill))?.sound, sound, `skill ${skill}`)
})

test("Bio Explosion looks like the Self Destruction of a monster", () => {
  assert.deepEqual(skillLook(8016), skillLook(173))
})
