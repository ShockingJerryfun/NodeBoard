<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ChevronRight,
  HardDrive,
  Info,
  MemoryStick,
  CircuitBoard,
  ScanLine,
  Shrink,
} from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { ratio, type Machine, type ResourceUnitData as Unit } from '@/shared/resources'
import { size } from '@/shared/format'
import HostHeading from '@/shared/components/HostHeading.vue'
import { physicalMap, percent, describeStick, drivePlace, owners, ioRoute } from '../model/machine'
import BoardSurface from './BoardSurface.vue'
import MemoryBank from './MemoryBank.vue'
import BoardPad from './BoardPad.vue'
import BoardIO from './BoardIO.vue'

import type { Layout } from '../model/layouts'
const props = defineProps<{ machine: Machine; wide: boolean; layouts: Layout[] }>()
defineEmits<{ zoom: [] }>()
const b = useBoard()
const host = computed(() => props.machine.host)
const model = computed(() => {
  const m = host.value.metrics
  const full = b.all.find((n) => n.host.id === host.value.id)
  return m && full ? physicalMap(m, full.items, props.layouts) : undefined
})
const visible = computed(() => new Set(props.machine.items.map((r) => r.id)))
const hovering = ref('')
const pinned = ref('')
const diskName = ref('')
const chosen = computed(() => {
  const card = model.value
  if (!card) return
  const io = [...card.gpus, ...card.ports]
  return io.find((r) => r.id === hovering.value) || io.find((r) => b.keys.includes(r.id))
})
function highlight(unit?: Unit) {
  hovering.value = unit?.id ?? ''
}
function inspect(key: string) {
  pinned.value = pinned.value === key ? '' : key
}
const stick = computed(() => {
  const card = model.value
  if (!card) return
  const parts = card.physical ? card.tiles.flatMap((t) => [...t.left, ...t.right]) : card.sticks
  return parts.find((s) => s.key === pinned.value)
})
const ramSummary = computed(() => {
  const card = model.value
  if (!card) return ''
  const modules = card.installed
  const capacities = new Set(modules.map((d) => d.bytes))
  const formats = new Set(modules.map((d) => d.kind).filter(Boolean))
  const count = card.physical
    ? card.installed.length + card.empty + card.unknown
    : card.facts.dimms.length
  return [
    count ? modules.length + ' 条已装' : '槽位未知',
    capacities.size === 1 && modules[0] ? size(modules[0].bytes) + ' / 条' : '',
    formats.size === 1 ? [...formats][0] : '',
    card.empty ? card.empty + ' 空槽' : '',
    card.unknown ? card.unknown + ' 未知' : '',
  ]
    .filter(Boolean)
    .join(' · ')
})
const drive = computed(() => model.value?.drives.find((d) => d.data.name === diskName.value))
function usageColor(v: number | null) {
  return {
    '--level': String(v ?? 0) + '%',
    '--level-color': v != null && v >= 85 ? '#ff8139' : '#1ab49e',
  }
}
const memoryLoad = computed(() =>
  host.value.metrics ? ratio(host.value.metrics.used, host.value.metrics.total) : null,
)
</script>
<template>
  <article
    v-if="model"
    class="nb-topo-host mainboard"
    :data-online="host.online"
    :data-profile="model.physical ? 'physical' : 'logical'"
  >
    <HostHeading :machine="machine" />
    <div class="board-name">
      <b><CircuitBoard :size="17" />{{ model.facts.product || model.facts.model || '设备拓扑' }}</b>
      <span>{{ host.metrics?.model }}</span>
      <span
        class="geometry-hint"
        :title="
          model.physical
            ? 'CPU 与 DIMM 位置按板型绘制。扩展卡、网络及存储按系统上报的槽号、接口和通道展示。'
            : '当前板型或槽位信息不完整，按系统识别到的连接关系排布。'
        "
        >{{ model.physical ? model.facts.chassisU + 'U · 主板俯视' : '逻辑排布' }}</span
      >
      <button type="button" :aria-label="(wide ? '还原 ' : '放大 ') + host.name" @click="$emit('zoom')">
        <component :is="wide ? Shrink : ScanLine" :size="17" />
      </button>
    </div>
    <div class="pcb" :class="{ physical: model.physical }">
      <BoardSurface :physical="model.physical" />
      <div class="pcb-head">
        <span>PCIe · 扩展槽</span><span v-if="model.physical">后侧 ↑</span><span>网络接口</span>
      </div>
      <BoardIO :model="model" :visible="visible" :focus="chosen?.id" @highlight="highlight" />
      <div class="chipset" :style="{ '--sockets': model.tiles.length }">
        <div
          v-for="tile in model.tiles"
          :key="String(tile.socket)"
          class="chip-region"
          :class="{ lit: chosen && tile.nodes.some((n) => n.data.id === chosen?.numa) }"
        >
          <MemoryBank
            v-if="model.physical"
            :sticks="tile.left"
            :selected="pinned"
            :memory-selected="!!model.memory && b.keys.includes(model.memory.id)"
            @inspect="inspect"
          />
          <div class="processor">
            <button class="chip-title" :title="host.metrics?.model" @click="b.detail(host.id, 'cores')">
              {{ tile.label }}<span v-if="model.physical">S{{ tile.socket }}</span>
            </button>
            <template v-for="n in tile.nodes" :key="n.data.id">
              <BoardPad
                v-if="n.unit"
                :unit="n.unit"
                class="die"
                :title="
                  n.unit.spec +
                  ' · ' +
                  (n.mem?.bytes === 0 ? '无本地内存' : '内存 ' + percent(n.data.memory)) +
                  ' · ' +
                  (owners(n.unit) || n.unit.faultReason || '可预约')
                "
                :muted="!visible.has(n.unit.id)"
                :class="{
                  'die-affinity': chosen?.numa === n.data.id,
                  'die-memory': chosen?.hardware?.memoryNodes?.includes(n.data.id),
                }"
              >
                <span class="die-load"
                  ><b>N{{ n.data.id }}</b
                  >{{ percent(n.data.cpu) }}</span
                >
                <span class="load-groove"><i :style="{ width: (n.data.cpu ?? 0) + '%' }" /></span>
              </BoardPad>
            </template>
          </div>
          <MemoryBank
            v-if="model.physical"
            :sticks="tile.right"
            :selected="pinned"
            :memory-selected="!!model.memory && b.keys.includes(model.memory.id)"
            @inspect="inspect"
          />
        </div>
      </div>
      <MemoryBank
        v-if="!model.physical && model.sticks.length"
        :sticks="model.sticks"
        :selected="pinned"
        :memory-selected="!!model.memory && b.keys.includes(model.memory.id)"
        @inspect="inspect"
      />
      <div class="pcb-caption" aria-live="polite">
        <span v-if="hovering && chosen">{{ ioRoute(chosen) }}</span>
        <span v-else-if="stick">{{ describeStick(stick) }}</span>
        <span v-else-if="chosen">{{ ioRoute(chosen) }}</span>
        <span v-else>{{ ramSummary }}</span>
      </div>
    </div>
    <div class="parts-row">
      <BoardPad
        v-if="model.memory"
        class="part-summary with-gauge"
        :style="usageColor(memoryLoad)"
        :unit="model.memory"
        :muted="!visible.has(model.memory.id)"
        info
      >
        <b><MemoryStick :size="15" />整机内存</b><span>{{ percent(memoryLoad) }}</span>
      </BoardPad>
      <BoardPad
        v-if="model.pmu"
        class="part-summary"
        :unit="model.pmu"
        :muted="!visible.has(model.pmu.id)"
        ><b>PMU</b></BoardPad
      >
      <button type="button" class="pick-cores" @click="b.detail(host.id, 'cores')">
        按核选<ChevronRight :size="13" />
      </button>
    </div>
    <div class="storage-map">
      <div class="drive-row" v-if="model.drives.length">
        <button
          v-for="{ data: d, links } in model.drives"
          :key="d.name"
          type="button"
          :aria-pressed="diskName === d.name"
          :title="[d.model, d.bus, drivePlace(d), size(d.bytes)].filter(Boolean).join(' · ')"
          :class="{
            mapped: links.some((x) => b.keys.includes(x.unit.id)),
            assigned: links.some((x) => !!owners(x.unit)),
          }"
          @click="diskName = diskName === d.name ? '' : d.name"
        >
          <HardDrive :size="15" /><b>{{ d.name }}</b
          ><span>{{ drivePlace(d) }}</span>
          <small>{{ size(d.bytes) }} · {{ d.mounts.join(' + ') || '未关联' }}</small>
          <strong v-if="links.some((x) => owners(x.unit))">{{
            [...new Set(links.map((x) => owners(x.unit)).filter(Boolean))].join('、')
          }}</strong>
        </button>
      </div>
      <div v-if="drive" class="drive-info">
        <Info :size="14" /><span
          >{{ drive.data.model || drive.data.name }} · {{ drive.data.bus || '控制器未知' }} · NUMA
          {{ drive.data.numa ?? '?' }}<br />
          {{
            drive.links.length ? '预约挂载点 ' + drive.data.mounts.join('、') : '未关联到可预约的挂载点'
          }}</span
        >
      </div>
      <div class="volumes">
        <BoardPad
          v-for="{ unit: r, mount } in model.disks"
          :key="r.id"
          class="part-summary with-gauge"
          :style="usageColor(mount ? ratio(mount.used, mount.total) : null)"
          :class="{ associated: drive?.data.mounts.includes(mount?.path ?? '') }"
          :unit="r"
          :muted="!visible.has(r.id)"
          info
        >
          <b>{{ mount?.path || r.label }}</b>
          <span v-if="mount">{{ percent(ratio(mount.used, mount.total)) }}</span>
        </BoardPad>
      </div>
    </div>
    <details class="hardware-index">
      <summary>硬件清单与连接关系 <ChevronRight :size="14" /></summary>
      <p>
        {{ model.facts.model || '主板型号未知' }} ·
        {{
          model.facts.firmwareAt
            ? 'SMBIOS ' + new Date(model.facts.firmwareAt * 1000).toTimeString().slice(0, 8)
            : 'SMBIOS 未读到'
        }}
        · Linux sysfs
      </p>
      <p v-if="model.physical">
        CPU 与内存槽按板型布局。扩展槽和网络按接口编号排列。PHY 为控制器通道，盘位以机箱上报为准。
      </p>
      <p v-else>按采集到的 Socket 和 NUMA 关系排列，未套用物理板型。</p>
      <p>负载来自设备采样，姓名来自当前预约。内存按整机预约，磁盘按挂载点预约。</p>
      <b>NUMA 内存 · 含缓存</b>
      <div v-for="n in model.facts.memory" :key="n.id">
        <span>NUMA {{ n.id }}</span>
        <span
          >{{ n.bytes === 0 ? '无本地内存' : size(n.bytes) }}
          {{ n.bytes && n.free != null ? ' · ' + percent(ratio(n.bytes - n.free, n.bytes)) : '' }}</span
        >
      </div>
      <b>GPU 与网口</b>
      <button v-for="r in [...model.gpus, ...model.ports]" :key="r.id" @click="b.detail(host.id, r.id)">
        {{ ioRoute(r) }} <ChevronRight :size="13" />
      </button>
      <b v-if="model.others.length">其他 PCI 设备</b>
      <div v-for="e in model.others" :key="e.bus">
        <span>{{ e.bus }} · {{ e.driver || e.vendor + ' / ' + e.device }}</span>
        <span
          >{{ e.connector != null ? model.facts.slots[e.connector]?.label : e.kind }} · N{{
            e.numa ?? '?'
          }}</span
        >
      </div>
      <b v-if="model.sticks.length">内存槽</b>
      <div v-for="s in model.sticks" :key="s.key">{{ describeStick(s) }}</div>
    </details>
  </article>
</template>
