import type { Machine, ResourceUnitData as Unit } from '@/shared/resources'
import type { Interconnect } from '@/shared/types/board'
import { portOf, type Jack, type Adapter } from './adapters'

const groups = { UB: ['URMA'], RDMA: ['RDMA'], NVLink: ['gpu'], Ethernet: ['NIC', 'RDMA'] }

export function connections(machines: Machine[], links: Interconnect[]) {
  const resources = new Map(machines.flatMap((m) => m.items.map((r) => [r.id, r] as const)))
  const seen = new Set<string>()
  return links.flatMap((l) => {
    const a = resources.get(l.from)
    const z = resources.get(l.to)
    const kind = l.source === 'LLDP' && a?.group === 'RDMA' && z?.group === 'RDMA' ? 'RDMA' : l.kind
    const id = JSON.stringify([
      kind,
      ...[
        [l.from, l.fromPort],
        [l.to, l.toPort],
      ]
        .map((p) => JSON.stringify(p))
        .sort(),
    ])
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
    return [
      {
        id,
        a,
        z,
        kind,
        source: l.source,
        fromPort: l.fromPort,
        toPort: l.toPort,
      },
    ]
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
  scope: 'direct' | 'segment' | 'bridge' | 'local'
  protocol: Interconnect['kind']
  evidence: 'ubse' | 'lldp' | 'configured' | 'controller' | 'prefix' | 'bridge' | 'carrier'
  label: string
  source: string
  endpoints: string[]
  sockets: string[]
  names: string[]
  active: boolean
  color: string
}

// The physical address of a jack is independent of the resource used to book it.
// In particular the same URMA device can carry multiple unrelated cables.
function pairedPorts(jacks: Jack[], occupied: Set<string>) {
  const byKey = new Map<string, Jack[]>()
  for (const jack of jacks) {
    const key = jack.pin?.local
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), jack])
  }
  const result: Route[] = []
  for (const [key, rows] of byKey) {
    const a = rows[0]
    const peer = a?.pin?.peer
    if (!a || rows.length !== 1 || !peer || key >= peer) continue
    const reverse = byKey.get(peer)
    const b = reverse?.[0]
    if (
      !b ||
      reverse?.length !== 1 ||
      b.pin?.peer !== key ||
      a.unit.serverId === b.unit.serverId ||
      a.state !== 'UP' ||
      b.state !== 'UP' ||
      occupied.has(a.key) ||
      occupied.has(b.key)
    )
      continue
    result.push({
      id: 'ub:' + key + '-' + peer,
      kind: 'UB',
      protocol: 'UB',
      scope: 'direct',
      source: '双端 UBSE',
      evidence: 'ubse',
      label: 'UB · ' + a.name + ' ↔ ' + b.name,
      endpoints: [a.unit.id, b.unit.id],
      sockets: [a.key, b.key],
      names: [a.name, b.name],
      active: true,
      color: colors.UB,
    })
  }
  return result
}

function configured(link: Connection, byResource: Map<string, Adapter>): Route | undefined {
  const { id, a, z, kind, source, fromPort, toPort } = link
  function endpoint(unit: Unit, index?: number) {
    const card = byResource.get(unit.id)
    if (!card)
      return unit.group === 'gpu'
        ? { key: unit.id, name: unit.label, active: !unit.faultReason }
        : undefined
    if (index != null) {
      const jack = card.jacks.find((p) => p.pin?.index === index)
      return jack && { key: jack.key, name: jack.name, active: jack.state === 'UP' }
    }
    // An older device-level UB declaration has no panel position. Attach it
    // to the controller, leaving all real jacks available for discovery.
    if (card.jacks.some((p) => p.pin))
      return { key: 'card:' + unit.id, name: '控制器', active: !unit.faultReason }
    const jack = card.jacks.find((p) => p.key === unit.id)
    return jack && { key: jack.key, name: jack.name, active: jack.state === 'UP' }
  }
  const left = endpoint(a, fromPort)
  const right = endpoint(z, toPort)
  if (!left || !right) return
  const active = left.active && right.active
  const names = [left.name, right.name]
  const controller = left.key === 'card:' + a.id || right.key === 'card:' + z.id
  return {
    id,
    kind,
    protocol: kind,
    scope: 'direct',
    active,
    label: fromPort == null && kind !== 'RDMA' ? kind : kind + ' · ' + names.join(' ↔ '),
    evidence: source === 'LLDP' ? 'lldp' : controller ? 'controller' : 'configured',
    source: source === 'LLDP' ? '双端 LLDP' : controller ? '设备级配置' : '配置',
    endpoints: [a.id, z.id],
    sockets: [left.key, right.key],
    names,
    color: active ? colors[kind] : colors.fault,
  }
}

function collect(map: Map<string, Jack[]>, key: string, port: Jack) {
  const members = map.get(key) ?? []
  members.push(port)
  map.set(key, members)
}

function branch(scope: 'bridge' | 'segment', id: string, label: string, members: Jack[]): Route {
  const protocol = members.every((j) => j.kind === 'RDMA') ? 'RDMA' : 'Ethernet'
  return {
    id: scope + ':' + id,
    scope,
    protocol,
    kind: scope === 'segment' ? 'subnet' : protocol,
    source: scope === 'segment' ? '同网段' : 'LLDP 桥接邻居',
    evidence: scope === 'segment' ? 'prefix' : 'bridge',
    label,
    active: true,
    color: protocol === 'RDMA' ? colors.RDMA : scope === 'segment' ? colors.subnet : colors.Ethernet,
    endpoints: members.map((j) => j.unit.id),
    sockets: members.map((j) => j.key),
    names: members.map((j) => j.name),
  }
}

export function routes(
  machines: Machine[],
  links: Connection[],
  cards: Map<string, Adapter[]>,
): Route[] {
  const all = machines.flatMap((m) => cards.get(m.host.id) ?? [])
  const jacks = all.flatMap((c) => c.jacks)
  const lookup = new Map(all.flatMap((c) => c.ports.map((u) => [u.id, c] as const)))
  const declared = links.flatMap((l) => configured(l, lookup) ?? [])
  const paired = pairedPorts(jacks, new Set(declared.flatMap((l) => l.sockets)))
  const concrete = [...declared.filter((r) => r.kind === 'UB' && r.evidence !== 'controller'), ...paired]
  const result = declared.filter(
    (l) =>
      l.evidence !== 'controller' ||
      !concrete.some((p) => l.endpoints.every((u) => p.endpoints.includes(u))),
  )
  result.push(...paired)
  const connected = new Set(result.flatMap((r) => r.sockets))
  const bridges = new Map<string, Jack[]>()
  const networks = new Map<string, Jack[]>()
  for (const jack of jacks) {
    if (jack.state !== 'UP' || connected.has(jack.key) || jack.kind === 'UB') continue
    const bridge = portOf(jack.unit)?.bridge
    if (bridge?.id && bridge.port) collect(bridges, bridge.id, jack)
  }
  let number = 0
  for (const [key, members] of bridges) {
    const ids = members.map((p) => portOf(p.unit)?.bridge?.port)
    if (new Set(ids).size !== members.length) continue
    result.push(branch('bridge', key, '桥接邻居 ' + ++number, members))
    for (const m of members) connected.add(m.key)
  }
  for (const jack of jacks) {
    if (jack.state !== 'UP' || connected.has(jack.key) || jack.kind === 'UB') continue
    const network = subnet(jack.unit)
    if (network) collect(networks, network, jack)
  }
  for (const [net, members] of networks) {
    if (new Set(members.map((j) => j.unit.serverId)).size < 2) continue
    result.push(branch('segment', net, net, members))
    for (const m of members) connected.add(m.key)
  }
  // A link-up without an identified peer gets its own short, open-ended lead.
  // It must never increase the inter-host link count or imply a shared fabric.
  for (const jack of jacks) {
    if (jack.state !== 'UP' || connected.has(jack.key) || (jack.kind === 'UB' && !jack.pin)) continue
    result.push({
      id: 'open:' + jack.key,
      scope: 'local',
      kind: jack.kind,
      protocol: jack.kind,
      label: jack.kind + ' · ' + jack.name,
      source: '本端已连接 · 对端未知',
      evidence: 'carrier',
      endpoints: [jack.unit.id],
      sockets: [jack.key],
      names: [jack.name],
      active: true,
      color: colors[jack.kind],
    })
  }
  return result
}

// Filtering the page must not change the meaning of the underlying observations.
export function visibleRoutes(paths: Route[], machines: Machine[]) {
  const visible = new Set(machines.flatMap((m) => m.items.map((u) => u.id)))
  return paths.flatMap((route) => {
    const indices = route.endpoints.flatMap((key, i) => (visible.has(key) ? [i] : []))
    if (indices.length === route.endpoints.length) return [route]
    if (route.scope === 'direct' || !indices.length) return []
    const subset = (rows: string[]) => rows.filter((_, i) => indices.includes(i))
    const endpoints = subset(route.endpoints)
    if (route.scope === 'segment' && new Set(endpoints.map((k) => k.split(':')[0])).size < 2) return []
    return [{ ...route, endpoints, sockets: subset(route.sockets), names: subset(route.names) }]
  })
}

export function portPeer(route: Route | undefined, key: string, units: Map<string, Unit>) {
  if (!route || route.scope === 'local') return '对端未知'
  if (route.scope !== 'direct')
    return route.scope === 'segment' ? '同网段 · ' + route.label : route.label
  const opposite = route.sockets[0] === key ? 1 : 0
  const remote = units.get(route.endpoints[opposite] ?? '')
  return remote
    ? [
        remote.serverName,
        remote.label,
        route.names[opposite] === remote.label ? '' : route.names[opposite],
      ]
        .filter(Boolean)
        .join(' · ')
    : '对端未知'
}
