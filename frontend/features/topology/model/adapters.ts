import type { Machine, ResourceUnitData as Unit } from '@/shared/resources'
import type { PhysicalPort, Port } from '@/shared/types/board'
import { ioGeometry, type Layout, type Module } from './layouts'
import type { Connector } from '@/shared/types/hardware'

export type Adapter = {
  placement: 'slot' | 'onboard' | 'logical'
  legend: string
  key: string
  label: string
  info: string
  ports: Unit[]
  slot?: number
  controller?: number
  physical?: PhysicalPort[]
  jacks: Jack[]
}

export type Jack = {
  key: string
  unit: Unit
  kind: 'RDMA' | 'Ethernet' | 'UB'
  name: string
  state: PhysicalPort['state'] | 'OFFLINE'
  rate?: number | null
  basis: string
  pin?: PhysicalPort
}

export function linkSpeed(rate?: number | null) {
  if (!rate || rate <= 0) return '速率未知'
  return rate >= 1000 ? rate / 1000 + ' Gb/s' : rate + ' Mb/s'
}
export function portOf(unit: Unit): Port | undefined {
  return unit.hardware && 'state' in unit.hardware ? unit.hardware : undefined
}
export const jackState = { UP: '已连接', DOWN: '未连接', UNKNOWN: '状态未知', OFFLINE: '离线' }
export function jackTitle(jack: Jack) {
  return [jack.name, jackState[jack.state], jack.basis, linkSpeed(jack.rate)].filter(Boolean).join(' · ')
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))].join(' / ')
}

function deviceKey(port: Unit, connector?: Connector) {
  const hw = port.hardware
  if (hw && 'controller' in hw && hw.controller != null && port.group === 'URMA')
    return 'controller:' + hw.controller
  const bus = hw?.bus
  // SMBIOS may name every onboard function separately (one label per jack).
  // Only combine functions with the same domain, bus and device on that board.
  if (connector?.kind === 'onboard')
    return 'board:' + (bus?.replace(/\.[0-7]$/, '') || port.hardware?.connector)
  if (connector?.kind === 'slot') return 'slot:' + port.hardware?.connector
  // URMA port zero has no suffix. A logical device is not a physical slot.
  return 'device:' + (bus || port.group + ':' + port.label.replace(/\/\d+$/, ''))
}

export function adapters(machine: Machine, layouts: Layout[]) {
  const facts = machine.host.metrics?.board
  const modules = ioGeometry(facts ?? undefined, layouts)
  const ports = machine.items.filter((unit) => portOf(unit))
  const groups = new Map<string, Unit[]>()
  const connector = (port: Unit) => {
    const index = port.hardware?.connector
    return index != null && facts?.schema === 1 ? facts.slots[index] : undefined
  }
  for (const port of ports) {
    if (port.group === 'URMA' && /^bonding/.test(port.label)) continue
    const key = deviceKey(port, connector(port))
    const group = groups.get(key) ?? []
    group.push(port)
    groups.set(key, group)
  }
  const cards: Adapter[] = []
  for (const [key, members] of groups) {
    members.sort(
      (a, b) =>
        (a.hardware?.bus ?? '').localeCompare(b.hardware?.bus ?? '', undefined, { numeric: true }) ||
        a.label.localeCompare(b.label, undefined, { numeric: true }),
    )
    const first = members[0]
    if (!first) continue
    const hw = first.hardware
    const controller = hw && 'controller' in hw ? (hw.controller ?? undefined) : undefined
    const physical = members.map((p) => portOf(p)?.physicalPorts).find((ports) => ports?.length)
    const slot = first.hardware?.connector
    const placement = connector(first)?.kind ?? 'logical'
    const ub = members.some((p) => p.group === 'URMA')
    const rdma = members.some((p) => p.group === 'RDMA')
    const legend = [ub ? 'UB' : '', rdma ? 'RDMA' : ''].filter(Boolean).join('/') || 'LAN'
    const names = unique(members.map((p) => connector(p)?.label ?? ''))
    const buses = new Set(members.map((p) => p.hardware?.bus).filter(Boolean))
    const chips = (facts?.functions ?? []).filter((f) => f.kind === 'network' && buses.has(f.bus))
    const driver = unique(chips.map((f) => f.driver))
    const identity = unique(chips.map((f) => [f.vendor, f.device].filter(Boolean).join(' / ')))
    const where = placement === 'onboard' ? '板载' : placement === 'slot' ? '插卡' : '逻辑设备'
    const cx7 = chips.some((f) => /^0x15b3$/i.test(f.vendor) && /^0x1021$/i.test(f.device))
    const label =
      controller != null
        ? 'UB c' + controller
        : cx7
          ? 'CX-7 · ' + (names || first.label)
          : placement === 'logical'
            ? legend + ' · ' + first.label.replace(/\/\d+$/, '')
            : legend + ' ' + (placement === 'onboard' ? '板载网口' : '网卡') + ' · ' + names
    const info = [
      controller != null ? 'UB 控制器 ' + controller : where,
      cx7 ? 'ConnectX-7' : '',
      placement === 'logical' && controller == null ? '物理位置和形态未知' : '',
      ub ? 'URMA' : '',
      physical?.length ? '' : members.length + ' 个端口',
      driver,
      identity,
      ...members.map((p) => p.label),
    ]
      .filter(Boolean)
      .join(' · ')
    const card: Adapter = {
      key,
      label,
      info,
      placement,
      legend,
      ports: members,
      controller,
      physical,
      jacks: [],
      slot: placement === 'slot' ? (slot ?? undefined) : undefined,
    }
    const mod = controller == null ? undefined : modules?.find((m) => m.controller === controller)
    const pins = physicalJacks(card, mod)
    card.jacks = pins.length
      ? pins.map(
          (pin): Jack => ({
            key: first.id + '/M' + pin.index,
            unit: first,
            kind: 'UB',
            name: 'M' + pin.index,
            state: machine.host.online ? pin.state : 'OFFLINE',
            rate: pin.nominalMbps ?? pin.capacityMbps,
            basis: pin.nominalMbps ? '标称' : pin.capacityMbps ? '能力' : '',
            pin,
          }),
        )
      : members.map((unit): Jack => {
          const port = portOf(unit)
          const state = port?.state ?? ''
          const up = state === 'UP' || state === 'ACTIVE'
          const down = ['DOWN', 'DISABLED', 'LOWERLAYERDOWN'].includes(state)
          const rate = machine.host.online && up ? port?.speed : null
          return {
            key: unit.id,
            unit,
            name: port?.portName || unit.label,
            kind: unit.group === 'URMA' ? 'UB' : unit.group === 'RDMA' ? 'RDMA' : 'Ethernet',
            state: !machine.host.online ? 'OFFLINE' : up ? 'UP' : down ? 'DOWN' : 'UNKNOWN',
            rate,
            basis: rate ? '协商' : '',
          }
        })
    cards.push(card)
  }
  return cards
}

function physicalJacks(card: Adapter, module?: Module) {
  const panel = module?.panel
  if (!panel || module?.controller !== card.controller) return card.physical ?? []
  // Missing telemetry for a known cutout is unknown, not an unplugged cable.
  return panel.map(
    (index): PhysicalPort =>
      card.physical?.find((p) => p.index === index) ?? { index, state: 'UNKNOWN' },
  )
}

export function jacksOf(card: Adapter, unit: Unit) {
  return card.jacks.filter((j) => j.pin || j.unit.id === unit.id)
}
