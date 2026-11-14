// A player's look (job, sex, hairstyle and what they wear) and the sprite files that draw it. Shared by
// the world renderer and the 2D portraits of the character screen and the Equipment window.

// Sprite files are named with the Korean words for male and female; escapes keep this source free of Korean text.
const genderMark = { male: String.fromCodePoint(0xb0a8), female: String.fromCodePoint(0xc5ec) }

export const genderOf = sex => (sex === "Female" || sex === 0 ? "female" : "male")

// A player's look from a character list entry or an entity packet.
export const lookOf = (source, sex) => ({
  job: source.job, sex, hair: source.hair, weapon: source.weapon ?? 0, shield: source.shield ?? 0,
  headTop: source.headTop ?? 0, headMid: source.headMid ?? 0, headBottom: source.headBottom ?? 0, robe: source.robe ?? 0,
})

// Sprite paths (relative to data/sprite/, without extension) by part, each a list of files to try in order.
export async function lookSprites(locale, look) {
  const gender = genderOf(look.sex)
  const entry = locale.job(look.job)
  const body = entry?.bodySprite?.[gender]
  const headFolder = entry?.headFolder?.[gender]
  await locale.prepareItems([look.weapon, look.shield].filter(id => id > 0)).catch(() => {})
  return {
    body: body ? [body] : [],
    head: headFolder ? [`${headFolder}/${look.hair || 1}_${genderMark[gender]}`] : [],
    ...locale.equipmentSprites(look, gender),
  }
}
