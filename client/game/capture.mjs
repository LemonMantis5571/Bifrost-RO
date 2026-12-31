// Print Screen, as the original client has it: a picture of the game world, or of the whole page, saved by the browser.
import { ui } from "../strings.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "state" | "scene" | "tell">} parts */
export function createCapture({ state, scene, tell }) {
  // The whole tab, windows and chat with it, from the browser's tab capture; the browser asks for leave
  // each time and the capture ends as soon as one frame is taken.
  async function captureTab() {
    tell(ui.notices.screenshotAsk)
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" })
    try {
      const video = Object.assign(document.createElement("video"), { srcObject: stream, muted: true })
      await video.play()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const canvas = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight })
      canvas.getContext("2d").drawImage(video, 0, 0)
      return await new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/jpeg", 0.92))
    } finally {
      for (const track of stream.getTracks()) track.stop()
    }
  }
  function takeScreenshot(withWindows = false) {
    // The player's own clock, as the original client names its screenshots.
    const now = new Date()
    const two = value => String(value).padStart(2, "0")
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
    const name = `screen_${state.self.name || "bifrost"}_${stamp}.jpg`
    // A browser that refuses the tab capture (or has none, or the player says no) still gets the game's picture.
    let windowsLeftOut = withWindows && !navigator.mediaDevices?.getDisplayMedia
    const picture = withWindows && !windowsLeftOut
      ? captureTab().catch(() => { windowsLeftOut = true; return scene.capture() })
      : scene.capture()
    picture.then(blob => {
      const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      tell(windowsLeftOut ? ui.notices.screenshotNoWindows(name) : ui.notices.screenshot(name))
    }).catch(() => tell(ui.notices.screenshotFailed))
  }

  return { takeScreenshot }
}
