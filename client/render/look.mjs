// A player's look (job, sex, hairstyle and what they wear) and the sprite files that draw it. Shared by
// the world renderer and the 2D portraits of the character screen and the Equipment window.

// Sprite files are named with the Korean words for male and female; escapes keep this source free of Korean text.
const genderMark = { male: String.fromCodePoint(0xb0a8), female: String.fromCodePoint(0xc5ec) }

export const genderOf = sex => (sex === "Female" || sex === 0 ? "female" : "male")

// A player's look from a character list entry or an entity packet.
export const lookOf = (source, sex) => ({
  job: source.job, sex, hair: source.hair, weapon: source.weapon ?? 0, shield: source.shield ?? 0,
  headTop: source.headTop ?? 0, headMid: source.headMid ?? 0, headBottom: source.headBottom ?? 0, robe: source.robe ?? 0,
  hairColor: source.hairColor ?? 0, clothesColor: source.clothesColor ?? 0,
})

// Dyed hair and clothes are the same sprites drawn with another palette. The palette folders and the hair
// files are named in Korean ("head" and "body"), spelled with code points.
const paletteFolder = { head: String.fromCodePoint(0xba38, 0xb9ac), body: String.fromCodePoint(0xbab8) }

/**
 * The palette files that recolour a look's head and body, by part; a part in its own colours has none.
 * An installation that lacks a palette, or keeps it unreadable, shows that part in its own colours.
 */
export function lookPalettes(locale, look) {
  const gender = genderOf(look.sex)
  const palettes = {}
  if (look.hairColor > 0) {
    palettes.head = `data/palette/${paletteFolder.head}/${paletteFolder.head}${look.hair || 1}_${genderMark[gender]}_${look.hairColor}.pal`
  }
  const body = locale.job(look.job)?.bodySprite?.[gender]
  if (look.clothesColor > 0 && body) {
    // The body sprite's own file name ("<job>_<sex>") with the colour's number after it.
    palettes.body = `data/palette/${paletteFolder.body}/${body.slice(body.lastIndexOf("/") + 1)}_${look.clothesColor}.pal`
  }
  return palettes
}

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

// The cart a merchant pushes (rAthena's SC_PUSH_CART, its first value the cart type), as the original client
// names its sprites in data/sprite/<effect>: carts 1 to 5 are <cart>, <cart>1 ... <cart>4, and carts 6 to 9 are
// <cart>5 to <cart>8. A baby merchant pushes carts 1 to 5 with its own frame offsets (<baby><cart>... act files
// over the same pictures) and carts 6 to 9 with pictures of its own (<cart>5<baby> ...). A Super Novice pushes
// a cart of its own whatever the type (<supernovice><cart>, and <baby><supernovice><cart> for a Super Baby).
// The folder and file names are Korean ("effect", "cart", "baby", "Super Novice"), spelled with code points.
const effectFolder = String.fromCodePoint(0xc774, 0xd329, 0xd2b8)
const cartName = String.fromCodePoint(0xc190, 0xc218, 0xb808)
const babyName = String.fromCodePoint(0xbca0, 0xc774, 0xbe44)
const superNoviceName = String.fromCodePoint(0xc288, 0xb178)
// Baby Merchant, Baby Blacksmith and Baby Alchemist (rAthena's e_job).
const babyMerchants = new Set([4028, 4033, 4041])
const superNovice = 23
const superBaby = 4045

/** The sprite (and, for a baby's cart, the act file) of cart `type`, relative to data/sprite/; none for 0. */
export function cartSprite(type, job) {
  if (!(type >= 1 && type <= 9)) return undefined
  const ownCart = `${effectFolder}/${superNoviceName}${cartName}`
  if (job === superNovice) return { sprite: ownCart }
  if (job === superBaby) return { sprite: ownCart, act: `${effectFolder}/${babyName}${superNoviceName}${cartName}` }
  const name = `${cartName}${type > 1 ? type - 1 : ""}`
  const sprite = `${effectFolder}/${name}`
  if (!babyMerchants.has(job)) return { sprite }
  return type <= 5 ? { sprite, act: `${effectFolder}/${babyName}${name}` } : { sprite: `${sprite}${babyName}` }
}
