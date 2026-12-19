<script setup lang="ts">
import { computed } from 'vue'
import { Info, Check } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { endTime, level, statuses, type ResourceUnitData } from '../resources'
const props = withDefaults(
  defineProps<{ r: ResourceUnitData; compact?: boolean; details?: boolean }>(),
  { details: true },
)
const b = useBoard()
const selected = computed(() => b.keys.includes(props.r.id))
const enabled = computed(() => !b.busy && !props.r.faultReason && !b.disconnected)
const title = computed(() => {
  const r = props.r
  const owners = r.reservations
    .map((user) => (user.mine ? '我 · ' : '') + user.name + ' 至 ' + endTime(user.end, b.state?.at ?? 0))
    .join('、')
  return [r.serverName, r.label, r.spec, r.faultReason, owners || statuses[r.status]]
    .filter(Boolean)
    .join(' · ')
})
</script>
<template>
  <div
    class="nb-unit"
    :class="{ 'small-unit': compact }"
    :data-id="r.id"
    :data-status="r.status"
    :data-selected="selected"
    :data-selectable="enabled"
    :title="title"
  >
    <button
      type="button"
      class="unit-action"
      :aria-label="title"
      :aria-pressed="selected"
      :disabled="!enabled"
      @click="b.toggle(r.id)"
    >
      <span class="nb-unit__header">
        <span class="nb-unit__title"
          ><i class="nb-unit__dot" /><span
            >{{ r.label }}<span v-if="!compact && r.spec" class="spec"> · {{ r.spec }}</span></span
          ></span
        >
        <span v-if="!compact && r.hardware" class="nb-unit__affinity">NUMA {{ r.numa ?? '?' }}</span>
      </span>
      <span v-if="!compact && r.metrics.length" class="nb-unit__metrics">
        <span
          v-for="m in r.metrics"
          :key="m.label"
          class="nb-metric-row"
          :title="
            (m.note || m.label) + ' · ' + (m.percent === null ? '暂无比例' : m.percent.toFixed(1) + '%')
          "
        >
          <span>{{ m.label }}</span>
          <span class="nb-metric-track" :data-unknown="m.percent === null">
            <span
              v-if="m.percent !== null"
              class="nb-metric-fill"
              :data-level="level(m.percent)"
              :style="{ width: Math.min(100, m.percent) + '%' }"
            />
          </span>
          <span class="nb-num"
            ><span v-if="m.label === 'VRAM' && m.percent !== null && m.percent >= 80" class="busy-vram"
              >高占用</span
            >{{ m.text ?? (m.percent === null ? '—' : m.percent.toFixed(1) + '%') }}</span
          >
        </span>
      </span>
      <span v-if="!compact || r.faultReason || r.reservations.length" class="nb-unit__footer">
        <span v-if="r.faultReason" class="nb-unit__owner">{{ r.faultReason }}</span>
        <span v-else-if="!r.reservations.length" class="nb-unit__owner">空闲可预约</span>
        <span v-for="user in r.reservations" :key="user.id" class="unit-owner-line">
          <span class="nb-unit__owner">{{ user.mine ? '我 · ' : '' }}{{ user.name }}</span>
          <span class="nb-unit__until">至 {{ endTime(user.end, b.state?.at ?? 0) }}</span>
        </span>
      </span>
    </button>
    <button
      v-if="details !== false"
      type="button"
      class="unit-info"
      :aria-label="r.serverName + ' ' + r.label + ' 详情'"
      title="查看资源详情"
      @click="b.detail(r.serverId, r.id)"
    >
      <Info :size="14" />
    </button>
    <span v-if="selected" class="nb-unit__check"><Check :size="12" :stroke-width="3" /></span>
  </div>
</template>
