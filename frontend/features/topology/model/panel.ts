import type { Machine, ResourceUnitData as Unit } from '@/shared/resources'
import type { Adapter, Jack } from './adapters'
import type { Route } from './fabric'

type Socket = {
  key: string
  unit: Unit
  label: string
  kind: Route['protocol']
  jack?: Jack
  routes: Route[]
}
type Bank = { key: string; name: string; title: string; sockets: Socket[] }
type Row = { machine: Machine; banks: Bank[] }

function panelName(card: Adapter) {
  if (card.controller != null) return card.label
  if (card.label.startsWith('CX-7')) return 'CX-7'
  return card.legend
}

// Port positions are independent of link status. Missing samples stay on the
// panel, and an explicit controller link never occupies a physical port.
export function panels(
  machines: Machine[],
  cards: Map<string, Adapter[]>,
  routes: Route[],
  filter?: Route['protocol'],
) {
  const bySocket = new Map<string, Route[]>()
  for (const r of routes) {
    for (const key of r.sockets) bySocket.set(key, [...(bySocket.get(key) ?? []), r])
  }
  const rows: Row[] = []
  const order = { UB: 0, RDMA: 1, Ethernet: 2, NVLink: 3 }
  for (const machine of machines) {
    const visible = new Set(machine.items.map((u) => u.id))
    const banks: Bank[] = []
    for (const card of cards.get(machine.host.id) ?? []) {
      const sockets: Socket[] = []
      for (const jack of card.jacks) {
        const paths = bySocket.get(jack.key) ?? []
        if (!visible.has(jack.unit.id) || (filter && jack.kind !== filter && !paths.length)) continue
        sockets.push({
          key: jack.key,
          unit: jack.unit,
          label: jack.name,
          kind: jack.kind,
          jack,
          routes: paths,
        })
      }
      for (const unit of card.ports) {
        const key = 'card:' + unit.id
        const paths = bySocket.get(key)
        if (paths) sockets.push({ key, unit, label: '整卡', kind: 'UB', routes: paths })
      }
      if (sockets.length)
        banks.push({ key: card.key, name: panelName(card), title: card.label, sockets })
    }
    const gpus = machine.items.filter((u) => u.group === 'gpu' && bySocket.has(u.id))
    if (gpus.length)
      banks.push({
        key: 'NVLink',
        name: 'NVLink',
        title: 'NVLink',
        sockets: gpus.map((unit) => ({
          key: unit.id,
          unit,
          label: unit.label,
          kind: 'NVLink',
          routes: bySocket.get(unit.id) ?? [],
        })),
      })
    banks.sort(
      (a, b) => order[a.sockets[0]?.kind ?? 'Ethernet'] - order[b.sockets[0]?.kind ?? 'Ethernet'],
    )
    if (banks.length) rows.push({ machine, banks })
  }
  return rows
}

type Point = { x: number; y: number }
type Arm = Point & { track: number }
type Line = { route: Route; path: string; end?: Point; start: string }
const gap = 10
const height = 74
const inset = 7
const trackStep = 6
const laneStep = 12
function elbow(arm: Arm, lane: number) {
  const { x, y, track } = arm
  return 'M' + x + ' ' + y + ' V' + (track - 8) + ' q0 8 8 8 H' + (lane - 8)
}
function cable(route: Route, arms: Arm[], lane: number): Line | undefined {
  const a = arms[0]
  if (!a || arms.length !== route.sockets.length) return
  const start = route.sockets[0] ?? ''
  if (route.scope === 'local') {
    return { route, start, path: 'M' + a.x + ' ' + a.y + 'v14', end: { x: a.x, y: a.y + 14 } }
  }
  const b = arms[1]
  if (route.scope === 'direct' && b) {
    if (a.y === b.y) {
      const left = Math.min(a.x, b.x)
      const right = Math.max(a.x, b.x)
      const y = Math.max(a.track, b.track)
      return {
        route,
        start,
        path: 'M' + left + ' ' + a.y + 'V' + (y - 8) + 'q0 8 8 8H' + (right - 8) + 'q8 0 8 -8V' + a.y,
      }
    }
    const [top, bottom] = a.track < b.track ? [a, b] : [b, a]
    const path =
      elbow(top, lane) +
      'q8 0 8 8V' +
      (bottom.track - 8) +
      'q0 8 -8 8H' +
      (bottom.x + 8) +
      'q-8 0 -8 -8V' +
      bottom.y
    return { route, start, path }
  }
  // The junction is an observed bridge or a shared prefix, never a host.
  const tracks = arms.map((p) => p.track)
  const lo = Math.min(...tracks)
  const hi = Math.max(...tracks)
  const path = arms.map((arm) => elbow(arm, lane) + 'h8').join('') + 'M' + lane + ' ' + lo + 'V' + hi
  return { route, start, path, end: { x: lane, y: (lo + hi) / 2 } }
}

// Give each connection its own lane and route the nearest plugs first. This
// keeps cables off the labels, even when a host has many attached adapters.
export function diagram(rows: Row[], routes: Route[], available: number) {
  const wide = routes.filter((r) => r.scope !== 'local')
  const gutter = wide.length ? 24 + wide.length * laneStep : 0
  const compact = available < 620
  const label = compact ? 77 : Math.min(145, Math.max(98, available * 0.13))
  function minimum(bank: Bank) {
    const long = bank.sockets.some((s) => s.label.length > 4)
    const step = compact ? (long ? 61 : 34) : long ? 77 : 46
    return Math.max(compact ? 64 : 78, bank.sockets.length * step + inset * 2) + gap
  }
  const span = Math.max(0, ...rows.map((r) => r.banks.reduce((sum, bank) => sum + minimum(bank), 0)))
  const width = Math.ceil(Math.max(available, span + label + gutter))
  const arms = new Map<string, Map<string, Arm>>()
  let y = 4
  const nodes = rows.map(({ machine, banks }) => {
    const top = y
    let x = label
    const unit = Math.min(1.65, (width - label - gutter) / Math.max(1, span))
    const groups = banks.map((bank) => {
      const left = x
      const w = minimum(bank) * unit - gap
      x += w + gap
      const step = (w - 2 * inset) / bank.sockets.length
      const sockets = bank.sockets.map((s, i) => ({ ...s, x: left + inset + step * (i + 0.5) }))
      return { ...bank, left, width: w, sockets }
    })
    let i = 0
    const sockets = groups.flatMap((g) => g.sockets)
    for (const s of sockets.slice().reverse()) {
      for (const route of s.routes) {
        const map = arms.get(route.id) ?? new Map<string, Arm>()
        map.set(s.key, { x: s.x, y: top + height - 8, track: top + height + 13 + i * trackStep })
        arms.set(route.id, map)
        if (route.scope !== 'local') i++
      }
    }
    y += height + Math.max(23, 16 + i * trackStep)
    const jacks = sockets.flatMap((s) => s.jack ?? [])
    return { host: machine.host, top, groups, jacks }
  })
  let i = 0
  const lines = routes.flatMap((r) => {
    const points = r.sockets.flatMap((key) => arms.get(r.id)?.get(key) ?? [])
    const lane = width - gutter + 13 + (r.scope === 'local' ? 0 : i++ * laneStep)
    return cable(r, points, lane) ?? []
  })
  return { width, height: y, label, nodes, lines }
}
