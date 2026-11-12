// Minimal DOM helpers shared by the windows.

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
  node.append(...children.flat().filter(child => child !== undefined && child !== null && child !== false))
  return node
}

export const clear = node => {
  node.replaceChildren()
  return node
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
      if (colour) span.style.color = readable(colour)
      fragment.append(span)
    }
  }
  return fragment
}

// Script colours were chosen for a light background; lift very dark ones so they stay readable.
function readable(hex) {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16))
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luminance < 70 ? `rgb(${Math.min(255, r + 110)} ${Math.min(255, g + 110)} ${Math.min(255, b + 110)})` : hex
}

export const stripColours = text => text.replace(/\^[0-9a-fA-F]{6}/g, "")
