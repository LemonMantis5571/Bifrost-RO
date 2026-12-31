// Which music plays on which map. The client's own table (data/mp3nametable.txt) has one line per map:
//
//   prontera.rsw#bgm\\08.mp3#
//
// Lines that start with // are comments. Only tracks the installation really has are kept, so the browser
// never asks for a file that is not there.

/** Map name (lower case, no extension) -> track path as the web server serves it ("bgm/08.mp3"). */
export function parseMusicTable(text) {
  const tracks = {}
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("//")) continue
    const [map, track] = line.split("#")
    const name = map?.trim().toLowerCase().replace(/[.]rsw$/, "")
    const file = track?.trim().toLowerCase().replaceAll("\\", "/").replace(/[/]+/g, "/")
    if (name && /^[a-z0-9_@-]+$/.test(name) && /^bgm[/][a-z0-9_ -]+[.]mp3$/.test(file ?? "")) tracks[name] = file
  }
  return tracks
}

/**
 * The sound table of the locale: `music` by map and the `title` track of the sign-in screen.
 * @param {{ read(name: string): Promise<Uint8Array|undefined>, catalog: { hasAsset(name: string): boolean },
 *   log?: (message: string) => void }} options
 */
export async function buildSound({ read, catalog, log = (..._) => {} }) {
  const bytes = await read("data/mp3nametable.txt")
  if (!bytes) log("The client has no music table (data/mp3nametable.txt); maps will have no music.")
  // The table's comments are Korean, its entries plain ASCII, so a single-byte reading is enough.
  const listed = bytes ? parseMusicTable(Buffer.from(bytes).toString("latin1")) : {}
  const music = Object.fromEntries(Object.entries(listed).filter(([, track]) => catalog.hasAsset(track)))
  const missing = Object.keys(listed).length - Object.keys(music).length
  if (missing) log(`${missing} maps name a music track the installation does not have.`)
  const title = "bgm/01.mp3"
  return { music, title: catalog.hasAsset(title) ? title : null }
}
