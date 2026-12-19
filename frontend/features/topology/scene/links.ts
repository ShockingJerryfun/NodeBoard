import {
  CatmullRomCurve3,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Route } from '../model/fabric'

function cable(points: Vector3[], route: Route) {
  const path = new CatmullRomCurve3(points)
  const dashed = route.kind === 'subnet' || !route.active
  const steps = Math.max(48, Math.ceil(path.getLength() * 14))
  const sides = 8
  const tube = new TubeGeometry(path, steps, dashed ? 0.031 : 0.043, sides, false)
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
      roughness: 0.29,
      transparent: true,
    }),
  )
  mesh.name = route.id
  return mesh
}

// Direct paths terminate on two devices. A subnet is a labelled, abstract
// junction with one dashed branch per port, even with three or more hosts.
export function wiring(routes: Route[], ports: Map<string, { host: string; socket: Vector3 }>) {
  const group = new Group()
  const tags = new Map<string, Vector3[]>()
  const waypoints: Vector3[] = []
  routes.forEach((route, index) => {
    const attached = (route.sockets ?? route.endpoints).flatMap((key) => ports.get(key) ?? [])
    const ends = attached.map(({ socket }) => socket)
    if (ends.length !== route.endpoints.length || ends.length < 2) return
    const lo = Math.min(...ends.map((p) => p.y))
    const hi = Math.max(...ends.map((p) => p.y))
    // Route outside the rear posts. Different trunks occupy different lanes,
    // including when several ports have exactly the same x and z on every tray.
    const lane = index % 8
    const rear = -4.28 - lane * 0.21
    const side = 3.13 + lane * 0.27 + Math.floor(index / 8) * 0.19
    const trunk = (y: number) => new Vector3(side, y, rear)
    const shared = route.kind === 'subnet'
    const onTray = !shared && attached.every((p) => p.host === attached[0]?.host)
    for (const p of ends) {
      const plug = new Mesh(
        new SphereGeometry(0.083, 12, 8),
        new MeshBasicMaterial({ color: route.color, transparent: true }),
      )
      plug.position.copy(p)
      plug.name = route.id
      group.add(plug)
    }
    const rise = route.kind === 'NVLink' ? 0.15 : 0
    const branches = ends.map((p) => {
      const y = p.y + rise
      const start = new Vector3(p.x, y, p.z - 0.26)
      const elbow = new Vector3(p.x + 0.15, y, rear)
      if (onTray) return [p, start, new Vector3(p.x, y, rear)]
      const path = [p, start, elbow, new Vector3(side - 0.33, y, rear)]
      if (shared) path.push(trunk(y))
      else path.push(trunk(y + Math.sign((hi + lo) / 2 - p.y) * Math.min(0.32, (hi - lo) / 3)))
      return path
    })
    const [a, b] = branches
    const [start, end] = ends
    if (!a || !b || !start || !end) return
    if (shared) {
      for (const path of branches) group.add(cable(path, route))
      if (hi > lo) group.add(cable([trunk(lo), trunk(hi)], route))
    } else {
      group.add(cable([...a, ...b.slice().reverse()], route))
    }
    waypoints.push(...branches.flat())
    const along = (t: number) => {
      if (onTray) return trunk(hi + rise).setX(MathUtils.lerp(start.x, end.x, t))
      return trunk(MathUtils.lerp(lo, hi, t) + rise)
    }
    tags.set(route.id, [0.5, 0.31, 0.69, 0.2, 0.8].map(along))
  })
  return { group, tags, waypoints }
}
