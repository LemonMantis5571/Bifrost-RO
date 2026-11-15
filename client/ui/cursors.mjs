// The pointer over things in the world that a click acts on: a sword over what can be attacked, a speech
// bubble over who can be talked to. They are drawn here, small pictures of Bifrost's own, and handed to
// the style sheet as custom properties (see "#stage[data-cursor]" in style.css).

const size = 32
const ink = "#1b2230"

function stroke(context, width, style, path) {
  context.lineWidth = width
  context.strokeStyle = style
  context.beginPath()
  path()
  context.stroke()
}

// A sword lying from the top left, where its point is, down to the right.
function paintSword(context) {
  context.lineCap = "round"
  context.lineJoin = "round"
  const blade = () => { context.moveTo(3.5, 3.5); context.lineTo(19, 19) }
  const guard = () => { context.moveTo(14, 23.5); context.lineTo(23.5, 14) }
  const grip = () => { context.moveTo(20, 20); context.lineTo(26.5, 26.5) }
  stroke(context, 7.5, ink, blade)
  stroke(context, 6.5, ink, guard)
  stroke(context, 6.5, ink, grip)
  stroke(context, 4.5, "#dfe7f3", blade)
  stroke(context, 1.4, "#ffffff", () => { context.moveTo(4.6, 3.6); context.lineTo(18.4, 17.4) })
  stroke(context, 3.5, "#f2c35b", guard)
  stroke(context, 3.5, "#a3622f", grip)
  context.fillStyle = "#f2c35b"
  context.beginPath()
  context.arc(27.6, 27.6, 2.7, 0, Math.PI * 2)
  context.fill()
  stroke(context, 1.2, ink, () => context.arc(27.6, 27.6, 2.7, 0, Math.PI * 2))
}

// A speech bubble whose tail ends at the top left, where the pointer points.
function paintBubble(context) {
  context.lineJoin = "round"
  const outline = () => {
    context.moveTo(2, 2)
    context.lineTo(15, 7)
    context.lineTo(25, 7)
    context.quadraticCurveTo(30, 7, 30, 12)
    context.lineTo(30, 21)
    context.quadraticCurveTo(30, 26, 25, 26)
    context.lineTo(12, 26)
    context.quadraticCurveTo(7, 26, 7, 21)
    context.lineTo(7, 12)
    context.closePath()
  }
  context.fillStyle = "#ffffff"
  context.beginPath()
  outline()
  context.fill()
  stroke(context, 2, ink, outline)
  context.fillStyle = "#3f6fd0"
  for (const x of [12.5, 18.5, 24.5]) {
    context.beginPath()
    context.arc(x, 16.5, 1.9, 0, Math.PI * 2)
    context.fill()
  }
}

/** Draws the cursors and gives them to the style sheet. Without a canvas the plain cursors stay. */
export function installCursors(root = document.documentElement) {
  // A drawn cursor names where its point is, and the plain cursor to use where it cannot be shown.
  const make = (paint, x, y, plain) => {
    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext("2d")
    if (!context) return undefined
    paint(context)
    return `url(${canvas.toDataURL("image/png")}) ${x} ${y}, ${plain}`
  }
  const cursors = { attack: make(paintSword, 3, 3, "crosshair"), talk: make(paintBubble, 2, 2, "help") }
  for (const [name, value] of Object.entries(cursors)) if (value) root.style.setProperty(`--cursor-${name}`, value)
}
