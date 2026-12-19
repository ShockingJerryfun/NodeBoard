<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Combine } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { jackTitle, jacksOf, linkSpeed, type Jack } from '@/features/topology/model/adapters'
import { compactSize } from '../format'
import type { ResourceUnitData as Unit } from '../resources'
import type { Port } from '../types/board'
import PortGlyph from './PortGlyph.vue'
const props = defineProps<{ unit: Unit; port: Port }>()
const b = useBoard()
const card = computed(() => b.byUnit.get(props.unit.id))
const jacks = computed(() => (card.value ? jacksOf(card.value, props.unit) : []))
const physical = computed(() => jacks.value.some((j) => j.pin))
const first = computed(() => jacks.value[0])
const protocol = computed(() => first.value?.kind ?? 'UB')
const linked = computed(() => jacks.value.filter((j) => j.state === 'UP'))
const rate = computed(() => {
  if (!physical.value) return first.value?.rate ? linkSpeed(first.value.rate) : ''
  const measured = linked.value.map((j) => (j.basis === '标称' ? j.rate : null))
  const rate = measured[0]
  if (rate && measured.every((v) => v === rate)) return '标称 ' + linkSpeed(rate)
  const capacity = first.value?.pin?.capacityMbps
  return capacity && jacks.value.every((j) => j.pin?.capacityMbps === capacity)
    ? '能力 ' + linkSpeed(capacity)
    : ''
})
function amount(value?: number | null) {
  return value == null ? '—' : compactSize(value).join('') + '/s'
}
function label(j: Jack) {
  if (j.pin || j.name !== props.unit.label) return j.name
  return ''
}
</script>
<template>
  <span class="nic-reading" :data-protocol="protocol" :class="{ 'ub-bank': physical }">
    <span class="socket-group" v-if="first">
      <span v-for="j in jacks" :key="j.key" class="socket-value" :title="jackTitle(j)">
        <PortGlyph :kind="j.kind" :state="j.state" />
        <small v-if="label(j)">{{ label(j) }}</small>
      </span>
    </span>
    <Combine v-else :size="19" />
    <span class="net-spec">
      <span class="device-name">
        <b>{{ physical ? card?.label : unit.label }}</b>
        <span v-if="physical" class="live-count">{{ linked.length }}/{{ jacks.length }} 口</span>
      </span>
      <span class="net-speed" v-if="rate || physical || (!unit.faultReason && first)">
        <span v-if="rate">{{ rate }}</span>
        <span v-else-if="physical">{{ unit.label }}</span>
        <span v-else>速率未知</span>
        <span v-if="unit.numa != null" :title="'NUMA ' + unit.numa"
          ><span class="numa-long">NUMA </span><span class="numa-short">N</span>{{ unit.numa }}</span
        >
      </span>
      <span class="flow-values" v-if="!unit.faultReason && (port.rx != null || port.tx != null)">
        <span title="接收"><ArrowDown :size="13" />{{ amount(port.rx) }}</span>
        <span title="发送"><ArrowUp :size="13" />{{ amount(port.tx) }}</span>
      </span>
    </span>
  </span>
</template>
