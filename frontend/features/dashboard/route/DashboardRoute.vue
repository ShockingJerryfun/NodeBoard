<script setup lang="ts">
import { useBoard } from '@/app/board'
import OverviewStats from '../components/OverviewStats.vue'
import ServerCard from '../components/ServerCard.vue'
const b = useBoard()
</script>
<template>
  <OverviewStats />
  <div class="nb-dashboard-grid">
    <ServerCard v-for="machine in b.nodes" :key="machine.host.id" :machine="machine" />
  </div>
</template>
