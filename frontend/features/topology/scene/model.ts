import type { Machine, ResourceUnitData as Unit } from '@/shared/resources'
import { pcie } from '@/shared/resources'
import { size } from '@/shared/format'
import { describeStick, drivePlace, ioRoute, physicalMap, type Stick } from '../model/machine'
import type { PhysicalPort } from '@/shared/types/board'
import { adapters, physicalJacks, type Adapter } from './adapters'
import { ioGeometry, type Layout, type Module } from '../model/layouts'

export type PartKind = 'adapter' | 'cpu' | 'dimm' | 'port' | 'gpu' | 'slot' | 'drive' | 'controller'
export type Fit = 'installed' | 'empty' | 'unknown'
export type Part = {
  id: string
  kind: PartKind
  name: string
  note: string
  units: string[]
  fit: Fit
  x: number
  z: number
  width: number
  depth: number
  up?: boolean
  lanes?: number
  jack?: PhysicalPort
  jacks?: PhysicalPort[]
  io?: string
  adapter?: Pick<Adapter, 'placement' | 'legend'>
}
export type Chassis = {
  id: string
  physical: boolean
  height: number
  parts: Part[]
  isolated?: boolean
  modules?: { name: string; x: number; width: number }[]
  hasSample: boolean
  online: boolean
}
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

function location(unit: Unit, m: Machine) {
  const index = unit.hardware?.connector
  return index != null ? m.host.metrics?.board?.slots[index]?.label : undefined
}

// Dimensions in decimetres. Only a matched catalogue controls physical
// socket and DIMM order. Unmatched groups have no invented slot identity.
export function chassis(machine: Machine, layouts: Layout[]): Chassis {
  const { host, items } = machine
  const m = host.metrics
  const board = m && physicalMap(m, items, layouts)
  const parts: Part[] = []
  const result: Chassis = {
    id: host.id,
    physical: !!board?.physical,
    hasSample: !!m,
    online: host.online,
    height: Math.min(2, Math.max(0.44, (board?.facts.chassisU || 2) * 0.44)),
    parts,
  }
  if (!m) return result
  const add = (part: Part) => parts.push({ ...part, id: host.id + ':' + part.id })
  const memory = items.filter((r) => r.group === 'memory').map((r) => r.id)
  function bank(sticks: Stick[], x: number, z: number, width: number, depth: number) {
    if (!sticks.length) return
    const step = width / sticks.length
    sticks.forEach((s, i) => {
      const bytes = s.module?.bytes
      const fit = bytes == null ? 'unknown' : bytes === 0 ? 'empty' : 'installed'
      add({
        kind: 'dimm',
        id: 'ram:' + s.key,
        name: s.module?.label || s.key,
        note: describeStick(s),
        units: fit === 'installed' ? memory : [],
        fit,
        x: x + (i + 0.5) * step,
        z,
        width: step,
        depth,
      })
    })
  }
  const sockets = Array.from(new Set(m.nodes.map((n) => n.socket)))
  const tiles =
    board?.tiles ??
    sockets.map((socket) => ({
      socket,
      label: 'Socket ' + (socket ?? '?'),
      left: [],
      right: [],
      nodes: m.nodes
        .filter((n) => n.socket === socket)
        .map((data) => ({
          data,
          unit: items.find((r) => r.group === 'cpu' && r.numa === data.id),
        })),
    }))
  const cols = Math.min(2, tiles.length)
  const rows = Math.max(1, Math.ceil(tiles.length / 2))
  const sticks = board?.physical ? [] : (board?.sticks ?? [])
  const unplaced = sticks.filter((s) => s.module?.socket == null || !sockets.includes(s.module.socket))
  const rowDepth = (unplaced.length ? 1.56 : 1.98) / rows
  tiles.forEach((tile, index) => {
    const span = 4.12 / cols
    const x = ((index % cols) + 0.5 - cols / 2) * span
    const z = -1.05 + (Math.floor(index / cols) + 0.5) * rowDepth
    const w = Math.min(0.81, span * 0.38)
    const bankWidth = (span - w) * 0.46
    const assigned = sticks.filter((s) => s.module?.socket != null && s.module.socket === tile.socket)
    const half = Math.ceil(assigned.length / 2)
    const left = board?.physical ? tile.left : assigned.slice(0, half)
    const right = board?.physical ? tile.right : assigned.slice(half)
    bank(left, x - w / 2 - bankWidth, z, bankWidth, Math.min(rowDepth * 0.87, 1.49))
    bank(right, x + w / 2, z, bankWidth, Math.min(rowDepth * 0.87, 1.49))
    const identified = tile.socket != null
    add({
      kind: 'cpu',
      id: 'socket:' + tile.socket,
      name: identified ? tile.label : 'Socket 未知',
      note: [
        m.model,
        identified ? 'Socket ' + tile.socket : '归属未知',
        'NUMA ' + tile.nodes.map((n) => n.data.id).join(' / '),
      ].join(' · '),
      units: tile.nodes.flatMap((n) => (n.unit ? [n.unit.id] : [])),
      fit: identified ? 'installed' : 'unknown',
      x,
      z,
      width: w * 0.95,
      depth: Math.min(1.24, rowDepth * 0.76),
    })
  })
  if (unplaced.length) bank(unplaced, -2.02, 0.75, 4.04, 0.34)
  result.modules = addIO(
    machine,
    board?.slots ?? [],
    ioGeometry(m.board ?? undefined, layouts) ?? [],
    add,
  )
  addDrives(board?.drives ?? [], add)
  if (board) addControllers(board, add)
  return result
}

type Board = NonNullable<ReturnType<typeof physicalMap>>
type Add = (p: Part) => void

// Integrated PCI functions have addresses, but usually no physical coordinates.
// Give each a pickable symbol along the board edge without claiming a PCIe slot.
function addControllers(board: Board, add: Add) {
  const classes = {
    display: '显示控制器',
    storage: '存储控制器',
    network: '网络控制器',
    accelerator: '加速器',
  }
  const functions = board.others.filter((f) => {
    if (f.driver === 'nvme' && board.drives.some(({ data }) => data.bus === f.bus)) return false
    const slot = board.slots.find((s) => s.index === f.connector)
    return !slot || f.kind === 'storage'
  })
  const pitch = Math.min(0.62, 3.92 / Math.max(1, functions.length))
  functions.forEach((f, i) => {
    const slot = f.connector == null ? undefined : board.facts.slots[f.connector]
    const label =
      f.driver === 'hisi_zip'
        ? 'ZIP 压缩加速器'
        : f.driver === 'hibmc-drm'
          ? 'BMC 显示控制器'
          : classes[f.kind]
    add({
      id: 'pci:' + f.bus,
      kind: 'controller',
      name: label + ' · ' + f.bus,
      note: [
        f.driver || '未绑定驱动',
        [f.vendor, f.device].filter(Boolean).join(' / '),
        pcie(f),
        'NUMA ' + (f.numa ?? '?'),
        slot?.label,
        'PCIe 功能，位置为示意',
      ]
        .filter(Boolean)
        .join(' · '),
      fit: 'installed',
      units: [],
      x: (i - (functions.length - 1) / 2) * pitch,
      z: 1.065,
      width: Math.min(pitch * 0.86, 0.39),
      depth: 0.222,
    })
  })
}

type Position = { slot?: Board['slots'][number]; unit?: Unit; card?: Adapter }

function moduleFor({ slot, unit, card }: Position, modules: Module[], machine: Machine) {
  const member = unit ?? card?.ports[0]
  if (card?.controller != null) return modules.find((m) => m.controller === card.controller)
  const num = /(?:^|\s)SLOT\s*(\d+)$/i.exec(slot?.label ?? '')
  const bySlot = num ? modules.filter((m) => m.slots.includes(Number(num[1]))) : []
  const root = member?.hardware?.bridges?.[0]?.split(':').pop()
  const socket = machine.host.metrics?.nodes.find((node) => node.id === member?.numa)?.socket
  const byRoot = modules.filter((m) => m.root === root && m.socket === socket)
  if (bySlot.length && byRoot.length && byRoot[0] !== bySlot[0]) return
  const matches = bySlot.length ? bySlot : byRoot
  return matches.length === 1 ? matches[0] : undefined
}

function addIO(machine: Machine, slots: Board['slots'], modules: Module[], add: Add) {
  const { host, items } = machine
  const io = items.filter((r) => r.hardware)
  const ports = io.filter((u) => u.group !== 'gpu')
  const gpu = io.filter((u) => u.group === 'gpu')
  const order = (a: Unit, b: Unit) =>
    numeric(location(a, machine) ?? a.label, location(b, machine) ?? b.label)
  const cards = adapters(machine, ports.sort(order))
  const positions: Position[] = []
  for (const slot of slots) {
    const attached = gpu.filter((u) => u.hardware?.connector === slot.index)
    const card = cards.find((a) => a.slot === slot.index)
    if (!attached.length && !card) {
      if (/^(DISK|BAY)\s*\d+$/i.test(slot.label) || slot.parts.some((f) => f.kind === 'storage'))
        continue
      if (slot.source === 'sysfs' && !slot.parts.length && slot.state === 'unknown') continue
      positions.push({ slot })
    }
    for (const unit of attached) positions.push({ slot, unit })
    if (card) positions.push({ slot, card })
  }
  for (const unit of gpu) if (!positions.some((e) => e.unit === unit)) positions.push({ unit })
  positions.sort((a, b) =>
    numeric(a.slot?.label ?? a.unit?.label ?? '', b.slot?.label ?? b.unit?.label ?? ''),
  )
  const rear = cards.filter((a) => a.slot == null)
  function network(card: Adapter, x: number, width: number, module?: Module) {
    const { legend, placement } = card
    const depth = placement === 'slot' ? 1.68 : placement === 'onboard' ? 1.23 : 1.04
    const jacks = physicalJacks(card, module)
    const shared = { adapter: { placement, legend }, io: module?.name }
    add({
      kind: 'adapter',
      id: 'adapter:' + card.key,
      name: card.label,
      note: card.info,
      units: card.ports.map((p) => p.id),
      x,
      z: -3.51 + depth / 2,
      width,
      depth,
      fit: 'installed',
      jacks,
      ...shared,
    })
    const count = jacks.length || card.ports.length
    const pitch = (width * 0.94) / count
    for (let i = 0; i < count; i++) {
      const jack = jacks[i]
      const u = card.ports[jack ? 0 : i]
      if (!u) continue
      const hw = u.hardware
      const status = hw && 'state' in hw ? hw.state : ''
      const loc = location(u, machine)
      add({
        kind: 'port',
        id: 'port:' + u.id + (jack ? '/M' + jack.index : ''),
        name: jack ? card.label + ' · M' + jack.index : [loc, u.label].filter(Boolean).join(' · '),
        note: [!loc && !module ? '位置未知' : '', u.group, jack?.state ?? status, u.spec, ioRoute(u)]
          .filter(Boolean)
          .join(' · '),
        units: jack ? card.ports.map((p) => p.id) : [u.id],
        fit: 'installed',
        jack,
        jacks,
        ...shared,
        up: host.online && (jack ? jack.state === 'UP' : !u.faultReason),
        x: x + pitch * (i - (count - 1) / 2),
        z: -3.64,
        width: Math.min(0.24, pitch * 0.92),
        depth: 0.26,
      })
    }
  }

  function place({ slot, unit, card }: Position, x: number, width: number, module?: Module) {
    if (card) {
      network(card, x, width, module)
      return
    }
    const fit =
      unit || slot?.parts.length || slot?.units.length ? 'installed' : (slot?.state ?? 'unknown')
    const anchor = slot?.label || '槽位未知'
    add({
      kind: unit ? 'gpu' : 'slot',
      id: unit ? 'gpu:' + unit.id : 'slot:' + slot?.index,
      name: unit ? unit.spec || unit.label : anchor,
      lanes: unit?.hardware?.width ?? undefined,
      note: unit
        ? anchor + ' · ' + ioRoute(unit)
        : [...new Set((slot?.parts ?? []).map((e) => e.driver || e.kind))].join(' · ') ||
          (fit === 'empty' ? '空槽' : '位置或设备未知'),
      units: unit ? [unit.id] : (slot?.units.map((u) => u.id) ?? []),
      fit,
      x,
      z: -2.42,
      width,
      depth: 2.37,
      io: module?.name,
    })
  }
  const marks: NonNullable<Chassis['modules']> = []
  if (modules.length) {
    const all = [...positions, ...rear.map((card) => ({ card }))]
    const mapped = all.map((part) => ({ part, group: moduleFor(part, modules, machine) }))
    const remainder = mapped.filter((row) => !row.group)
    const span = (3.33 - (remainder.length ? 0.56 : 0)) / modules.length
    modules.forEach((module, i) => {
      const x = -2.08 + span * (i + 0.5)
      marks.push({ name: module.name, x, width: span })
      const rows = mapped
        .filter((row) => row.group === module)
        .sort(
          (a, b) => Number(b.part.card?.controller != null) - Number(a.part.card?.controller != null),
        )
      const pitch = span / Math.max(rows.length, 1)
      rows.forEach(({ part }, j) =>
        place(part, x + pitch * (j - (rows.length - 1) / 2), Math.min(0.91, pitch * 0.93), module),
      )
    })
    remainder.forEach(({ part }, i) =>
      place(part, 0.69 + ((i + 0.5) * 0.56) / remainder.length, 0.51 / remainder.length),
    )
    return marks
  }
  const weights = rear.map((a) => Math.max(0.59, a.ports.length * 0.265))
  const required = weights.reduce((sum, w) => sum + w, 0)
  const portArea = Math.min(
    required,
    positions.length ? (3.33 * rear.length) / (rear.length + positions.length * 0.8) : 3.33,
  )
  const step = (3.33 - portArea) / Math.max(1, positions.length)
  positions.forEach((part, i) => place(part, -2.08 + step * (i + 0.5), Math.min(0.87, step * 0.89)))
  let left = 1.25 - portArea
  rear.forEach((card, i) => {
    const span = (portArea * (weights[i] ?? 0)) / required
    network(card, left + span / 2, span * 0.95)
    left += span
  })
  return marks
}

function addDrives(data: Board['drives'], add: Add) {
  if (!data.length) return
  const drives = [...data].sort((a, b) => numeric(a.data.bay ?? a.data.name, b.data.bay ?? b.data.name))
  const driveCols = Math.min(12, Math.max(4, drives.length))
  const driveDepth = 1.56 / Math.ceil(drives.length / driveCols)
  drives.forEach(({ data: d, links }, i) => {
    const bay = d.bay != null ? drivePlace(d) : '盘位未知' + (d.phy != null ? ' · PHY ' + d.phy : '')
    add({
      kind: 'drive',
      id: 'drive:' + d.name,
      name: d.name + ' · ' + size(d.bytes),
      note: [d.model, bay, d.mounts.length ? '挂载 ' + d.mounts.join('、') : '未关联挂载点']
        .filter(Boolean)
        .join(' · '),
      units: links.map((x) => x.unit.id),
      fit: 'installed',
      x: 4.06 * (((i % driveCols) + 0.5) / driveCols - 0.5),
      z: 3.62 - driveDepth * (Math.floor(i / driveCols) + 0.5),
      width: 3.94 / driveCols,
      depth: driveDepth * 0.98,
    })
  })
}
