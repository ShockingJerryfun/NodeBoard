<script setup lang="ts">
import { computed } from 'vue'
import { Gpu, EthernetPort, Network, Combine, TriangleAlert } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import type { Machine } from '@/shared/resources'
import HostHeading from '@/shared/components/HostHeading.vue'
import OtherResources from '@/shared/components/OtherResources.vue'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
import GaugeStrip from './GaugeStrip.vue'

const props = defineProps<{ machine: Machine }>()
const b = useBoard()
const host = computed(() => props.machine.host)
const gpus = computed(() => props.machine.items.filter((r) => r.group === 'gpu'))
const sections = computed(() => {
  const ports = props.machine.items.filter((r) => r.hardware && 'state' in r.hardware)
  const groups = [
    { key: 'URMA', name: 'UB', icon: Network },
    { key: 'RDMA', name: 'RDMA', icon: EthernetPort },
    { key: 'NIC', name: 'LAN', icon: EthernetPort },
    { key: 'bond', name: '聚合', icon: Combine },
  ]
  return groups.flatMap((group) => {
    const units = ports.filter((r) => (b.byUnit.has(r.id) ? r.group : 'bond') === group.key)
    if (!units.length) return []
    const cards = new Set(units.map((unit) => b.byUnit.get(unit.id)))
    const models = [...cards].some((card) => card?.label.startsWith('CX-7')) ? 'CX-7' : ''
    return [{ ...group, units, models }]
  })
})
</script>
<template>
  <article class="nb-server-card" :data-online="host.online" @click.self="b.detail(host.id)">
    <HostHeading :machine="machine" />
    <template v-if="host.metrics">
      <GaugeStrip :node="host" />
      <div class="equipment" v-if="gpus.length || sections.length || host.metrics.alerts.length">
        <section v-if="gpus.length || host.metrics.alerts.length" class="device-lane" data-family="gpu">
          <h3><Gpu :size="17" /><b>GPU</b></h3>
          <div class="lane-grid">
            <ResourceUnit v-for="r in gpus" :key="r.id" :r="r" />
            <p v-if="host.metrics.alerts.length" class="gpu-alert">
              <TriangleAlert :size="14" />{{ host.metrics.alerts.join('、') }} 采样不可用
            </p>
          </div>
        </section>
        <section v-for="row in sections" :key="row.key" class="device-lane" :data-family="row.key">
          <h3>
            <component :is="row.icon" :size="16" /><b>{{ row.name }}</b
            ><small v-if="row.models">{{ row.models }}</small>
          </h3>
          <div class="lane-grid">
            <ResourceUnit v-for="r in row.units" :key="r.id" :r="r" />
          </div>
        </section>
      </div>
      <OtherResources :machine="machine" cpu />
    </template>
    <div class="empty" v-else-if="host.retrying">
      采集失败，系统将自动重试。请管理员核对 IP 和采集权限。
    </div>
    <div class="empty" v-else>等待采集数据</div>
  </article>
</template>
