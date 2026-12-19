import { Vector3 } from 'three'
import type { Chassis } from './model'

// The probe supplies chassis height, not rack or U coordinates. Keep input order
// from top to bottom. Opening the rack only adds clearance for inspecting trays.
export function stack(nodes: Chassis[], closed: boolean, split: boolean) {
  const gap = closed ? 0.09 : 3.12
  const levels = nodes.map((node) => ({
    node,
    origin: new Vector3(),
    height: Math.max(0.72, node.height) + (split ? 1.27 : 0),
  }))
  const span = levels.reduce((total, t) => total + t.height + gap, -gap)
  let top = span / 2
  for (const level of levels) {
    level.origin.y = top - level.height
    top = level.origin.y - gap
  }
  return levels
}
