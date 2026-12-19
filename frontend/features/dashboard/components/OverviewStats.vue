<script setup lang="ts">
import { computed } from 'vue'
import { useBoard } from '@/app/board'
const b = useBoard()
const cards = computed(
  () =>
    [
      { key: 'all', label: '服务器总数', count: b.pool.length },
      { key: 'online', label: '在线', count: b.online },
      { key: 'offline', label: '离线', count: b.pool.length - b.online },
    ] as const,
)
</script>
<template>
  <div class="stats">
    <button
      v-for="s in cards"
      :key="s.key"
      :data-scope="s.key"
      :aria-pressed="b.scope === s.key"
      @click="b.scope = b.scope === s.key ? 'all' : s.key"
    >
      <span>{{ s.label }}</span
      ><strong><i />{{ s.count }}</strong>
    </button>
  </div>
</template>
