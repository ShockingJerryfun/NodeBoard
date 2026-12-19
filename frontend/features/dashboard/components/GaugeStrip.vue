<script setup lang="ts">
import { CircleArrowUp, CircleArrowDown } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { compactSize } from '@/shared/format'
import { ratio } from '@/shared/resources'
import type { Host } from '@/shared/types/board'
import MeterRing from '@/shared/components/MeterRing.vue'
defineProps<{ node: Host }>()
const b = useBoard()
</script>
<template>
  <button
    v-if="node.metrics"
    class="nb-gauge-strip"
    :aria-label="node.name + ' 负载详情'"
    @click="b.detail(node.id)"
  >
    <span class="gauge-item"><span>CPU</span><MeterRing :percent="node.metrics.cpu" /></span>
    <span class="gauge-item"
      ><span>RAM</span><MeterRing :percent="ratio(node.metrics.used, node.metrics.total)"
    /></span>
    <span v-for="kind in ['网络', '磁盘']" :key="kind" class="io-column">
      <span>{{ kind }}</span>
      <span
        v-for="(val, i) in kind === '网络'
          ? [node.metrics.tx, node.metrics.rx]
          : [node.metrics.diskRead, node.metrics.diskWrite]"
        :key="i"
        class="rate"
      >
        <component v-if="kind === '网络'" :is="i ? CircleArrowDown : CircleArrowUp" :size="16" />
        <span v-else class="rw">{{ i ? 'W' : 'R' }}</span>
        <b>{{ compactSize(val)[0] }}</b
        ><small>{{ val != null ? compactSize(val)[1] + '/s' : '' }}</small>
      </span>
    </span>
  </button>
</template>
