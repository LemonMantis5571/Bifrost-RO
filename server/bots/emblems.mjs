// The emblems of Bifrost's four bot guilds (server/bots/guilds.mjs), so their members can be told apart in the
// world as player guilds are. These pictures are Bifrost's own: a 24 by 24 shield in the guild's colours with its
// sign (an owl, a snowflake, a sun, a crown), sent as the master's emblem with CZ_REGISTER_GUILD_EMBLEM_IMG. rAthena
// takes a zlib-packed bitmap and refuses one that is more than emblem_transparency_limit percent see-through (80 in
// conf/inter_athena.conf, clif_validate_emblem in clif.cpp); the shield covers about two thirds of it.
import { deflateSync } from "node:zlib"
import { encodeEmblemBitmap } from "../../client/guild-emblems.mjs"

const size = 24

// Each sign is 12 by 12 cells, drawn in the middle of the shield.
const signs = [
  [ // Amber Owls: an owl's face
    ".##......##.",
    ".###....###.",
    ".##########.",
    "##..####..##",
    "#.##.##.##.#",
    "#.##.##.##.#",
    "##..#..#..##",
    ".####..####.",
    "..###..###..",
    "...######...",
    "....####....",
    ".....##.....",
  ],
  [ // Frost Hounds: a snowflake
    ".....##.....",
    "..#..##..#..",
    "...#.##.#...",
    "....####....",
    ".#..####..#.",
    "############",
    "############",
    ".#..####..#.",
    "....####....",
    "...#.##.#...",
    "..#..##..#..",
    ".....##.....",
  ],
  [ // Sunlit Vale: a sun
    ".....##.....",
    ".#...##...#.",
    "..#......#..",
    "....####....",
    "...######...",
    "##.######.##",
    "##.######.##",
    "...######...",
    "....####....",
    "..#......#..",
    ".#...##...#.",
    ".....##.....",
  ],
  [ // Winter Court: a crown
    "............",
    "#....##....#",
    "##...##...##",
    "###.####.###",
    "############",
    "############",
    "############",
    "#.##.##.##.#",
    "############",
    "############",
    "............",
    "............",
  ],
]

// [border, field, sign] for each seat, in the order of the banners in guilds.mjs.
const colours = [
  [[0x5a, 0x2e, 0x08], [0xc8, 0x73, 0x1e], [0xff, 0xf1, 0xc4]],
  [[0x0f, 0x2a, 0x4d], [0x2f, 0x6f, 0xb5], [0xe8, 0xf6, 0xff]],
  [[0x18, 0x3d, 0x16], [0x3f, 0x8a, 0x3a], [0xff, 0xd8, 0x4a]],
  [[0x22, 0x15, 0x40], [0x5a, 0x3f, 0x8f], [0xf2, 0xf2, 0xff]],
]

// How far the shield reaches either side of the middle on row y: straight sides, then a point at the bottom.
function shieldHalf(y) {
  if (y < 1 || y > 22) return 0
  if (y < 14) return 10.5
  return Math.max(0, 10.5 - (y - 13) * 1.2)
}

/** The emblem of the bot guild in this seat, as a picture: { width, height, rgba }, top-down. */
export function botEmblem(seat) {
  const sign = signs[seat % signs.length]
  const [border, field, mark] = colours[seat % colours.length]
  const rgba = new Uint8Array(size * size * 4)
  const inside = (x, y) => Math.abs(x + 0.5 - size / 2) < shieldHalf(y)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)
      const cell = sign[y - 5]?.[x - 6]
      const colour = edge ? border : cell === "#" ? mark : field
      rgba.set([...colour, 255], (y * size + x) * 4)
    }
  }
  return { width: size, height: size, rgba }
}

/** The emblem of the bot guild in this seat, packed as rAthena takes it. */
export const packedBotEmblem = seat => new Uint8Array(deflateSync(encodeEmblemBitmap(botEmblem(seat))))
