<script setup lang="ts">
import type { Route } from '../model/fabric'
defineProps<{ paths: Route[] }>()
</script>
<template>
  <div class="scene-key">
    <span v-if="paths.some((r) => r.scope === 'direct')"><i />配置或双端确认</span>
    <span v-if="paths.some((r) => r.scope === 'bridge')"><i class="branch" />桥接邻居</span>
    <span v-if="paths.some((r) => r.scope === 'segment')"><i class="network" />同网段</span>
    <span v-if="paths.some((r) => r.scope === 'local')"><i class="loose" />本端已连 · 对端未知</span>
    <span v-if="paths.some((r) => !r.active)"><i class="down" />端点异常</span>
  </div>
</template>
