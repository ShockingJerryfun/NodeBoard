<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Activity, ArrowDown, ArrowUp } from 'lucide-vue-next'
import { size } from '../format'
import type { Host } from '../types/board'
const props = defineProps<{ node: Host }>()
const hover = ref<number>(),
  prefix = useId()
const points = computed(() => props.node.history)
const idx = computed(() => Math.round((hover.value ?? 1) * (points.value.length - 1)))
const current = computed(() => points.value[idx.value])
const clock = (v: number) => new Date(v * 1000).toTimeString().slice(0, 8)
const maximum = computed(() => Math.max(1, ...points.value.flatMap((p) => [p[2] ?? 0, p[3] ?? 0])))
const x = (i: number) => (i * 500) / Math.max(1, points.value.length - 1)
const lines = computed(() =>
  ([2, 3] as const).map((index) => {
    const segments: string[][] = []
    let line: string[] = []
    points.value.forEach((p, i) => {
      const value = p[index]
      if (value === null) {
        line = []
        return
      }
      if (!line.length) segments.push(line)
      line.push(x(i) + ',' + (63 - (value * 57) / maximum.value))
    })
    return {
      index,
      segments: segments
        .filter((a) => a.length > 1)
        .map((a) => ({
          path: 'M' + a.join('L'),
          area: 'M' + a.join('L') + 'V65H' + a[0]?.split(',')[0] + 'Z',
        })),
    }
  }),
)
function move(e: PointerEvent) {
  if (!(e.currentTarget instanceof HTMLElement)) return
  const box = e.currentTarget.getBoundingClientRect()
  hover.value = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
}
</script>
<template>
  <section v-if="node.metrics" class="traffic">
    <div class="row">
      <span class="chart-title"><Activity :size="16" />网络流量</span>
      <div class="row rates">
        <b class="down"><ArrowDown :size="14" />{{ size(current ? current[2] : node.metrics.rx) }}/s</b>
        <b class="up"><ArrowUp :size="14" />{{ size(current ? current[3] : node.metrics.tx) }}/s</b>
      </div>
    </div>
    <div class="plot" @pointermove="move" @pointerleave="hover = undefined">
      <svg viewBox="0 0 500 65" preserveAspectRatio="none" aria-hidden="true">
        <g v-for="{ segments, index } in lines" :key="index" :class="index === 2 ? 'down' : 'up'">
          <defs>
            <linearGradient :id="prefix + '-' + index" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="currentColor" stop-opacity=".22" />
              <stop offset="100%" stop-color="currentColor" stop-opacity=".015" />
            </linearGradient>
          </defs>
          <g v-for="(d, i) in segments" :key="i">
            <path :d="d.area" :fill="'url(#' + prefix + '-' + index + ')'" />
            <path
              :d="d.path"
              stroke="currentColor"
              stroke-width="1.65"
              vector-effect="non-scaling-stroke"
              fill="none"
            />
          </g>
        </g>
      </svg>
      <span
        v-if="hover !== undefined && current"
        class="cursor"
        :style="{ left: x(idx) / 5 + '%' }"
      ></span>
      <time
        v-if="hover !== undefined && current"
        :style="{ left: Math.max(12, Math.min(88, x(idx) / 5)) + '%' }"
        >{{ clock(current[0]) }}</time
      >
    </div>
    <small class="axis row"
      ><span>{{ clock(points[0]?.[0] ?? node.metrics.stamp) }}</span
      ><span>{{ points.length < 2 ? '采集中' : clock(node.metrics.stamp) }}</span></small
    >
  </section>
</template>
