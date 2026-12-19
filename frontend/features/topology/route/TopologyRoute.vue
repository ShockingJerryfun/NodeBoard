<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { Box, CircuitBoard, Network } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import TopologyHost from '../components/TopologyHost.vue'
import BoardView from '../components/BoardView.vue'
import FabricMap from '../components/FabricMap.vue'
import SceneView from '../components/SceneView.vue'
import { colors, visibleRoutes, type Route } from '../model/fabric'

const b = useBoard()
type Mode = 'scene' | 'board' | 'logical'
const mode = ref<Mode>('scene')
const zoom = ref('')
const hasBoard = computed(() => b.all.some((n) => n.host.metrics?.board?.schema === 1))
const unavailable = ref(false)
function choose(next: Mode) {
  mode.value = next
  zoom.value = ''
  unavailable.value = false
}
function fallback() {
  choose(hasBoard.value ? 'board' : 'logical')
  unavailable.value = true
}
const focus = computed(() => b.nodes.find((n) => n.host.id === zoom.value))
const visible = computed(() => (mode.value === 'board' && focus.value ? [focus.value] : b.nodes))
const network = computed(() => visibleRoutes(b.paths, b.nodes))
const protocol = ref<Route['protocol']>()
const kinds = computed(() => {
  const kinds = new Set(network.value.map((p) => p.protocol))
  for (const host of b.nodes) {
    for (const unit of host.items)
      for (const j of b.byUnit.get(unit.id)?.jacks ?? [])
        if (j.pin || j.unit.id === unit.id) kinds.add(j.kind)
  }
  return (['UB', 'RDMA', 'Ethernet', 'NVLink'] as const).filter((k) => kinds.has(k))
})
watch(kinds, (items) => {
  if (protocol.value && !items.includes(protocol.value)) protocol.value = undefined
})
const paths = computed(() =>
  !protocol.value
    ? network.value
    : network.value.filter(
        (p) =>
          p.protocol === protocol.value ||
          p.sockets.some((k) => b.jacks.get(k)?.kind === protocol.value),
      ),
)
</script>
<template>
  <div class="map-tools" v-if="b.nodes.length">
    <div class="board-toggle" role="group" aria-label="拓扑视图">
      <button :aria-pressed="mode === 'scene'" @click="choose('scene')">
        <Box :size="15" />机箱 3D
      </button>
      <button v-if="hasBoard" :aria-pressed="mode === 'board'" @click="choose('board')">
        <CircuitBoard :size="15" />主板 2D
      </button>
      <button :aria-pressed="mode === 'logical'" @click="choose('logical')">
        <Network :size="15" />逻辑拓扑
      </button>
    </div>
    <small v-if="unavailable" role="status">3D 渲染不可用，已切换视图。可启用 WebGL 2 后重试。</small>
    <div v-if="mode === 'board'" class="map-key">
      <span><i />已安装</span><span><i />空槽</span><span><i />未知</span><span>姓名为当前预约人</span>
    </div>
    <div v-else-if="kinds.length > 1" class="wire-filter" role="group" aria-label="互联类型">
      <button :aria-pressed="!protocol" @click="protocol = undefined">全部互联</button>
      <button
        v-for="kind in kinds"
        :key="kind"
        :aria-pressed="protocol === kind"
        :style="{ '--wire': colors[kind] }"
        @click="protocol = protocol === kind ? undefined : kind"
      >
        <i />{{ kind === 'Ethernet' ? 'LAN' : kind }}
      </button>
    </div>
  </div>
  <SceneView
    v-if="mode === 'scene' && b.nodes.length"
    :layouts="b.layouts"
    :paths="paths"
    :protocol="protocol"
    @fallback="fallback"
  />
  <template v-else>
    <FabricMap v-if="kinds.length && mode === 'logical'" :paths="paths" :protocol="protocol" />
    <div class="nb-topo-canvas" :class="{ enlarged: !!focus && mode === 'board' }">
      <template v-for="machine in visible" :key="machine.host.id">
        <BoardView
          v-if="mode === 'board' && machine.host.metrics?.board?.schema === 1"
          :machine="machine"
          :wide="!!focus"
          :layouts="b.layouts"
          @zoom="zoom = focus ? '' : machine.host.id"
        />
        <TopologyHost v-else :machine="machine" />
      </template>
    </div>
    <FabricMap v-if="kinds.length && mode === 'board' && !focus" :paths="network" />
  </template>
</template>
