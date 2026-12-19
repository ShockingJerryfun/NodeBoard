<script setup lang="ts">
import { computed } from 'vue'
import { Info, Check } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { endTime, type ResourceUnitData } from '@/shared/resources'
import { ownerLabel, owners } from '../model/machine'

const props = defineProps<{ unit: ResourceUnitData; info?: boolean; muted?: boolean }>()
const b = useBoard()
const selected = computed(() => b.keys.includes(props.unit.id))
const title = computed(() => {
  const r = props.unit
  return [
    r.serverName,
    r.label,
    r.spec,
    r.faultReason,
    ...r.reservations.map((user) => user.name + ' 至 ' + endTime(user.end, b.state?.at ?? 0)),
  ]
    .filter(Boolean)
    .join(' · ')
})
</script>

<template>
  <div
    class="board-pad"
    :data-id="unit.id"
    :data-status="unit.status"
    :data-muted="muted"
    :data-selected="selected"
    :title="title"
  >
    <button
      type="button"
      class="unit-action"
      :aria-label="title"
      :aria-pressed="selected"
      :disabled="muted || !!unit.faultReason || b.busy || b.disconnected"
      @click="b.toggle(unit.id)"
    >
      <slot />
      <span class="pad-state" :class="{ taken: !!owners(unit) }"><i />{{ ownerLabel(unit) }}</span>
    </button>
    <button
      v-if="info"
      class="part-info"
      type="button"
      :aria-label="unit.serverName + ' ' + unit.label + ' 详情'"
      @click="b.detail(unit.serverId, unit.id)"
    >
      <Info :size="14" />
    </button>
    <span v-if="selected" class="nb-unit__check"><Check :size="12" :stroke-width="3" /></span>
  </div>
</template>
