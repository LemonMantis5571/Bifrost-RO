// Damage numbers' motion (render/damage.mjs) against what was measured in the original client: where a number is, how large and
// how faint at a given tick, which way it drifts, and how long each kind lasts.
import assert from "node:assert/strict"
import test from "node:test"
import { DamageNumbers, LASTS, PITCH, TICK, driftOf, hitPace, liftOf, poseOf, wholePixels } from "../render/damage.mjs"

const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not within ${within} of ${expected}`)

test("a hit pops in large over the target and shrinks to rest by about 0.4 seconds, flying all the while", () => {
  const first = poseOf("hit", 0)
  assert.equal(first.size, 4.5)
  assert.equal(first.y, 14)
  assert.equal(first.x, 0)
  near(poseOf("hit", 400 / TICK).size, 1.5, 0.05, "size at 0.4 s")
  assert.equal(poseOf("hit", 30).size, 1.5)
  assert.equal(poseOf("hit", 30, { critical: true }).size, 1.5)
  // Already rising while it shrinks.
  assert.ok(poseOf("hit", 5).y > first.y + 30)
})

test("a hit pops in about 14 pixels over the feet and climbs about 93 more, peaking 0.6 seconds in, then falls ever faster", () => {
  let top = 0, at = 0
  for (let tick = 0; tick < LASTS.hit; tick += 0.25) {
    const { y } = poseOf("hit", tick)
    if (y > top) [top, at] = [y, tick]
  }
  near(top - 14, 93, 3, "rise")
  near(at * TICK, 600, 30, "peak time")
  near(poseOf("hit", 1400 / TICK).y, -58, 6, "under the feet by 1.4 s")
  near(poseOf("hit", 2 * at).y, 14, 3, "back at the start height")
})

test("a hit stays nearly whole, then fades ever faster, still half there at 1.3 seconds and gone about 1.86 seconds in", () => {
  assert.equal(poseOf("hit", 0).seen, 1)
  near(poseOf("hit", 700 / TICK).seen, 0.86, 0.02, "at 0.7 s")
  near(poseOf("hit", 1000 / TICK).seen, 0.71, 0.02, "at 1.0 s")
  near(poseOf("hit", 1300 / TICK).seen, 0.51, 0.02, "at 1.3 s")
  near(LASTS.hit * TICK, 1860, 30, "life")
  assert.ok(poseOf("hit", 1400 / TICK).y < 0, "below the feet by then")
})

test("a hit drifts sideways by facing, and climbs nearly twice as high when the one hit faces south", () => {
  // Sprite directions: S, SW, W, NW, N, NE, E, SE; the world's axes are east, up, south.
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(direction => driftOf(direction)[0]), [-1, 1, 1, 1, 1, -1, -1, -1])
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(liftOf), [2.4, 2.4, 0, -0.3, -0.3, -0.3, 0, 2.4])
  const peak = lift => Math.max(...Array.from({ length: 80 }, (_, tick) => { const pose = poseOf("hit", tick, { lift }); return pose.y + pose.away }))
  near(peak(2.4) / peak(0), 1.75, 0.15, "the climb from the south against the side")
  near(poseOf("hit", 10).x, 14, 0.01, "a steady 1.4 a tick")
})

test("a critical's star starts at 2.76 times, swings as msg.act steps it every 48 ms, and fades with its digits", () => {
  const start = poseOf("hit", 0, { critical: true })
  assert.equal(start.size, 4.5)
  assert.deepEqual([start.star.size, start.star.x, start.star.y, start.star.seen], [2.76, 0, -3, 1])
  assert.deepEqual([0, 2, 4, 6, 60].map(tick => poseOf("hit", tick, { critical: true }).star.x), [0, -10, 10, -8, 0])
  near(poseOf("hit", 40, { critical: true }).star.size, 0.95, 1e-9, "star at rest")
  const late = poseOf("hit", 1300 / TICK, { critical: true })
  assert.equal(late.star.seen, late.seen, "the star fades with its digits, as long as they last")
  assert.equal(poseOf("hit", 0).star, undefined)
})

test("a running total grows from half size to full in 4 ticks, stays 2.3 seconds and fades in a quarter of one", () => {
  assert.equal(poseOf("total", 0).size, 0.5)
  near(poseOf("total", 4).size, 2.98, 1e-9, "full size")
  assert.equal(poseOf("total", 5).size, 3)
  assert.equal(poseOf("total", 96).seen, 1)
  assert.equal(poseOf("total", 106).seen, 0)
})

test("healing rises straight up, never sideways, stays whole about a second, and is gone about 2.8 seconds in", () => {
  for (const tick of [0, 20, 60]) assert.equal(poseOf("heal", tick).x, 0)
  assert.deepEqual([poseOf("heal", 0).size, poseOf("heal", 20).size], [4.5, 1])
  assert.equal(poseOf("heal", 40).seen, 1)
  near(LASTS.heal * TICK, 2800, 30, "life")
  assert.ok(poseOf("heal", 80).seen < 1 && poseOf("heal", 80).seen > 0)
})

test("a Miss is small and rises straight up at a steady pace", () => {
  assert.equal(poseOf("miss", 0).size, 0.6)
  near(poseOf("miss", 10).y - poseOf("miss", 0).y, 24, 1e-9, "rise")
  assert.equal(poseOf("miss", 10).x, 0)
})

test("two hits of one blow are 192 ms apart, more come 200 ms apart, and digits stand 9 of the picture's pixels apart", () => {
  assert.equal(hitPace(2), 192)
  assert.deepEqual([3, 5, 8, 10].map(hitPace), [200, 200, 200, 200])
  assert.equal(PITCH, 9)
})

test("a settled crisp number takes a whole number of screen pixels for each of its pixels", () => {
  globalThis.devicePixelRatio = 1.25
  // Resting at 1.5 times where the sprites are pixel for pixel (0.8 CSS pixels a sprite pixel at 1.25): 2 screen pixels each.
  assert.equal(wholePixels(1.5 * 0.8) * 1.25, 2)
  assert.equal(wholePixels(0.1) * 1.25, 1, "never less than one")
  delete globalThis.devicePixelRatio
})

// The numbers with stand-ins for the page's canvases, each of which remembers what was painted on it.
function numbers(t, assets) {
  const canvases = []
  const element = tag => {
    const made = {
      tag, style: {}, dataset: {}, hidden: false, painted: "", append() {}, remove() {},
      getContext: () => ({
        putImageData: image => { made.painted = `${image.width}x${image.height}:${image.data}` },
        clearRect: () => { made.painted = "" },
        drawImage: (from, x, y, width, height) => { made.painted += `[${from.painted} at ${x},${y} ${width}x${height}]` },
      }),
    }
    // Setting its size empties a canvas.
    for (const side of ["width", "height"]) {
      let value = 0
      Object.defineProperty(made, side, { get: () => value, set: size => { value = size; made.painted = "" }, enumerable: true })
    }
    if (tag === "canvas") canvases.push(made)
    return made
  }
  globalThis.document = { createElement: element }
  globalThis.ImageData = class { constructor(width, height) { Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) }) } }
  globalThis.devicePixelRatio = 1
  t.after(() => { for (const name of ["document", "ImageData", "devicePixelRatio"]) delete globalThis[name] })
  const damage = new DamageNumbers(assets, element("div"))
  const picture = (index, width = 2) => ({ width, height: 2, rgba: new Uint8Array(width * 8).fill(index + 1) })
  damage.pictures = { digits: Array.from({ length: 10 }, (_, index) => picture(index)), words: Array.from({ length: 6 }, (_, index) => picture(index + 20, 4)) }
  const target = { direction: 0 }
  return {
    damage, canvases,
    hit: (value, now, critical = false) => {
      damage.hit(target, value, critical ? "critical" : "dealt", critical, now, () => [0, 0, 0])
      return damage.shown.at(-1).faces
    },
    pass: now => damage.update(now, () => ({ x: 0, y: 0 }), [0, 1, 0], [1, 0, 0]),
  }
}

test("the large pictures of numbers that have left the screen are used again, painted as new ones would be", t => {
  const { damage, canvases, hit, pass } = numbers(t)
  const [first] = hit(123, 0)
  const [other] = hit(456, 0)
  assert.notEqual(first, other)
  const fresh = [first.painted, other.painted]
  assert.notEqual(...fresh)
  const [twin] = hit(123, 0)
  assert.ok(twin !== first && twin.painted === first.painted, "one still on the screen keeps its own")
  pass(5000)
  assert.equal(damage.shown.length, 0)
  const made = canvases.length
  for (let now = 5000; now < 200000; now += 5000) {
    const [star, digits] = hit(123, now, true)
    assert.notEqual(star, digits)
    assert.deepEqual([hit(123, now)[0].painted, hit(456, now)[0].painted], fresh)
    pass(now + 5000)
  }
  assert.ok(canvases.length - made < 10, `${canvases.length - made} canvases made for a hundred blows`)

  // Many different ones leave no more than a few behind.
  for (let value = 1; value < 200; value++) hit(value, 200000)
  damage.clear()
  assert.ok(damage.spare.length <= 24)
  // A browser that took the graphics card away may have emptied them.
  damage.restore()
  assert.equal(damage.spare.length, 0)
  assert.equal(hit(123, 300000)[0].painted, fresh[0])
})

test("smooth numbers keep pictures of their own", t => {
  const { damage, hit, pass } = numbers(t)
  damage.sharp = false
  const [first] = hit(123, 0)
  assert.deepEqual([first.width, first.times], [2 + 2 * PITCH, undefined])
  pass(5000)
  assert.notEqual(hit(123, 5000)[0], first)
  assert.equal(damage.spare.length, 0)
})

test("damage pictures that failed to arrive are asked for again on the next map, missing ones are not", async t => {
  t.mock.method(console, "warn", () => {})
  let asked = 0, answer = () => { throw new Error("Could not load (502).") }
  const { damage } = numbers(t, { bytes: async () => { asked++; return answer() } })
  damage.pictures = undefined
  assert.equal(await damage.load(), false)
  assert.equal(await damage.load(), false)
  assert.equal(asked, 6)
  answer = () => undefined
  await damage.load()
  await damage.load()
  assert.equal(asked, 9)
})
