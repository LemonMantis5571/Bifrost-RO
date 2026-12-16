// Sends one of the window's actions to the main process (src/shared/api.ts lists them).
import type { Action } from "../../../shared/api"

export const act = (action: Action) => window.bifrost.act(action)
