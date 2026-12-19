<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Network,
  Cable,
  Server,
  Gpu,
  CircuitBoard,
  ChevronRight,
  X,
  MousePointer2,
  MoveHorizontal,
} from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import PortGlyph from '@/shared/components/PortGlyph.vue'
import WireLegend from './WireLegend.vue'
import { jackTitle, jackState, linkSpeed, type Jack } from '../model/adapters'
import { colors, type Route, portPeer } from '../model/fabric'
import { diagram, panels } from '../model/panel'

const props = defineProps<{ paths: Route[]; protocol?: Route['protocol'] }>()
const b = useBoard()
const view = ref<HTMLElement>()
const width = ref(0)
const selected = ref('')
const hover = ref('')
const rows = computed(() => panels(b.nodes, b.cards, props.paths, props.protocol))
const drawing = computed(() => diagram(rows.value, props.paths, width.value))
const sockets = computed(
  () =>
    new Map(
      rows.value.flatMap((row) =>
        row.banks.flatMap((bank) => bank.sockets.map((s) => [s.key, s] as const)),
      ),
    ),
)
const jacks = computed(() => drawing.value.nodes.flatMap((n) => n.jacks))
const totals = computed(() =>
  (['UB', 'RDMA', 'Ethernet'] as const).flatMap((kind) => {
    const ports = jacks.value.filter((p) => p.kind === kind)
    const active = ports.filter((p) => p.state === 'UP').length
    return ports.length ? [{ kind, ports, active }] : []
  }),
)
const local = computed(() => props.paths.filter((p) => p.scope === 'local').length)
const direct = computed(() => props.paths.filter((p) => p.scope === 'direct').length)
const active = computed(() => sockets.value.get(selected.value || hover.value))
const traces = computed(() => new Set(active.value?.routes.map((r) => r.id)))
const marked = computed(
  () => new Set([active.value?.key, ...(active.value?.routes.flatMap((r) => r.sockets) ?? [])]),
)
function clear() {
  selected.value = ''
  hover.value = ''
}
function pick(key: string) {
  if (selected.value === key) clear()
  else selected.value = key
}
function title(jack: Jack) {
  return (jack.pin ? b.byUnit.get(jack.unit.id)?.label + ' · ' : '') + jackTitle(jack)
}
function peer(route: Route, key: string) {
  const i = route.sockets.findIndex((s) => s !== key)
  return route.scope === 'direct' && i >= 0 ? b.units.get(route.endpoints[i] ?? '') : undefined
}
watch(sockets, (next) => {
  if (selected.value && !next.has(selected.value)) clear()
  if (!next.has(hover.value)) hover.value = ''
})
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!view.value) return
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.floor(entry.contentRect.width)
  })
  observer.observe(view.value)
})
onUnmounted(() => observer?.disconnect())
</script>
<template>
  <section class="panel patch-panel" aria-label="节点互联图" @keydown.esc="clear">
    <div class="panel-heading">
      <h3><Network :size="17" />节点互联</h3>
      <small
        >{{ direct }} 条设备连线<span v-if="local"> · {{ local }} 口对端未知</span></small
      >
      <small class="scroll-tip" v-if="width > 0 && drawing.width > width"
        ><MoveHorizontal :size="13" />横向滑动</small
      >
      <WireLegend :paths="paths" />
    </div>
    <div class="panel-content">
      <div class="patch-scroll" ref="view">
        <div class="patch-map" :style="{ width: drawing.width + 'px', height: drawing.height + 'px' }">
          <div
            class="patch-host"
            v-for="n in drawing.nodes"
            :key="n.host.id"
            :style="{ top: n.top + 'px' }"
          >
            <button
              class="host-anchor"
              :style="{ width: drawing.label - 8 + 'px' }"
              @click="b.detail(n.host.id)"
              :title="n.host.name"
            >
              <Server :size="19" /><b>{{ n.host.name }}</b>
              <small>{{
                !n.host.online
                  ? '离线'
                  : n.jacks.length
                    ? n.jacks.filter((p) => p.state === 'UP').length + ' / ' + n.jacks.length + ' 口'
                    : 'GPU'
              }}</small>
            </button>
            <div
              v-for="bank in n.groups"
              :key="bank.key"
              class="patch-bank"
              :style="{ left: bank.left + 'px', width: bank.width + 'px' }"
            >
              <span :title="bank.title">{{ bank.name }}</span>
              <div>
                <button
                  v-for="s in bank.sockets"
                  :key="s.key"
                  :data-socket="s.key"
                  :title="s.jack ? title(s.jack) : s.label"
                  :aria-label="
                    [n.host.name, bank.name, s.jack ? jackTitle(s.jack) : s.label].join(' · ')
                  "
                  :aria-pressed="selected === s.key"
                  :class="{ traced: marked.has(s.key), muted: active && !marked.has(s.key) }"
                  @pointerenter="hover = s.key"
                  @pointerleave="hover = ''"
                  @click="pick(s.key)"
                >
                  <span>{{ s.label }}</span>
                  <PortGlyph v-if="s.jack" :kind="s.jack.kind" :state="s.jack.state" />
                  <Gpu v-else-if="s.kind === 'NVLink'" :size="21" />
                  <CircuitBoard v-else :size="21" />
                </button>
              </div>
            </div>
          </div>
          <svg aria-hidden="true" class="patch-lines" width="100%" height="100%">
            <g
              v-for="line in drawing.lines"
              :key="line.route.id"
              :data-kind="line.route.kind"
              :data-scope="line.route.scope"
              :class="{
                traced: traces.has(line.route.id),
                muted: active && !traces.has(line.route.id),
                faulty: !line.route.active,
              }"
              :style="{ color: line.route.color }"
              @pointerenter="hover = line.start"
              @pointerleave="hover = ''"
              @click="pick(line.start)"
            >
              <path :d="line.path" class="hit-line" />
              <path :d="line.path" class="wire-outline" />
              <path :d="line.path" class="wire" />
              <path
                v-if="traces.has(line.route.id) && line.route.active && line.route.scope === 'direct'"
                :d="line.path"
                class="glint"
              />
              <circle
                v-if="line.end"
                :cx="line.end.x"
                :cy="line.end.y"
                :r="line.route.scope === 'local' ? 2.6 : 4"
              />
            </g>
          </svg>
        </div>
      </div>
      <div class="patch-detail" v-if="active">
        <div class="row">
          <b><Cable :size="16" />{{ active.unit.serverName }}</b>
          <button v-if="selected" aria-label="取消追踪" @click="clear"><X :size="16" /></button>
        </div>
        <button class="patch-device" @click="b.detail(active.unit.serverId, active.unit.id)">
          {{ active.jack?.pin ? b.byUnit.get(active.unit.id)?.label : active.unit.label }}
          {{ active.label === active.unit.label ? '' : ' · ' + active.label }}<ChevronRight :size="14" />
        </button>
        <small v-if="active.jack"
          >{{ jackState[active.jack.state] }} · {{ active.jack.basis }}
          {{ linkSpeed(active.jack.rate) }}</small
        >
        <small v-if="active.unit.spec">{{ active.unit.spec }}</small>
        <div class="patch-target" v-for="route in active.routes" :key="route.id">
          <small>{{ route.source }}{{ !route.active ? ' · 端点异常' : '' }}</small>
          <button
            v-if="peer(route, active.key)"
            class="link"
            @click="b.detail(peer(route, active.key)?.serverId ?? '', peer(route, active.key)?.id)"
          >
            {{ portPeer(route, active.key, b.units) }}<ChevronRight :size="13" />
          </button>
          <span v-else-if="route.scope === 'bridge'"
            >{{ route.label }} · {{ route.sockets.length }} 个端口</span
          >
          <span v-else-if="route.scope === 'segment'">{{ route.label }} · 直连关系未知</span>
        </div>
        <small v-if="!active.routes.length && active.jack?.state === 'UP'">{{
          b.filtered ? '当前筛选中无匹配对端' : '对端未知'
        }}</small>
      </div>
      <div class="patch-detail" v-else>
        <b><Cable :size="16" />已连接端口</b>
        <div
          class="port-total"
          v-for="entry in totals"
          :key="entry.kind"
          :style="{ '--wire': colors[entry.kind] }"
        >
          <span>{{ entry.kind === 'Ethernet' ? 'LAN' : entry.kind }}</span
          ><span
            >{{ entry.active }} <small>/ {{ entry.ports.length }}</small></span
          >
          <i><span :style="{ width: (entry.active / entry.ports.length) * 100 + '%' }" /></i>
        </div>
        <small class="patch-tip"><MousePointer2 :size="14" />点击端口或线缆追踪连接</small>
      </div>
    </div>
  </section>
</template>
