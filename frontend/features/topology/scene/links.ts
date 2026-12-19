import {
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Route } from '../model/fabric'

export type SocketAnchor = { host: string; socket: Vector3; width: number }
function cable(points: Vector3[], route: Route) {
  const path = new CatmullRomCurve3(points)
  const dashed = route.scope === 'segment' || !route.active
  const steps = Math.max(16, Math.ceil(path.getLength() * 12))
  const sides = 8
  const tube = new TubeGeometry(path, steps, dashed ? 0.032 : 0.039, sides, false)
  if (dashed && tube.index) {
    const indices = []
    const stride = sides * 6
    for (let i = 0; i < steps; i += 4)
      indices.push(...tube.index.array.slice(i * stride, (i + 2) * stride))
    tube.setIndex(indices)
  }
  const mesh = new Mesh(
    tube,
    new MeshStandardMaterial({
      color: route.color,
      emissive: route.color,
      emissiveIntensity: 0.26,
      roughness: 0.34,
      transparent: true,
    }),
  )
  mesh.name = route.id
  return mesh
}

function plug(group: Group, route: Route, { socket, width }: SocketAnchor) {
  const radius = Math.min(0.081, width * 0.46)
  const boot = new Mesh(
    new CylinderGeometry(0.04, radius, 0.2, 8),
    new MeshStandardMaterial({ color: route.color, roughness: 0.32, transparent: true }),
  )
  boot.rotation.x = -Math.PI / 2
  boot.position.copy(socket)
  boot.position.z -= 0.09
  boot.name = route.id
  group.add(boot)
}

function terminal(position: Vector3, path: Route) {
  const end = new Mesh(
    path.scope === 'local' ? new RingGeometry(0.056, 0.114, 24) : new SphereGeometry(0.08, 10, 7),
    new MeshBasicMaterial({ color: path.color, transparent: true }),
  )
  end.position.copy(position)
  end.name = path.id
  return end
}

function openLeads(routes: Route[], ports: Map<string, SocketAnchor>) {
  const byHost = new Map<string, SocketAnchor[]>()
  for (const r of routes) {
    if (r.scope !== 'local') continue
    const port = ports.get(r.sockets[0] ?? '')
    if (port) byHost.set(port.host, [...(byHost.get(port.host) ?? []), port])
  }
  const tips = new Map<SocketAnchor, Vector3>()
  for (const row of byHost.values()) {
    row.sort((a, b) => a.socket.x - b.socket.x)
    const pitch = Math.min(0.235, 3.1 / row.length)
    row.forEach((anchor, i) => {
      const p = anchor.socket
      const spread = (i - (row.length - 1) / 2) * pitch
      tips.set(anchor, new Vector3(p.x * 1.32 + spread, p.y - 0.39, p.z - 1.31))
    })
  }
  return tips
}

// Give every plug a separate exit, including two PFs on the same HCA. Lanes run
// behind the rack. Short leads terminate locally and never share a trunk.
export function wiring(routes: Route[], ports: Map<string, SocketAnchor>) {
  const group = new Group()
  const tags = new Map<string, Vector3[]>()
  const waypoints: Vector3[] = []
  const tips = openLeads(routes, ports)
  let lane = 0
  const spacing = Math.max(
    0.54,
    Math.min(1, 12 / Math.max(1, routes.filter((r) => r.scope !== 'local').length)),
  )
  for (const route of routes) {
    const attached = route.sockets.flatMap((key) => ports.get(key) ?? [])
    if (attached.length !== route.endpoints.length || !attached.length) continue
    const ends = attached.map(({ socket }) => socket)
    const low = Math.min(...ends.map((p) => p.y))
    const high = Math.max(...ends.map((p) => p.y))
    const mid = (low + high) / 2
    const first = attached[0]
    if (!first) continue
    if (route.protocol !== 'NVLink') for (const anchor of attached) plug(group, route, anchor)
    if (route.scope === 'local') {
      const p = first.socket
      const tip = tips.get(first)
      if (!tip) continue
      const bend = new Vector3(p.x + (tip.x - p.x) * 0.28, p.y - 0.09, p.z - 0.78)
      group.add(cable([p, new Vector3(p.x, p.y, p.z - 0.3), bend, tip], route), terminal(tip, route))
      waypoints.push(tip)
      continue
    }
    const channel = lane++
    const rear = -4.88 - channel * 0.18 * spacing
    const side = 2.73 + channel * 0.265 * spacing
    const rise = route.kind === 'NVLink' ? 0.32 : 0
    const trunk = (y: number) => new Vector3(side, y + rise, rear)
    const shared = route.scope === 'segment' || route.scope === 'bridge'
    const branches = attached.map(({ socket: p }, i) => {
      const lift = (i % 5) * 0.064
      const y = p.y + rise
      const out = new Vector3(p.x, y, p.z - 0.25)
      const bend = new Vector3(p.x + 0.18, y + lift, rear)
      const align = new Vector3(side - 0.36, y + lift, rear)
      const tail = shared ? p.y + lift : p.y + Math.sign(mid - p.y) * Math.min(0.32, (high - low) / 3)
      return [p, out, bend, align, trunk(tail)]
    })
    const [a, b] = branches
    if (!a) continue
    if (shared) {
      for (const path of branches) group.add(cable(path, route))
      const ys = branches.map((path) => path[path.length - 1]?.y ?? mid)
      const lo = Math.min(...ys)
      const hi = Math.max(...ys)
      if (hi > lo) group.add(cable([trunk(lo), trunk(hi)], route))
      group.add(terminal(trunk(mid), route))
    } else if (b) {
      if (first.host === attached[1]?.host) {
        // A local NVLink stays on its own tray.
        const left = a[0],
          right = b[0]
        if (!left || !right) continue
        const control = left.clone().lerp(right, 0.5)
        control.y = Math.max(left.y, right.y) + 0.44
        group.add(cable([left, control, right], route))
        waypoints.push(control)
        tags.set(route.id, [control])
        continue
      }
      group.add(cable([...a, ...b.slice().reverse()], route))
    }
    waypoints.push(...branches.flat())
    tags.set(
      route.id,
      [0.5, 0.31, 0.69, 0.2, 0.8].map((t) => trunk(low + (high - low) * t)),
    )
  }
  return { group, tags, waypoints }
}
