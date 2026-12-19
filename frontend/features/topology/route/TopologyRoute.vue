<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, shallowRef } from 'vue'
import { useBoard } from '@/app/board'
import TopologyHost from '../components/TopologyHost.vue'
import { Box, CircuitBoard, Network } from 'lucide-vue-next'
import BoardView from '../components/BoardView.vue'
import { readLayouts, type Layout } from '../model/layouts'

import { connections, routes } from '../model/fabric'
import SceneView from '../components/SceneView.vue'

const b = useBoard()
const layouts = shallowRef<Layout[]>([])
const controller = new AbortController()
onMounted(async () => {
  layouts.value = await readLayouts(controller.signal)
})
onUnmounted(() => controller.abort())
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
const fabric = computed(() => connections(b.nodes, b.state?.links ?? []))
const paths = computed(() => routes(b.nodes, fabric.value))
const subnets = computed(() => paths.value.filter((p) => p.kind === 'subnet').length)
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
    <div v-else-if="mode === 'scene'" class="scene-key">
      <span v-if="!paths.length">暂无匹配的互联关系</span>
      <span v-if="paths.some((p) => p.kind !== 'subnet' && p.active)"><i />配置或双端互联</span>
      <span v-if="fabric.some((p) => !p.active)"><i class="down" />端点异常</span>
      <span v-if="subnets"><i class="network" />同网段，直连关系未知</span>
    </div>
    <div v-else-if="mode === 'board'" class="map-key">
      <span><i />已安装</span><span><i />空槽</span><span><i />未知</span><span>姓名为当前预约人</span>
    </div>
  </div>
  <SceneView
    v-if="mode === 'scene' && b.nodes.length"
    :layouts="layouts"
    :paths="paths"
    @fallback="fallback"
  />
  <template v-else>
    <div v-if="fabric.length" class="fabrics">
      <div
        v-for="{ id, a, z, kind, active, source } in fabric"
        :key="id"
        class="nb-topo-fabric-bar"
        :data-active="active"
      >
        <button @click="b.detail(a.serverId, a.id)">{{ a.serverName }} · {{ a.label }}</button>
        <span :style="{ color: 'var(--nb-link-' + kind.toLowerCase() + ', var(--accent))' }">
          <svg width="100%" height="20" class="nb-topo-svg-overlay" aria-hidden="true">
            <line x1="0" y1="10" x2="100%" y2="10" stroke="currentColor" stroke-dasharray="5 3" />
          </svg>
          <b>{{ kind }}{{ source ? ' · ' + source : '' }}{{ active ? '' : ' · 端点异常' }}</b>
        </span>
        <button @click="b.detail(z.serverId, z.id)">{{ z.serverName }} · {{ z.label }}</button>
      </div>
    </div>
    <div class="nb-topo-canvas" :class="{ enlarged: !!focus && mode === 'board' }">
      <template v-for="machine in visible" :key="machine.host.id">
        <BoardView
          v-if="mode === 'board' && machine.host.metrics?.board?.schema === 1"
          :machine="machine"
          :wide="!!focus"
          :layouts="layouts"
          @zoom="zoom = focus ? '' : machine.host.id"
        />
        <TopologyHost v-else :machine="machine" />
      </template>
    </div>
  </template>
</template>
