<script setup lang="ts">
import { computed } from 'vue'
import { useBoard } from '@/app/board'
import type { Machine, ResourceUnitData } from '@/shared/resources'
import type { Metrics } from '@/shared/types/board'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
import { percent } from '../model/machine'
import Ports from './Ports.vue'
const props = defineProps<{ machine: Machine; node?: Metrics['nodes'][number] }>()
const b = useBoard()
const cpu = computed(
  () => props.node && props.machine.items.find((r) => r.group === 'cpu' && r.numa === props.node?.id),
)
const devices = computed(() => {
  const groups = new Map<string, ResourceUnitData[]>()
  const { host, items } = props.machine
  for (const r of items) {
    if (!r.hardware) continue
    if (!props.node ? host.metrics?.nodes.some((n) => n.id === r.numa) : r.numa !== props.node.id)
      continue
    const root = r.hardware.bridges?.join('/') || r.hardware.bus || r.id
    groups.set(root, [...(groups.get(root) ?? []), r])
  }
  return [...groups.values()]
})
</script>
<template>
  <div class="domain" :class="{ detached: !node }">
    <ResourceUnit v-if="cpu && node" :r="cpu" compact>
      <span class="numa-node">
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <g
            v-for="(v, i) in [node.cpu, node.memory]"
            :key="i"
            transform="rotate(-90 22 22)"
            stroke-width="4"
            fill="none"
          >
            <circle cx="22" cy="22" :r="19 - 6 * i" stroke="var(--track)" />
            <circle
              v-if="v"
              cx="22"
              cy="22"
              :r="19 - 6 * i"
              stroke="currentColor"
              pathLength="100"
              :stroke-dasharray="v + ' 100'"
              stroke-linecap="round"
            />
          </g>
        </svg>
        <span
          ><b>NUMA {{ node.id }}</b>
          <small title="CPU 利用率"
            >CPU <b>{{ percent(node.cpu) }}</b></small
          >
          <small title="内存非空闲占比，含缓存"
            >内存 <b>{{ percent(node.memory) }}</b></small
          >
        </span>
      </span>
    </ResourceUnit>
    <button class="domain-label" v-else-if="node" @click="b.detail(machine.host.id)">
      NUMA {{ node.id }}
    </button>
    <Ports v-if="devices.length" :groups="devices" :attached="!!node" />
    <small v-else-if="node" class="domain-empty">CPU {{ node.cpus || '范围未知' }}</small>
  </div>
</template>
