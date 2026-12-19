<script setup lang="ts">
import { computed, useId } from 'vue'
import { CircleArrowUp, CircleArrowDown, Wifi, ChevronRight, Cable } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import type { Port } from '@/shared/types/board'
import { compactSize } from '@/shared/format'
const props = defineProps<{ host: string; port: Port; standalone?: boolean }>()
const b = useBoard(),
  uid = useId()
const fraction = computed(() => {
  const { rxTotal: rx, txTotal: tx } = props.port
  return rx != null && tx != null && rx + tx > 0 ? (100 * tx) / (rx + tx) : null
})
</script>
<template>
  <section class="detail-card network-card">
    <button
      class="card-title"
      v-if="!standalone"
      @click="b.detail(host, host + ':' + port.kind + '-' + port.name)"
    >
      <Wifi :size="17" />网络使用量<ChevronRight :size="16" />
    </button>
    <h3 v-else class="card-title"><Wifi :size="17" />网络使用量</h3>
    <div class="row net-name">
      <span><Cable :size="16" /> {{ port.interface || port.name }}</span
      ><span>{{ port.address || port.state || '—' }}</span>
    </div>
    <div class="net-grid">
      <div class="net-rate">
        <span v-for="(v, i) in [port.tx, port.rx]" :key="i" :class="i ? 'down' : 'up'">
          <component :is="i ? CircleArrowDown : CircleArrowUp" :size="17" />
          <b>{{ compactSize(v)[0] }}</b
          ><small v-if="v != null">{{ compactSize(v)[1] }}/s</small>
        </span>
      </div>
      <svg class="transfer-ring" viewBox="0 0 88 88" role="img" aria-label="累计发送与接收占比">
        <defs>
          <linearGradient :id="uid + '-rx'" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="#00b9dd" />
            <stop offset="1" stop-color="#39ddff" />
          </linearGradient>
          <linearGradient :id="uid + '-tx'">
            <stop stop-color="#ffae65" />
            <stop offset="1" stop-color="#ff8621" />
          </linearGradient>
        </defs>
        <g fill="none" stroke-width="16" transform="rotate(-90 44 44)">
          <circle v-if="fraction === null" cx="44" cy="44" r="34" stroke="var(--track)" />
          <template v-else>
            <circle
              v-if="fraction > 0"
              cx="44"
              cy="44"
              r="34"
              :stroke="'url(#' + uid + '-tx)'"
              pathLength="100"
              :stroke-dasharray="fraction + ' 100'"
            />
            <circle
              v-if="fraction < 100"
              cx="44"
              cy="44"
              r="34"
              :stroke="'url(#' + uid + '-rx)'"
              pathLength="100"
              :stroke-dasharray="100 - fraction + ' 100'"
              :stroke-dashoffset="-fraction"
            />
            <path
              v-if="fraction > 1.5 && fraction < 98.5"
              d="M70 44H88"
              stroke-width="3.6"
              stroke="var(--card)"
            />
            <path
              v-if="fraction > 1.5 && fraction < 98.5"
              d="M70 44H88"
              stroke-width="3.6"
              stroke="var(--card)"
              :transform="'rotate(' + fraction * 3.6 + ' 44 44)'"
            />
          </template>
        </g>
      </svg>
      <div class="net-rate" aria-label="累计收发量">
        <span v-for="(v, i) in [port.txTotal, port.rxTotal]" :key="i" :class="i ? 'down' : 'up'">
          <component :is="i ? CircleArrowDown : CircleArrowUp" :size="17" />
          <b>{{ compactSize(v)[0] }}</b
          ><small v-if="v != null">{{ compactSize(v)[1] }}</small>
        </span>
      </div>
    </div>
  </section>
</template>
