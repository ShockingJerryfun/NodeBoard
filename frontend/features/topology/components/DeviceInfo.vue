<script setup lang="ts">
import { computed } from 'vue'
import type { Part } from '../scene/model'
import type { Route } from '../model/fabric'
import type { ResourceUnitData as Unit } from '@/shared/resources'
import { pcie } from '@/shared/resources'

const props = defineProps<{
  part: Part
  units: Unit[]
  online: boolean
  paths: Route[]
}>()
const bus = computed(() => {
  const hw = props.units[0]?.hardware
  return hw ? pcie(hw) : ''
})
const gpu = computed(() => {
  const hw = props.units[0]?.hardware
  return hw && 'load' in hw ? hw : undefined
})
function rate(speed?: number | null) {
  if (speed == null || speed <= 0) return '速率未知'
  return speed >= 1000 ? speed / 1000 + ' Gb/s' : speed + ' Mb/s'
}
function link(state: string) {
  if (!props.online) return '离线'
  if (state === 'UP' || state === 'ACTIVE') return '已连接'
  if (state === 'DOWN' || state === 'DISABLED') return '未连接'
  return '状态未知'
}
const rows = computed(() => {
  if (props.part.jacks?.length)
    return props.part.jacks.map((p) => {
      const peer = p.local && props.paths.some((path) => path.sockets?.includes(p.local ?? ''))
      return {
        name: 'M' + p.index,
        current: props.part.jack?.index === p.index,
        state: link(p.state),
        source: p.nominalMbps ? '标称' : p.capacityMbps ? '能力' : '',
        speed: rate(p.nominalMbps ?? p.capacityMbps),
        peer,
      }
    })
  return props.units.flatMap((unit) => {
    const hw = unit.hardware
    if (!hw || !('state' in hw)) return []
    const active = props.online && ['ACTIVE', 'UP'].includes(hw.state)
    return [
      {
        name: unit.label,
        current: false,
        state: link(hw.state),
        speed: rate(active ? hw.speed : null),
        source: active && hw.speed ? '协商' : '',
        peer: false,
      },
    ]
  })
})
</script>

<template>
  <div v-if="part.io || bus" class="device-bus">
    <b v-if="part.io">{{ part.io }}</b
    ><span>{{ bus }}</span>
  </div>
  <div v-if="gpu" class="gpu-stats">
    <span
      >负载 <b>{{ gpu.load == null ? '—' : gpu.load + '%' }}</b></span
    >
    <span
      >显存 <b>{{ gpu.used ?? '—' }} / {{ gpu.total ?? '—' }} MiB</b></span
    >
    <span
      >温度 <b>{{ gpu.temp == null ? '—' : gpu.temp + ' °C' }}</b></span
    >
    <span
      >功耗 <b>{{ gpu.power == null ? '—' : gpu.power + ' W' }}</b></span
    >
  </div>
  <div v-if="rows.length" class="port-readings" aria-label="物理端口">
    <div class="port-line" v-for="row in rows" :key="row.name" :class="{ current: row.current }">
      <b :title="row.name">{{ row.name }}</b>
      <span :data-state="row.state"><i />{{ row.state }}</span>
      <span
        >{{ row.speed }}<small v-if="row.source">{{ row.source }}</small></span
      >
      <small v-if="row.peer">双端已确认</small>
    </div>
  </div>
  <small v-if="part.jacks?.length">端口状态独立采集，预约按 URMA 设备登记。</small>
</template>
