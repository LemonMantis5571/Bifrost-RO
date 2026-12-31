// The bots' chances. `random` gives a number from 0 up to 1, as Math.random does; a bot passes its own (Bot.random),
// which is seeded from its name so that no two bots move in step.

/** A number between `low` and `high`, for how long to wait or how far to go. */
export const between = (low, high, random = Math.random) => low + random() * (high - low)

/** One of `list`. */
export const pick = (list, random) => list[Math.floor(random() * list.length)]
