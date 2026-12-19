<script setup lang="ts">
import { computed } from 'vue'
import { Cpu } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import ResourceUnit from './ResourceUnit.vue'
import type { Machine } from '../resources'
const props = defineProps<{ machine: Machine; cpu?: boolean }>()
const b = useBoard()
const domains = computed(() => (props.cpu ? props.machine.items.filter((r) => r.group === 'cpu') : []))
const other = computed(() =>
  props.machine.items.filter((r) => ['memory', 'disk', 'pmu'].includes(r.group)),
)
</script>
<template>
  <div v-if="domains.length || other.length" class="small-units">
    <div class="unit-band" v-if="domains.length">
      <ResourceUnit v-for="r in domains" :key="r.id" :r="r" compact />
      <button class="cores" @click="b.detail(machine.host.id, 'cores')"><Cpu :size="13" />按核选</button>
    </div>
    <div class="unit-band" v-if="other.length">
      <ResourceUnit v-for="r in other" :key="r.id" :r="r" compact />
    </div>
  </div>
</template>
