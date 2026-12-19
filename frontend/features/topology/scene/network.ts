import type { Part } from './model'
import type { Parts } from './parts'

const steel = 0x92a3b4,
  silver = 0xd9e1e7,
  dark = 0x162131,
  gold = 0xd5a344
function finish(p: Part) {
  const ub = p.adapter?.legend.includes('UB')
  const rdma = p.adapter?.legend.includes('RDMA')
  return {
    edge: ub ? 0x9259ed : rdma ? 0x216de1 : 0x23967b,
    board: ub ? 0x34325e : 0x0d574c,
    ink: ub ? '#6233bc' : rdma ? '#134db0' : '#086351',
  }
}

// Slot-mounted boards sit on a riser. A LOM or an unlocated interface is
// shown as a low-profile controller area, without a PCIe edge or rear bracket.
export function adapter(b: Parts, p: Part, h: number, rearLabel: boolean) {
  const { x, z, width: w, depth: d } = p
  const { edge, board, ink } = finish(p)
  const slot = p.adapter?.placement === 'slot'
  const ub = p.adapter?.legend.includes('UB')
  const rear = z - d / 2
  const base = slot ? 0.268 : 0.194
  const rise = Math.min(slot ? 0.29 : 0.128, Math.max(0.076, h - base - 0.125))
  b.box(x, base, z, w, 0.047, d, board)
  if (slot) {
    b.box(x, 0.353, rear - 0.014, w, 0.42, 0.025, steel, true)
    b.box(x, 0.566, rear - 0.065, w, 0.033, 0.134, silver, true)
    b.box(x, 0.569, rear - 0.12, w * 0.74, 0.035, 0.022, edge)
    b.box(x - w * 0.459, base - 0.05, z + 0.1, w * 0.066, 0.133, d * 0.65, dark)
    for (let i = 0; i < 32; i++) {
      if (i === 7) continue
      b.box(x - w * 0.435, base + 0.025, z + (i - 13) * d * 0.019, w * 0.118, 0.009, 0.021, gold, true)
    }
  }
  // Controller package, thermal plate and individual longitudinal fins.
  b.box(x, base + 0.057, z, w * 0.63, 0.067, d * 0.47, dark)
  b.box(x, base + 0.106, z, w * 0.69, 0.043, d * 0.48, ub ? 0xc08756 : steel, true)
  const count = ub ? 12 : 9
  for (let i = 0; i < count; i++) {
    const dx = (i / (count - 1) - 0.5) * w * 0.64
    if (ub && (i === 5 || i === 6)) continue
    b.box(
      x + dx,
      base + 0.127 + rise / 2,
      z,
      (w * 0.31) / count,
      rise,
      d * 0.46,
      ub ? 0x534a77 : silver,
      true,
    )
  }
  const top = base + 0.128 + rise
  for (const s of [-1, 1]) {
    const px = x + s * w * 0.38
    b.box(px, base + 0.043, z, w * 0.048, 0.045, d * 0.7, edge)
    for (const t of [-1, 1]) {
      b.pin(px, base + 0.059, z + t * d * 0.34, w * 0.044, 0.059, gold)
      b.pin(px, base + 0.095, z + t * d * 0.34, w * 0.024, 0.014, dark)
    }
    for (let i = 0; i < 5; i++) {
      const px = x + (i - 2) * w * 0.134
      b.box(px, base + 0.062, z + s * d * 0.345, w * 0.108, 0.068, 0.115, dark)
      b.box(px, base + 0.098, z + s * d * 0.345, w * 0.071, 0.006, 0.072, steel)
      for (const t of [-1, 1])
        b.box(px + t * w * 0.024, base + 0.028, z + s * d * 0.433, w * 0.013, 0.009, d * 0.093, gold)
    }
  }
  b.box(x, top, z, w * 0.69, 0.027, 0.169, edge)
  b.print(
    p.name.startsWith('CX-7') ? 'CX-7' : (p.adapter?.legend ?? ''),
    x,
    top + 0.014,
    z,
    w * 0.665,
    0.144,
    '#ffffff',
    ink,
    rearLabel,
  )
  return Math.max(top + 0.017, slot ? 0.59 : 0)
}

export function port(b: Parts, p: Part) {
  const { x, z, width: w, depth: d } = p
  const { edge } = finish(p)
  const face = z - d / 2
  b.box(x, 0.337, z, w, 0.24, d, steel, true)
  b.box(x, 0.326, face, w * 0.86, 0.168, 0.025, dark)
  b.box(x, 0.337, face - 0.014, w * 0.69, 0.113, 0.008, 0x070e19)
  const contacts = p.adapter?.legend.includes('UB') ? 2 : 1
  for (let row = 0; row < contacts; row++) {
    for (let i = 0; i < 8; i++)
      b.box(
        x + (i - 3.5) * w * 0.079,
        0.28 + row * 0.101,
        face - 0.021,
        w * 0.04,
        0.021,
        0.016,
        gold,
        true,
      )
  }
  for (const s of [-1, 1])
    b.box(x + s * w * 0.447, 0.334, face - 0.014, w * 0.071, 0.199, 0.036, silver, true)
  b.box(x, 0.218, face - 0.012, w * 0.83, 0.023, 0.044, edge)
  b.box(x, 0.461, z, w * 0.87, 0.014, d * 0.86, silver, true)
  for (let i = 0; i < 4; i++) b.box(x, 0.47, z - d * 0.2 + i * 0.046, w * 0.65, 0.005, 0.019, dark)
  b.box(x, 0.449, face - 0.013, w * 0.64, 0.04, 0.042, p.up ? 0x25ee9a : 0x455262)
}
