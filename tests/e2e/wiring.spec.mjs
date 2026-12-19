import { test, expect } from '@playwright/test'
import { Vector3 } from 'three'
import { wiring } from '../../frontend/features/topology/scene/links.ts'

test('cables start at separate physical jacks even when they share one booking key', () => {
  const anchors = new Map()
  for (const host of ['a', 'b']) {
    for (const [index, socket] of ['M0', 'M1', 'M4', 'M5', 'p0', 'p1'].entries()) {
      anchors.set(host + ':' + socket, {
        host,
        width: 0.16,
        socket: new Vector3(index * 0.18, host === 'a' ? 0 : 4, -3.76),
      })
    }
  }
  const wires = [
    ...['M0', 'M1', 'M4', 'M5'].map((pin, i) => ({
      id: pin,
      protocol: 'UB',
      scope: 'direct',
      endpoints: ['a:controller', 'b:controller'],
      sockets: ['a:' + pin, 'b:' + ['M4', 'M0', 'M5', 'M1'][i]],
      active: true,
      color: '#8b5cf6',
    })),
    ...['a:p0', 'a:p1'].map((id) => ({
      id,
      protocol: 'RDMA',
      scope: 'local',
      endpoints: [id],
      sockets: [id],
      active: true,
      color: '#2374f5',
    })),
  ]
  const { group, tags } = wiring(wires, anchors)
  const leads = []
  for (const route of wires) {
    const pieces = group.children.filter((o) => o.name === route.id)
    const cables = pieces.filter((o) => o.geometry.type === 'TubeGeometry')
    expect(cables).toHaveLength(1)
    expect(cables[0].geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
    const points = cables[0].geometry.parameters.path.points
    expect(points[0].equals(anchors.get(route.sockets[0]).socket)).toBe(true)
    expect(pieces.filter((o) => o.geometry.type === 'CylinderGeometry')).toHaveLength(
      route.sockets.length,
    )
    if (route.scope === 'local') {
      leads.push(points.at(-1))
      expect(pieces.some((o) => o.geometry.type === 'RingGeometry')).toBe(true)
      expect(tags.has(route.id)).toBe(false)
    } else {
      expect(points.at(-1).equals(anchors.get(route.sockets[1]).socket)).toBe(true)
      expect(tags.has(route.id)).toBe(true)
    }
  }
  expect(leads[0].distanceTo(leads[1])).toBeGreaterThan(0.25)
  anchors.delete('b:M4')
  expect(wiring(wires, anchors).group.children.some((o) => o.name === 'M0')).toBe(false)
})

test('a bridge draws one lead per member, even if several ports belong to one machine', () => {
  const sockets = ['x:e0', 'y:e1', 'x:e2']
  const ports = new Map(
    sockets.map((k, i) => [
      k,
      { host: k[0], socket: new Vector3(i * 0.25, i === 1 ? 2 : 0, -4), width: 0.2 },
    ]),
  )
  const route = {
    id: 'neighbor',
    scope: 'bridge',
    protocol: 'RDMA',
    active: true,
    color: '#2374f5',
    sockets,
    endpoints: sockets,
  }
  const { group } = wiring([route], ports)
  const paths = group.children
    .filter((o) => o.geometry.type === 'TubeGeometry')
    .map((o) => o.geometry.parameters.path)
  for (const port of ports.values()) {
    expect(paths.filter((c) => c.points[0].equals(port.socket))).toHaveLength(1)
  }
})
