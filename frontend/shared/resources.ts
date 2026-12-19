import { active, overlaps, size, time, date, fmtDate } from './format'
import type { Booking, Host, State, Resource, PCI, Port, Device, Metrics } from './types/board'

export const statuses = {
  available: '空闲',
  mine: '我的预约',
  occupied: '他人预约',
  fault: '设备异常',
  offline: '离线或未知',
}
export type ResourceStatus = keyof typeof statuses
export type ViewMode = 'dashboard' | 'topology'
export interface Reading {
  label: string
  percent: number | null
  text?: string
  note?: string
}
export interface ResourceUnitData {
  id: string
  serverId: string
  serverName: string
  group: string
  label: string
  spec: string
  status: ResourceStatus
  faultReason?: string
  numa?: number | null
  hardware?: Port | Device
  volume?: Metrics['disks'][number]
  metrics: Reading[]
  reservations: Booking[]
}
export type Machine = { host: Host; items: ResourceUnitData[]; all?: ResourceUnitData }
export function endTime(end: number, now: number) {
  return (fmtDate(now).slice(0, 10) === fmtDate(end).slice(0, 10) ? '' : date(end) + ' ') + time(end)
}
export function ratio(used: number | null, total: number | null) {
  return used === null || !total ? null : Math.max(0, Math.min(100, (100 * used) / total))
}
export function level(v: number) {
  return v >= 85 ? 'high' : v >= 60 ? 'mid' : 'low'
}
export function pcie(p: PCI) {
  const versions: Record<string, string> = {
    '2.5': '1.0',
    '5': '2.0',
    '8': '3.0',
    '16': '4.0',
    '32': '5.0',
    '64': '6.0',
  }
  if (!p.gtps && !p.width) return ''
  const version = p.gtps ? versions[p.gtps] || p.gtps + ' GT/s' : ''
  return ['PCIe', version, p.width ? '×' + p.width : ''].filter(Boolean).join(' ')
}
function portReading(p: Port, key: 'rx' | 'tx'): Reading {
  const v = p[key] ?? null
  return {
    label: key.toUpperCase(),
    percent: ratio(v, p.speed ? p.speed * 125000 : null),
    text: v === null ? '—' : size(v) + '/s',
  }
}
function describe(n: Host, r: Resource, bookings: Booking[]): ResourceUnitData {
  const id = n.id + ':' + r.key,
    m = n.metrics
  const reservations = bookings.filter((b) => overlaps(b, id, b.start, b.end))
  const port = m?.ports.find((p) => p.kind + '-' + p.name === r.key)
  const gpu = m?.gpus.find((g) => g.key === r.key)
  const cpu = m?.nodes.find((d) => 'numa' + d.id === r.key)
  const unknown =
    port &&
    !['UP', 'ACTIVE', 'DOWN', 'DISABLED', 'ERROR', 'FAULT', 'LOWERLAYERDOWN'].includes(port.state)
  const faultReason = !n.online
    ? '采集离线'
    : unknown
      ? '状态未知'
      : r.down
        ? port?.state === 'DOWN'
          ? '链路断开'
          : '设备异常'
        : ''
  const status: ResourceStatus =
    !n.online || unknown
      ? 'offline'
      : r.down
        ? 'fault'
        : reservations.some((b) => !b.mine)
          ? 'occupied'
          : reservations.length
            ? 'mine'
            : 'available'
  const item: ResourceUnitData = {
    id,
    serverId: n.id,
    serverName: n.name,
    label: r.label,
    spec: '',
    group: r.group,
    status,
    faultReason,
    reservations,
    metrics: [],
  }
  if (r.group === 'disk') {
    item.volume = m?.disks.find((d) => r.key === 'disk-' + (d.path.slice(1) || 'root'))
    item.spec = item.volume?.device ?? ''
  } else if (gpu) {
    item.label = 'GPU ' + gpu.index
    item.spec = gpu.name.replace(/^NVIDIA /, '').replace(/-PCIE-/i, ' · ')
    item.numa = gpu.numa
    item.hardware = gpu
    item.metrics = [
      { label: 'Util', percent: gpu.load },
      { label: 'VRAM', percent: ratio(gpu.used, gpu.total) },
    ]
  } else if (port) {
    item.label = port.name
    item.numa = port.numa
    item.hardware = port
    item.spec = port.interface ?? ''
    item.metrics = [portReading(port, 'rx'), portReading(port, 'tx')]
  } else if (cpu) {
    item.spec = 'CPU ' + cpu.cpus
    item.numa = cpu.id
    item.metrics = [
      { label: 'CPU', percent: cpu.cpu ?? null },
      { label: '内存', percent: cpu.memory ?? null, note: '本 NUMA 域非空闲内存占比，含缓存' },
    ]
  }
  return item
}
export function machines(state: State): Machine[] {
  const bookings = state.bookings.filter((b) => active(b, state.at))
  return state.nodes.map((host) => {
    const items = (host.metrics?.resources ?? []).map((r) => describe(host, r, bookings))
    return {
      host,
      all: items.find((r) => r.group === 'host'),
      items: items.filter((r) => r.group !== 'host'),
    }
  })
}
export function visibleMachines(pool: Machine[], query: string, status: ResourceStatus | null) {
  const word = query.toLowerCase().trim()
  return pool.flatMap((machine) => {
    const { host: n, items } = machine
    const whole = [
      n.name,
      n.address,
      n.metrics?.model,
      n.metrics?.board?.product,
      n.metrics?.board?.model,
    ]
      .join(' ')
      .toLowerCase()
      .includes(word)
    const subset = items.filter(
      (r) =>
        (!status || r.status === status) &&
        (whole ||
          [
            r.label,
            r.spec,
            r.group,
            r.group === 'URMA' ? 'UB' : '',
            r.hardware && 'portName' in r.hardware ? r.hardware.portName : '',
            r.hardware?.bus &&
            n.metrics?.board?.functions.some(
              (f) => f.bus === r.hardware?.bus && f.vendor === '0x15b3' && f.device === '0x1021',
            )
              ? 'CX-7 CX7 ConnectX-7'
              : '',
            r.hardware?.bus,
            r.hardware?.connector != null ? n.metrics?.board?.slots[r.hardware.connector]?.label : '',
            ...r.reservations.map((b) => b.name),
          ]
            .join(' ')
            .toLowerCase()
            .includes(word)),
    )
    if (subset.length || (!items.length && whole && (!status || status === 'offline')))
      return [{ ...machine, items: subset }]
    return []
  })
}

// Whole nodes and NUMA groups replace their descendants. Selecting a child narrows the selection.
export function includeKeys(previous: string[], additions: string[]) {
  let next = [...previous]
  for (const key of additions) {
    const [host, part = ''] = key.split(':')
    next = next.filter(
      (k) =>
        k !== key &&
        k !== host + ':all' &&
        !(part === 'all' && k.startsWith(host + ':')) &&
        !(part.includes('/cpu') && k === key.split('/cpu')[0]) &&
        !k.startsWith(key + '/cpu'),
    )
    next.push(key)
  }
  return next
}
export function conflictMessage(state: State, keys: string[], from: number, to: number) {
  if (!keys.length) return '请从页面选择要预约的资源'
  if (keys.length > 128) return '单次最多选择 128 项资源'
  if (
    !(
      from < to &&
      from >= state.at - 300 &&
      to > state.at &&
      from <= state.at + 90 * 86400 &&
      to - from <= 7 * 86400
    )
  )
    return '请在未来 90 天内选择有效时段，单次最长 7 天'
  for (const key of keys) {
    const [host, resource = ''] = key.split(':')
    const node = state.nodes.find((n) => n.id === host)
    const item = node?.metrics?.resources.find((r) => r.key === resource.split('/cpu')[0])
    const title = (node?.name ?? host) + ' · ' + (item?.label ?? resource)
    if (!node?.online || !item || item.down) return title + ' 已离线、断开或状态未知，请移除该项'
    const booked = state.bookings.find((b) => overlaps(b, key, Math.max(from, state.at), to))
    if (booked)
      return (
        title +
        ' 与 ' +
        booked.name +
        ' 的预约冲突（' +
        endTime(booked.start, state.at) +
        ' – ' +
        endTime(booked.end, state.at) +
        '）'
      )
  }
  return ''
}
