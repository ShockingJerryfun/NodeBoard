import type { BoardFacts, Attachment } from './hardware'
export type Resource = { key: string; group: string; label: string; down?: boolean }
export type PCI = Attachment
export type PhysicalPort = {
  index: number
  state: 'UP' | 'DOWN' | 'UNKNOWN'
  nominalMbps?: number
  capacityMbps?: number
  local?: string
  peer?: string
}
export type Port = PCI & {
  controller?: number | null
  physicalPorts?: PhysicalPort[]
  proximityDomain?: number | null
  kind: string
  name: string
  numa: number | null
  state: string
  interface?: string
  portName?: string
  linkLayer?: string
  bridge?: { id: string; port: string }
  address?: string | null
  rxTotal?: number
  txTotal?: number
  speed?: number | null
  rx?: number | null
  tx?: number | null
}
export type Interconnect = {
  kind: 'RDMA' | 'UB' | 'NVLink' | 'Ethernet'
  source?: 'LLDP'
  from: string
  to: string
  fromPort?: number
  toPort?: number
}
export type Device = PCI & {
  key: string
  name: string
  bus: string
  numa: number | null
  index: number
  load: number | null
  used: number | null
  total: number | null
  temp: number | null
  power: number | null
}
export type ProcessUsage = {
  cpu: number | null
  rssMiB: number | null
  cpuPercent: number | null
}
export type Metrics = {
  probe?: ProcessUsage
  board?: BoardFacts | null
  stamp: number
  model: string
  cpu: number
  cores: number
  kernel: string
  system: string
  uptime: number
  total: number
  used: number
  cpuTimes?: Record<string, number>
  load?: [number, number, number]
  swapTotal?: number
  swapFree?: number
  memFree?: number
  diskRead?: number | null
  diskWrite?: number | null
  disks: {
    device?: string
    filesystem?: string
    path: string
    total: number
    used: number
    free: number
  }[]
  rx: number | null
  tx: number | null
  gpus: Device[]
  alerts: string[]
  nodes: {
    id: number
    cpus: string
    socket: number | null
    cpu?: number | null
    memory?: number | null
  }[]
  ports: Port[]
  resources: Resource[]
}
export type Host = {
  id: string
  cluster?: string
  name: string
  address: string
  online: boolean
  retrying?: boolean
  metrics: Metrics | null
  loadHistory?: [number, number, number, number][]
  history: [number, number, number | null, number | null][]
}
export type Booking = {
  id: number
  mine: boolean
  name: string
  purpose: string
  keys: string[]
  start: number
  end: number
  released: number | null
}
export type State = {
  title: string
  at: number
  interval: number
  service?: ProcessUsage & { autoCpu: number | null }
  nodes: Host[]
  bookings: Booking[]
  links?: Interconnect[]
}
