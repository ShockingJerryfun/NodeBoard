export type MemorySlot = {
  label: string
  bank: string
  socket: number | null
  channel: number | null
  index: number | null
  bytes: number | null
  kind?: string
  speed?: number | null
  source: 'EDAC' | 'SMBIOS'
}

export type Connector = {
  label: string
  kind: 'slot' | 'onboard'
  bus: string | null
  state: 'installed' | 'empty' | 'unknown'
  source: 'SMBIOS' | 'sysfs'
}

export type Attachment = {
  bus?: string
  bridges?: string[]
  width?: number | null
  gtps?: number | null
  connector?: number | null
  memoryNodes?: number[]
}
export type Endpoint = Attachment & {
  bus: string
  driver: string
  kind: 'display' | 'accelerator' | 'network' | 'storage'
  numa: number | null
  vendor: string
  device: string
}
export type Drive = {
  name: string
  model: string
  bytes: number
  bay: string | null
  phy: number | null
  bus: string | null
  numa: number | null
  mounts: string[]
}
export type BoardFacts = {
  schema: 1
  product: string
  model: string
  processors: string[]
  chassisU: number | null
  firmwareAt: number | null
  dimms: MemorySlot[]
  slots: Connector[]
  functions: Endpoint[]
  drives: Drive[]
  memory: {
    id: number
    bytes: number | null
    free: number | null
    distances: Record<string, number>
  }[]
}
