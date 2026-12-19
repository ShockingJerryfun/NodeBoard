import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three'

type Stamp = { matrix: Matrix4; color: number }
type Finish = 'metal' | 'board' | 'pin' | 'hub'

/** Batch the thousands of repeated fins, chips, contacts and fasteners by finish. */
export class Parts {
  readonly group = new Group()
  private readonly stamps: Record<Finish, Stamp[]> = { metal: [], board: [], pin: [], hub: [] }
  private readonly cursor = new Object3D()

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, metal = false) {
    this.stamp(metal ? 'metal' : 'board', x, y, z, w, h, d, color, 0, 0)
  }
  pin(x: number, y: number, z: number, r: number, h: number, color: number) {
    this.stamp('pin', x, y, z, r, h, r, color, 0, 0)
  }
  fanHub(x: number, y: number, z: number, r: number, d: number, color: number) {
    this.stamp('hub', x, y, z, r, d, r, color, Math.PI / 2, 0)
  }
  blade(x: number, y: number, z: number, angle: number, r: number, color: number) {
    this.stamp(
      'board',
      x + Math.cos(angle) * r * 0.58,
      y + Math.sin(angle) * r * 0.58,
      z,
      r * 0.72,
      r * 0.22,
      r * 0.16,
      color,
      0.36,
      angle + 0.29,
    )
  }
  private stamp(
    type: Finish,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    tilt: number,
    roll: number,
  ) {
    const obj = this.cursor
    obj.position.set(x, y, z)
    obj.scale.set(w, h, d)
    obj.rotation.set(tilt, 0, roll, 'ZXY')
    obj.updateMatrix()
    this.stamps[type].push({ matrix: obj.matrix.clone(), color })
  }

  // Print on the part itself so the inscription rotates and occludes with the mesh.
  print(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    fg: string,
    bg: string,
    rear = false,
  ) {
    if (!name || w < 0.18 || d < 0.05) return
    const label = document.createElement('canvas')
    label.width = 384
    label.height = 96
    const ctx = label.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 384, 96)
    ctx.fillStyle = fg
    ctx.font = 'bold 61px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, 192, 49, 346)
    const map = new CanvasTexture(label)
    map.colorSpace = SRGBColorSpace
    map.anisotropy = 4
    const plane = new Mesh(new PlaneGeometry(w, d), new MeshBasicMaterial({ map, side: DoubleSide }))
    plane.position.set(x, y + 0.002, z)
    plane.rotation.x = -Math.PI / 2
    if (rear) plane.rotateZ(Math.PI)
    this.group.add(plane)
  }

  finish() {
    for (const [type, list] of Object.entries(this.stamps)) {
      if (!list.length) continue
      const round = type === 'pin' || type === 'hub'
      const geo = round ? new CylinderGeometry(1, 1, 1, type === 'pin' ? 10 : 28) : new BoxGeometry()
      const metal = type === 'metal' || type === 'pin'
      const mat = new MeshStandardMaterial({
        roughness: metal ? 0.36 : 0.68,
        metalness: metal ? 0.34 : 0.035,
      })
      const mesh = new InstancedMesh(geo, mat, list.length)
      list.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, new Color(color))
      })
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.group.add(mesh)
    }
    return this.group
  }
}
