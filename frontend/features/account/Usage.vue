<script setup lang="ts">
import type { ProcessUsage } from '@/shared/types/board'
defineProps<{ name: string; usage?: ProcessUsage }>()
</script>
<template>
  <small class="process-usage" v-if="usage">
    <b>{{ name }}</b> · {{ usage.cpu == null ? '未确认绑核' : 'CPU ' + usage.cpu }}
    <template v-if="usage.cpuPercent != null"> · 单核占用 {{ usage.cpuPercent }}%</template>
    <template v-if="usage.rssMiB != null"> · 常驻 {{ usage.rssMiB }} MiB</template>
  </small>
</template>
