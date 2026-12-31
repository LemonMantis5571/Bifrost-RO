// Minimal DOM helpers shared by the windows.

const isThere = child => child !== undefined && child !== null && child !== false

/** What is in a node from now on. What is not there (null) is left out; a browser would write the word "null". */
export function fill(node, ...children) {
  node.replaceChildren(...children.flat().filter(isThere))
  return node
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === "class") node.className = value
    else if (key === "dataset") Object.assign(node.dataset, value)
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value)
    else if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value)
    else if (key in node && key !== "list") node[key] = value
    else node.setAttribute(key, value === true ? "" : value)
  }
  node.append(...children.flat().filter(isThere))
  return node
}

export const clear = node => {
  node.replaceChildren()
  return node
}

/**
 * Redraws part of a window (`change`) without taking the text cursor away from whoever is typing in it. The browser
 * drops the cursor of a field that leaves the page, even one put straight back; a field drawn anew is known by its
 * `name`.
 */
export function keepFocus(container, change) {
  const held = /** @type {any} */ (container.contains(document.activeElement) ? document.activeElement : undefined)
  const from = held?.selectionStart, to = held?.selectionEnd
  change()
  if (!held || document.activeElement === held) return
  const field = held.isConnected ? held : held.name ? [...container.querySelectorAll("input, textarea, select")].find(node => node.name === held.name) : undefined
  if (!field) return
  field.focus({ preventScroll: true })
  // Number fields have no such place to put back.
  if (typeof from === "number") field.setSelectionRange(from, to)
}

// RO scripts colour text with ^RRGGBB ... ^000000 markers. Turn them into spans, never into HTML.
export function coloured(text) {
  const fragment = document.createDocumentFragment()
  let colour
  for (const part of text.split(/(\^[0-9a-fA-F]{6})/)) {
    if (/^\^[0-9a-fA-F]{6}$/.test(part)) {
      colour = part.slice(1) === "000000" ? undefined : `#${part.slice(1)}`
    } else if (part) {
      const span = document.createElement("span")
      span.textContent = part
      if (colour) {
        // The style sheet picks the one that suits the window it is in (see ".ink").
        span.className = "ink"
        span.style.setProperty("--ink", onLight(colour))
        span.style.setProperty("--ink-lifted", onDark(colour))
      }
      fragment.append(span)
    }
  }
  return fragment
}

const channels = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16))
/** @param {number[]} rgb */
const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

// Script colours were chosen for the game's light windows. On a dark window the very dark ones are
// lifted so that they stay readable; on a light one the very light ones are brought down.
export function onDark(hex) {
  const rgb = channels(hex)
  return brightness(rgb) < 70 ? `rgb(${rgb.map(value => Math.min(255, value + 110)).join(" ")})` : hex
}
export function onLight(hex) {
  const rgb = channels(hex)
  return brightness(rgb) > 190 ? `rgb(${rgb.map(value => Math.round(value * 0.5)).join(" ")})` : hex
}

export const stripColours = text => text.replace(/\^[0-9a-fA-F]{6}/g, "")
