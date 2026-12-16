// The API the preload script puts on the window (src/preload/index.ts).
import type { LauncherApi } from "../../shared/api"

declare global {
  interface Window {
    bifrost: LauncherApi
  }
}
