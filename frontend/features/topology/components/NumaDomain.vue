<script setup lang="ts">
import { computed } from 'vue'
import { useBoard } from '@/app/board'
import type { Machine, ResourceUnitData } from '@/shared/resources'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
import Ports from './Ports.vue'
const props = defineProps<{ machine: Machine; id: number | null }>()
const b = useBoard()
const cpu = computed(() => props.machine.items.find((r) => r.group === 'cpu' && r.numa === props.id))
const groups = computed(() => {
  const groups = new Map<string, ResourceUnitData[]>()
  const { host, items } = props.machine
  for (const r of items) {
    if (!r.hardware) continue
    if (props.id === null ? host.metrics?.nodes.some((n) => n.id === r.numa) : r.numa !== props.id)
      continue
    const root = r.hardware.bridges?.join('/') || r.hardware.bus || r.id
    groups.set(root, [...(groups.get(root) ?? []), r])
  }
  return [...groups.entries()]
})
</script>
<template>
  <div class="domain" :class="{ attached: groups.length }">
    <ResourceUnit v-if="cpu" :r="cpu" />
    <button class="domain-label" v-else @click="b.detail(machine.host.id)">
      NUMA {{ id ?? '未知' }}
    </button>
    <Ports v-for="[root, devices] in groups" :key="root" :devices="devices" />
  </div>
</template>
