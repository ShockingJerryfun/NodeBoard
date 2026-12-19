<script setup lang="ts">
import { computed } from 'vue'
import { MemoryStick, Activity, Cpu, HardDrive } from 'lucide-vue-next'
import { percent } from '@/features/topology/model/machine'
import type { ResourceUnitData } from '../resources'
import { ratio } from '../resources'
import { size } from '../format'
const props = defineProps<{ unit: ResourceUnitData; compact?: boolean }>()
const used = computed(() =>
  props.unit.volume ? ratio(props.unit.volume.used, props.unit.volume.total) : null,
)
</script>
<template>
  <span
    v-if="unit.volume"
    class="disk-reading"
    :title="unit.volume.path + ' · 可用 ' + size(unit.volume.free)"
  >
    <span
      class="disk-icon"
      :class="{ limited: unit.volume.total && unit.volume.free / unit.volume.total < 0.08 }"
    >
      <HardDrive :size="21" /><i><span :style="{ width: (used ?? 0) + '%' }" /></i>
    </span>
    <b>{{ unit.volume.path }}</b
    ><small>{{ percent(used) }}</small>
  </span>
  <span v-else-if="unit.group === 'cpu'" class="numa-reading">
    <span class="numa-head"
      ><Cpu :size="14" /><b>{{ unit.label }}</b></span
    >
    <span
      v-for="(r, i) in unit.metrics.slice(0, compact ? 1 : 2)"
      :key="r.label"
      class="numa-stat"
      :title="r.note || r.label"
    >
      <span v-if="!compact">{{ r.label }}</span
      ><b :class="{ 'mem-stat': i === 1 }">{{ percent(r.percent) }}</b>
    </span>
  </span>
  <span v-else class="misc-reading">
    <MemoryStick :size="15" v-if="unit.group === 'memory'" />
    <Activity :size="15" v-else-if="unit.group === 'pmu'" />
    <b>{{ unit.label }}</b>
  </span>
</template>
