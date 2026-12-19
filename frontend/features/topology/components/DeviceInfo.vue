<script setup lang="ts">
import { computed } from 'vue'
import PortReadings from './PortReadings.vue'
import type { Part } from '../scene/model'
import type { Route } from '../model/fabric'
import type { ResourceUnitData as Unit } from '@/shared/resources'
import { pcie } from '@/shared/resources'

const props = defineProps<{
  part: Part
  units: Unit[]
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
const emit = defineEmits<{ trace: [id: string] }>()
const network = computed(() => props.units.find((u) => u.hardware && 'state' in u.hardware))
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
  <PortReadings
    v-if="network"
    :unit="network"
    :current="part.socketKey"
    :paths="paths"
    tracing
    @trace="emit('trace', $event)"
  />
</template>
