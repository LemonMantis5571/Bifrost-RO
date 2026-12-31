// The questions the client asks Bifrost's own scripts on the server by whispering to them: when the tabs of the Skill
// Tree open (client/skill-gates.mjs), the party's HP and SP (client/party-vitals.mjs), the leveling guide
// (client/leveling.mjs), and the battleground queues it announces (npc:BifrostBgAnnounce). Another server has nobody
// of that name and answers that the whisper found no one: after that the question is not asked again.

/** How long after a question a whisper that found nobody is still taken for it. */
const answerMs = 5000

/**
 * @template {string} Name
 * @param {Record<Name, (..._: any[]) => void>} questions how each question is sent
 * @param {{ answered?: (name: Name) => boolean, now?: () => number }} [options] whether the server has answered that one
 * since the sign-in: then the script is there, and a whisper that found nobody is never the question's
 */
export function createServerQuestions(questions, { answered = _ => false, now = () => performance.now() } = {}) {
  const asked = Object.entries(questions).map(([name, send]) => ({ name, send, at: -Infinity, missing: false }))
  let whisperedAt = -Infinity
  return {
    /** Asks, unless this server has nobody to answer. @param {Name} name @param {any[]} details */
    ask(name, ...details) {
      const question = asked.find(one => one.name === name)
      if (question.missing) return
      try {
        question.send(...details)
        question.at = now()
      } catch {
        // Not in the game just now, or between two maps: whoever asks does so again.
      }
    },
    /** The player whispered to someone: the next answer is about that. */
    whispered() { whisperedAt = now() },
    /** A whisper found nobody. True when it was a question's, which nobody will answer on this server. */
    refused() {
      const question = asked.find(one => !one.missing && one.at > whisperedAt && now() - one.at < answerMs && !answered(/** @type {Name} */ (one.name)))
      if (!question) return false
      question.missing = true
      return true
    },
    /** For the next sign-in: everything may be asked again. */
    forget() { for (const question of asked) Object.assign(question, { at: -Infinity, missing: false }) },
  }
}
