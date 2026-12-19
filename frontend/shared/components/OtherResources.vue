<script setup lang="ts">
import { computed } from 'vue'
import { Cpu } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import ResourceUnit from './ResourceUnit.vue'
import type { Machine } from '../resources'
const props = defineProps<{ machine: Machine; cpu?: boolean }>()
const b = useBoard()
const items = computed(() =>
  props.machine.items.filter(
    (r) => (props.cpu && r.group === 'cpu') || ['memory', 'disk', 'pmu'].includes(r.group),
  ),
)
</script>
<template>
  <div v-if="items.length" class="small-units">
    <ResourceUnit v-for="r in items" :key="r.id" :r="r" compact :details="false" />
    <button class="cores" v-if="cpu" @click="b.detail(machine.host.id, 'cores')">
      <Cpu :size="13" />按核选
    </button>
  </div>
</template>
