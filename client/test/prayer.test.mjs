// The Super Novice's prayer (client/prayer.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { createPrayer, prayerLines } from "../prayer.mjs"
import { pray } from "../protocol.mjs"

test("the whole prayer in a row reaches the angel, and anything said in between breaks it off", () => {
  let prayed = 0
  const prayer = createPrayer(() => { prayed++ })
  const say = (...lines) => { for (const line of lines) prayer.hear("Lemon Mint", line) }
  const [first, second, third] = prayerLines("Lemon Mint")
  assert.equal(second, "I am Lemon Mint Super Novice~")
  say("hello", first, second)
  assert.equal(prayed, 0)
  say(third)
  assert.equal(prayed, 1)
  say(third)
  assert.equal(prayed, 1, "the last line alone is no second prayer")
  say(first, "brb", second, third)
  assert.equal(prayed, 1)
  say(first, first, second, third)
  assert.equal(prayed, 2, "a repeated first line begins again")
  say("dear angel,  can you hear my voice?", second.toUpperCase(), ` ${third} `)
  assert.equal(prayed, 3, "capitals and spaces do not count")
  say(first, "I am Someone Else Super Novice~", third)
  assert.equal(prayed, 3, "the angel is told one's own name")
})

test("the message is the one rAthena takes (clif_parse_NoviceExplosionSpirits)", () => {
  assert.deepEqual([...pray()], [0xed, 0x01])
})
