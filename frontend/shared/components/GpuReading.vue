<script setup lang="ts">
import { computed } from 'vue'
import { Thermometer, Zap } from 'lucide-vue-next'
import type { Device } from '../types/board'
import { level, ratio } from '../resources'
import { percent } from '@/features/topology/model/machine'
const props = defineProps<{ gpu: Device; label: string; model: string }>()
const used = computed(() => ratio(props.gpu.used, props.gpu.total))
const gib = (mib: number | null) => (mib == null ? '—' : Number((mib / 1024).toFixed(1)))
</script>

<template>
  <span class="gpu-reading">
    <span
      class="gpu-die"
      :data-level="gpu.load == null ? 'unknown' : level(gpu.load)"
      :title="'GPU 利用率 · ' + percent(gpu.load)"
    >
      <svg viewBox="0 0 60 60" aria-hidden="true">
        <g stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".48">
          <path
            v-for="i in 4"
            :key="i"
            :transform="'rotate(' + i * 90 + ' 30 30)'"
            d="M15 3v4m6-4v4m6-4v4m6-4v4m6-4v4m6-4v4"
          />
        </g>
        <rect
          x="7"
          y="7"
          width="46"
          height="46"
          rx="10"
          fill="currentColor"
          fill-opacity=".08"
          stroke="currentColor"
          stroke-opacity=".24"
          stroke-width="3.6"
        />
        <rect
          v-if="gpu.load != null && gpu.load > 0"
          x="7"
          y="7"
          width="46"
          height="46"
          rx="10"
          stroke="currentColor"
          stroke-width="3.6"
          stroke-linecap="round"
          fill="none"
          pathLength="100"
          :stroke-dasharray="Math.min(gpu.load, 100) + ' 100'"
          transform="rotate(90 30 30)"
        />
      </svg>
      <b>{{ percent(gpu.load) }}</b>
    </span>
    <span class="gpu-spec">
      <span class="device-name"
        ><b>{{ label }}</b
        ><span>{{ model }}</span></span
      >
      <span class="vram" :data-warm="used != null && used >= 80">
        <span>显存 <em v-if="used != null && used >= 80">高占用</em></span>
        <span>{{ gib(gpu.used) }} / {{ gib(gpu.total) }} GiB</span>
      </span>
      <span class="vram-cells" :title="'显存 · ' + percent(used)" :data-unknown="used == null">
        <i v-if="used != null" :style="{ width: used + '%' }" />
      </span>
      <span class="gpu-thermal">
        <span v-if="gpu.temp != null"><Thermometer :size="12" />{{ gpu.temp }}°C</span>
        <span v-if="gpu.power != null"><Zap :size="12" />{{ gpu.power }} W</span>
        <span v-if="gpu.numa != null" :title="'NUMA ' + gpu.numa"
          ><span class="numa-long">NUMA </span><span class="numa-short">N</span>{{ gpu.numa }}</span
        >
      </span>
    </span>
  </span>
</template>
