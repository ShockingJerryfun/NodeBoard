<script setup lang="ts">
import { HardDrive, ChevronRight } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { compactSize, size } from '@/shared/format'
import type { Metrics } from '@/shared/types/board'
import { ratio } from '@/shared/resources'
defineProps<{ host: string; disk: Metrics['disks'][number]; standalone?: boolean }>()
const b = useBoard()
</script>
<template>
  <section class="detail-card storage-card">
    <h3 v-if="standalone" class="card-title"><HardDrive :size="16" />存储</h3>
    <button
      v-else
      class="card-title"
      @click="b.detail(host, host + ':disk-' + (disk.path.slice(1) || 'root'))"
    >
      <HardDrive :size="16" />存储<ChevronRight :size="16" />
    </button>
    <div class="row">
      <span class="nb-num">{{ disk.device || disk.path }}</span
      ><span>{{ compactSize(disk.used).join('') }} / {{ compactSize(disk.total).join('') }}</span>
    </div>
    <div class="capacity" :title="'可用 ' + size(disk.free)">
      <i :style="{ width: (ratio(disk.used, disk.total) ?? 0) + '%' }" />
    </div>
    <div class="row">
      <span>{{ disk.path }}</span
      ><small :class="{ warn: disk.free / disk.total < 0.08 }">可用 {{ size(disk.free) }}</small
      ><span>{{ disk.filesystem }}</span>
    </div>
  </section>
</template>
