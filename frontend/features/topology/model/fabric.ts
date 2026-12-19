import type { Machine, ResourceUnitData as Unit } from '@/shared/resources'
import type { Interconnect } from '@/shared/types/board'

const groups = { UB: ['URMA'], RDMA: ['RDMA'], NVLink: ['gpu'], Ethernet: ['NIC', 'RDMA'] }

export function connections(machines: Machine[], links: Interconnect[]) {
  const resources = new Map(machines.flatMap((m) => m.items.map((r) => [r.id, r] as const)))
  const seen = new Set<string>()
  return links.flatMap((l) => {
    const a = resources.get(l.from)
    const z = resources.get(l.to)
    const id = JSON.stringify([l.kind, ...[l.from, l.to].sort()])
    if (
      !a?.hardware ||
      !z?.hardware ||
      a === z ||
      seen.has(id) ||
      (l.source === 'LLDP' && (a.faultReason || z.faultReason || a.serverId === z.serverId)) ||
      !groups[l.kind].includes(a.group) ||
      !groups[l.kind].includes(z.group)
    )
      return []
    seen.add(id)
    return [{ id, a, z, kind: l.kind, source: l.source, active: !a.faultReason && !z.faultReason }]
  })
}

export type Connection = ReturnType<typeof connections>[number]

// Probes report IPv4 with a prefix length. An equal prefix is only a logical
// grouping. Never turn it into a peer, switch, transport or reachability claim.
function subnet(unit: Unit) {
  const port = unit.hardware
  if (unit.faultReason || !port || !('state' in port) || !['ACTIVE', 'UP'].includes(port.state)) return
  if (typeof port.address !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(port.address))
    return
  const [ip, bits] = port.address.split('/')
  const octets = ip?.split('.').map(Number)
  const prefix = Number(bits)
  if (!octets || prefix < 1 || prefix > 31 || octets.some((n) => n > 255)) return
  const base = octets.map((n, i) => n & (255 << Math.min(8, Math.max(0, 8 * (i + 1) - prefix))))
  return base.join('.') + '/' + prefix
}

export const colors = {
  UB: '#8b5cf6',
  RDMA: '#2374f5',
  Ethernet: '#019caa',
  NVLink: '#32ab54',
  subnet: '#148799',
  fault: '#d95b45',
}
export type Route = {
  id: string
  kind: Interconnect['kind'] | 'subnet'
  label: string
  source: string
  endpoints: string[]
  sockets?: string[]
  active: boolean
  color: string
}

// A local link-up is not peer evidence. Both current snapshots must attest
// to the same two physical endpoints, even when sharing a booking resource.
function ubRoutes(machines: Machine[], configured: Set<string>): Route[] {
  const byKey = new Map<string, { peer: string; unit: Unit; index: number }[]>()
  for (const m of machines) {
    if (!m.host.online) continue
    for (const u of m.items) {
      const hw = u.hardware
      if (!hw || !('physicalPorts' in hw) || u.group !== 'URMA' || configured.has(u.id)) continue
      for (const p of hw.physicalPorts ?? []) {
        if (p.state !== 'UP' || !p.local || !p.peer) continue
        const rows = byKey.get(p.local) ?? []
        rows.push({ peer: p.peer, unit: u, index: p.index })
        byKey.set(p.local, rows)
      }
    }
  }
  const result: Route[] = []
  for (const [key, rows] of byKey) {
    const a = rows[0]
    if (rows.length !== 1 || !a || key >= a.peer) continue
    const reverse = byKey.get(a.peer)
    const b = reverse?.[0]
    if (!b || reverse?.length !== 1 || b.peer !== key || b.unit.serverId === a.unit.serverId) continue
    result.push({
      id: 'ub:' + key + '-' + a.peer,
      kind: 'UB',
      source: '双端 UBSE',
      label: 'UB · M' + a.index + ' ↔ M' + b.index,
      endpoints: [a.unit.id, b.unit.id],
      sockets: [key, a.peer],
      active: true,
      color: colors.UB,
    })
  }
  return result
}

export function routes(machines: Machine[], links: Connection[]): Route[] {
  const result: Route[] = links.map(({ id, a, z, kind, source, active }) => ({
    id,
    kind,
    label: kind,
    source: source === 'LLDP' ? '双端 LLDP' : '配置',
    endpoints: [a.id, z.id],
    active,
    color: active ? colors[kind] : colors.fault,
  }))
  const connected = new Set(result.flatMap((r) => r.endpoints))
  result.push(...ubRoutes(machines, connected))
  const networks = new Map<string, Unit[]>()
  for (const m of machines) {
    for (const unit of m.items) {
      const net = subnet(unit)
      if (!net) continue
      const members = networks.get(net) ?? []
      members.push(unit)
      networks.set(net, members)
    }
  }
  for (const [net, members] of networks) {
    if (new Set(members.map((u) => u.serverId)).size < 2 || members.every((u) => connected.has(u.id)))
      continue
    result.push({
      id: 'subnet:' + net,
      kind: 'subnet',
      label: net,
      source: '同网段',
      endpoints: members.map((u) => u.id),
      active: true,
      color: colors.subnet,
    })
  }
  return result
}
