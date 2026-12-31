// Shared static type contracts for Bifrost's plain-JS (.mjs) bot and protocol runtime objects.
// Used only by `npm run typecheck` (`tsc --noEmit`); never bundled or executed at runtime.

export interface Point {
  x: number
  y: number
}

export interface MapGrid {
  width: number
  height: number
  cells: Uint8Array
}

export interface SharedGridEntry {
  raw: MapGrid
  walk: MapGrid
}

export interface InventoryItem {
  index: number
  id: number
  count: number
  amount?: number
  equipped?: number | boolean
  location?: number
}

/** Decoded `groundItem` event from client/map-events.mjs (note: item ID is `item`, never `nameId`). */
export interface GroundItemEvent {
  type: "groundItem"
  id: number
  item: number
  identified: boolean
  x: number
  y: number
  count: number
}

export interface PartyMember {
  accountId: number
  name: string
  map?: string
  online?: boolean
  leader?: boolean
  x?: number
  y?: number
  hp?: number
  maxHp?: number
  sp?: number
  maxSp?: number
  dead?: boolean
  job?: number
}

/** Runtime `bot.party` shape in server/bots.mjs (`members` is always a Map keyed by accountId). */
export interface PartyState {
  name: string
  members: Map<number, PartyMember>
}

export interface UnitEntity {
  id: number
  kind: number
  job: number
  name?: string
  position?: Point
  hp?: number
  maxHp?: number
  dead?: boolean
  opt1?: number
  opt2?: number
  castingUntil?: number
}

export interface PartyAlly {
  id: number
  name: string
  isSelf: boolean
  position?: Point
  hp: number
  maxHp: number
  sp?: number
  maxSp?: number
  dead: boolean
  opt1?: number
  opt2?: number
  job: number
  archetype?: string
  leader?: boolean
  visible?: boolean
}

export interface GroundProtectionEntry {
  kind: "sw" | "pneuma"
  x: number
  y: number
  until: number
}

export interface BotSelfState {
  accountId: number
  name: string
  jobId: number
  position?: Point
  hp: number
  maxHp: number
  sp: number
  maxSp: number
  spirits?: number
  dead: boolean
  opt1?: number
  opt2?: number
}

export interface CombatContext {
  now: number
  map: string
  grid?: MapGrid
  groundCells?: Map<string, GroundProtectionEntry>
  job: { id: number; name: string; archetype: string; song?: number }
  anchor?: Point
  stance?: string
  self: BotSelfState
  party?: PartyState
  units: Map<number, UnitEntity>
  inventory: Map<number, InventoryItem>
  learnedSkills: Map<number, number>
  statuses: Map<number, Map<number, number>>
  cooldowns: Map<number, number>
  aggroTargets?: Map<number, number>
  actDelayUntil?: number
  performingUntil?: number
  lastItemAt?: number
  lastSafetyWallAt?: number
  lastPneumaAt?: number
  lastWebAt?: number
  lastLexAt?: number
  lastExhaleAt?: number
  lastLpAt?: number
  lastSongAt?: number
  lastMagniAt?: number
  lastQuagAt?: number
  lastFogAt?: number
  lastDispellAt?: number
}

export interface CityDistrict {
  name: string
  x: number
  y: number
  radius: number
  kind: string
}

export interface EventField {
  map: string
  x: number
  y: number
  name: string
}

/** What a bot's brain decides to do next; which fields it has depends on `type` ("move", "attack", "useSkill", "useItem", ...). */
export interface BotAction {
  type: string
  skill?: number
  level?: number
  targetId?: number
  x?: number
  y?: number
  index?: number
  itemId?: number
  tag?: string
  /** Its area, for a spell laid on the ground. */
  area?: any
  /** It opens the target for the team (Lex Aeterna). */
  opens?: boolean
  /** It puts a protection on a team mate that lasts `statusMs`. */
  guards?: boolean
  tracksStatus?: any
  statusMs?: number
}
