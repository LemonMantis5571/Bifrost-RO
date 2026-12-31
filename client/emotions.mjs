// @ts-check
// Overhead emotions: which picture of the game's emotion sprite each emotion is, and the chat commands that
// show one (/!, /?, /ho, /lv, ...), as the original client has them. The picture is an action of
// data/sprite/<effect folder>/emotion.act; the emotion's number (rAthena's emotion_type in clif.hpp) is what
// CZ_REQ_EMOTION sends and ZC_EMOTION reports. Pictures and numbers differ from 4 on: the original client put the
// big heart (14) fifth in the sprite. The words are the original client's English shortcuts; the ones it also
// accepts in Korean are left out (Bifrost's text is English), and so are /help and /mail, which open Bifrost's help
// and the mailbox.

// [emotion number, action in emotion.act, ...commands]. An emotion without commands is only ever shown (a flag,
// the second to sixth face of a die, the quest marks the server puts over NPCs).
import { preferences } from "./preferences.mjs"
/** @type {[number, number, ...string[]][]} */
const table = [
  [0, 0, "!"], [1, 1, "?"], [2, 2, "ho", "delight"], [3, 3, "lv", "heart"], [4, 5, "swt", "sweat"], [5, 6, "ic", "aha"],
  [6, 7, "an", "fret"], [7, 8, "ag", "anger"], [8, 9, "$", "money"], [9, 10, "..."], [10, 12, "scissors"],
  [11, 11, "rock"], [12, 13, "paper"], [13, 14], [14, 4, "lv2"], [15, 15, "thx"], [16, 16, "wah"],
  [17, 17, "sry", "sorry"], [18, 18, "heh", "smile"], [19, 19, "swt2"], [20, 20, "hmm"], [21, 21, "no1"], [22, 22, "??"],
  [23, 23, "omg"], [24, 24, "oh", "o"], [25, 25, "x"], [26, 26, "hlp"], [27, 27, "go"], [28, 28, "sob"],
  [29, 29, "gg"], [30, 30, "kis"], [31, 31, "kis2"], [32, 32, "pif"], [33, 33, "ok"],
  // 34 is the red "..." the server shows over a muted character; rAthena refuses it from a player.
  [35, 34], [36, 35, "bzz", "e1"], [37, 36, "rice", "e2"], [38, 37, "awsm", "e3"], [39, 38, "meh", "e4"],
  [40, 39, "shy", "e5"], [41, 40, "pat", "e6"], [42, 41, "mp", "e7"], [43, 42, "slur", "e8"], [44, 43, "com", "e9"],
  [45, 44, "yawn", "e10"], [46, 45, "grat", "e11"], [47, 46, "hp", "e12"], [48, 47], [49, 48], [50, 49], [51, 50],
  [52, 51, "fsh", "e13"], [53, 52, "spin", "e14"], [54, 53, "sigh", "e15"], [55, 54, "dum", "e16"],
  [56, 55, "crwd", "e17"], [57, 56, "desp", "otl", "e18"], [58, 57, "dice", "e19"], [59, 58], [60, 59], [61, 60],
  [62, 61], [63, 62], [64, 63], [65, 64, "love", "e20"], [66, 65], [67, 66], [68, 67, "mobile", "e21"],
  [69, 68, "e22"], [70, 69, "antenna0", "e23"], [71, 70, "antenna1", "e24"], [72, 71, "antenna2", "e25"],
  [73, 72, "antenna3", "e26"], [74, 73, "hum", "e27"], [75, 74, "abs", "e28"], [76, 75, "oops", "e29"],
  [77, 76, "spit", "e30"], [78, 77, "ene", "e31"], [79, 78, "panic", "e32"], [80, 79, "whisp", "e33"],
]

const actions = new Map(table.map(([id, action]) => [id, action]))
const commands = new Map(table.flatMap(([id, , ...words]) => words.map(word => [word, id])))

/** The action of emotion.act that shows emotion `id`, or undefined for a number the sprite has no picture for. */
export const emotionAction = id => actions.get(id)

/** The emotions a player can show, in the order of the original client's list: { id, action, command }. */
export const emotionList = Object.freeze(table.filter(([, , command]) => command)
  .map(([id, action, command]) => Object.freeze({ id, action, command: `/${command}` })))

/**
 * The emotion a typed line asks for ("/ok", "/lv2", "/X"), or undefined. The command is the whole line: "/ok
 * then" is a line of chat, not an emotion.
 */
export function emotionCommand(text) {
  const match = /^[/](\S+)$/.exec(String(text).trim())
  return match ? commands.get(match[1].toLowerCase()) : undefined
}

// The chat shortcuts of Alt+1 to Alt+0 (the original client's Alt+M window): a line each, sent as if typed. They
// start as the first ten emotions.
export const macroCount = 10
export const defaultMacros = Object.freeze(["/!", "/?", "/ho", "/lv", "/lv2", "/swt", "/ic", "/an", "/ag", "/$"])
const macroKey = "bifrost.macros"

export function readMacros(storage = preferences) {
  try {
    const saved = JSON.parse(storage?.getItem(macroKey) ?? "null")
    if (Array.isArray(saved)) return Array.from({ length: macroCount }, (_, slot) => String(saved[slot] ?? "").slice(0, 200))
  } catch {
    // Nothing saved, or nothing readable: the lines the game starts with.
  }
  return [...defaultMacros]
}

export function saveMacros(lines, storage = preferences) {
  try {
    storage?.setItem(macroKey, JSON.stringify(lines.slice(0, macroCount)))
  } catch {
    // A browser that keeps nothing still uses the lines until the page closes.
  }
}

// rAthena takes one emotion a second from a character and answers a faster one with the Basic Skill refusal
// (clif_parse_Emotion, "not more than 1 per second"), which would tell the player something untrue. It counts in
// whole seconds (emotionlasttime + 1 >= time(nullptr)), so the next one is safe only two seconds on.
export const emotionPauseMs = 2000
