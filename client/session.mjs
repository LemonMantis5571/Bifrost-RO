import { decodeMapPacket } from "./map-events.mjs"
import {
  PacketStream, characterKeepalive, characterLogin, chatMessage, createCharacter, equipItem, lengths, mapLogin,
  mapReady, mapTick, npcChoose, npcClick, npcClose, npcNext, npcNumber, npcText, raiseSkill, raiseStat, readCharacters, readMapServer,
  requestName, selectCharacter, stringAt, unequipItem, useItem, view, walkTo,
} from "./protocol.mjs"

const tick = () => Math.floor(performance.now()) >>> 0

export class GameSession {
  #codec
  #notify
  #socket
  #timer
  #deadline
  #token
  #account
  #map
  #characters = []
  #slots = 0
  #phase = "idle"

  constructor(codec, notify) {
    this.#codec = codec
    this.#notify = notify
  }

  connect(token, username, password) {
    const encoder = new TextEncoder()
    if ([username, password].some(value => !value || value.includes("\0") || encoder.encode(value).length > 23)) {
      throw new Error("Username and password must be between 1 and 23 UTF-8 bytes.")
    }
    this.close()
    this.#token = token
    this.#phase = "login"
    this.#open("login", "127.0.0.1:6900", this.#codec.encodeLogin(username, password))
  }

  close() {
    clearTimeout(this.#deadline)
    clearInterval(this.#timer)
    const socket = this.#socket
    this.#socket = undefined
    socket?.close()
    this.#phase = "idle"
    this.#account = undefined
    this.#map = undefined
    this.#characters = []
    this.#slots = 0
    this.#token = undefined
  }

  select(slot) {
    if (this.#phase !== "characters" || !this.#characters.some(character => character.slot === slot)) return
    this.#phase = "entering"
    this.#send(selectCharacter(slot))
    this.#expect("Timed out waiting for the map server address.")
  }

  create(name) {
    if (this.#phase !== "characters") return
    const slot = this.#freeSlot()
    if (slot === undefined) throw new Error("There are no free character slots.")
    const bytes = createCharacter(name, slot, this.#account.sex)
    this.#phase = "creating"
    this.#send(bytes)
    this.#expect("Timed out waiting for character creation.")
  }

  get accountId() { return this.#account?.accountId }

  // Requests only make sense once the character is standing in a map.
  #act(build) {
    if (this.#phase !== "playing") return false
    this.#send(build())
    return true
  }

  move(x, y) { return this.#act(() => walkTo(x, y)) }
  say(name, message) { return this.#act(() => chatMessage(name, message)) }
  askName(id) { return this.#act(() => requestName(id)) }
  talkToNpc(id) { return this.#act(() => npcClick(id)) }
  npcContinue(id) { return this.#act(() => npcNext(id)) }
  npcCancel(id) { return this.#act(() => npcClose(id)) }
  npcSelect(id, choice) { return this.#act(() => npcChoose(id, choice)) }
  npcInput(id, kind, value) { return this.#act(() => (kind === "number" ? npcNumber(id, Number.parseInt(value, 10) || 0) : npcText(id, String(value)))) }
  addStat(stat) { return this.#act(() => raiseStat(stat)) }
  addSkillPoint(skillId) { return this.#act(() => raiseSkill(skillId)) }
  use(index) { return this.#act(() => useItem(index, this.#account.accountId)) }
  equip(index, location) { return this.#act(() => equipItem(index, location)) }
  unequip(index) { return this.#act(() => unequipItem(index)) }

  #open(stage, target, firstPacket, accountId) {
    clearInterval(this.#timer)
    const old = this.#socket
    const url = new URL("/ws", location.href)
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
    url.search = new URLSearchParams({ to: target, token: this.#token })
    const socket = new WebSocket(url)
    const stream = new PacketStream(lengths[stage], accountId)
    this.#socket = socket
    old?.close()
    socket.binaryType = "arraybuffer"
    socket.onopen = () => {
      if (socket === this.#socket) this.#send(firstPacket)
    }
    socket.onmessage = ({ data }) => {
      if (socket !== this.#socket) return
      try {
        for (const frame of stream.push(new Uint8Array(data))) {
          if (stage === "login") this.#login(frame)
          if (stage === "char") this.#character(frame)
          if (stage === "map") this.#world(frame)
          if (socket !== this.#socket) break
        }
      } catch (error) {
        this.#fail(error.message)
      }
    }
    socket.onclose = () => {
      if (socket === this.#socket) this.#fail(`Lost the ${stage} connection. Check the invite and server status.`)
    }
    this.#expect(`Timed out connecting to the ${stage} server.`)
  }

  #send(bytes) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(bytes)
  }

  #expect(message) {
    clearTimeout(this.#deadline)
    this.#deadline = setTimeout(() => this.#fail(message), 12000)
  }

  #fail(message) {
    this.close()
    this.#notify({ type: "error", message })
  }

  #login({ id, bytes }) {
    if (id !== 0x0ac4) {
      const code = id === 0x083e ? view(bytes).getUint32(2, true) : bytes[2]
      const message = id !== 0x0081 && code <= 1 ? "Check your username and password." : `Login server refused the connection (code ${code}).`
      throw new Error(message)
    }
    const account = this.#codec.decodeLoginReply(bytes)
    const server = account.servers[0]
    if (!server) throw new Error("The login server has no available character servers.")
    this.#account = account
    this.#phase = "loadingCharacters"
    this.#notify({ type: "status", message: "Loading characters…" })
    this.#open("char", `${server.ip}:${server.port}`, characterLogin(account), account.accountId)
  }

  #freeSlot() {
    for (let slot = 0; slot < this.#slots; slot++) {
      if (!this.#characters.some(character => character.slot === slot)) return slot
    }
  }

  #showCharacters(message) {
    clearTimeout(this.#deadline)
    this.#phase = "characters"
    this.#notify({
      type: "characters", characters: [...this.#characters], canCreate: this.#freeSlot() !== undefined, message,
    })
  }

  #character({ id, bytes }) {
    switch (id) {
      case 0x082d:
        if (bytes.length !== 29) throw new Error("Unexpected character slot packet.")
        this.#slots = bytes[7]
        break
      case 0x006b:
        this.#characters = readCharacters(bytes, 27)
        this.#showCharacters()
        clearInterval(this.#timer)
        this.#timer = setInterval(() => this.#send(characterKeepalive()), 10000)
        break
      case 0x0b6f:
        this.#characters.push(...readCharacters(bytes, 2))
        this.#showCharacters()
        break
      case 0x006e:
        this.#showCharacters(`Could not create that character (code ${bytes[2]}).`)
        break
      case 0x006c:
      case 0x0081:
        throw new Error(`Character server refused the request (code ${bytes[2]}).`)
      case 0x08b9:
        if (view(bytes).getUint16(10, true) !== 0) throw new Error("This server requires a character PIN. Disable character PINs for the Bifrost demo.")
        break
      case 0x0840:
        this.#showCharacters("The character’s map is unavailable.")
        break
      case 0x0ac5: {
        const target = readMapServer(bytes)
        this.#map = target.map
        this.#notify({ type: "status", message: `Entering ${this.#map}…` })
        this.#open("map", `${target.ip}:${target.port}`, mapLogin(this.#account, target.characterId, tick()))
        break
      }
    }
  }

  #world({ id, bytes }) {
    const data = view(bytes)
    switch (id) {
      case 0x006a:
      case 0x0074:
      case 0x0081:
        throw new Error(`Map server refused the connection (code ${bytes[2]}).`)
      case 0x02eb:
        this.#expect("Timed out waiting for the map coordinates.")
        clearInterval(this.#timer)
        this.#timer = setInterval(() => this.#send(mapTick(tick())), 10000)
        break
      case 0x0091:
        this.#map = stringAt(bytes, 2, 16)
        this.#enterMap({ x: data.getUint16(18, true), y: data.getUint16(20, true) })
        break
      default: {
        const event = decodeMapPacket(id, bytes)
        if (event) this.#notify(event)
      }
    }
  }

  #enterMap(position) {
    clearTimeout(this.#deadline)
    this.#phase = "playing"
    this.#send(mapReady())
    this.#notify({ type: "map", map: this.#map, position, accountId: this.#account.accountId })
  }
}
