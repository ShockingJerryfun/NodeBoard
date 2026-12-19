<script setup lang="ts">
import { computed } from 'vue'
import { Cpu } from 'lucide-vue-next'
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
    .map((id) => {
      const members = nodes.value.filter((n) => n.socket === id)
      const withIO = props.machine.items.some((r) => r.hardware && members.some((n) => n.id === r.numa))
      return { id, members, withIO }
    }),
)
const unknown = computed(() =>
  props.machine.items.some((r) => r.hardware && !nodes.value.some((n) => n.id === r.numa)),
)
</script>
<template>
  <article class="nb-topo-host" :data-online="machine.host.online">
    <HostHeading :machine="machine" />
    <template v-if="machine.host.metrics">
      <div class="nb-topo-sockets">
        <section
          v-for="socket in sockets"
          class="nb-topo-socket"
          :class="{ 'with-io': socket.withIO }"
          :key="String(socket.id)"
        >
          <button class="nb-topo-socket__bar" @click="b.detail(machine.host.id, 'cores')">
            <span><Cpu :size="16" />Socket {{ socket.id ?? '未知' }}</span
            ><small>{{ socket.members.length }} NUMA 域</small>
          </button>
          <div class="domains">
            <NumaDomain v-for="n in socket.members" :key="n.id" :machine="machine" :id="n.id" />
          </div>
        </section>
      </div>
      <NumaDomain v-if="unknown" :machine="machine" :id="null" />
      <OtherResources :machine="machine" />
    </template>
    <div v-else class="empty">暂无拓扑数据</div>
  </article>
</template>
