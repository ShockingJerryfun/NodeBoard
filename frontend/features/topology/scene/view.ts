import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MOUSE,
  TOUCH,
  OrthographicCamera,
  PCFSoftShadowMap,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  MathUtils,
  Spherical,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Chassis } from './model'
import { hardware, type Anchor } from './hardware'
import { wiring, type SocketAnchor } from './links'
import { stack } from './rack'
import type { Route } from '../model/fabric'

type Pin = { id: string; options: Vector3[]; host: boolean }
export type Marker = { id: string; x: number; y: number; host: boolean }
export type ViewAngle = 'angle' | 'top' | 'rear'
type Hooks = {
  project: (markers: Marker[]) => void
  hover: (id: string, x: number, y: number) => void
  pick: (id: string) => void
  failed: () => void
}
type Target = { id: string; area: Box3; isolatedBody: boolean }
function dispose(group: Group) {
  const materials = new Set<Material>()
  group.traverse((o) => {
    if (o instanceof Mesh || o instanceof LineSegments) {
      o.geometry.dispose()
      if (o instanceof InstancedMesh) o.dispose()
      if (o.material instanceof MeshBasicMaterial) o.material.map?.dispose()
      materials.add(o.material)
    }
  })
  materials.forEach((mat) => mat.dispose())
  group.clear()
}

function contact() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 384
  const c = canvas.getContext('2d')
  if (c) {
    c.fillStyle = '#213344'
    c.shadowColor = '#142a47'
    c.shadowBlur = 21
    c.shadowOffsetY = 3
    c.fillRect(33, 31, 190, 322)
    c.shadowBlur = 9
    c.fillRect(34, 33, 188, 318)
  }
  const mesh = new Mesh(
    new PlaneGeometry(5.97, 8.98),
    new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      opacity: 0.36,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -0.06
  return mesh
}

function bounds(origin: Vector3, anchor: Anchor) {
  return new Box3().setFromCenterAndSize(origin.clone().add(anchor.center), anchor.bounds)
}

function corners({ min, max }: Box3) {
  const points = []
  for (const x of [min.x, max.x])
    for (const z of [min.z, max.z]) for (const y of [min.y, max.y]) points.push(new Vector3(x, y, z))
  return points
}

export function createView(canvas: HTMLCanvasElement, hooks: Hooks) {
  const ctx = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!ctx) return
  const renderer = new WebGLRenderer({ canvas, context: ctx, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new Scene()
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 500)
  const controls = new OrbitControls(camera, canvas)
  controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE }
  controls.screenSpacePanning = true
  controls.maxPolarAngle = Math.PI - 0.001
  controls.minPolarAngle = 0.001
  controls.rotateSpeed = 0.62
  controls.zoomToCursor = true
  controls.zoomSpeed = 0.84
  const lamp = new DirectionalLight(0xfff6e7, 2.32)
  lamp.position.set(-7, 13, 5)
  lamp.castShadow = true
  lamp.shadow.bias = -0.00025
  lamp.shadow.normalBias = 0.009
  lamp.shadow.mapSize.setScalar(2048)
  const rim = new DirectionalLight(0xddefff, 1.67)
  rim.position.set(3, 4, -6)
  const floor = contact()
  const content = new Group(),
    wires = new Group(),
    outlines = new Group()
  scene.add(new HemisphereLight(0xf1f8ff, 0xd1ddee, 1.76), lamp, rim, floor, content, wires, outlines)
  const ray = new Raycaster()
  const targets: Target[] = []
  const hostBounds = new Map<string, Vector3[]>()
  const pins: Pin[] = []
  const waypoints: Vector3[] = []
  let width = 0,
    height = 0,
    frame = 0,
    dragging = false,
    focus = '',
    hot = '',
    modelKey = ''
  let machines: Chassis[] = [],
    routes: Route[] = [],
    split = false
  let highlight: string[] = []
  let marked = ''
  let pose: ViewAngle | 'user' = 'angle'
  let closed = false
  let pivot: { world: Vector3; offset: Vector3 } | undefined
  let press: { x: number; y: number } | undefined

  function draw() {
    frame = 0
    if (!width || !height) return
    for (const port of wires.children)
      if (port instanceof Mesh && port.geometry instanceof RingGeometry)
        port.quaternion.copy(camera.quaternion)
    renderer.render(scene, camera)
    const placed: Marker[] = []
    const outward = new Vector3(-1, 0, 1)
      .normalize()
      .applyQuaternion(camera.quaternion.clone().invert()).x
    for (const p of pins) {
      if (focus && p.id !== focus) continue
      if (marked && !p.host && p.id !== marked) continue
      for (const option of p.options) {
        const v = option.clone().project(camera)
        const x = ((v.x + 1) * width) / 2
        const y =
          ((1 - v.y) * height) / 2 + (p.host ? (camera.position.z >= controls.target.z ? 14 : -14) : 0)
        if (x < 10 || x > width - 10 || y < 13 || y > height - 12) continue
        const margin = Math.min(width * 0.21 + 3, width < 760 ? 72 : 122)
        const offset = machines.length >= 3 ? 96 : width >= 1280 && machines.length === 2 ? 65 : 0
        const spread = p.host && !focus && width > 1000 ? offset * outward : 0
        const left = MathUtils.clamp(x + spread, margin, width - margin)
        if (
          placed.some(
            (other) =>
              Math.abs(other.y - y) < (other.host && p.host && width >= 760 && !closed ? 73 : 36) &&
              Math.abs(other.x - left) < margin * 1.75,
          )
        )
          continue
        placed.push({ id: p.id, host: p.host, x: left, y })
        break
      }
    }
    hooks.project(placed)
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function show(id: string) {
    focus = hostBounds.has(id) ? id : ''
    for (const child of content.children) child.visible = !focus || child.name === focus
    wires.visible = !focus
    floor.visible = !machines[0]?.isolated
    const base = focus
      ? hostBounds.get(focus)?.[0]?.y
      : Math.min(...machines.map((m) => hostBounds.get(m.id)?.[0]?.y ?? 0))
    floor.position.y = (base ?? 0) - (focus || machines.length === 1 ? 0.06 : 0.25)
    renderer.shadowMap.needsUpdate = true
  }
  function fit(id = '') {
    show(id)
    const all = hostBounds.get(id) ?? [
      ...Array.from(hostBounds.values()).flat(),
      ...pins.flatMap((p) => p.options),
      ...waypoints,
    ]
    if (!width || !height || !all.length) return
    const inv = camera.quaternion.clone().invert()
    const rect = new Box3().setFromPoints(all.map((v) => v.clone().applyQuaternion(inv)))
    const center = rect.getCenter(new Vector3()).applyQuaternion(camera.quaternion)
    const span = rect.getSize(new Vector3())
    const scale = Math.min(
      (width - Math.min(100, width * 0.16)) / span.x,
      (height - Math.min(96, height * 0.2)) / span.y,
    )
    const normal = camera.position.clone().sub(controls.target).normalize()
    controls.target.copy(center)
    camera.position.copy(center).addScaledVector(normal, 120)
    controls.minZoom = scale * 0.26
    controls.maxZoom = Math.max(scale * 12, height * 0.9)
    camera.zoom = scale
    camera.updateProjectionMatrix()
    controls.update()
    request()
  }
  function preset(angle: ViewAngle, id = '') {
    pose = angle
    const direction =
      angle === 'top'
        ? new Vector3(0, 1, 0.001)
        : angle === 'rear'
          ? machines[0]?.isolated
            ? new Vector3(-0.61, 0.84, -1)
            : new Vector3(-0.15, 0.37, -1)
          : !id && machines.length > 1
            ? new Vector3(-1.08, closed ? 0.39 : 0.62, -1)
            : new Vector3(0.48, 0.76, 1)
    camera.position.copy(controls.target).addScaledVector(direction.normalize(), 120)
    controls.update()
    fit(id)
  }
  function zoom(factor: number) {
    camera.zoom = MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom)
    camera.updateProjectionMatrix()
    controls.update()
    request()
  }
  function accent(ids: string[]) {
    highlight = ids
    dispose(outlines)
    const keys = new Set(ids)
    if (hot) keys.add(hot)
    for (const { id, area, isolatedBody } of targets) {
      if (isolatedBody) continue
      if (focus && !id.startsWith(focus + ':')) continue
      if (!keys.has(id)) continue
      const size = area.getSize(new Vector3()).addScalar(0.022)
      const box = new BoxGeometry(size.x, size.y, size.z)
      const color = id === hot ? 0xffae38 : 0x2384ff
      const glow = new Mesh(
        box,
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.24, depthWrite: false }),
      )
      glow.position.copy(area.getCenter(new Vector3()))
      const frame = new LineSegments(
        new EdgesGeometry(box),
        new LineBasicMaterial({ color, depthTest: false, transparent: true }),
      )
      frame.position.copy(glow.position)
      frame.renderOrder = 1
      outlines.add(glow, frame)
    }
    const active = routes.filter((r) => keys.has(r.id))
    marked = active.length === 1 ? (active[0]?.id ?? '') : ''
    for (const o of wires.children) {
      if (o instanceof Mesh) {
        const muted = active.length > 0 && !keys.has(o.name)
        o.material.opacity = muted ? 0.16 : 1
        o.material.depthWrite = !muted
        if (o.material instanceof MeshStandardMaterial)
          o.material.emissiveIntensity = keys.has(o.name) ? 0.55 : 0.24
      }
    }
    request()
  }
  function build() {
    const levels = stack(machines, closed, split)
    dispose(content)
    dispose(wires)
    targets.length = pins.length = 0
    hostBounds.clear()
    const anchors = new Map<string, SocketAnchor>()
    const stacked = levels.length > 1
    for (const { node: model, origin: center, height: levelHeight } of levels) {
      const { group, anchors: parts } = hardware(model, split)
      group.name = model.id
      group.position.copy(center)
      if (!model.online)
        group.traverse((o) => {
          if (o instanceof Mesh && o.material instanceof MeshStandardMaterial)
            o.material.color.set(new Color(0x8393a0))
        })
      content.add(group)
      const enclosure = new Box3()
      for (const anchor of parts) {
        const area = bounds(center, anchor)
        targets.push({
          id: anchor.part.id,
          area,
          isolatedBody: !!model.isolated && anchor.part.kind === 'adapter',
        })
        enclosure.union(area)
        const isPort = anchor.part.kind === 'port'
        const controller = anchor.part.kind === 'adapter'
        if (!isPort && anchor.part.kind !== 'gpu' && !controller) continue
        const socket = area.getCenter(new Vector3())
        if (isPort) socket.set(socket.x, center.y + 0.337, area.min.z - 0.023)
        else socket.y = area.max.y
        if (controller) socket.z = area.min.z
        const endpoint = { host: model.id, socket, width: anchor.part.width }
        if (anchor.part.socketKey) anchors.set(anchor.part.socketKey, endpoint)
        else for (const key of anchor.part.units) anchors.set(controller ? 'card:' + key : key, endpoint)
      }
      if (model.isolated) {
        hostBounds.set(model.id, corners(enclosure.expandByScalar(0.08)))
        continue
      }
      const limits = new Box3(
        new Vector3(-2.32, 0, -3.8),
        new Vector3(2.32, Math.max(1, levelHeight), 3.89),
      )
      hostBounds.set(model.id, corners(limits.translate(center)))
      const tag = center
        .clone()
        .add(new Vector3(stacked ? -2.98 : 0, stacked ? model.height / 2 : 0.09, 3.96))
      pins.push({ id: model.id, host: true, options: [tag] })
    }
    show(focus)
    const paths = wiring(routes, anchors)
    waypoints.splice(0, waypoints.length, ...paths.waypoints)
    if (paths.group.children.length) wires.add(...paths.group.children.slice())
    for (const [id, options] of paths.tags) pins.push({ id, options, host: false })
    const radius = Math.max(8, ...levels.map((l) => Math.abs(l.origin.y) + 5))
    lamp.position.set(-0.51, 1, 0.42).multiplyScalar(radius * 2)
    Object.assign(lamp.shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      far: radius * 5,
    })
    lamp.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
    accent(highlight)
  }
  function update(nodes: Chassis[], paths: Route[], explode: boolean, collapse: boolean) {
    const key = JSON.stringify([nodes, paths, explode, collapse])
    if (key === modelKey) return
    const changedLayout =
      nodes[0]?.isolated !== machines[0]?.isolated ||
      closed !== collapse ||
      split !== explode ||
      machines.length !== nodes.length ||
      nodes.some((n, i) => n.id !== machines[i]?.id || n.height !== machines[i]?.height)
    const newWires = routes.length !== paths.length
    modelKey = key
    machines = nodes
    routes = paths
    split = explode
    closed = collapse
    build()
    if (!focus && pose === 'top' && nodes.length > 1) preset('angle')
    else if (changedLayout && pose === 'angle') preset('angle', focus)
    else if (changedLayout || (newWires && pose !== 'user')) fit(focus)
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (!width || !height) return
    renderer.setSize(width, height, false)
    Object.assign(camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 })
    camera.updateProjectionMatrix()
    fit(focus)
  }
  function hit(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top
    ray.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera)
    const first = focus ? undefined : ray.intersectObjects(wires.children, false)[0]
    let id = first?.object.name ?? '',
      distance = first?.distance ?? Infinity
    const point = new Vector3()
    for (const t of targets) {
      if (focus && !t.id.startsWith(focus + ':')) continue
      if (!ray.ray.intersectBox(t.area, point)) continue
      const delta = ray.ray.origin.distanceTo(point)
      if (delta < distance) {
        distance = delta
        id = t.id
      }
    }
    return { id, x, y, distance }
  }
  function hover(id = '', x = 0, y = 0) {
    if (id !== hot) {
      hot = id
      accent(highlight)
      canvas.style.cursor = id ? 'pointer' : ''
    }
    hooks.hover(id, x, y)
  }
  // OrbitControls rotates around the centre of the screen. Translate the camera
  // and its target together to keep the grabbed point under the original cursor.
  function changed() {
    if (pivot) {
      const delta = pivot.world
        .clone()
        .sub(pivot.offset.clone().applyQuaternion(camera.quaternion))
        .sub(controls.target)
      camera.position.add(delta)
      controls.target.add(delta)
      camera.updateMatrixWorld()
    }
    request()
  }
  function down(e: PointerEvent) {
    hover()
    const modified = e.ctrlKey || e.metaKey || e.shiftKey
    const rotating =
      e.pointerType !== 'touch' && ((e.button === 2 && !modified) || (e.button === 0 && modified))
    press = e.button === 0 && e.isPrimary && !rotating ? { x: e.clientX, y: e.clientY } : undefined
    if (rotating) {
      const { distance } = hit(e)
      const depth = Number.isFinite(distance) ? distance : camera.position.distanceTo(controls.target)
      const world = ray.ray.at(depth, new Vector3())
      const offset = world
        .clone()
        .sub(controls.target)
        .applyQuaternion(camera.quaternion.clone().invert())
      offset.z = 0
      pivot = { world, offset }
    }
    dragging = true
  }
  function move(e: PointerEvent) {
    if (dragging && e.buttons) {
      if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
        press = undefined
        pose = 'user'
      }
      return
    }
    if (e.pointerType === 'touch') return
    const { id, x, y } = hit(e)
    hover(id, x, y)
  }
  function up(e: PointerEvent) {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 4) hooks.pick(hit(e).id)
    cancel()
  }
  function cancel() {
    dragging = false
    pivot = undefined
    press = undefined
    hover()
  }
  function leave() {
    hover()
  }
  function keys(e: KeyboardEvent) {
    const spherical = new Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    switch (e.key) {
      case 'ArrowLeft':
        spherical.theta -= 0.14
        break
      case 'ArrowRight':
        spherical.theta += 0.14
        break
      case 'ArrowUp':
        spherical.phi -= 0.14
        break
      case 'ArrowDown':
        spherical.phi += 0.14
        break
      case '+':
      case '=':
        e.preventDefault()
        zoom(1.18)
        return
      case '-':
        e.preventDefault()
        zoom(1 / 1.18)
        return
      case 'Home':
        e.preventDefault()
        preset('angle', focus)
        return
      default:
        return
    }
    e.preventDefault()
    pose = 'user'
    camera.position.setFromSpherical(spherical.makeSafe()).add(controls.target)
    controls.update()
  }
  const abort = new AbortController()
  const options = { signal: abort.signal }
  canvas.addEventListener('webglcontextlost', hooks.failed, options)
  canvas.addEventListener('pointerdown', down, options)
  canvas.addEventListener('pointermove', move, options)
  canvas.addEventListener('pointerup', up, options)
  canvas.addEventListener('pointercancel', cancel, options)
  canvas.addEventListener('pointerleave', leave, options)
  canvas.addEventListener('keydown', keys, options)
  canvas.addEventListener(
    'wheel',
    () => {
      pose = 'user'
      hover()
    },
    options,
  )
  controls.addEventListener('change', changed)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  preset('angle')
  resize()
  return {
    update,
    preset,
    zoom,
    fit(id: string) {
      if (pose === 'angle' || (!id && pose === 'top')) preset('angle', id)
      else fit(id)
      accent(highlight)
    },
    accent,
    dispose() {
      abort.abort()
      observer.disconnect()
      controls.removeEventListener('change', changed)
      controls.dispose()
      cancelAnimationFrame(frame)
      dispose(content)
      dispose(wires)
      dispose(outlines)
      floor.geometry.dispose()
      floor.material.map?.dispose()
      floor.material.dispose()
      lamp.shadow.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
