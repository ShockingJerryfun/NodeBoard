import { Group, Vector3 } from 'three'
import type { Chassis, Part } from './model'
import { Parts } from './parts'
import { adapter, port } from './network'

const silver = 0xc2ced7,
  edge = 0xe1e7ec,
  steel = 0x778493,
  gunmetal = 0x344154,
  dark = 0x172130,
  black = 0x0b131e,
  pcb = 0x11564c,
  trace = 0x308578,
  jade = 0x23a67d,
  copper = 0xc58044,
  gold = 0xe7b657,
  latch = 0x388ee6
const sides = [-1, 1]

function baseplate(b: Parts) {
  b.box(0, 0.034, 0, 4.35, 0.1, 7.35, gunmetal, true)
  b.box(0, 0.09, 0, 4.31, 0.029, 7.31, dark)
}

function motherboard(b: Parts) {
  b.box(0, 0.117, -1.228, 4.245, 0.065, 4.845, pcb)
  for (const side of sides) {
    for (const z of [-3.48, -1.045, 1.015]) {
      b.pin(side * 2.07, 0.154, z, 0.057, 0.02, gold)
      b.pin(side * 2.07, 0.173, z, 0.03, 0.023, gunmetal)
      b.box(side * 2.07, 0.187, z, 0.04, 0.006, 0.009, silver)
    }
    for (let i = 0; i < 14; i++) {
      const x = side * (0.16 + i * 0.051)
      b.box(x, 0.152, -1.54, 0.009, 0.005, 0.76, trace)
      b.box(x + side * 0.41, 0.152, -1.92 - i * 0.042, 0.82, 0.005, 0.009, trace)
      b.box(x, 0.152, 0.63, 0.008, 0.006, 0.68, trace)
    }
    for (const z of [-0.953, 0.955]) {
      for (let i = 0; i < 11; i++) {
        const x = side * (0.593 + i * 0.083)
        b.box(x, 0.192, z, 0.065, 0.084, 0.083, gunmetal)
        b.box(x, 0.239, z, 0.063, 0.009, 0.075, silver, true)
      }
      for (let i = 0; i < 5; i++) {
        const x = side * (1.57 + i * 0.104)
        b.pin(x, 0.219, z, 0.042, 0.133, dark)
        b.pin(x, 0.289, z, 0.038, 0.014, silver)
      }
      b.box(side * 0.303, 0.2, z, 0.4, 0.093, 0.127, black)
      for (let i = 0; i < 8; i++)
        b.box(side * (0.136 + i * 0.047), 0.25, z, 0.018, 0.014, 0.074, gold, true)
    }
  }
  // Signal traces, SMD passives and retention screws in the rear I/O zone.
  for (let i = 0; i < 8; i++) {
    const x = -1.938 + i * 0.264
    for (let j = 0; j < 4; j++) {
      b.box(x + j * 0.035, 0.153, -2.44, 0.011, 0.005, 1.425 - j * 0.05, trace)
      b.box(x + 0.061 + j * 0.035, 0.153, -3.153 + j * 0.025, 0.13, 0.006, 0.009, trace)
      b.box(x + j * 0.039, 0.162, -3.323, 0.024, 0.015, 0.069, 0xc3ae77, true)
    }
    for (const z of [-3.44, -1.16]) {
      b.box(x, 0.171, z, 0.117, 0.041, 0.072, black)
      b.box(x + 0.086, 0.172, z, 0.029, 0.04, 0.072, edge, true)
    }
    if (i % 2 === 0) {
      b.pin(x + 0.154, 0.155, -2.818, 0.049, 0.021, gold)
      b.pin(x + 0.154, 0.176, -2.818, 0.026, 0.023, gunmetal)
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = -2.042 + i * 0.183
    b.box(x, 0.17, -3.591, 0.145, 0.043, 0.089, black)
    for (let j = 0; j < 5; j++) b.box(x + (j - 2) * 0.027, 0.197, -3.59, 0.008, 0.017, 0.069, gold, true)
  }
  // Auxiliary controllers and the rear sheet-metal air duct are illustrative.
  b.box(0.807, 0.186, -1.68, 0.544, 0.07, 0.508, black)
  for (let i = 0; i < 10; i++) b.box(0.585 + i * 0.049, 0.27, -1.68, 0.025, 0.115, 0.43, steel, true)
  for (let i = 0; i < 8; i++) {
    b.pin(0.694 + i * 0.132, 0.216, -2.127, 0.041, 0.13, gunmetal)
    b.pin(0.694 + i * 0.132, 0.287, -2.127, 0.038, 0.015, silver)
  }
}

function cooling(b: Parts, h: number) {
  const wall = Math.min(h * 0.85, 0.716)
  // Hot-swap backplane, connectors and rails along the storage cage.
  b.box(0, 0.27, 1.984, 4.164, 0.382, 0.052, pcb)
  for (let i = 0; i < 16; i++) {
    const x = (i - 7.5) * 0.247
    b.box(x, 0.468, 1.984, 0.196, 0.058, 0.069, black)
    b.box(x, 0.498, 1.984, 0.148, 0.01, 0.023, copper, true)
  }
  for (const s of sides) {
    b.box(s * 2.074, 0.316, 2.836, 0.061, 0.486, 1.547, steel, true)
    b.box(s * 2.074, 0.562, 2.836, 0.084, 0.026, 1.547, edge, true)
    b.box(s * 2.123, 0.245, -0.173, 0.035, 0.106, 4.79, dark)
    for (let j = 0; j < 11; j++) b.box(s * 2.13, 0.316, -2.48 + j * 0.428, 0.059, 0.037, 0.091, black)
  }
  b.box(0, 0.147, 1.865, 4.26, 0.068, 0.142, gunmetal)
  b.box(0, 0.145, 1.256, 4.26, 0.066, 0.096, gunmetal)
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.69,
      y = 0.116 + wall * 0.5,
      r = Math.min(0.297, wall * 0.45)
    b.box(x, y, 1.51, 0.664, wall, 0.505, dark)
    b.box(x, y, 1.755, 0.62, wall * 0.94, 0.043, gunmetal)
    b.fanHub(x, y, 1.79, r, 0.045, black)
    for (let j = 0; j < 11; j++) b.blade(x, y, 1.822, (j * 2 * Math.PI) / 11, r, 0x4f5b68)
    b.fanHub(x, y, 1.842, r * 0.28, 0.062, steel)
    for (const s of sides) {
      b.box(x + s * 0.279, y + wall * 0.505, 1.49, 0.049, 0.033, 0.463, steel, true)
      b.pin(x + s * 0.273, y + wall * 0.55, 1.664, 0.019, 0.027, silver)
      b.box(x + s * 0.166, y + wall * 0.555, 1.49, 0.04, 0.073, 0.122, latch)
    }
    b.box(x, y + wall * 0.58, 1.49, 0.368, 0.037, 0.113, latch)
    for (let j = 0; j < 6; j++)
      b.box(x - 0.197 + j * 0.077, y + wall * 0.512, 1.331, 0.046, 0.018, 0.093, 0x080f1b)
  }
  b.box(1.72, h * 0.47, -2.59, 0.764, h * 0.72, 2.139, steel, true)
  b.box(1.72, h * 0.83, -2.59, 0.738, 0.04, 2.093, silver, true)
  b.box(1.72, h * 0.47, -3.674, 0.698, h * 0.63, 0.052, dark)
  for (let i = 0; i < 9; i++) {
    b.box(1.72, h * 0.83 + 0.024, -3.45 + i * 0.082, 0.54, 0.012, 0.033, gunmetal)
    b.box(1.452 + i * 0.068, h * 0.46, -3.705, 0.032, h * 0.48, 0.022, steel, true)
  }
  b.box(1.72, h * 0.83 + 0.024, -2.327, 0.595, 0.016, 0.53, edge)
  for (let i = 0; i < 5; i++)
    b.box(1.668, h * 0.83 + 0.035, -2.515 + i * 0.068, 0.383, 0.012, 0.016, steel)
  for (const s of sides) b.pin(1.72 + s * 0.29, h * 0.83 + 0.026, -1.655, 0.033, 0.03, gunmetal)
}

function socket(base: Parts, sink: Parts, p: Part, h: number) {
  const { x, z, width: w, depth: d } = p
  base.box(x, 0.19, z, w, 0.085, d, black)
  base.box(x, 0.239, z, w * 0.894, 0.04, d * 0.94, silver, true)
  base.box(x, 0.263, z, w * 0.779, 0.02, d * 0.8, pcb)
  if (p.fit !== 'installed') return
  base.box(x, 0.29, z, w * 0.673, 0.045, d * 0.715, edge, true)
  base.print(p.name, x, 0.314, z, w * 0.613, d * 0.18, '#334457', '#d9e1e6')
  const rise = Math.max(0.075, Math.min(0.521, h * 0.97 - 0.326))
  sink.box(x, 0.335, z, w, 0.038, d, copper, true)
  sink.box(x, 0.373, z, w, 0.042, d, silver, true)
  // Individual longitudinal cooling fins, mounting bosses and heat pipes.
  const step = w / 19
  for (let i = 0; i < 19; i++) {
    const pos = x + (i - 9) * step
    sink.box(
      pos,
      0.392 + rise * 0.5,
      z,
      step * 0.45,
      rise,
      d * 0.951,
      i % 3 === 1 ? 0x9cadbc : silver,
      true,
    )
    sink.box(pos, 0.394 + rise, z, step * 0.51, 0.009, d * 0.952, edge, true)
  }
  for (const s of sides) {
    for (const t of sides) {
      const xx = x + w * 0.421 * s,
        zz = z + d * 0.409 * t
      sink.pin(xx, 0.39 + rise * 0.5, zz, w * 0.073, rise + 0.018, steel)
      sink.pin(xx, 0.411 + rise, zz, w * 0.05, 0.032, gunmetal)
      sink.box(xx, 0.429 + rise, zz, 0.042, 0.006, 0.012, silver)
    }
    sink.box(x + s * w * 0.5, 0.39 + rise * 0.22, z, 0.026, rise * 0.39, d * 0.79, steel, true)
    sink.box(
      x + s * w * 0.41,
      0.384 + rise * 0.32,
      z + d * 0.482,
      0.047,
      rise * 0.45,
      0.057,
      copper,
      true,
    )
  }
  sink.box(x, 0.405 + rise, z, w * 0.915, 0.019, d * 0.239, gunmetal, true)
  sink.print(p.name, x, 0.416 + rise, z, w * 0.755, d * 0.187, '#f7fcff', '#364455')
}

function dimm(b: Parts, p: Part, h: number) {
  const { x, z, width: w, depth: d } = p
  const rise = Math.min(0.385, h * 0.53)
  const installed = p.fit === 'installed'
  b.box(x, 0.177, z, w * 0.79, 0.079, d, black)
  b.box(x, 0.218, z, w * 0.24, 0.012, d * 0.845, p.fit === 'unknown' ? 0x8b98a6 : gold)
  for (const t of sides)
    b.box(
      x,
      0.227,
      z + d * 0.477 * t,
      w * 0.8,
      0.149,
      d * 0.049,
      p.fit === 'unknown' ? 0x8393a3 : installed ? 0xcfe2d7 : edge,
    )
  if (!installed) return
  b.box(x, 0.215 + rise * 0.5, z, w * 0.323, rise, d * 0.898, 0x14815c)
  b.box(x, 0.215 + rise, z, w * 0.375, 0.018, d * 0.899, 0x55d99d)
  for (let i = 0; i < 8; i++) {
    const zi = z + (i - 3.5) * d * 0.105
    b.box(x, 0.218 + rise * 0.478, zi, w * 0.622, rise * 0.681, d * 0.086, 0x172730)
  }
  for (const t of sides) b.box(x, 0.215 + rise * 0.9, z + d * 0.42 * t, w * 0.345, 0.032, 0.025, gold)
}

function controller(b: Parts, p: Part) {
  const { x, z, width: w, depth: d } = p
  b.box(x, 0.212, z, w, 0.052, d, pcb)
  for (const side of sides) {
    for (let i = 0; i < 9; i++)
      b.box(x + (w * (i - 4)) / 10, 0.239, z + side * d * 0.425, w * 0.046, 0.017, d * 0.145, gold, true)
  }
  b.box(x, 0.263, z, w * 0.92, 0.065, d * 0.73, dark)
  b.pin(x - w * 0.39, 0.296, z - 0.051, w * 0.029, 0.004, gold)
  b.print(p.name.split(' · ')[0] ?? '', x, 0.297, z, w * 0.79, 0.086, '#f0f6ff', '#1b2a3c')
}

function expansion(b: Parts, p: Part, h: number) {
  const { x, z, width: w, depth: d } = p
  const rise = Math.max(0.164, Math.min(0.598, h * 0.925 - 0.181))
  b.box(x, 0.183, z, 0.14 * w, 0.066, d * 0.753, black)
  b.box(x, 0.222, z, 0.044 * w, 0.019, d * 0.688, p.fit === 'unknown' ? steel : gold, true)
  for (const side of sides) b.box(x, 0.23, z + side * d * 0.375, 0.175 * w, 0.11, 0.067, silver)
  if (p.fit !== 'installed') {
    const rail = Math.min(0.62, h * 0.7)
    b.box(x, 0.156 + rail / 2, -3.643, w, rail, 0.039, steel, true)
    b.box(x, 0.16 + rail, -3.632, w, 0.047, 0.112, silver, true)
    b.pin(x + w * 0.37, 0.219 + rail, -3.643, 0.023, 0.033, gunmetal)
    for (let j = 0; j < 7; j++)
      b.box(x + w * (j - 3) * 0.123, 0.166 + rail * 0.46, -3.668, w * 0.061, rail * 0.72, 0.018, dark)
    b.box(x, 0.227, z + d * 0.179, w * 0.84, 0.014, 0.215, 0x103e37)
    b.print(
      p.name.replace(/^PCIe /i, ''),
      x,
      0.235,
      z + d * 0.179,
      w * 0.778,
      0.155,
      '#cee5dd',
      '#103e37',
    )
    return
  }
  if (p.kind === 'slot') {
    b.box(x, 0.203 + rise * 0.5, z, w * 0.885, 0.061, d * 0.965, pcb)
    b.box(x, 0.2 + rise * 0.47, z - d * 0.48, w, rise * 0.92, 0.04, steel, true)
    for (let i = 0; i < 9; i++) {
      b.box(
        x + (i - 4) * w * 0.082,
        0.205 + rise * 0.68,
        z,
        w * 0.045,
        rise * 0.33,
        d * 0.44,
        silver,
        true,
      )
    }
    for (let i = 0; i < 5; i++)
      b.box(x + (i - 2) * w * 0.163, 0.252 + rise * 0.5, z + d * 0.316, w * 0.119, 0.058, 0.197, dark)
    return
  }
  b.box(x, 0.18 + rise * 0.5, z, w * 0.93, rise, d, 0x222f3d, true)
  b.box(x, 0.196 + rise * 0.46, z - d * 0.497, w, rise * 1.03, 0.048, silver, true)
  b.box(x, 0.18 + rise * 0.5, z + d * 0.492, w * 0.91, rise * 0.851, 0.058, black)
  for (let j = 0; j < 9; j++) {
    b.box(
      x + w * (j - 4) * 0.096,
      0.183 + rise * 0.48,
      z - d * 0.51,
      w * 0.049,
      rise * 0.719,
      0.026,
      gunmetal,
    )
  }
  for (let i = 0; i < 14; i++) {
    b.box(
      x + w * (i - 6.5) * 0.061,
      0.18 + rise * 0.48,
      z + d * 0.509,
      w * 0.017,
      rise * 0.731,
      0.044,
      steel,
      true,
    )
    b.box(x + w * (i - 6.5) * 0.061, 0.18 + rise, z + d * 0.38, w * 0.022, 0.061, d * 0.206, steel, true)
  }
  b.box(x, 0.2 + rise, z - d * 0.117, w * 0.94, 0.054, d * 0.767, 0x475262, true)
  b.box(x, 0.229 + rise, z - d * 0.117, w * 0.854, 0.015, d * 0.726, dark, true)
  b.box(
    x - w * 0.365,
    0.247 + rise,
    z - d * 0.117,
    w * 0.06,
    0.024,
    d * 0.686,
    p.kind === 'gpu' ? 0x9add38 : jade,
  )
  b.print(
    p.kind === 'gpu' ? [p.name.split(' · ')[0], p.lanes ? '×' + p.lanes : ''].join(' ').trim() : 'PCIe',
    x + w * 0.061,
    0.244 + rise,
    z - d * 0.118,
    w * 0.648,
    d * 0.088,
    '#f4f8f9',
    '#172130',
  )
  for (const s of sides) b.pin(x + w * 0.39 * s, 0.244 + rise, z - d * 0.43, 0.021, 0.02, silver)
}

function drive(b: Parts, p: Part, h: number) {
  const { x, z, width: w, depth: d } = p
  const height = Math.min(h * 0.86, 0.721)
  const y = 0.104 + height
  b.box(x, 0.104 + height / 2, z, w, height, d, dark)
  for (let j = 0; j < 4; j++) {
    b.box(x, 0.108 + height * (0.21 + 0.176 * j), z + d * 0.556, w * 0.625, 0.019, 0.014, gunmetal)
  }
  b.box(x, y - 0.028, z - 0.048 * d, w * 0.935, 0.075, d * 0.85, silver, true)
  b.box(x, y + 0.025, z - 0.032 * d, w * 0.859, 0.04, d * 0.692, 0x96a7b7, true)
  b.box(x, y + 0.055, z - 0.06 * d, w * 0.706, 0.03, d * 0.43, edge)
  b.print(
    p.name.split(' · ')[0] ?? p.name,
    x,
    y + 0.074,
    z - 0.125 * d,
    w * 0.614,
    d * 0.166,
    '#243047',
    '#e1e7ec',
  )
  for (let i = 0; i < 9; i++)
    b.box(
      x + w * (i - 4) * 0.071,
      y + 0.074,
      z + 0.035 * d,
      w * (i % 3 === 1 ? 0.043 : 0.021),
      0.012,
      0.073 * d,
      gunmetal,
    )
  for (const s of sides) {
    b.box(x + s * w * 0.469, y + 0.024, z, w * 0.041, 0.074, d * 0.924, gunmetal, true)
    for (const t of sides)
      b.pin(x + s * w * 0.346, y + 0.052, z + t * d * 0.279, Math.min(w, d) * 0.036, 0.024, gunmetal)
  }
  const front = z + d * 0.484
  b.box(x, 0.104 + height * 0.5, front, w * 0.932, height * 0.925, d * 0.094, gunmetal)
  b.box(x - w * 0.068, 0.104 + height * 0.5, front + d * 0.048, w * 0.68, height * 0.7, d * 0.036, black)
  for (let i = 0; i < 9; i++)
    b.box(
      x + w * (i - 5) * 0.072,
      0.104 + height * 0.5,
      front + d * 0.067,
      w * 0.024,
      height * 0.668,
      0.014,
      steel,
      true,
    )
  b.box(x + w * 0.352, 0.104 + height * 0.5, front + d * 0.062, w * 0.111, height * 0.68, 0.044, latch)
  b.box(x + w * 0.348, 0.104 + height * 0.833, front + d * 0.077, w * 0.085, 0.027, 0.021, silver)
}

export type Anchor = { part: Part; center: Vector3; bounds: Vector3 }
export function hardware(chassis: Chassis, split: boolean) {
  const group = new Group()
  const base = new Parts(),
    lift = new Parts()
  const h = chassis.height,
    anchors: Anchor[] = []
  if (!chassis.isolated) {
    baseplate(base)
    for (const mark of chassis.modules ?? []) {
      base.box(mark.x, 0.175, -1.15, mark.width * 0.94, 0.023, 0.16, gunmetal)
      base.print(
        mark.name,
        mark.x,
        0.19,
        -1.15,
        Math.min(mark.width * 0.84, 0.54),
        0.14,
        '#ecf6ff',
        '#254766',
      )
    }
  }
  if (chassis.hasSample && !chassis.isolated) {
    motherboard(base)
    cooling(base, h)
  }
  const offset = split ? 1.27 : 0
  for (const p of chassis.parts) {
    let top: number
    switch (p.kind) {
      case 'cpu':
        socket(base, lift, p, h)
        top = Math.min(0.95, h + 0.12)
        break
      case 'dimm':
        dimm(base, p, h)
        top = p.fit === 'installed' ? 0.62 : 0.29
        break
      case 'controller':
        controller(base, p)
        top = 0.302
        break
      case 'slot':
      case 'gpu':
        expansion(base, p, h)
        top = p.fit === 'installed' ? Math.min(h + 0.06, 0.86) : 0.27
        break
      case 'adapter':
        top = adapter(base, p, h, !!chassis.isolated)
        break
      case 'port':
        port(base, p)
        top = 0.5
        break
      case 'drive':
        drive(base, p, h)
        top = Math.min(h + 0.03, 0.9)
        break
    }
    if (p.kind === 'cpu' && split) top = 0.315
    anchors.push({
      part: p,
      center: new Vector3(p.x, (top + 0.14) / 2, p.z),
      bounds: new Vector3(p.width, top - 0.14, p.depth),
    })
    if (p.kind === 'cpu' && split && p.fit === 'installed') {
      top = Math.min(0.95, h + 0.12)
      anchors.push({
        part: p,
        center: new Vector3(p.x, offset + (top + 0.32) / 2, p.z),
        bounds: new Vector3(p.width, top - 0.32, p.depth),
      })
    }
  }
  lift.group.position.y = offset
  group.add(base.finish(), lift.finish())
  return { group, anchors }
}
