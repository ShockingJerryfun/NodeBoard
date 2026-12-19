<script setup lang="ts">
import type { Jack } from '@/features/topology/model/adapters'
defineProps<{ kind: Jack['kind']; state: Jack['state'] }>()
</script>
<template>
  <svg class="port-glyph" viewBox="0 0 34 26" :data-kind="kind" :data-state="state" aria-hidden="true">
    <rect x="1" y="4" width="32" height="21" rx="4" fill="currentColor" opacity=".14" />
    <rect
      x="1.75"
      y="4.75"
      width="30.5"
      height="19.5"
      rx="3.5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
    />
    <path v-if="kind === 'Ethernet'" d="M6 11h6V8h10v3h6v10H6z" fill="currentColor" />
    <rect v-else x="5" y="9" width="24" height="12" rx="1.8" fill="currentColor" />
    <path
      v-if="kind === 'UB'"
      d="M9 11h16"
      stroke="white"
      stroke-dasharray="1.55 1.15"
      stroke-width="2.7"
      opacity=".9"
    />
    <path d="M9 18.8h16" stroke="white" stroke-dasharray="1.55 1.15" stroke-width="2.7" opacity=".9" />
    <path d="M10 6.9h14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    <circle cx="29.5" cy="5" r="4.1" class="link-light" stroke="var(--card)" stroke-width="1.8" />
    <path
      v-if="state === 'DOWN'"
      d="M27.8 5h3.4"
      stroke="white"
      stroke-width="1.3"
      stroke-linecap="round"
    />
    <path
      v-if="state === 'UNKNOWN' || state === 'OFFLINE'"
      d="M28.4 3.9l2.2 2.2m0-2.2-2.2 2.2"
      stroke="white"
      stroke-width="1.1"
      stroke-linecap="round"
    />
  </svg>
</template>
