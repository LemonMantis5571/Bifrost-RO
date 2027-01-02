// What a character says to others apart from plain chat: whispers with what became of them, and the emotions over its
// head. A muted character is told why nobody hears it.
import { emotionPauseMs } from "../emotions.mjs"
import { ui } from "../strings.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "tell" | "questions" | "session" | "windows">} parts */
export function createSpeech({ state, tell, questions, session, windows }) {
  // A muted character's manners are below 0, the minutes left (rAthena's SC_NOCHAT). The server drops what
  // they say without a word, so the client says why.
  function unmuted() {
    const manner = state.self.derived.manner ?? 0
    if (manner >= 0) return true
    tell(ui.manner.cannotChat(-manner))
    return false
  }

  // The server answers a whisper without saying whom it was for, so the last one is remembered.
  let lastWhisper = ""
  function sendWhisper(name, text) {
    if (name.toLowerCase() === state.self.name.toLowerCase()) return tell(ui.chat.whisperSelf)
    if (!unmuted()) return
    lastWhisper = name
    questions.whispered()
    try {
      session.whisper(name, text)
      state.sentWhisper(name, text)
    } catch (error) {
      tell(error.message)
    }
  }
  function whisperAnswered(result) {
    if (result === 0 || questions.refused()) return
    if (!lastWhisper) return
    const why = (ui.chat.whisperFailed[result] ?? ui.chat.whisperFailed[1])(lastWhisper)
    tell(why)
    windows.whispers.note(lastWhisper, why)
  }

  // Shows an emotion, at most one a second as the server takes them (client/emotions.mjs).
  let emotedAt = -Infinity
  function showEmotion(id) {
    if (performance.now() - emotedAt < emotionPauseMs) return
    emotedAt = performance.now()
    session.emote(id)
  }

  return { unmuted, sendWhisper, whisperAnswered, showEmotion }
}
