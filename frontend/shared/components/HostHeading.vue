<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight, Server, Check, Cpu, MemoryStick, HardDrive, Power } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { compactSize } from '../format'
import { endTime, type Machine } from '../resources'
const props = defineProps<{ machine: Machine }>()
const b = useBoard()
const n = computed(() => props.machine.host),
  m = computed(() => n.value.metrics)
const owner = computed(() =>
  props.machine.all?.reservations.find((x) => x.keys.includes(n.value.id + ':all')),
)
const selected = computed(() => b.keys.includes(n.value.id + ':all'))
const disks = computed(() => m.value?.disks.reduce((sum, d) => sum + d.total, 0))
function uptime(v: number) {
  if (v >= 86400) return Math.floor(v / 86400) + ' d'
  if (v >= 3600) return Math.floor(v / 3600) + ' h'
  return Math.floor(v / 60) + ' m'
}
</script>
<template>
  <div class="host-heading">
    <div class="nb-server-card__head">
      <button
        type="button"
        class="nb-server-card__identity"
        :aria-label="n.name + ' 服务器详情'"
        @click="b.detail(n.id)"
      >
        <Server :size="18" /><b>{{ n.name }}</b
        ><span class="host-ip">{{ n.address }}</span
        ><ChevronRight :size="14" />
      </button>
      <span class="host-state" :data-off="!n.online"
        ><i />{{ n.online ? '在线' : n.metrics ? '采集离线' : '未上报' }}</span
      >
      <button
        v-if="machine.all"
        class="whole"
        :aria-pressed="selected"
        :disabled="!n.online || b.busy"
        :title="owner ? owner.name + ' 至 ' + endTime(owner.end, b.state?.at ?? 0) : '选择整台服务器'"
        @click="b.toggle(machine.all.id)"
      >
        <Check v-if="selected" :size="13" />{{ owner ? owner.name : '整机预约' }}
      </button>
    </div>
    <button class="host-facts" v-if="m" @click="b.detail(n.id)" :title="m.model">
      <span><Cpu :size="14" />{{ m.cores }} Cores</span>
      <span><MemoryStick :size="14" />{{ compactSize(m.total).join(' ') }}</span>
      <span><HardDrive :size="14" />{{ compactSize(disks).join(' ') }}</span>
      <span><Power :size="14" />{{ uptime(m.uptime) }}</span>
    </button>
  </div>
</template>
