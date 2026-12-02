// How the choices an NPC offers are laid out in the conversation window.
//
// A script sends its choices as a plain list. Most lists end with a way out ("Cancel", "Nothing, thank
// you"), many decorate their entries (" ~ Towns", "> Next"), and some are very long (every town of the
// world). This turns a list into what the window shows: the choices as buttons in columns, the way out
// apart from them, and a box to type in when there are too many to take in at a glance.

// What an entry that ends the conversation or steps back usually says.
const wayOut = /^(cancel|close|quit|exit|leave|back|go back|return|end|end conversation|never ?mind|not now|no|no,? thanks?( you)?|no,? thank you|nothing|nothing,? thank you|none|none after all|nowhere|stop|bye|good ?bye)[.!]?$/i
// Signs that scripts put before or after an entry to make their plain lists look like something.
const decoration = /^[\s~>*=|-]+|[\s~<*=|-]+$/g

/**
 * An entry as it is shown: without colour codes and without the signs scripts dress entries up with
 * (" ~ Towns", "[ Main Facilities ]", "Last Warp []").
 */
export function tidyChoice(text) {
  const plain = text.replace(/\^[0-9a-fA-F]{6}/g, "").trim()
  let bare = plain.replace(decoration, "").replace(/\s*\[\s*\]$/, "").trim()
  const wrapped = /^\[\s*([^[\]]+?)\s*\]$/.exec(bare)
  if (wrapped) bare = wrapped[1]
  return bare || plain
}

/** Whether an entry is the way out of the list rather than one of its choices. */
export const leaves = text => wayOut.test(tidyChoice(text))

/**
 * A list of choices laid out: `choices` are [{ index, label }] in the script's order (index counts from
 * 0, as the script will be answered), `out` the entry that leaves, if the list ends with one, `columns`
 * how many columns the choices go in, and `filter` whether there are enough of them to want a box to
 * type in.
 */
export function layOut(options) {
  // Empty script slots still count in CZ_CHOOSE_MENU, even though the window hides them.
  const entries = options.map((text, index) => ({ index, label: tidyChoice(text), text })).filter(entry => entry.label.trim())
  const out = entries.length > 1 && leaves(entries.at(-1).text) ? entries.at(-1) : undefined
  const choices = out ? entries.slice(0, -1) : entries
  const longest = Math.max(0, ...choices.map(choice => choice.label.length))
  // Few choices, or wordy ones, read best one under the other; many short ones (place names) in three.
  const columns = choices.length <= 4 || longest > 34 ? 1 : choices.length > 12 && longest <= 16 ? 3 : 2
  return { choices, out, columns, filter: choices.length > 12 }
}

/** The choices whose label has every word typed, in any order; all of them when nothing is typed. */
export function filterChoices(choices, typed) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  return words.length ? choices.filter(choice => words.every(word => choice.label.toLowerCase().includes(word))) : choices
}

/**
 * The choice an arrow key moves to from `at` in a grid of `count` choices in `columns` columns: left and
 * right step through the choices, up and down move a row. At an edge the mark stays where it is.
 */
export function moveMark(at, key, count, columns) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key]
  if (!step || !count) return at
  const next = at + step
  return next < 0 || next >= count ? at : next
}
