<script setup lang="ts">
import { computed } from 'vue'
import { Cpu, Unplug } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import type { Machine } from '@/shared/resources'
import HostHeading from '@/shared/components/HostHeading.vue'
import OtherResources from '@/shared/components/OtherResources.vue'
import NumaDomain from './NumaDomain.vue'
const props = defineProps<{ machine: Machine }>()
const b = useBoard()
const nodes = computed(() => props.machine.host.metrics?.nodes ?? [])
const sockets = computed(() =>
  [...new Set(nodes.value.map((n) => n.socket))]
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
    .map((id) => ({
      id,
      members: nodes.value.filter(
        (n) => n.socket === id && (!b.filtered || props.machine.items.some((r) => r.numa === n.id)),
      ),
    }))
    .filter((s) => s.members.length),
)
const unknown = computed(() =>
  props.machine.items.some((r) => r.hardware && !nodes.value.some((n) => n.id === r.numa)),
)
</script>
<template>
  <article class="nb-topo-host" :data-online="machine.host.online">
    <HostHeading :machine="machine" />
    <template v-if="machine.host.metrics">
      <div class="logic-tree" v-if="sockets.length || unknown">
        <section
          v-for="socket in sockets"
          class="socket-row"
          :class="{ 'socket-unknown': socket.id == null }"
          :key="String(socket.id)"
        >
          <button class="socket-chip" @click="b.detail(machine.host.id, 'cores')" title="按核选择">
            <Cpu :size="31" /><b>Socket {{ socket.id ?? '未知' }}</b
            ><small>{{ socket.members.length }} NUMA 域</small>
          </button>
          <div class="domains">
            <NumaDomain v-for="n in socket.members" :key="n.id" :machine="machine" :node="n" />
          </div>
        </section>
        <section v-if="unknown" class="socket-row unplaced">
          <span><Unplug :size="15" />归属未知</span>
          <NumaDomain :machine="machine" />
        </section>
      </div>
      <OtherResources :machine="machine" />
    </template>
    <div v-else class="empty">暂无拓扑数据</div>
  </article>
</template>
