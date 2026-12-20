// What the app's main process and its window say to each other: the state the window draws its screens from,
// and the actions its buttons ask for. The preload script (src/preload) passes both across.

// One row of the Docker checklist (server/docker-doctor.mjs).
export interface CheckRow {
  id: string
  ok: boolean
  label: string
  problem?: string
  fix?: Fix
  url?: string
  folder?: string
  gameUrl?: string
  adminUrl?: string
  waiting?: boolean
}

// What a checklist button does.
export type Fix = "download" | "open-docker" | "install-wsl" | "update-wsl" | "linux-containers" | "virtualization-help" | "stop-other-bifrost"

// How friends join: not at all, through a Cloudflare link, or on the same Wi-Fi.
export type ShareMode = "off" | "cloudflare" | "lan"

// Where Play opens the game.
export type PlayIn = "app" | "browser"

export type Phase = "preparing" | "checking" | "folder" | "starting" | "running" | "stopping" | "stopped" | "failed"

export type StepStatus = "pending" | "active" | "done" | "failed"

export interface Step {
  number: number
  text: string
  status: StepStatus
}

export interface Progress {
  task: string
  fraction?: number
  text?: string
}

export interface Links {
  local: string
  friends?: string
  admin: string
  share?: string
  // Why sharing has just turned itself off (server/host-session.mjs whenTunnelCloses), shown by the Share switch.
  shareError?: string
  port: number
  notes: string[]
  qr?: string
}

// Bifrost's own additions a start brings, as npm start's --bots, --helpers and --bg-bots set them. Helper NPCs
// are "custom" when the admin page picked them one by one; the app then leaves them as they are.
export type BattlegroundBots = "off" | "budget" | "standard" | "bis"
export type Helpers = "on" | "off" | "custom"

export interface StartOptions {
  bots: number
  helpers: Helpers
  battlegroundBots: BattlegroundBots
}

export interface NpcInfo {
  key: string
  group: "progression" | "qol" | "sandbox" | "battleground"
  name: string
  detail: string
}

export interface ServerRates {
  baseExp: number
  jobExp: number
  questExp: number
  mvpExp: number
  dropCommon: number
  dropEquip: number
  dropCard: number
  dropMvp: number
  dropHeal: number
  dropUse: number
  mvpHpRate: number
  maxAspd: number
  maxStat: number
  instantCastDex: number
  deathPenaltyBase: number
  deathPenaltyJob: number
  partyShareGap: number
  partyEvenBonus: number
  multiLevelUp: boolean
  unlimitedArrows: boolean
  noSkillItems: boolean
  pkMode: boolean
  playerCommands: boolean
  allowRegister: boolean
  helpers: boolean
  startPoint: "prontera" | "novice_grounds"
  warperMode: "all" | "towns_only"
  npcs: Record<string, boolean>
  battlegroundBots: boolean
  battlegroundTier: "budget" | "standard" | "bis"
  battlegroundAnnounce: boolean
  botMvpHunts: boolean
  botZenyRefill: boolean
  motd: string
  customBattleConf: string
}

export interface ServerPresetInfo {
  id: string
  name: string
  summary: string
  patch: Partial<ServerRates>
}

export interface RatePresetInfo {
  id: string
  name: string
  rates: Partial<ServerRates>
}

export interface AdminConfig {
  rates: ServerRates
  serverPresets: ServerPresetInfo[]
  ratePresets: RatePresetInfo[]
  npcCatalog: NpcInfo[]
}

export interface UpdateState {
  state: "available" | "downloading" | "ready" | "error"
  version?: string
  // The release's page, for an update the player downloads themselves (macOS, "available").
  url?: string
  percent?: number
  message?: string
}

// A start's error.log (server/error-log.mjs), as its "report" event gives it: the file, its whole text, and whether
// the start failed or only gathered warnings.
export interface ErrorReport {
  file: string
  text: string
  failed: boolean
}

export interface LauncherState {
  version: string
  platform: string
  phase: Phase
  checklist: CheckRow[]
  checking: boolean
  busyFix?: Fix
  folder?: string
  folderOk: boolean
  folderProblem?: string
  suggestions: string[]
  steps: Step[]
  progress?: Progress
  links?: Links
  share: ShareMode
  playIn: PlayIn
  problems: string[]
  error?: string
  // The latest error.log of this start, and how many warn and error lines the start has logged.
  report?: ErrorReport
  warnings: number
  update?: UpdateState
  project: string
  options: StartOptions
  // The options the running host started with, to tell when a change needs a restart.
  runningOptions?: StartOptions
  adminConfig?: AdminConfig
  savingConfig: boolean
  configError?: string
  configNotice?: string
}

export type Action =
  | { type: "recheck" }
  | { type: "fix"; fix: Fix }
  | { type: "choose-folder" }
  | { type: "use-folder"; folder: string }
  | { type: "start"; folder?: string }
  | { type: "stop" }
  | { type: "restart" }
  | { type: "options"; options: Partial<StartOptions> }
  | { type: "save-rates"; patch: Partial<ServerRates>; restart?: boolean }
  | { type: "apply-preset"; presetId: string }
  | { type: "share"; mode: ShareMode }
  | { type: "play"; where?: PlayIn }
  | { type: "play-in"; where: PlayIn }
  | { type: "copy"; text: string }
  | { type: "open-admin" }
  | { type: "open-admin-window" }
  | { type: "open-other-game"; url: string }
  | { type: "open-other-admin"; url: string }
  | { type: "open-url"; url: string }
  | { type: "show-logs-folder" }
  | { type: "show-error-log" }
  | { type: "report-issue" }
  | { type: "install-update" }
  | { type: "quit" }

export type AdminMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"

export interface LauncherApi {
  state(): Promise<LauncherState>
  onState(listener: (state: LauncherState) => void): () => void
  act(action: Action): Promise<void>
  logs(): Promise<string>
  gameServerLog(): Promise<string>
  adminApi<T = unknown>(method: AdminMethod, path: string, body?: unknown): Promise<T>
  backupDatabase(): Promise<{ saved?: string; canceled?: boolean }>
}
