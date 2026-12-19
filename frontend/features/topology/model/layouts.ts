import type { BoardFacts, MemorySlot } from '@/shared/types/hardware'
import { record } from '@/shared/api/client'

// Only geometry lives in the catalogue. No host identifiers, addresses or population.
interface Tile {
  socket: number
  label: string
  left: string[]
  right: string[]
}
export interface Module {
  name: string
  slots: number[]
  socket: number
  root: string
  controller?: number
  panel?: number[]
}
export interface Layout {
  io?: Module[]
  product: string
  model?: string
  chassisU: number
  tiles: Tile[]
}
function bank(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 64 &&
    value.every((s) => typeof s === 'string' && !!s.trim())
  )
}
function indices(items: unknown): items is number[] {
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.length <= 32 &&
    items.every((i) => Number.isInteger(i) && i >= 0) &&
    new Set(items).size === items.length
  )
}
function modules(items: unknown): items is Module[] {
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.length <= 8 &&
    items.every(
      (m) =>
        record(m) &&
        typeof m.name === 'string' &&
        indices(m.slots) &&
        Number.isInteger(m.socket) &&
        typeof m.root === 'string' &&
        /^[0-9a-f]{2}\.[0-7]$/i.test(m.root) &&
        (m.controller === undefined || (Number.isInteger(m.controller) && indices(m.panel))),
    ) &&
    new Set(items.map((m) => m.name)).size === items.length
  )
}
export function ioGeometry(facts: BoardFacts | undefined, layouts: Layout[]) {
  if (facts?.schema !== 1) return
  const matches = layouts.filter(
    (entry) =>
      entry.io &&
      entry.product.toUpperCase() === facts.product.toUpperCase() &&
      (!entry.model || entry.model === facts.model) &&
      (!facts.chassisU || entry.chassisU === facts.chassisU),
  )
  return matches.length === 1 ? matches[0]?.io : undefined
}
function valid(value: unknown): value is Layout {
  if (
    !record(value) ||
    typeof value.product !== 'string' ||
    !value.product.trim() ||
    !Number.isInteger(value.chassisU) ||
    !Array.isArray(value.tiles) ||
    (value.io !== undefined && !modules(value.io)) ||
    (!value.tiles.length && !value.io) ||
    value.tiles.length > 2
  )
    return false
  const validTiles = value.tiles.every(
    (t) =>
      record(t) &&
      Number.isInteger(t.socket) &&
      typeof t.label === 'string' &&
      bank(t.left) &&
      bank(t.right),
  )
  if (!validTiles || new Set(value.tiles.map((t) => t.socket)).size !== value.tiles.length) return false
  const labels = value.tiles.flatMap((t) => [...t.left, ...t.right])
  return labels.length === new Set(labels).size
}
export async function readLayouts(signal: AbortSignal): Promise<Layout[]> {
  try {
    const response = await fetch('/static/boards.json', { cache: 'no-store', signal })
    if (!response.ok) return []
    const items: unknown = await response.json()
    return Array.isArray(items) ? items.filter(valid) : []
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException)
      return []
    throw error
  }
}

export function geometry(facts: BoardFacts, sockets: (number | null)[], layouts: Layout[]) {
  const matches = layouts.filter(
    (entry) =>
      entry.product.toUpperCase() === facts.product.toUpperCase() &&
      (!entry.model || entry.model === facts.model) &&
      entry.chassisU === facts.chassisU &&
      entry.tiles.length > 0 &&
      entry.tiles.length === sockets.length &&
      entry.tiles.every((tile) => sockets.includes(tile.socket)),
  )
  const exact = matches.filter((entry) => entry.model === facts.model)
  const layout = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : undefined
  if (!layout) return
  const slots = new Map<string, MemorySlot>()
  const positions = new Map(
    layout.tiles.flatMap((t) => [...t.left, ...t.right].map((k) => [k, t.socket] as const)),
  )
  for (const d of facts.dimms) {
    const loc = [d.socket, d.channel, d.index]
    const explicit = loc.every((n) => n != null && n >= 0 && n < 10) ? 'DIMM' + loc.join('') : ''
    const key = positions.has(d.label) ? d.label : d.source === 'EDAC' ? explicit : ''
    if (!positions.has(key) || slots.has(key) || (d.socket != null && positions.get(key) !== d.socket))
      return
    if (explicit && positions.has(explicit) && key !== explicit) return
    slots.set(key, d)
  }
  // An unreported position is unknown, even when both adjacent modules are present.
  const sequence = (labels: string[]) => labels.map((key) => ({ key, module: slots.get(key) }))
  return layout.tiles.map((t) => ({
    socket: t.socket,
    label: t.label,
    left: sequence(t.left),
    right: sequence(t.right),
  }))
}
