// Damage numbers as the original client draws them: the install's own digit and word pictures (data/sprite/<effect>/<number>.spr,
// msg.spr and msg.act), each pixel multiplied by the kind's colour, moving as a plain function of the time since they appeared.
//
// The values were measured in the original client itself (the kRO client of 2025-06-04 against a local rAthena, filmed at 20 to 60
// frames a second and read frame by frame), with a Poring beside each number as the ruler: its sprite is 31 pixels tall, so its
// height on the screen says how many screen pixels one sprite pixel takes at that zoom. That client is newer than the pre-renewal
// era's; nothing older could be checked this way. Some values come from msg.act itself and say so. Lengths are in sprite pixels and
// placed in the world like a sprite (1/35 of a cell each, sprites.mjs), so the numbers grow and shrink with the camera as the
// characters do. Time is counted in the original client's 24 ms ticks. Two values are chosen by eye for Bifrost and say so: hit
// numbers rest at 1.5 times their picture (the original's nearer 1) and digits stand 9 of the picture's pixels apart. Not yet
// measured: the drift with the camera turned.
import { spritePixelSize } from "./sprites.mjs"

/** The original client's tick, in milliseconds. */
export const TICK = 24

/** How many ticks each kind is shown. LUCKY!! lasts as long as msg.act plays it. */
export const LASTS = {
  // A hit is gone about 1.86 seconds in, well below where it began (a critical on a Poring, filmed in the original client and
  // followed frame by frame: still half there 1.3 seconds in, 95 pixels under the Poring's feet).
  hit: 78,
  // The last running total stays whole 2.3 seconds, then fades out in a quarter of a second.
  total: 106,
  // Healing stays whole about a second, then fades out, gone about 2.8 seconds in.
  heal: 117,
  // A Miss fades evenly and is gone about 1.75 seconds in.
  miss: 72,
}

/**
 * How many milliseconds apart the `shown` hits of one blow appear. Two hits (Double Attack) are 192 ms apart whatever the attack
 * speed, as measured (167 to 216 ms, about 195 on average). Blows of more hits come 200 ms apart: Cold Bolt 10 on a Poring, filmed
 * in the original client, brought its running total up ten times exactly 0.2 seconds apart, as Sonic Blow's counts do.
 */
export const hitPace = shown => (shown === 2 ? 192 : 200)
/** At most this many hits of one blow are shown. */
export const MOST_HITS = 10

// Map steps for the sprite directions S, SW, W, NW, N, NE, E, SE, as actor.mjs keeps them (x east, y north).
const STEPS = [[0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1]]

/**
 * Which way along the ground a hit drifts, as a world vector ([east, 0, south], the scene's axes): east when the one hit faces
 * south-west, west, north-west or north, west when it faces south, south-east, east or north-east. Filmed in the original client
 * going round a Poring that turns to its attacker, and with the player hit from the west while facing west (numbers went right)
 * and east (left): the facing of the one hit decides, not where the attacker stands.
 */
export function driftOf(direction) {
  const turn = ((direction ?? 0) % 8 + 8) % 8
  return [turn >= 1 && turn <= 4 ? 1 : -1, 0, 0]
}

/**
 * How much faster than its throw a hit climbs, in sprite pixels a tick, by the facing of the one hit. Facing south, south-west or
 * south-east (struck from below on the screen) it climbs nearly twice as high, peaking about 215 pixels up 0.8 seconds in where
 * the others peak about 115 up at 0.6 (screen pixels, in the same run round a Poring); facing north, north-west or north-east it
 * barely differs, ending about 20 pixels lower by 1.3 seconds.
 */
export function liftOf(direction) {
  const [, y] = STEPS[((direction ?? 0) % 8 + 8) % 8]
  return y < 0 ? 2.4 : y > 0 ? -0.3 : 0
}

/**
 * Where a number is, how large and how faint, `ticks` after it appeared: `x` and `y` in sprite pixels (y up) from the feet of the
 * one it belongs to, `size` times its picture, `seen` from 0 to 1, and for a critical its `star` { size, seen, x, y }, x and y its
 * offset in the star picture's own pixels (y down the screen).
 */
export function poseOf(way, ticks, { critical = false, lift = 0 } = {}) {
  if (way === "hit") {
    const pose = {
      // Drifts sideways along the ground (driftOf) at a steady 1.4 pixels a tick, little beside its climb, so the two hits of a
      // Double Attack stay together and its fall looks nearly straight down (Double Attack from the south, filmed in the original
      // client and measured against the Poring).
      x: 1.4 * ticks,
      // Pops in centred about 14 pixels over the feet of the one hit, low on its body, whatever its size, and is thrown up at 7.45
      // pixels a tick, slowing evenly by 0.3: highest about 93 pixels higher 0.6 seconds in, a brief hang, then a fall that keeps
      // speeding up, about 58 pixels under the feet by 1.4 seconds. A critical on a Poring filmed in the original client and
      // followed frame by frame, measured against the Poring (its sprite 31 pixels tall); the flight and the shrink start
      // together.
      y: 14 + 7.45 * ticks - 0.149 * ticks * ticks,
      // A hit on one facing south also travels away from the camera along the ground, so it climbs faster on the screen; one
      // facing north comes a little towards it (liftOf, in pixels a tick as seen at the camera's usual tilt).
      away: lift * ticks,
      // About 4.5 times its picture at first, 0.21 smaller a tick, resting at 1.5 times by about 0.35 seconds. The same film rests it
      // nearer its picture's size; 1.5 is chosen by eye for Bifrost, to read beside its sprites and fill a critical's star.
      size: Math.max(4.5 - 0.21 * ticks, 1.5),
      // Stays nearly whole, then goes ever faster: 0.97 at 0.2 seconds, 0.86 at 0.7, 0.71 at 1.0, 0.51 at 1.3 in the same film.
      seen: fading(ticks, LASTS.hit),
    }
    // A critical's star stands behind the number, 3 of its own pixels higher, as every frame of msg.act's action 2 places it, so
    // the number sits a little low in the star as the original client's settled criticals show. It is 1.72 times as wide as its
    // digits at first (2.76 times its picture) and rests about 6 times as tall as them (5.1 and 6.8 in two of the original's
    // two-digit criticals), fading with them. It swings side to side as that action steps it, a step every 48 ms (twice the act's
    // pace): in the same film it stands 30 pixels left of the digits, then 32 right, then 24 left.
    if (critical) {
      const size = Math.max(2.76 - 0.13 * ticks, 0.95)
      pose.star = { size, seen: pose.seen, x: STAR_SWING[Math.min(STAR_SWING.length - 1, Math.floor((ticks * TICK) / 48))], y: -3 }
    }
    return pose
  }
  if (way === "total") {
    // Over the one hit, about 127 pixels over its feet, below the top of its hits' climb so they rise past it (Double Attack from
    // the south, filmed in the original client: the total about 140 screen pixels over the Poring's feet, its sprite 31 pixels
    // tall drawn about 34). Each count appears at half its picture's size and grows evenly to 3 times within 4 ticks, then holds;
    // the last one rises slowly, 0.49 pixels a tick, stays whole 96 ticks and fades out in 10.
    return { x: 0, y: 127 + 0.49 * ticks, size: Math.min(0.5 + 0.62 * ticks, 3), seen: Math.max(0, Math.min(1, 1 - (ticks - 96) / 10)) }
  }
  if (way === "heal") {
    // About 67 pixels over the feet, at about 4.5 times its picture, shrinking evenly to its picture's size in 0.4 seconds as a hit
    // does, and rising straight up at a steady 0.83 pixels a tick, never sideways; whole for 42 ticks, then fading evenly (Heal on
    // oneself, filmed in the original client and measured against a Poring beside).
    return { x: 0, y: 67 + 0.83 * ticks, size: Math.max(4.5 - 0.21 * ticks, 1), seen: Math.max(0, Math.min(1, (LASTS.heal - ticks) / (LASTS.heal - 42))) }
  }
  // Miss: small, 0.6 times its picture (msg.spr's 49 by 16), as msg.act's action 0 draws it, about 62 pixels over the feet of the
  // one who swung, rising straight up at a steady 2.4 pixels a tick and fading evenly (a Baphomet and its minions missing a
  // player, filmed in the original client, measured against a Poring beside).
  return { x: 0, y: 62 + 2.4 * ticks, size: 0.6, seen: Math.max(0, 1 - ticks / LASTS.miss) }
}

// How much of a picture shows `ticks` in, fading out by `lasts`: nearly all at first, then ever faster, as the original's numbers
// fade (1 less the square of the share of that time gone).
const fading = (ticks, lasts) => Math.max(0, 1 - (ticks / lasts) ** 2)

// The world's up and north ([east, up, south], the scene's axes), and how much of a length along each the screen shows at the
// camera's usual tilt, 50 degrees down (camera.mjs): straight up shows by the cosine, along the ground by the sine.
const WORLD_UP = [0, 1, 0], NORTH = [0, 0, -1]
const RISE_SEEN = Math.cos((50 * Math.PI) / 180), GROUND_SEEN = Math.sin((50 * Math.PI) / 180)

// msg.act's action 2, the star behind a critical: its offsets in the star's own pixels, settling after 15 steps.
const STAR_SWING = [0, -10, 10, -8, 8, -6, 6, -4, 4, -2, 2, -1, 1, 0, 0]

/**
 * What the white pictures are multiplied by, 0xrrggbb. White dealt, red taken, yellow for a critical and for a total, green for
 * healing, blue for SP (all seen in the original client). The star is its own red picture at about two thirds:
 * msg.spr's star averages (221, 91, 65) and the client draws it about (140, 62, 40). Miss is red when the player's blow misses,
 * white when something misses the player.
 */
export const COLOURS = { dealt: 0xffffff, taken: 0xff0000, critical: 0xffff00, total: 0xffff00, heal: 0x00ff00, mana: 0x0000ff, star: 0xaaaaaa, missedThem: 0xff0000, missedYou: 0xffffff, word: 0xffffff }

/** A number's digits stand this many of the picture's pixels apart, their outlines clear of each other: chosen by eye for Bifrost. */
export const PITCH = 9

// msg.spr's pictures: 0 Miss, 1 Guard, 2 Critical!!, 3 the star behind a critical, 4 the bubble behind a lucky dodge, 5 LUCKY!!.
const WORDS = { miss: 0, star: 3 }
// msg.act's action for a lucky dodge: the bubble pops up, LUCKY!! grows over it, both hold, then shrink and fade where they are.
const LUCKY_ACTION = 3
const FOLDER = "data/sprite/\uc774\ud329\ud2b8/", DIGITS = "\uc22b\uc790"

// A page in a hidden tab draws no frames, so its numbers would only pile up until the player comes back.
const unseen = () => globalThis.document?.hidden === true

/** Draws the numbers on the scene's label layer, over the world. */
export class DamageNumbers {
  constructor(assets, layer) {
    this.assets = assets
    this.layer = layer
    this.shown = []
    this.tinted = new Map()
    // Crisp pictures that have left the screen, the one that left longest ago first, to be shown again (#face).
    this.spare = []
    this.crisp = true
    // The three layers the numbers stand in, made with the first one (#add).
    this.stars = undefined
    this.digits = undefined
    this.totals = undefined
  }

  /**
   * Whether the pictures keep crisp pixels when drawn larger, as the sprites do with the Options window's Sharp switch. Crisp
   * pictures are first made CRISP times larger with whole pixels, then drawn smoothly at their size: every pixel stays square
   * at any size in between, where whole pixels alone would come out uneven. It takes effect for the numbers that come next.
   */
  set sharp(value) {
    this.crisp = Boolean(value)
    if (!this.crisp) this.spare = []
  }

  /**
   * Reads the pictures from the install; resolves to false when it lacks them (the scene then keeps its plain text). When they
   * only failed to arrive, the next call (the next map) asks for them again.
   */
  load() {
    this.loading ??= (async () => {
      const [{ parseSpr }, { parseAct }, digits, words, act] = await Promise.all([
        import("../formats/spr.mjs"), import("../formats/act.mjs"),
        ...[`${DIGITS}.spr`, "msg.spr", "msg.act"].map(file => this.assets.bytes(FOLDER + file)),
      ]).catch(error => {
        this.loading = undefined
        throw error
      })
      this.pictures = { digits: parseSpr(digits).frames, words: parseSpr(words).frames, lucky: parseAct(act).actions[LUCKY_ACTION] }
      return true
    })().catch(error => {
      console.warn("The damage pictures could not be read; numbers stay plain text.", error)
      return false
    })
    return this.loading
  }

  get ready() { return Boolean(this.pictures) }

  /**
   * A hit on `actor`: `colour` a key of COLOURS, `facing` the sprite direction the one hit faces. The number travels from where it
   * appeared, as the original's do, whatever the one hit does next.
   */
  hit(actor, value, colour, critical, now, place, facing = actor.direction) {
    if (unseen()) return
    const faces = [this.#number(value, colour)]
    if (critical) faces.unshift(this.#word(WORDS.star, COLOURS.star))
    this.#add({ way: "hit", faces, critical, drift: driftOf(facing), lift: liftOf(facing), start: now, anchor: place(actor, now) })
  }

  /** A running total over `actor`, replacing the one before it. */
  total(actor, value, now, place) {
    if (unseen()) return
    for (const each of this.shown) if (each.way === "total" && each.owner === actor) each.ends = Math.min(each.ends, now)
    this.#add({ way: "total", faces: [this.#number(value, "total")], owner: actor, start: now, anchor: place(actor, now) })
  }

  /** Healing over `actor`, which follows them across the ground as they move, as the original's does; its height stays its own. */
  heal(actor, value, mana, now, place) {
    if (unseen()) return
    this.#add({ way: "heal", faces: [this.#number(value, mana ? "mana" : "heal")], start: now, anchor: place(actor, now), follow: at => place(actor, at) })
  }

  /** A Miss over the one who swung: red for the player's own miss, white for one at the player. */
  miss(swinger, byPlayer, now, place) {
    if (unseen()) return
    this.#add({ way: "miss", faces: [this.#word(WORDS.miss, COLOURS[byPlayer ? "missedThem" : "missedYou"])], start: now, anchor: place(swinger, now) })
  }

  /** LUCKY!! over the head of the one who dodged, played from msg.act where it is. */
  lucky(actor, now, head) {
    if (unseen()) return
    const { lucky } = this.pictures
    const indices = [...new Set(lucky.frames.flatMap(frame => frame.layers.map(layer => layer.sprIndex)))]
    const faces = indices.map(index => {
      const face = this.#word(index, COLOURS.word)
      face.dataset.index = index
      return face
    })
    this.#add({ way: "lucky", faces, start: now, anchor: head(actor, now), ends: now + lucky.frames.length * lucky.interval })
  }

  /** Places every number for this frame; `project(point)` gives CSS pixels on the canvas, `up` and `right` the camera's axes. */
  update(now, project, up, right) {
    this.shown = this.shown.filter(each => {
      if (now >= each.ends) { this.#remove(each); return false }
      const ticks = Math.max(0, (now - each.start) / TICK)
      if (each.follow) {
        const [x, , z] = each.follow(now) ?? each.anchor
        each.anchor = [x, each.anchor[1], z]
      }
      // `x` is along the ground for a hit (driftOf), across the screen otherwise; `y` straight up in the world and `away` along the
      // ground away from the usual camera, as the original moves its numbers, each scaled so that at the camera's usual tilt they
      // look as measured on the screen: tilting the camera then stretches or shortens the arc as it does in the original.
      const at = (x, y, away = 0) => project(each.anchor.map((value, axis) =>
        value + ((each.drift ?? right)[axis] * x + WORLD_UP[axis] * (y / RISE_SEEN) + NORTH[axis] * (away / GROUND_SEEN)) * spritePixelSize))
      // The sprites' scale here is measured along the camera's own up, as the sprites stand, whatever the tilt.
      const base = at(0, 0), above = project(each.anchor.map((value, axis) => value + up[axis] * 10 * spritePixelSize))
      for (const node of each.nodes) node.hidden = !base || !above
      if (!base || !above) return true
      // CSS pixels one sprite pixel takes here, so the pictures keep the sprites' scale at any zoom.
      const art = Math.hypot(above.x - base.x, above.y - base.y) / 10
      if (each.way === "lucky") {
        const frame = this.pictures.lucky.frames[Math.floor((now - each.start) / this.pictures.lucky.interval)]
        for (const face of each.faces) {
          const layer = frame?.layers.find(one => one.sprIndex === Number(face.dataset.index))
          face.hidden = !layer
          if (layer) {
            place(face, base.x + layer.x * art, base.y + layer.y * art, layer.scaleX * art, layer)
            face.style.opacity = String(layer.color[3] / 255)
          }
        }
        return true
      }
      const pose = poseOf(each.way, ticks, each)
      const point = at(pose.x, pose.y, pose.away)
      const [first, second] = each.faces
      // Crisp numbers that have settled take a whole number of screen pixels for each of their pixels, so at a zoom where the
      // sprites are drawn pixel for pixel they are too. Miss stays smaller than its picture, as msg.act draws it.
      const rest = each.way === "miss" ? undefined : poseOf(each.way, 1e4, each)
      const settled = (size, resting) => (this.crisp && size === resting ? wholePixels(size * art) : size * art)
      if (each.critical && pose.star) {
        // The star keeps its measured size beside its digits: once the digits are rounded to whole pixels, it follows them.
        const digitScale = settled(pose.size, rest?.size)
        const starScale = digitScale === pose.size * art ? pose.star.size * art : digitScale * (pose.star.size / pose.size)
        place(first, point.x + pose.star.x * starScale, point.y + pose.star.y * starScale, starScale); first.style.opacity = String(pose.star.seen)
        place(second, point.x, point.y, digitScale); second.style.opacity = String(pose.seen)
      } else {
        place(first, point.x, point.y, settled(pose.size, rest?.size)); first.style.opacity = String(pose.seen)
      }
      return true
    })
  }

  clear() {
    for (const each of this.shown) this.#remove(each)
    this.shown = []
  }

  /** Lets go of every picture kept: the browser may have emptied them when it took the graphics card away. */
  restore() {
    this.tinted.clear()
    this.spare = []
    this.small = undefined
  }

  #remove({ nodes, faces }) {
    for (const node of nodes) node.remove()
    if (this.crisp) this.spare.push(...faces.filter(face => face.times))
    this.spare.splice(0, this.spare.length - SPARE)
  }

  #add(entry) {
    // Three layers, as the original stacks them: every critical's star at the bottom, the hits over the stars, and the running
    // totals over the hits.
    const layer = () => Object.assign(document.createElement("div"), { className: "damage" })
    const node = layer(), star = entry.critical ? layer() : undefined
    if (star) star.append(entry.faces[0])
    node.append(...entry.faces.slice(star ? 1 : 0))
    this.stars ??= layer()
    this.digits ??= layer()
    this.totals ??= layer()
    if (star) this.stars.append(star)
    ;(entry.way === "total" ? this.totals : this.digits).append(node)
    // Kept last in the label layer, so the numbers stay over name tags made after them.
    if (this.layer.lastElementChild !== this.totals) this.layer.append(this.stars, this.digits, this.totals)
    entry.nodes = star ? [star, node] : [node]
    entry.ends ??= entry.start + LASTS[entry.way] * TICK
    this.shown.push(entry)
  }

  // One picture times a colour, as the game's renderer multiplies a sprite by its colour.
  #tint(picture, colour) {
    if (!this.tinted.has(picture)) this.tinted.set(picture, new Map())
    const kept = this.tinted.get(picture)
    if (!kept.has(colour)) {
      const { width, height, rgba } = picture
      const image = new ImageData(width, height)
      const times = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255]
      for (let index = 0; index < rgba.length; index += 4) {
        for (let channel = 0; channel < 3; channel++) image.data[index + channel] = Math.round(rgba[index + channel] * times[channel] / 255)
        image.data[index + 3] = rgba[index + 3]
      }
      const canvas = Object.assign(document.createElement("canvas"), { width, height })
      canvas.getContext("2d").putImageData(image, 0, 0)
      kept.set(colour, canvas)
    }
    return kept.get(colour)
  }

  // A whole number in a colour, its digits PITCH apart. No comma, minus or plus: the game has none.
  #number(value, colour) {
    const digits = String(Math.max(0, Math.floor(value)))
    const pictures = digits.split("").map(each => this.#tint(this.pictures.digits[Number(each)], COLOURS[colour]))
    const high = Math.max(...pictures.map(each => each.height)), widest = Math.max(...pictures.map(each => each.width))
    return this.#face(`${digits} ${colour}`, PITCH * (pictures.length - 1) + widest, high, pen => {
      pictures.forEach((each, index) => pen.drawImage(each, Math.round(widest / 2 + index * PITCH - each.width / 2), (high - each.height) >> 1))
    })
  }

  #word(index, colour) {
    const picture = this.#tint(this.pictures.words[index], colour)
    return this.#face(`word ${index} ${colour}`, picture.width, picture.height, pen => pen.drawImage(picture, 0, 0))
  }

  // A canvas with the picture that `paint(pen)` draws, made CRISP times larger with whole pixels when the numbers are crisp;
  // `times` says how many, for place(). The larger ones take a few hundred kilobytes each and a siege shows dozens a second,
  // so those that have left the screen are used again: as they are for the same `key`, painted over for another of their size.
  #face(key, width, height, paint) {
    const canvas = (wide, high) => Object.assign(document.createElement("canvas"), { width: wide, height: high })
    if (!this.crisp) {
      const plain = canvas(width, height)
      paint(plain.getContext("2d"))
      return plain
    }
    const take = fits => {
      const index = this.spare.findIndex(fits)
      return index < 0 ? undefined : this.spare.splice(index, 1)[0]
    }
    let face = take(each => each.key === key)
    if (!face) {
      this.small ??= canvas(width, height)
      Object.assign(this.small, { width, height }) // a canvas is emptied when its size is set
      paint(this.small.getContext("2d"))
      face = take(each => each.width === width * CRISP && each.height === height * CRISP) ?? canvas(width * CRISP, height * CRISP)
      const pen = face.getContext("2d")
      pen.imageSmoothingEnabled = false
      pen.clearRect(0, 0, face.width, face.height)
      pen.drawImage(this.small, 0, 0, face.width, face.height)
    }
    return Object.assign(face, { times: CRISP, key, hidden: false })
  }
}

// How many times larger crisp pictures are made before they are drawn smoothly at their size: more screen pixels than a picture
// pixel ever takes when a number pops in at the default zoom, so there they are only ever shrunk.
const CRISP = 12

// How many of them are kept after they have left the screen, about 12 MB.
const SPARE = 24

// CSS pixels per picture pixel rounded to a whole number of the screen's own pixels, at least one.
export const wholePixels = scale => Math.max(1, Math.round(scale * devicePixelRatio)) / devicePixelRatio

// A picture centred on a point of the screen, `scale` CSS pixels per picture pixel, in whole device pixels. An act layer's own height
// scale, mirroring and turn are kept (msg.act's LUCKY!!); a number has none.
function place(canvas, x, y, scale, { scaleX = 1, scaleY = scaleX, mirrored = false, rotation = 0 } = {}) {
  const times = canvas.times ?? 1
  const wide = (canvas.width / times) * scale, high = (canvas.height / times) * scale * (scaleY / scaleX)
  const whole = value => Math.round(value * devicePixelRatio) / devicePixelRatio
  canvas.style.width = `${wide}px`
  canvas.style.height = `${high}px`
  const turn = rotation ? ` rotate(${rotation}deg)` : ""
  canvas.style.transform = `translate(${whole(x - wide / 2)}px, ${whole(y - high / 2)}px)${turn}${mirrored ? " scaleX(-1)" : ""}`
}
