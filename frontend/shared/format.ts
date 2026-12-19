import type { Host, Booking } from './types/board'
export const time = (sec: number) => new Date(sec * 1000).toTimeString().slice(0, 5)
export const date = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
export const fmtDate = (sec: number) => {
  const d = new Date(sec * 1000)
  return new Date(d.getTime() - 60000 * d.getTimezoneOffset()).toISOString().slice(0, 16)
}
export const size = (bytes: number | null) => {
  if (bytes === null) return '—'
  const p = Math.min(4, Math.max(0, Math.floor(Math.log2(bytes || 1) / 10)))
  const v = bytes / 1024 ** p
  return v.toFixed(v >= 100 || p === 0 ? 0 : 1) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][p]
}
export function label(nodes: Host[], key: string) {
  const [id, item = ''] = key.split(':')
  const n = nodes.find((x) => x.id === id)
  if (item.includes('/cpu')) return (n?.name ?? id) + ' · CPU ' + item.split('/cpu')[1]
  return (n?.name ?? id) + ' · ' + (n?.metrics?.resources.find((x) => x.key === item)?.label ?? item)
}
export const matches = (b: Booking, id: string) => b.keys.some((k) => k.startsWith(id + ':'))
export const active = (b: Booking, t: number) => !b.released && b.start <= t && b.end > t
export function overlaps(
  b: Pick<Booking, 'keys' | 'released' | 'start' | 'end'>,
  key: string,
  start: number,
  end: number,
) {
  const [host, resource] = key.split(':')
  return (
    !b.released &&
    start < b.end &&
    end > b.start &&
    b.keys.some(
      (k) =>
        k === key ||
        k === key.split('/cpu')[0] ||
        key === k.split('/cpu')[0] ||
        k === host + ':all' ||
        (resource === 'all' && k.startsWith(host + ':')),
    )
  )
}
export const message = (e: unknown) =>
  e instanceof TypeError || e instanceof DOMException
    ? '连接中断，请刷新页面核实操作结果'
    : e instanceof Error
      ? e.message
      : '操作失败'

export function resolveCpus(hosts: Host[], selection: Record<string, string>) {
  const keys = new Set<string>()
  for (const host of hosts) {
    const value = selection[host.id]?.trim()
    if (!value) continue
    const invalid = {
      keys: [],
      error: host.name + ' 的 CPU 编号无效，请按节点实际编号填写，单次最多选 128 项',
    }
    const mapping = new Map<number, number>()
    for (const node of host.metrics?.nodes ?? []) {
      for (const block of node.cpus.split(',')) {
        const [first = 0, last = first] = block.split('-').map(Number)
        for (let i = first; i <= last; i++) mapping.set(i, node.id)
      }
    }
    for (const part of value.split(/[,，]/)) {
      if (!/^\d{1,5}(-\d{1,5})?$/.test(part.trim())) return invalid
      const [first = 0, last = first] = part.trim().split('-').map(Number)
      if (first > last || last - first >= 128) return invalid
      for (let i = first; i <= last; i++) {
        const numa = mapping.get(i)
        if (numa === undefined || keys.size >= 128) return invalid
        keys.add(host.id + ':numa' + numa + '/cpu' + i)
      }
    }
  }
  return { keys: [...keys], error: '' }
}

export function compactSize(value: number | null | undefined): [string, string] {
  if (value == null || !Number.isFinite(value)) return ['—', '']
  const p = Math.min(4, Math.max(0, Math.floor(Math.log2(value || 1) / 10)))
  const v = value / 1024 ** p
  return [String(Number(v.toFixed(v >= 100 || p === 0 ? 0 : 1))), ['B', 'K', 'M', 'G', 'T'][p] ?? 'B']
}
