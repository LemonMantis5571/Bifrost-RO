// Bifrost full outfits have a fixed neck socket, independent of job-specific armor and mounting offsets.
// Frame columns are idle, eight steps, seated, reaching, hurt, wind-up, strike, casting and fallen.
export function outfitPose(action = "idle", index = 0, count = 1, facing = 0) {
  const progress = index / count
  let column = 0
  if (action === "walk") column = 1 + Math.min(7, Math.floor(progress * 8))
  else if (action === "sit") column = 9
  else if (action === "pick") column = 10
  else if (action === "hurt") column = 11
  else if (action === "attack") column = progress < .4 ? 12 : 13
  else if (action === "cast" || action === "skill" || action === "perform") column = 14
  else if (action === "die") column = 15
  return outfitPosition(column, facing)
}

export function outfitPosition(column, facing) {
  const west = facing <= 4 ? -1 : 1
  const bob = column >= 1 && column <= 8 && column % 4 === 2 ? 1 : 0
  const y = column === 9 ? -35 : column === 10 ? -44 : column === 11 ? -52 : column === 15 ? -12 : -55 + bob
  const x = column === 15 ? west * 21 : 0
  return { column, x, y }
}

// The ACT attachment point can shift from the chin to the side of the skull on rear
// views. Follow the actual head picture, including sideways glances and sitting poses.
export function crownAnchor(bodyAnchor, headFrame) {
  const anchor = headFrame?.anchors?.[0]
  const layer = headFrame?.layers.find(l => l.sprIndex >= 0)
  if (!bodyAnchor || !anchor || !layer) return bodyAnchor
  return { x:bodyAnchor.x + layer.x - anchor.x, y:bodyAnchor.y + layer.y - anchor.y }
}

// Reconstruct the ACT reference for the head and any gear that uses that same anchor.
export function outfitAnchor(pose, headFrame) {
  const shift = crownAnchor({ x:0, y:0 }, headFrame)
  return { x:pose.x - shift.x, y:pose.y - (pose.column === 15 ? 0 : 10) - shift.y }
}
