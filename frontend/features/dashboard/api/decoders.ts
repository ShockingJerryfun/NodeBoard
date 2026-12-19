import type { State } from '@/shared/types/board'
import { record } from '@/shared/api/client'
function isBoard(v: unknown) {
  return (
    v == null ||
    (record(v) &&
      v.schema === 1 &&
      typeof v.product === 'string' &&
      typeof v.model === 'string' &&
      Array.isArray(v.dimms) &&
      v.dimms.every(record) &&
      Array.isArray(v.slots) &&
      v.slots.every(record) &&
      Array.isArray(v.functions) &&
      v.functions.every(record) &&
      Array.isArray(v.memory) &&
      v.memory.every(record) &&
      Array.isArray(v.drives) &&
      v.drives.every((d) => record(d) && Array.isArray(d.mounts) && typeof d.name === 'string'))
  )
}
export function isState(v: unknown): v is State {
  return (
    record(v) &&
    typeof v.at === 'number' &&
    typeof v.title === 'string' &&
    typeof v.interval === 'number' &&
    (v.links === undefined ||
      (Array.isArray(v.links) &&
        v.links.every(
          (l: unknown) =>
            record(l) &&
            (l.kind === 'RDMA' || l.kind === 'UB' || l.kind === 'NVLink' || l.kind === 'Ethernet') &&
            typeof l.from === 'string' &&
            typeof l.to === 'string',
        ))) &&
    Array.isArray(v.nodes) &&
    v.nodes.every(
      (n: unknown) =>
        record(n) &&
        typeof n.id === 'string' &&
        Array.isArray(n.history) &&
        (n.metrics === null ||
          (record(n.metrics) &&
            isBoard(n.metrics.board) &&
            Array.isArray(n.metrics.resources) &&
            Array.isArray(n.metrics.nodes) &&
            Array.isArray(n.metrics.ports) &&
            Array.isArray(n.metrics.gpus) &&
            Array.isArray(n.metrics.disks))),
    ) &&
    Array.isArray(v.bookings) &&
    v.bookings.every(
      (b: unknown) =>
        record(b) && Array.isArray(b.keys) && typeof b.start === 'number' && typeof b.end === 'number',
    )
  )
}
