// Sound. Effects are the game's own .wav files, decoded once and played through the Web Audio API; music
// is one looping track played by an audio element, so a long MP3 is streamed instead of decoded whole.
//
// A browser only lets a page make sound after the player has clicked or pressed a key, so nothing plays
// until unlock() has been called from such an event. Everything before that is skipped, except the music
// that was asked for, which starts as soon as it may.
//
// The parts that touch the browser (the audio context, the audio element, storage, the clock) are passed
// in, so the rules here are tested in Node with stand-ins.

import { preferences } from "./preferences.mjs"
export const defaultVolumes = { master: 0.8, music: 0.5, effects: 0.8, muted: false }
const storageKey = "bifrost.sound"
// The same file started twice within this time is one sound (five monsters hit by one spell).
const repeatMs = 50
// A sound that was not ready in time is dropped; played late it would belong to nothing on screen.
const lateMs = 400
const maxVoices = 28
const voiceCaps = { high: maxVoices, normal: 22, low: 12 }
const maxBuffers = 128

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const backslash = String.fromCharCode(92)

/** File name as the game data writes it ("Effect\\Ef_Bash.WAV") -> the path under data/wav/. */
export const soundPath = file => `data/wav/${file.trim().replaceAll(backslash, "/").toLowerCase()}`

function readVolumes(storage) {
  const volumes = { ...defaultVolumes }
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null")
    for (const key of ["master", "music", "effects"]) {
      if (Number.isFinite(saved?.[key])) volumes[key] = clamp(saved[key])
    }
    if (typeof saved?.muted === "boolean") volumes.muted = saved.muted
  } catch {
    // Unreadable settings are the same as none.
  }
  return volumes
}

/**
 * @param {object} [options]
 * @param {any} [options.assets]
 * @param {any} [options.storage]
 * @param {() => AudioContext} [options.createContext]
 * @param {() => HTMLAudioElement} [options.createPlayer]
 * @param {() => number} [options.clock]
 * @param {number} [options.fadeMs]
 */
export function createAudio({
  assets,
  storage = preferences,
  createContext = () => new AudioContext(),
  createPlayer = () => new Audio(),
  clock = () => performance.now(),
  fadeMs = 700,
} = {}) {
  const volumes = readVolumes(storage)
  const listeners = new Set()
  const buffers = new Map()
  const started = new Map()
  const voices = new Set()
  let context
  let output
  let unavailable = false
  // The track that should be playing, the element that plays it and the elements still fading out.
  let wanted
  let current
  const leaving = new Set()
  let blocked = false

  const effectsLevel = () => (volumes.muted ? 0 : volumes.master * volumes.effects)
  const musicLevel = () => (volumes.muted ? 0 : volumes.master * volumes.music)

  function apply() {
    if (output) output.gain.value = effectsLevel()
    if (current) current.element.volume = clamp(musicLevel() * current.fade)
  }

  storage?.onRestore?.(() => {
    Object.assign(volumes, readVolumes(storage))
    apply()
    for (const listener of listeners) listener({ ...volumes })
  })

  function load(file) {
    const path = soundPath(file)
    let pending = buffers.get(path)
    if (pending) {
      // Refresh recency for LRU eviction.
      buffers.delete(path)
      buffers.set(path, pending)
      return pending
    }
    pending = assets.load(path).then(async bytes => {
      try {
        return bytes && await context.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
      } catch {
        return undefined // a format the browser cannot decode: it stays silent
      }
    }, () => {
      // A file that failed to arrive is asked for again when the sound is next wanted.
      if (buffers.get(path) === pending) buffers.delete(path)
    })
    buffers.set(path, pending)
    while (buffers.size > maxBuffers) {
      const oldest = buffers.keys().next().value
      buffers.delete(oldest)
    }
    return pending
  }

  function startVoice(buffer, volume, pan, priority = "normal") {
    const cap = voiceCaps[priority] ?? voiceCaps.normal
    if (voices.size >= cap) return false
    const source = context.createBufferSource()
    source.buffer = buffer
    const gain = context.createGain()
    gain.gain.value = clamp(volume)
    source.connect(gain)
    let last = gain
    if (pan && context.createStereoPanner) {
      const panner = context.createStereoPanner()
      panner.pan.value = clamp(pan, -1, 1)
      gain.connect(panner)
      last = panner
    }
    last.connect(output)
    voices.add(source)
    source.onended = () => voices.delete(source)
    source.start()
    return true
  }

  // Lowers or raises an element's share of the music volume over `fadeMs`, then calls `done`.
  function fade(entry, to, done) {
    clearInterval(entry.timer)
    const from = entry.fade
    const begun = clock()
    const step = () => {
      const progress = fadeMs > 0 ? clamp((clock() - begun) / fadeMs) : 1
      entry.fade = from + (to - from) * progress
      entry.element.volume = clamp(musicLevel() * entry.fade)
      if (progress < 1) return
      clearInterval(entry.timer)
      entry.timer = undefined
      done?.()
    }
    if (fadeMs > 0) entry.timer = setInterval(step, 40)
    step()
  }

  function startMusic() {
    if (!wanted || current?.track === wanted) return
    const element = createPlayer()
    element.loop = true
    element.preload = "auto"
    element.src = assets.url(wanted)
    const entry = { track: wanted, element, fade: 0, timer: undefined }
    current = entry
    element.volume = 0
    const playing = element.play()
    // Refused until the player has clicked or pressed a key; unlock() tries again.
    playing?.catch?.(() => { if (current === entry) blocked = true })
    fade(entry, 1)
  }

  return {
    /** A copy of { master, music, effects, muted }. */
    get volumes() { return { ...volumes } },
    get unlocked() { return Boolean(context) },
    get playingMusic() { return current?.track },
    get voices() { return voices.size },
    /** For checks: the music's track, position in seconds, volume and whether the browser is holding it back. */
    get musicState() {
      return current && { track: current.track, time: current.element.currentTime, volume: current.element.volume, paused: current.element.paused, blocked }
    },
    /** For checks: how many sound files have been read so far, and which were started most recently. */
    get loaded() { return buffers.size },
    get recent() { return [...started.keys()].slice(-12) },

    /** Changes one of master, music, effects (0 to 1) or muted, and remembers it. */
    set(key, value) {
      if (key === "muted") volumes.muted = Boolean(value)
      else if (key in defaultVolumes && Number.isFinite(value)) volumes[key] = clamp(value)
      else return
      try {
        storage?.setItem(storageKey, JSON.stringify(volumes))
      } catch {
        // Private browsing without storage: the setting lasts for this visit.
      }
      apply()
      for (const listener of listeners) listener({ ...volumes })
    },

    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    /**
     * Call from every click and key press. Returns whether sound can play now. A phone call or another app stops the
     * sound (iOS says "interrupted", other browsers "suspended"), and only a touch may start it again.
     */
    unlock() {
      if (unavailable) return false
      if (!context) {
        try {
          context = createContext()
          output = context.createGain()
          output.connect(context.destination)
          apply()
        } catch {
          context = undefined
          unavailable = true // a browser without Web Audio stays silent
          return false
        }
      }
      const stopped = context.state !== "running"
      if (stopped) context.resume()?.catch?.(() => {})
      // What stopped the sounds paused the music too. While they run, someone paused it with a media key.
      if (current && (blocked || (stopped && current.element.paused))) {
        blocked = false
        current.element.play()?.catch?.(() => { blocked = true })
      }
      return true
    },

    /**
     * Plays a sound of data/wav/ once. `volume` is 0 to 1, `pan` -1 (left) to 1 (right). Returns false when
     * it is not played at all: no sound yet, silence, or the same sound has just started.
     */
    play(file, { volume = 1, pan = 0, priority = "normal" } = {}) {
      if (!context || !file || volume < 0.02 || effectsLevel() <= 0) return false
      const now = clock()
      const path = soundPath(file)
      if (now - (started.get(path) ?? -Infinity) < repeatMs) return false
      started.set(path, now)
      load(file).then(buffer => {
        if (buffer && clock() - now <= lateMs && effectsLevel() > 0) startVoice(buffer, volume, pan, priority)
      })
      return true
    },

    /** Reads and decodes sounds ahead of their first use, so that use is not late. */
    prepare(files) {
      if (!context) return
      for (const file of files) if (file) load(file)
    },

    /** Switches the looping music track ("bgm/08.mp3"); undefined stops the music. */
    music(track) {
      if (track === wanted) return
      wanted = track
      blocked = false
      const old = current
      if (old) {
        // The old track fades out, then the new one starts from silence.
        current = undefined
        leaving.add(old)
        fade(old, 0, () => {
          leaving.delete(old)
          old.element.pause()
          old.element.removeAttribute?.("src")
          if (!current) startMusic()
        })
      } else {
        startMusic()
      }
    },

    /**
     * Stops the music at once, the track that is fading out too. A fade runs on a timer, and the browser
     * slows the timers of a page nobody is looking at; this is for such a page, which has nothing left to
     * play for (its host has closed).
     */
    stopMusic() {
      wanted = undefined
      blocked = false
      for (const entry of [current, ...leaving]) {
        if (!entry) continue
        clearInterval(entry.timer)
        entry.element.pause()
        entry.element.removeAttribute?.("src")
      }
      current = undefined
      leaving.clear()
    },
  }
}
