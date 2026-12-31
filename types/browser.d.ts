// What the client puts on the page or asks of newer browsers, which TypeScript's own list of browser features does
// not have. Never bundled or executed at runtime.
interface Window {
  /** The read-only view for automated checks (client/main.mjs). */
  bifrost: any
  /** The filming tools (client/director.mjs). */
  bifrostDirector: any
}

interface Navigator {
  /** WebMCP, where the browser has it. */
  modelContext?: any
}

interface MediaTrackConstraints {
  cursor?: "always" | "motion" | "never"
  suppressLocalAudioPlayback?: boolean
}

interface DisplayMediaStreamOptions {
  preferCurrentTab?: boolean
  selfBrowserSurface?: "include" | "exclude"
  surfaceSwitching?: "include" | "exclude"
  monitorTypeSurfaces?: "include" | "exclude"
}
