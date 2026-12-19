<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  Box,
  Columns2,
  View,
  Layers,
  Tags,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  Scan,
  X,
  Network,
  Focus,
  FoldVertical,
  UnfoldVertical,
  ChevronRight,
  ChevronDown,
  Server,
  Info,
  Cable,
  Cpu,
  MemoryStick,
  Gpu,
  EthernetPort,
  HardDrive,
  CircuitBoard,
} from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { endTime } from '@/shared/resources'
import type { Layout } from '../model/layouts'
import type { Route } from '../model/fabric'
import { chassis, type PartKind } from '../scene/model'
import type { createView, Marker, ViewAngle } from '../scene/view'
import DeviceInfo from './DeviceInfo.vue'
import BoardPad from './BoardPad.vue'

const props = defineProps<{ layouts: Layout[]; paths: Route[] }>()
const emit = defineEmits<{ fallback: [] }>()
const b = useBoard()
const canvas = ref<HTMLCanvasElement>()
let viewer: ReturnType<typeof createView>
const pins = shallowRef<Marker[]>([])
const hover = shallowRef({ id: '', x: 0, y: 0 })
const selected = ref('')
const leftPanel = ref(false)
const focus = ref('')
const full = ref(false)
const explode = ref(false)
const closed = ref(false)
const labels = ref(true)
const loading = ref(true)
const nodes = computed(() => new Map(b.nodes.map((n) => [n.host.id, n.host])))
const scene = computed(() =>
  b.all.filter((n) => nodes.value.has(n.host.id)).map((n) => chassis(n, props.layouts)),
)
const links = computed(() => new Map(props.paths.map((p) => [p.id, p])))
const units = computed(() => new Map(b.all.flatMap((n) => n.items.map((u) => [u.id, u] as const))))
const filtered = computed(() => new Set(b.nodes.flatMap((n) => n.items.map((u) => u.id))))
const parts = computed(
  () => new Map(scene.value.flatMap((m) => m.parts.map((p) => [p.id, { ...p, host: m.id }] as const))),
)
const entity = computed(() => parts.value.get(selected.value))
const link = computed(() => links.value.get(selected.value))
const host = computed(() => nodes.value.get(entity.value?.host ?? selected.value))
const machine = computed(() => scene.value.find((n) => n.id === host.value?.id))
const hoverPart = computed(() => parts.value.get(hover.value.id))
const hoverLink = computed(() => links.value.get(hover.value.id))
const adapters = computed(() =>
  Array.from(parts.value.values()).filter((part) => part.kind === 'adapter'),
)
const fabrics = computed(() => {
  const ports = Array.from(parts.value.values()).filter((p) => p.kind === 'port')
  return ['UB', 'RDMA'].flatMap((name) => {
    const count = ports.filter((p) => p.adapter?.legend.includes(name)).length
    return count ? [name + ' ' + count + ' 口'] : []
  })
})
const isolated = computed(() => adapters.value.find((part) => part.id === focus.value))
const focusHost = computed(() => isolated.value?.host ?? focus.value)
const icon = {
  adapter: Network,
  controller: CircuitBoard,
  cpu: Cpu,
  dimm: MemoryStick,
  drive: HardDrive,
  slot: CircuitBoard,
  port: EthernetPort,
  gpu: Gpu,
}
const names: Record<PartKind, string> = {
  cpu: '处理器',
  dimm: '内存槽',
  gpu: 'GPU',
  adapter: '网卡与接口模块',
  port: '网口',
  drive: '硬盘',
  slot: '扩展槽',
  controller: '其他 PCIe 功能',
}
const resources = computed(() =>
  (link.value?.endpoints ?? entity.value?.units ?? []).flatMap((id) => units.value.get(id) ?? []),
)
const highlights = computed(() => {
  const ids = new Set(b.keys)
  const cable = new Set(link.value?.endpoints ?? [])
  const sockets = new Set(link.value?.sockets ?? [])
  return [
    selected.value,
    ...Array.from(parts.value.values())
      .filter((p) =>
        p.units.some(
          (u) =>
            ids.has(u) ||
            (p.kind !== 'slot' &&
              cable.has(u) &&
              (!p.jack || !sockets.size || sockets.has(p.jack.local ?? ''))) ||
            (b.filtered && filtered.value.has(u)),
        ),
      )
      .map((p) => p.id),
  ]
})
const inventory = computed(() =>
  Object.entries(names).flatMap(([kind, label]) => {
    const rows = machine.value?.parts.filter((p) => p.kind === kind) ?? []
    return rows.length ? [{ kind, label, rows }] : []
  }),
)
const slots = computed(() => {
  const board = host.value?.metrics?.board
  return (
    board?.slots.flatMap((slot, i) => {
      if (slot.kind !== 'slot') return []
      const devices = board.functions.filter((f) => f.connector === i)
      const used = devices.length || slot.state === 'installed'
      return [
        {
          label: slot.label,
          bus: slot.bus,
          state: used ? '已安装' : slot.state === 'empty' ? '空槽' : '未知',
          driver: [...new Set(devices.map((f) => f.driver).filter(Boolean))].join(' / '),
        },
      ]
    }) ?? []
  )
})
const points = computed(() => (labels.value ? pins.value : []))
const hoverStyle = computed(() => {
  const h = hover.value
  const width = canvas.value?.clientWidth ?? 0
  return {
    left: Math.max(8, Math.min(h.x + 13, width - 257)) + 'px',
    top: Math.max(8, h.y > (canvas.value?.clientHeight ?? 0) - 130 ? h.y - 126 : h.y + 18) + 'px',
  }
})
const caption = computed(() => {
  if (isolated.value) return isolated.value.name + ' · 设备结构示意，端口来自采样'
  const physical = scene.value.filter((n) => n.physical).length
  const modular = scene.value.filter((n) => !n.physical && n.modules?.length).length
  const logical = scene.value.filter((n) => n.hasSample && !n.physical && !n.modules?.length).length
  return [
    physical ? physical + ' 台按板型排列 CPU 和内存槽' : '',
    modular ? modular + ' 台按板型排列 I/O，CPU 和内存按逻辑分组' : '',
    logical ? logical + ' 台逻辑排布' : '',
    scene.value.length > 1 && !focus.value ? '按节点顺序上下排列，层位为示意' : '未知位置为示意',
  ]
    .filter(Boolean)
    .join(' · ')
})
const bookings = computed(() => {
  const active = (hoverPart.value?.units ?? []).flatMap((id) => units.value.get(id)?.reservations ?? [])
  return [...new Set(active.map((r) => r.name + ' 至 ' + endTime(r.end, b.state?.at ?? 0)))].join('、')
})
const presets = [
  { id: 'angle', title: '斜视', icon: Box },
  { id: 'top', title: '俯视', icon: View },
  { id: 'rear', title: '后视', icon: Columns2 },
] as const
function preset(id: ViewAngle) {
  if (id === 'top' && !focus.value && scene.value.length > 1) {
    focus.value = host.value?.id ?? scene.value[0]?.id ?? ''
    if (link.value) selected.value = ''
  }
  viewer?.preset(id, focusHost.value)
  viewer?.accent(highlights.value)
}
function aim(id: string) {
  const wasIsolated = !!isolated.value
  focus.value = id
  selected.value = isolated.value?.id ?? ''
  sync()
  if (isolated.value) viewer?.preset('rear', focusHost.value)
  else if (!id || wasIsolated) viewer?.preset('angle', id)
  else viewer?.fit(id)
  viewer?.accent(highlights.value)
}
function fold() {
  closed.value = !closed.value
  if (closed.value) explode.value = false
}
function lift() {
  explode.value = !explode.value
  if (explode.value) closed.value = false
}
function resetView() {
  closed.value = false
  explode.value = false
  aim('')
}
function toggle(id: string) {
  if (isolated.value?.host === id) aim(id)
  if (links.value.has(id) && focus.value) aim('')
  const pin = pins.value.find((p) => p.id === id)
  const x = pin?.x ?? hover.value.x
  if (x) leftPanel.value = x > (canvas.value?.clientWidth ?? 0) / 2
  selected.value = selected.value === id ? '' : id
  hover.value = { id: '', x: 0, y: 0 }
}
function trace(id: string) {
  toggle(id)
  if (selected.value) canvas.value?.scrollIntoView({ block: 'center' })
}
function detail(id: string) {
  full.value = false
  b.detail(id)
}
function sync() {
  const lostFocus = focus.value && !nodes.value.has(focusHost.value)
  if (lostFocus) focus.value = ''
  if (!host.value && !link.value) selected.value = ''
  const card = isolated.value
  if (card) {
    const model = scene.value.find((m) => m.id === card.host)
    if (model) {
      const ports = model.parts.filter(
        (p) => p.kind === 'port' && p.units.some((u) => card.units.includes(u)),
      )
      viewer?.update([{ ...model, parts: [card, ...ports], isolated: true }], [], false, false)
      return
    }
  }
  viewer?.update(scene.value, props.paths, explode.value, closed.value)
  if (lostFocus) viewer?.preset('angle')
}
watch([scene, () => props.paths, explode, closed], sync)
watch(
  () => highlights.value.join('\n'),
  () => viewer?.accent(highlights.value),
)
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || b.panel) return
  if (selected.value) selected.value = ''
  else if (full.value) full.value = false
  else return
  event.stopPropagation()
}
onMounted(async () => {
  window.addEventListener('keydown', escape, true)
  try {
    const { createView } = await import('../scene/view')
    if (!canvas.value) return
    viewer = createView(canvas.value, {
      project: (items) => {
        pins.value = items
      },
      hover: (id, x, y) => {
        hover.value = { id, x, y }
      },
      pick: toggle,
      failed: () => emit('fallback'),
    })
    if (!viewer) {
      emit('fallback')
      return
    }
    sync()
    viewer.accent(highlights.value)
    loading.value = false
  } catch (error) {
    console.error('3D 初始化失败', error)
    emit('fallback')
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', escape, true)
  viewer?.dispose()
})
</script>
<template>
  <section class="scene panel" :class="{ 'scene-full': full }" aria-label="三维服务器拓扑">
    <div class="scene-toolbar">
      <label class="scene-focus">
        <Focus :size="16" />
        <select
          aria-label="聚焦节点"
          title="查看节点或单独查看网卡"
          :value="focus"
          @change="aim(($event.target as HTMLSelectElement).value)"
        >
          <option value="">全部节点 · {{ [scene.length + ' 台', ...fabrics].join(' · ') }}</option>
          <option v-for="[id, n] in nodes" :key="id" :value="id">{{ n.name }}</option>
          <optgroup v-if="adapters.length" label="网卡与接口模块">
            <option v-for="a in adapters" :key="a.id" :value="a.id">
              {{ nodes.get(a.host)?.name }} · {{ a.name }}
            </option>
          </optgroup>
        </select>
        <ChevronDown :size="13" />
      </label>
      <div class="scene-controls">
        <button
          v-for="v in presets"
          :key="v.id"
          :title="v.title"
          :aria-label="v.title"
          @click="preset(v.id)"
        >
          <component :is="v.icon" :size="16" /><span>{{ v.title }}</span>
        </button>
        <i />
        <button
          v-if="!focus && scene.length > 1"
          :aria-pressed="closed"
          :aria-label="closed ? '展开机柜' : '收拢机柜'"
          :title="closed ? '展开机柜' : '收拢机柜'"
          @click="fold"
        >
          <component :is="closed ? UnfoldVertical : FoldVertical" :size="16" />
          <span>{{ closed ? '展开' : '收拢' }}</span>
        </button>
        <button
          v-if="!isolated"
          :aria-pressed="explode"
          aria-label="拆解散热器"
          title="拆解散热器"
          @click="lift"
        >
          <Layers :size="16" /><span>拆解</span>
        </button>
        <button :aria-pressed="labels" aria-label="显示标签" title="显示标签" @click="labels = !labels">
          <Tags :size="16" />
        </button>
        <button
          :aria-label="full ? '退出全屏' : '全屏展示'"
          :title="full ? '退出全屏' : '全屏展示'"
          @click="full = !full"
        >
          <component :is="full ? Minimize2 : Maximize2" :size="16" />
        </button>
      </div>
    </div>
    <div class="scene-stage">
      <canvas
        ref="canvas"
        tabindex="0"
        aria-label="服务器 3D 模型，拖动平移，右键或 Shift 拖动旋转，方向键旋转，滚轮或加减键缩放，Home 键复位"
      />
      <div v-if="loading" class="scene-loading">正在构建机箱…</div>
      <template v-for="pin in points" :key="pin.id">
        <button
          v-if="pin.host && nodes.has(pin.id)"
          class="scene-tag scene-node"
          :aria-pressed="selected === pin.id"
          :style="{ left: pin.x + 'px', top: pin.y + 'px' }"
          @click="toggle(pin.id)"
        >
          <i :class="{ offline: !nodes.get(pin.id)?.online }" /><b>{{ nodes.get(pin.id)?.name }}</b>
          <span>{{
            nodes.get(pin.id)?.online ? nodes.get(pin.id)?.metrics?.board?.product || '逻辑排布' : '离线'
          }}</span
          ><ChevronRight :size="13" />
        </button>
        <button
          v-else-if="links.has(pin.id)"
          class="scene-tag scene-net"
          :aria-pressed="selected === pin.id"
          :style="{ left: pin.x + 'px', top: pin.y + 'px', '--wire': links.get(pin.id)?.color }"
          @click="toggle(pin.id)"
        >
          <Network :size="15" /><b>{{
            links.get(pin.id)?.kind === 'subnet' ? '同网段' : links.get(pin.id)?.label
          }}</b>
          <span>{{
            links.get(pin.id)?.kind === 'subnet'
              ? links.get(pin.id)?.label
              : links.get(pin.id)?.active
                ? links.get(pin.id)?.source
                : '端点异常'
          }}</span>
        </button>
      </template>
      <div class="scene-zoom">
        <button title="放大" aria-label="放大" @click="viewer?.zoom(1.26)"><Plus :size="17" /></button>
        <button title="缩小" aria-label="缩小" @click="viewer?.zoom(1 / 1.26)">
          <Minus :size="17" />
        </button>
        <button title="复位" aria-label="复位" @click="resetView">
          <Scan :size="17" />
        </button>
      </div>
      <div v-if="hoverPart || hoverLink" class="scene-tip" :style="hoverStyle">
        <b>{{
          hoverPart
            ? [nodes.get(hoverPart.host)?.name, hoverPart.io, hoverPart.name].filter(Boolean).join(' · ')
            : hoverLink?.label
        }}</b>
        <span>{{ hoverPart?.note ?? hoverLink?.source }}</span>
        <span v-if="bookings">预约人 {{ bookings }}</span>
      </div>
      <div
        v-if="selected && (host || link)"
        class="scene-info"
        :class="{ 'left-info': leftPanel }"
        role="region"
        aria-label="模型详情"
      >
        <div class="row">
          <button v-if="host" class="link" @click="toggle(host.id)">
            <Server :size="15" />{{ host.name }}
          </button>
          <b v-else-if="link"
            ><Network :size="16" />{{ link.kind === 'subnet' ? '共享网段' : link.kind }} ·
            {{ link.source }}</b
          >
          <button class="icon" aria-label="关闭模型详情" @click="selected = ''"><X :size="15" /></button>
        </div>
        <template v-if="entity">
          <small v-if="!host?.online">离线 · 上次采样</small>
          <h3><component :is="icon[entity.kind]" :size="17" />{{ entity.name }}</h3>
          <p>{{ entity.note }}</p>
          <DeviceInfo :part="entity" :units="resources" :online="!!host?.online" :paths="paths" />
          <div v-if="entity.kind === 'adapter' || isolated" class="actions">
            <button class="secondary" @click="aim(isolated ? entity.host : entity.id)">
              <Focus :size="14" />{{ isolated ? '返回整机' : '单独查看网卡' }}
            </button>
          </div>
          <small v-if="entity.kind === 'dimm' && entity.units.length">预约范围为整机内存</small>
        </template>
        <template v-else-if="link">
          <p v-if="link.kind === 'subnet'">
            {{ link.label }} · 仅表示地址前缀相同，直连关系与可达性未知。
          </p>
          <p v-else>
            {{ link.active ? '端点正常' : '端点异常' }} · 端点状态来自采样，通信能力需单独验证。
          </p>
        </template>
        <template v-else-if="host && machine">
          <h3>
            {{ host.metrics?.board?.product || '板型未知' }}
            {{ host.metrics?.board?.chassisU ? host.metrics.board.chassisU + 'U' : '' }}
          </h3>
          <p>
            {{
              host.metrics
                ? host.metrics.model +
                  ' · ' +
                  (machine.physical
                    ? 'CPU 与内存槽按板型排列'
                    : machine.modules?.length
                      ? 'I/O 按板型排列 · CPU 与内存逻辑排布'
                      : '逻辑排布')
                : '暂无采样'
            }}
          </p>
          <div class="actions">
            <button class="secondary" @click="aim(host.id)"><Focus :size="14" />聚焦</button>
            <button v-if="host.metrics" class="secondary" @click="detail(host.id)">
              <Info :size="14" />整机详情
            </button>
          </div>
          <details v-if="slots.length">
            <summary>插槽与盘位 · {{ slots.length }}</summary>
            <div v-for="(slot, index) in slots" :key="index" class="scene-index">
              {{ slot.label }}<small>{{ slot.driver || slot.bus }}</small
              ><span>{{ slot.state }}</span>
            </div>
          </details>
          <details v-for="entry in inventory" :key="entry.kind">
            <summary>{{ entry.label }} · {{ entry.rows.length }}</summary>
            <button class="scene-index" v-for="p in entry.rows" :key="p.id" @click="toggle(p.id)">
              {{ [p.io, p.name].filter(Boolean).join(' · ')
              }}<span v-if="p.fit !== 'installed'">{{ p.fit === 'empty' ? '空槽' : '未知' }}</span
              ><ChevronRight :size="13" />
            </button>
          </details>
        </template>
        <div class="scene-unit" v-for="u in resources" :key="u.id" @click.capture="full = false">
          <small v-if="link">{{ u.serverName }} · {{ u.spec }}</small>
          <BoardPad :unit="u" info :muted="!filtered.has(u.id)"
            ><b>{{ u.label }}</b></BoardPad
          >
          <small v-for="r in u.reservations" :key="r.id"
            >{{ r.name }} 至 {{ endTime(r.end, b.state?.at ?? 0) }}</small
          >
        </div>
      </div>
    </div>
    <div class="scene-caption">
      <small>{{ caption }}</small>
      <small>左键拖动平移 · 右键或 Shift 拖动旋转 · 滚轮随指针缩放</small>
    </div>
  </section>
  <div class="scene-connections panel">
    <div class="row">
      <h3><Cable :size="17" />节点互联</h3>
      <small
        >{{ paths.filter((l) => l.kind !== 'subnet').length }} 条设备连线 ·
        {{ paths.filter((l) => l.kind === 'subnet').length }} 个共享网段</small
      >
    </div>
    <small v-if="!paths.length">当前可见设备没有可匹配的连线或共享网段。</small>
    <div
      v-for="p in paths"
      :key="p.id"
      class="scene-path"
      :data-kind="p.kind"
      :data-active="p.active"
      :style="{ '--wire': p.color }"
    >
      <button class="wire-name" :aria-pressed="selected === p.id" @click="trace(p.id)">
        <i />{{ p.label }}<small>{{ p.source }}{{ p.active ? '' : ' · 端点异常' }}</small>
      </button>
      <div>
        <button v-for="id in p.endpoints" :key="id" @click="b.detail(units.get(id)?.serverId ?? '', id)">
          {{ units.get(id)?.serverName }} · {{ units.get(id)?.label }}<ChevronRight :size="13" />
        </button>
      </div>
      <small v-if="p.kind === 'subnet'">仅表示同网段，直连关系未知</small>
    </div>
  </div>
</template>
