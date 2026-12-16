// What the window offers for a Bifrost release the app cannot install itself (macOS, until the app is signed):
// the top bar's Download button, made from Bifrost's own check for a newer release (server/releases.mjs
// updateStatus, which npm start uses too).
import type { UpdateState } from "./api"

export interface ReleaseStatus {
  newer: boolean
  latest?: { tag: string; url: string }
}

/** The update the top bar offers, or undefined when this is the newest release (or GitHub could not be reached). */
export function releaseUpdate(status: ReleaseStatus): UpdateState | undefined {
  // Only a release page is opened: the address comes from GitHub's answer.
  if (!status.newer || !status.latest || !/^https:\/\/github\.com\//.test(status.latest.url)) return undefined
  return { state: "available", version: status.latest.tag.replace(/^v/, ""), url: status.latest.url }
}
