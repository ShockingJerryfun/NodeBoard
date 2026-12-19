<script setup lang="ts">
import { computed } from 'vue'
import { Gpu, Combine } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import PortGlyph from '@/shared/components/PortGlyph.vue'
import { jackTitle, jacksOf } from '../model/adapters'
import type { ResourceUnitData as Unit } from '@/shared/resources'
import { pcie } from '@/shared/resources'
import { percent, type physicalMap } from '../model/machine'
import BoardPad from './BoardPad.vue'

const props = defineProps<{
  model: NonNullable<ReturnType<typeof physicalMap>>
  visible: Set<string>
  focus?: string
}>()
const emit = defineEmits<{ highlight: [unit?: Unit] }>()
const b = useBoard()
const ports = computed(() =>
  props.model.ports.map((r) => {
    const card = b.byUnit.get(r.id)
    const jacks = card ? jacksOf(card, r) : []
    const label = card?.controller != null ? card.label : slotFor(r)?.label || card?.legend || '聚合'
    return { r, label, jacks }
  }),
)
const openings = computed(() => props.model.slots.filter((s) => !s.units.length))
const slotFor = (r: Unit) =>
  r.hardware?.connector != null ? props.model.facts.slots[r.hardware.connector] : undefined
function gpuName(r: Unit) {
  return r.spec || r.label
}
function networkRate(r: Unit) {
  if (r.faultReason) return ''
  return r.metrics.map((m) => m.label + ' ' + (m.text ?? '—')).join(' · ')
}
</script>
<template>
  <div class="board-io">
    <div class="expansion">
      <div
        v-for="r in model.gpus"
        :key="r.id"
        class="part-wrap"
        :data-focus="focus === r.id"
        @mouseenter="emit('highlight', r)"
        @mouseleave="emit('highlight')"
        @focusin="emit('highlight', r)"
        @focusout="emit('highlight')"
      >
        <BoardPad :unit="r" :muted="!visible.has(r.id)" class="video-card" info>
          <span class="gpu-title"><Gpu :size="15" />{{ gpuName(r) }}</span>
          <span class="gpu-position"
            >{{ slotFor(r)?.label || r.hardware?.bus || '槽位未知' }} ·
            {{ pcie(r.hardware ?? {}) || r.label }} · N{{ r.numa ?? '?' }}</span
          >
          <span class="gpu-stats"
            ><span
              v-for="metric in r.metrics"
              :key="metric.label"
              :class="{ high: (metric.percent ?? 0) >= 80 }"
              >{{ metric.label === 'Util' ? 'GPU' : '显存' }} <b>{{ percent(metric.percent) }}</b></span
            ></span
          >
        </BoardPad>
      </div>
      <div
        v-for="s in openings"
        :key="s.index"
        class="pci-track"
        :data-state="s.parts.length ? 'installed' : s.state"
        :title="
          [s.label, s.bus, s.source, ...s.parts.map((d) => d.bus + ' ' + d.driver)]
            .filter(Boolean)
            .join(' · ')
        "
      >
        <b>{{ s.label }}</b
        ><i />
        <span>{{
          s.parts.length || s.state === 'installed' ? '已插卡' : s.state === 'empty' ? '空槽' : '未知'
        }}</span>
      </div>
      <span v-if="!model.slots.length && !model.gpus.length" class="io-empty">扩展槽位未上报</span>
    </div>
    <div class="io-ports">
      <div
        v-for="{ r, label, jacks } in ports"
        :key="r.id"
        class="part-wrap"
        :data-focus="focus === r.id"
        @mouseenter="emit('highlight', r)"
        @mouseleave="emit('highlight')"
        @focusin="emit('highlight', r)"
        @focusout="emit('highlight')"
      >
        <BoardPad
          :unit="r"
          :muted="!visible.has(r.id)"
          class="nic-port"
          info
          :title="
            [r.label, networkRate(r), r.faultReason, ...r.reservations.map((u) => u.name)]
              .filter(Boolean)
              .join(' · ')
          "
        >
          <span v-if="jacks.length" class="pcb-jacks">
            <span v-for="j in jacks" :key="j.key" :title="jackTitle(j)">
              <PortGlyph :kind="j.kind" :state="j.state" />
              <small v-if="j.pin || j.name !== r.label">{{ j.name }}</small>
            </span>
          </span>
          <Combine v-else :size="17" />
          <b>{{ label }}</b>
          <span class="port-name" :title="networkRate(r)">{{ r.spec || r.label }}</span>
          <span v-if="networkRate(r)" class="port-traffic">{{ networkRate(r) }}</span>
        </BoardPad>
      </div>
      <span v-if="!model.ports.length" class="io-empty">未上报网口</span>
    </div>
  </div>
</template>
