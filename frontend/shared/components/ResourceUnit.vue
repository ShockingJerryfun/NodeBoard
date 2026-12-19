<script setup lang="ts">
import { computed } from 'vue'
import { Info, Check } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { endTime, statuses, type ResourceUnitData } from '../resources'
import GpuReading from './GpuReading.vue'
import NetworkReading from './NetworkReading.vue'
import SmallReading from './SmallReading.vue'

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
    :data-group="r.group"
    :data-variant="r.hardware && 'load' in r.hardware ? 'gpu' : r.hardware ? 'port' : 'small'"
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
      <slot>
        <GpuReading
          v-if="r.hardware && 'load' in r.hardware"
          :gpu="r.hardware"
          :model="r.spec"
          :label="r.label"
        />
        <NetworkReading v-else-if="r.hardware" :port="r.hardware" :unit="r" />
        <SmallReading v-else :unit="r" :compact="compact" />
      </slot>
      <span
        v-if="r.faultReason || r.reservations.length || (!compact && r.group === 'gpu')"
        class="nb-unit__footer"
      >
        <span v-if="r.faultReason" class="nb-unit__owner"
          ><i class="nb-unit__dot" />{{ r.faultReason }}</span
        >
        <span v-else-if="!r.reservations.length" class="nb-unit__owner"
          ><i class="nb-unit__dot" />空闲可预约</span
        >
        <span v-for="user in r.reservations" :key="user.id" class="unit-owner-line">
          <span class="nb-unit__owner"
            ><i class="nb-unit__dot" />{{ user.mine ? '我 · ' : '' }}{{ user.name }}</span
          >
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
