<script setup lang="ts">
import { computed, useId } from 'vue'
const props = defineProps<{ percent: number | null; open?: boolean }>()
const uid = useId()
const value = computed(() => Math.min(100, Math.max(0, props.percent ?? 0)))
const warm = computed(() => value.value >= 80)
const span = computed(() => (props.open ? 76 : 100))
</script>
<template>
  <span class="meter" :class="{ open }">
    <svg viewBox="0 0 84 84" aria-hidden="true">
      <defs>
        <linearGradient :id="uid + '-base'" x1="0" y1="1" x2="1" y2="0">
          <stop :stop-color="warm ? '#ffd2c6' : '#c1eecf'" />
          <stop offset="100%" :stop-color="warm ? '#ffbbb9' : '#afdaff'" />
        </linearGradient>
        <linearGradient :id="uid + '-ink'" x1="0" y1="0" x2="1" y2="1">
          <stop :stop-color="warm ? '#ff9326' : '#35cb67'" />
          <stop offset="100%" :stop-color="warm ? '#ff454b' : '#05b6af'" />
        </linearGradient>
      </defs>
      <g
        :transform="open ? 'rotate(133 42 42)' : 'rotate(-90 42 42)'"
        fill="none"
        stroke-width="7.8"
        stroke-linecap="round"
      >
        <circle
          cx="42"
          cy="42"
          r="37"
          pathLength="100"
          :stroke="percent === null ? 'var(--track)' : 'url(#' + uid + '-base)'"
          :stroke-dasharray="span + ' 100'"
        />
        <circle
          v-if="value > 0"
          cx="42"
          cy="42"
          r="37"
          pathLength="100"
          :stroke="'url(#' + uid + '-ink)'"
          :stroke-dasharray="(value * span) / 100 + ' 100'"
        />
      </g>
    </svg>
    <strong>{{
      percent === null ? '—' : (value > 0 && value < 1 ? value.toFixed(1) : Math.round(value)) + '%'
    }}</strong>
  </span>
</template>
