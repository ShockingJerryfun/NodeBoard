<script setup lang="ts">
import { computed } from 'vue'
import { LocateFixed, ChevronRight } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { jackState, linkSpeed, portOf } from '../model/adapters'
import { portPeer, type Route } from '../model/fabric'
import type { ResourceUnitData as Unit } from '@/shared/resources'
const props = defineProps<{ unit: Unit; current?: string; paths: Route[]; tracing?: boolean }>()
const emit = defineEmits<{ trace: [id: string] }>()
const b = useBoard()
const card = computed(() => b.byUnit.get(props.unit.id))
const rows = computed(() =>
  (card.value?.jacks ?? []).map((j) => {
    const route = b.paths.find((path) => path.sockets.includes(j.key))
    const visible = route && props.paths.some((p) => p.id === route.id)
    const label = j.pin || j.unit.label === j.name ? j.name : j.name + ' · ' + j.unit.label
    return {
      j,
      label,
      route,
      visible,
      layer: portOf(j.unit)?.linkLayer,
      muted: j.state !== 'UP',
      peer: portPeer(route, j.key, b.units),
      verified: route?.evidence === 'ubse' || route?.evidence === 'lldp',
    }
  }),
)
</script>
<template>
  <div v-if="rows.length" class="port-readings" aria-label="物理端口">
    <div
      class="port-line"
      v-for="{ j, label, layer, route, peer, verified, muted, visible } in rows"
      :key="j.key"
      :class="{ current: current === j.key }"
    >
      <b :title="label">{{ label }}</b>
      <span :data-state="jackState[j.state]"><i />{{ jackState[j.state] }}</span>
      <span
        >{{ linkSpeed(j.rate) }}<small v-if="j.basis">{{ j.basis }}</small></span
      >
      <small v-if="verified">双端已确认</small>
      <div v-if="!muted || route" class="port-destination">
        <small v-if="layer">{{ layer }}</small>
        <button
          v-if="tracing && route && visible"
          type="button"
          class="link"
          :aria-label="'追踪 ' + label + ' · ' + peer"
          @click="emit('trace', route.id)"
        >
          <LocateFixed :size="13" />{{ peer }}
        </button>
        <small v-else>{{ peer }}</small>
        <button
          v-if="!tracing && j.unit.id !== unit.id"
          class="link"
          @click="b.detail(j.unit.serverId, j.unit.id)"
        >
          查看<ChevronRight :size="11" />
        </button>
      </div>
    </div>
  </div>
  <small v-if="card?.physical?.length || card?.jacks.some((j) => j.pin)"
    >端口状态独立采集，预约按 URMA 设备登记。</small
  >
</template>
