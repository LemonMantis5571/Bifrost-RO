// What is being dragged between windows: an item from the inventory, a skill from the Skill Tree or a slot
// of the skill bar. The payload travels in the drag's data under one private type.
const type = "application/x-bifrost"
let current

export function startDrag(event, payload) {
  current = payload
  event.dataTransfer.effectAllowed = "copyMove"
  event.dataTransfer.setData(type, JSON.stringify(payload))
}

globalThis.addEventListener?.("dragend", () => { current = undefined })

// The payload of the drag over `event`, if it is one of Bifrost's. Browsers hide the data until the drop,
// so while dragging this answers from the drag that started here.
export function readDrag(event) {
  if (!event.dataTransfer?.types.includes(type)) return undefined
  try {
    return JSON.parse(event.dataTransfer.getData(type)) ?? current
  } catch {
    return current
  }
}
