// The audio engine's rules, with stand-ins for the browser's audio context, audio element, storage and clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createAudio, defaultVolumes, soundPath } from "../audio.mjs"

function fakeContext() {
  const context = {
    state: "suspended", resumed: 0, decoded: 0, started: [], destination: { name: "speakers" },
    resume() { context.resumed++; context.state = "running"; return Promise.resolve() },
    createGain() { return { gain: { value: 1 }, connect(to) { this.to = to } } },
    createStereoPanner() { return { pan: { value: 0 }, connect(to) { this.to = to } } },
    createBufferSource() {
      const source = { connect(to) { this.to = to }, start() { context.started.push(source) } }
      return source
    },
    async decodeAudioData(buffer) {
      context.decoded++
      if (new Uint8Array(buffer)[0] === 0) throw new Error("not a sound")
      return { bytes: buffer.byteLength }
    },
  }
  return context
}

function fakePlayer(players, { refuse = false } = {}) {
  const player = {
    volume: 1, paused: true, plays: 0,
    play() {
      player.plays++
      if (refuse && !player.allowed) return Promise.reject(new Error("NotAllowedError"))
      player.paused = false
      return Promise.resolve()
    },
    pause() { player.paused = true },
    removeAttribute() { player.src = undefined },
  }
  players.push(player)
  return player
}

function setup({ files = {}, saved, refuse = false, fadeMs = 0 } = {}) {
  const context = fakeContext()
  const players = []
  const requested = []
  const stored = new Map(saved ? [["bifrost.sound", JSON.stringify(saved)]] : [])
  let time = 1000
  const audio = createAudio({
    assets: {
      url: path => `/assets/token/${path}`,
      async load(path) {
        requested.push(path)
        return typeof files[path] === "function" ? files[path]() : files[path]
      },
    },
    storage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    createContext: () => context,
    createPlayer: () => fakePlayer(players, { refuse }),
    clock: () => time,
    fadeMs,
  })
  return { audio, context, players, requested, stored, advance: ms => { time += ms } }
}

const wav = Uint8Array.of(1, 2, 3, 4)
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
// Follows a started sound through its volume and side-to-side nodes to the engine's output.
const chain = source => {
  const gain = source.to
  const panner = gain.to.pan ? gain.to : undefined
  return { volume: gain.gain.value, pan: panner?.pan.value ?? 0, output: (panner ?? gain).to }
}

test("names from the game data become paths under data/wav", () => {
  assert.equal(soundPath(`Effect${String.fromCharCode(92)}Ef_Bash.WAV `), "data/wav/effect/ef_bash.wav")
  assert.equal(soundPath("poring_attack.wav"), "data/wav/poring_attack.wav")
})

test("nothing plays before the player has clicked or pressed a key", async () => {
  const { audio, context, requested } = setup({ files: { "data/wav/a.wav": wav } })
  assert.equal(audio.play("a.wav"), false)
  assert.equal(audio.unlocked, false)
  assert.equal(audio.unlock(), true)
  assert.equal(context.resumed, 1)
  assert.equal(audio.play("a.wav"), true)
  await settle()
  assert.deepEqual(requested, ["data/wav/a.wav"])
  assert.equal(context.started.length, 1)
})

test("a sound is read and decoded once, and plays at its volume and side", async () => {
  const { audio, context, requested, advance } = setup({ files: { "data/wav/a.wav": wav } })
  audio.unlock()
  audio.play("a.wav", { volume: 0.5, pan: -0.4 })
  await settle()
  advance(200)
  audio.play("A.WAV", { volume: 2 })
  await settle()
  assert.equal(requested.length, 1)
  assert.equal(context.decoded, 1)
  assert.deepEqual(context.started.map(source => chain(source)).map(({ volume, pan }) => ({ volume, pan })), [
    { volume: 0.5, pan: -0.4 }, { volume: 1, pan: 0 },
  ])
  // Every sound ends at the one output whose level is the effects volume.
  const { output } = chain(context.started[0])
  assert.equal(output.gain.value, defaultVolumes.master * defaultVolumes.effects)
  assert.equal(output.to, context.destination)
})

test("the same sound started again at once is one sound, and a missing or broken file is silence", async () => {
  const { audio, context, advance } = setup({ files: { "data/wav/a.wav": wav, "data/wav/broken.wav": Uint8Array.of(0, 0) } })
  audio.unlock()
  assert.equal(audio.play("a.wav"), true)
  assert.equal(audio.play("a.wav"), false)
  advance(60)
  assert.equal(audio.play("a.wav"), true)
  audio.play("missing.wav")
  audio.play("broken.wav")
  await settle()
  assert.equal(context.started.length, 2)
})

test("a sound that was not ready in time is dropped, and too quiet a sound is not started", async () => {
  let release
  const { audio, context, advance } = setup()
  const slow = createAudio({
    assets: { url: path => path, load: () => new Promise(resolve => { release = () => resolve(wav) }) },
    storage: undefined, createContext: () => context, clock: (() => { let time = 0; return () => (time += 500) })(),
  })
  slow.unlock()
  slow.play("late.wav")
  release()
  await settle()
  assert.equal(context.started.length, 0)
  audio.unlock()
  advance(10)
  assert.equal(audio.play("a.wav", { volume: 0.01 }), false)
})

test("volumes are remembered, applied to what is playing, and muting silences everything", async () => {
  const { audio, context, players, stored } = setup({ files: { "data/wav/a.wav": wav }, saved: { master: 0.5, music: 2, effects: "loud", muted: false } })
  assert.deepEqual(audio.volumes, { master: 0.5, music: 1, effects: defaultVolumes.effects, muted: false })
  const seen = []
  audio.onChange(volumes => seen.push(volumes.music))
  audio.unlock()
  audio.music("bgm/08.mp3")
  assert.equal(players[0].volume, 0.5)
  audio.set("music", 0.2)
  assert.equal(players[0].volume, 0.1)
  assert.deepEqual(seen, [0.2])
  assert.equal(JSON.parse(stored.get("bifrost.sound")).music, 0.2)
  audio.play("a.wav")
  await settle()
  assert.equal(chain(context.started[0]).output.gain.value, 0.5 * defaultVolumes.effects)
  audio.set("muted", true)
  assert.equal(players[0].volume, 0)
  assert.equal(chain(context.started[0]).output.gain.value, 0)
  assert.equal(audio.play("a.wav"), false)
  audio.set("nonsense", 1)
  assert.equal("nonsense" in audio.volumes, false)
})

test("music loops one track at a time and changes with the map", () => {
  const { audio, players } = setup()
  audio.unlock()
  audio.music("bgm/01.mp3")
  assert.equal(players.length, 1)
  assert.equal(players[0].src, "/assets/token/bgm/01.mp3")
  assert.equal(players[0].loop, true)
  assert.equal(players[0].paused, false)
  audio.music("bgm/01.mp3") // the same track again: it keeps playing
  assert.equal(players.length, 1)
  audio.music("bgm/08.mp3")
  assert.equal(players[0].paused, true)
  assert.equal(players[1].src, "/assets/token/bgm/08.mp3")
  assert.equal(audio.playingMusic, "bgm/08.mp3")
  audio.music(undefined) // a map without music
  assert.equal(players[1].paused, true)
  assert.equal(players.length, 2)
  assert.equal(audio.playingMusic, undefined)
})

test("the music can be stopped at once, the track that is fading out too", () => {
  const { audio, players } = setup({ fadeMs: 700 })
  audio.unlock()
  audio.music("bgm/08.mp3")
  audio.music("bgm/01.mp3") // the map's track begins to fade out; the next one waits for it
  assert.equal(players.length, 1)
  assert.equal(players[0].paused, false)
  audio.stopMusic()
  assert.equal(players[0].paused, true)
  assert.equal(players[0].src, undefined)
  assert.equal(audio.playingMusic, undefined)
  assert.equal(players.length, 1) // the track that waited is not wanted any more

  audio.music("bgm/01.mp3")
  assert.equal(players[1].paused, false)
  audio.stopMusic()
  assert.equal(players[1].paused, true)
  audio.unlock() // a click after that starts nothing
  assert.equal(players[1].plays, 1)
  audio.music("bgm/01.mp3") // and the music can be asked for again
  assert.equal(players[2].paused, false)
  audio.stopMusic() // ends the fade's timer, so the test can end
})

test("music the browser refused starts once the player has clicked", async () => {
  const { audio, players } = setup({ refuse: true })
  audio.music("bgm/01.mp3")
  await settle()
  assert.equal(players[0].paused, true)
  players[0].allowed = true
  audio.unlock()
  await settle()
  assert.equal(players[0].plays, 2)
  assert.equal(players[0].paused, false)
})

test("a browser without Web Audio stays silent instead of failing", () => {
  const audio = createAudio({
    assets: { url: path => path, load: async () => undefined }, storage: undefined,
    createContext: () => { throw new Error("no audio") }, createPlayer: () => fakePlayer([]),
  })
  assert.equal(audio.unlock(), false)
  assert.equal(audio.play("a.wav"), false)
  audio.set("master", 0.3)
  assert.equal(audio.volumes.master, 0.3)
})

test("low-priority ambient sounds yield voice slots so high-priority combat sounds still play", async () => {
  const files = {}
  for (let i = 0; i < 20; i++) files[`data/wav/s${i}.wav`] = wav
  const { audio, context } = setup({ files })
  audio.unlock()
  for (let i = 0; i < 15; i++) audio.play(`s${i}.wav`, { priority: "low" })
  await settle()
  assert.equal(context.started.length, 12, "low priority stops at its reserved cap")
  audio.play("s16.wav", { priority: "high" })
  await settle()
  assert.equal(context.started.length, 13, "high priority still plays past the low cap")
})

test("sound a phone call or another app stopped comes back with the next press, the music with it", async () => {
  // iOS calls it "interrupted", other browsers "suspended".
  for (const state of ["interrupted", "suspended"]) {
    const { audio, context, players } = setup()
    audio.unlock()
    audio.music("bgm/01.mp3")
    assert.equal(players[0].plays, 1)
    audio.unlock()
    assert.deepEqual([context.resumed, players[0].plays], [1, 1], "a press while all is well changes nothing")
    context.state = state
    players[0].paused = true
    audio.unlock()
    assert.deepEqual([context.resumed, players[0].plays, players[0].paused], [2, 2, false], state)
    // Paused with a media key while the sounds go on: that is the player's choice.
    players[0].paused = true
    audio.unlock()
    assert.equal(players[0].plays, 2)
    audio.stopMusic()
  }
})

test("a sound that failed to arrive is asked for again, a broken or missing one is not", async () => {
  let failing = true
  const { audio, context, requested, advance } = setup({
    files: {
      "data/wav/late.wav": () => { if (failing) throw new Error("Could not load (502)."); return wav },
      "data/wav/broken.wav": Uint8Array.of(0, 0),
    },
  })
  audio.unlock()
  const all = async () => {
    for (const name of ["late.wav", "broken.wav", "missing.wav"]) audio.play(name)
    await settle()
    advance(1000)
  }
  await all()
  assert.equal(context.started.length, 0)
  failing = false
  await all()
  assert.equal(context.started.length, 1)
  assert.deepEqual(requested.map(path => path.slice(9)), ["late.wav", "broken.wav", "missing.wav", "late.wav"])
})
