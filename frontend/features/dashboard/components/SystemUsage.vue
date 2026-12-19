<script setup lang="ts">
import { computed } from 'vue'
import { Cpu, MemoryStick, Activity, ChevronRight } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import type { Host, Metrics } from '@/shared/types/board'
import { ratio } from '@/shared/resources'
import { compactSize } from '@/shared/format'
const props = defineProps<{ node: Host; m: Metrics; memoryOnly?: boolean }>()
const b = useBoard()
const parts = computed(() => {
  const t = props.m.cpuTimes
  if (!t) return []
  return [
    { name: 'User', value: t.user ?? 0, color: '#67d2ed' },
    { name: 'System', value: (t.system ?? 0) + (t.irq ?? 0) + (t.softirq ?? 0), color: '#ff7977' },
    { name: 'Nice', value: t.nice ?? 0, color: '#79d690' },
    { name: 'IOWait', value: t.iowait ?? 0, color: '#9180fc' },
    { name: 'Steal', value: t.steal ?? 0, color: '#ffb374' },
  ]
})
const memory = computed(() => {
  const m = props.m
  const available = m.total - m.used
  const free = Math.min(available, m.memFree ?? available)
  return [
    { name: '已使用', value: m.used, color: '#c52cdd' },
    { name: '可回收', value: available - free, color: '#99999e' },
    { name: m.memFree == null ? '可用' : '空闲', value: free, color: '#dedee2' },
  ].filter((x) => x.value > 0)
})
const donut = computed(() => {
  let at = 0
  if (memory.value.length <= 1) return memory.value[0]?.color ?? 'var(--track)'
  return (
    'conic-gradient(' +
    memory.value
      .map((x) => {
        const start = at
        at += (100 * x.value) / Math.max(1, props.m.total)
        const gap = Math.min(0.6, (at - start) / 5)
        return (
          x.color + ' ' + start + '% ' + (at - gap) + '%, var(--card) ' + (at - gap) + '% ' + at + '%'
        )
      })
      .join(',') +
    ')'
  )
})
const loadColors = ['#ff555b', '#03b9df', '#ffbc21']
const load = computed(() => {
  const data = props.node.loadHistory ?? []
  const max = Math.max(1, ...data.flatMap((p) => p.slice(1)))
  return [1, 2, 3].map((i) =>
    data
      .map((p, j) => (j * 340) / Math.max(1, data.length - 1) + ',' + (76 - (70 * (p[i] ?? 0)) / max))
      .join(' '),
  )
})
</script>
<template>
  <section v-if="!memoryOnly" class="detail-card cpu-card">
    <h3 class="card-title"><Cpu :size="17" />CPU 利用率</h3>
    <div class="row">
      <strong>{{ m.cpu.toFixed(1) }}<small>%</small></strong
      ><small>{{ m.model }}</small>
    </div>
    <div class="ticks">
      <template v-if="parts.length"
        ><i
          v-for="p in parts"
          :key="p.name"
          :style="{ width: p.value + '%', background: p.color }" /></template
      ><i v-else :style="{ width: m.cpu + '%', background: 'var(--cyan)' }" />
    </div>
    <div class="cpu-parts">
      <span
        >核心<b>{{ m.cores }}</b></span
      ><span v-for="p in parts" :key="p.name"
        ><i :style="{ background: p.color }" />{{ p.name }}<b>{{ p.value.toFixed(1) }}%</b></span
      >
    </div>
  </section>
  <section class="detail-card load-card" v-if="!memoryOnly && m.load">
    <h3 class="card-title"><Activity :size="17" />CPU 负载</h3>
    <svg
      v-if="(node.loadHistory?.length ?? 0) > 1"
      viewBox="0 0 340 80"
      class="load-chart"
      preserveAspectRatio="none"
    >
      <polyline
        v-for="(line, i) in load"
        :key="i"
        :points="line"
        fill="none"
        :stroke="loadColors[i]"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <div class="row load-values">
      <span v-for="(v, i) in m.load" :key="i"
        ><i :style="{ background: loadColors[i] }" />{{ [1, 5, 15][i] }}m <b>{{ v.toFixed(2) }}</b></span
      >
    </div>
  </section>
  <section class="detail-card memory-card">
    <h3 v-if="memoryOnly" class="card-title"><MemoryStick :size="17" />内存使用</h3>
    <button v-else class="card-title" @click="b.detail(node.id, node.id + ':memory')">
      <MemoryStick :size="17" />内存使用<ChevronRight :size="16" />
    </button>
    <div class="memory-stats">
      <span class="donut" :style="{ background: donut }"
        ><span
          >总计<b>{{ compactSize(m.total).join('') }}</b></span
        ></span
      >
      <div>
        <p v-for="p in memory" :key="p.name">
          <i :style="{ background: p.color }" />{{ p.name }} <b>{{ compactSize(p.value).join('') }}</b
          ><small>{{ (ratio(p.value, m.total) ?? 0).toFixed(1) }}%</small>
        </p>
      </div>
    </div>
    <template v-if="m.swapTotal">
      <div class="row">
        <b>交换空间</b
        ><small
          >{{ compactSize(m.swapTotal - (m.swapFree ?? 0)).join('') }} /
          {{ compactSize(m.swapTotal).join('') }}</small
        >
      </div>
      <div class="capacity">
        <i :style="{ width: (ratio(m.swapTotal - (m.swapFree ?? 0), m.swapTotal) ?? 0) + '%' }" />
      </div>
    </template>
  </section>
</template>
