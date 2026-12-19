import type { Metrics } from '@/shared/types/board'
import type { Drive, MemorySlot } from '@/shared/types/hardware'
import type { ResourceUnitData as Unit } from '@/shared/resources'
import { size } from '@/shared/format'
import { geometry, type Layout } from './layouts'

export type Stick = { key: string; module?: MemorySlot }
export function percent(n: number | null | undefined) {
  return n == null ? '—' : n.toFixed(n > 0 && n < 10 ? 1 : 0) + '%'
}
export function owners(r: Unit) {
  return [...new Set(r.reservations.map((u) => u.name))].join('、')
}
export function ownerLabel(r: Unit) {
  return owners(r) || r.faultReason || '可约'
}
export function describeStick(stick: Stick) {
  const d = stick.module
  if (!d) return stick.key + ' · 未上报'
  const place =
    d.socket == null ? d.bank : ['Socket ' + d.socket, '通道 ' + d.channel, '槽 ' + d.index].join(' · ')
  return [
    d.label,
    place,
    d.bytes === 0 ? '空槽' : d.bytes == null ? '容量未知' : size(d.bytes),
    d.kind && d.kind !== 'Unknown' ? d.kind : '',
    d.speed ? d.speed + ' MT/s' : '',
    d.source,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function drivePlace(d: Drive) {
  return d.bay != null ? '盘位 ' + d.bay : d.phy != null ? 'PHY ' + d.phy : d.bus || '位置未知'
}
export function ioRoute(r: Unit) {
  const hw = r.hardware
  const nearest = hw?.memoryNodes?.length ? '内存 N' + hw.memoryNodes.join('/N') : ''
  const pxm =
    hw && 'proximityDomain' in hw && hw.proximityDomain != null ? 'PXM ' + hw.proximityDomain : ''
  return [
    [r.label, hw?.bus].filter(Boolean).join(' · '),
    ...[...(hw?.bridges ?? [])].reverse(),
    pxm,
    'NUMA ' + (r.numa ?? '?'),
    nearest,
  ]
    .filter(Boolean)
    .join(' → ')
}
export function physicalMap(m: Metrics, items: Unit[], layouts: Layout[]) {
  const f = m.board
  if (!f || f.schema !== 1) return
  const sockets = [...new Set(m.nodes.map((n) => n.socket))].sort(
    (a, b) => (a ?? Infinity) - (b ?? Infinity),
  )
  const layout = geometry(f, sockets, layouts)
  const physical = !!layout
  const sticks: Stick[] = f.dimms.map((module, i) => ({ key: module.label + '-' + i, module }))
  const tiles = (
    layout ??
    sockets.map((socket) => ({
      socket,
      label: 'Socket ' + (socket ?? '?'),
      left: [] as Stick[],
      right: [] as Stick[],
    }))
  ).map((tile) => ({
    ...tile,
    nodes: m.nodes
      .filter((n) => n.socket === tile.socket)
      .map((n) => ({
        data: n,
        unit: items.find((r) => r.group === 'cpu' && r.numa === n.id),
        mem: f.memory.find((v) => v.id === n.id),
      })),
  }))
  const io = items.filter((r) => r.hardware)
  const connected = new Set(io.map((r) => r.hardware?.bus).filter(Boolean))
  const ports = io.filter((r) => r.group !== 'gpu')
  const gpus = io.filter((r) => r.group === 'gpu')
  const slots = f.slots.flatMap((s, i) =>
    s.kind === 'slot'
      ? [
          {
            ...s,
            index: i,
            units: io.filter((r) => r.hardware?.connector === i),
            parts: f.functions.filter((e) => e.connector === i),
          },
        ]
      : [],
  )
  const disks = items
    .filter((r) => r.group === 'disk')
    .map((r) => ({
      unit: r,
      mount: m.disks.find((d) => r.id === r.serverId + ':disk-' + (d.path.slice(1) || 'root')),
    }))
  const drives = [...f.drives]
    .sort(
      (a, b) =>
        (a.bus || '').localeCompare(b.bus || '') ||
        String(a.bay ?? a.phy ?? a.name).localeCompare(String(b.bay ?? b.phy ?? b.name), undefined, {
          numeric: true,
        }),
    )
    .map((d) => ({ data: d, links: disks.filter((x) => x.mount && d.mounts.includes(x.mount.path)) }))
  return {
    facts: f,
    physical,
    tiles,
    sticks,
    slots,
    ports,
    gpus,
    disks,
    drives,
    memory: items.find((r) => r.group === 'memory'),
    pmu: items.find((r) => r.group === 'pmu'),
    others: f.functions.filter((e) => !connected.has(e.bus)),
    installed: f.dimms.filter((d) => d.bytes),
    unknown:
      f.dimms.filter((d) => d.bytes == null).length +
      (layout ? layout.flatMap((t) => [...t.left, ...t.right]).filter((s) => !s.module).length : 0),
    empty: f.dimms.filter((d) => d.bytes === 0).length,
  }
}
