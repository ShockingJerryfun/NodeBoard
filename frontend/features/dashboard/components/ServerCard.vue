<script setup lang="ts">
import { computed } from 'vue'
import { CircuitBoard, Network, TriangleAlert } from 'lucide-vue-next'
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
const ports = computed(() => props.machine.items.filter((r) => r.hardware && r.group !== 'gpu'))
const shown = computed(() => ports.value.filter((r) => !r.faultReason || r.reservations.length))
const inactive = computed(() => ports.value.filter((r) => r.faultReason && !r.reservations.length))
const type = computed(() =>
  [...new Set(ports.value.map((p) => (p.group === 'URMA' ? 'UB' : p.group)))].join(' / '),
)
</script>
<template>
  <article class="nb-server-card" :data-online="host.online" @click.self="b.detail(host.id)">
    <HostHeading :machine="machine" />
    <template v-if="host.metrics">
      <GaugeStrip :node="host" />
      <div class="equipment" v-if="!b.filtered || gpus.length || ports.length">
        <section v-if="!b.filtered || gpus.length" :class="{ many: gpus.length > 1 }">
          <h3 class="nb-device-section__label">
            <span><CircuitBoard :size="16" />GPU</span><small>{{ gpus.length }} 张</small>
          </h3>
          <p v-if="host.metrics.alerts.length" class="gpu-alert">
            <TriangleAlert :size="14" />{{ host.metrics.alerts.join('、') }} 采样不可用
          </p>
          <div v-if="gpus.length" class="nb-device-grid">
            <ResourceUnit v-for="r in gpus" :key="r.id" :r="r" />
          </div>
          <div class="no-gpu" v-else-if="!host.metrics.alerts.length">
            <CircuitBoard :size="23" />暂无 GPU 上报
          </div>
        </section>
        <section v-if="ports.length" :class="{ many: shown.length > 1 }">
          <h3 class="nb-device-section__label">
            <span><Network :size="16" />{{ type }} 网口</span
            ><small>{{
              host.online
                ? ports.filter((r) => !r.faultReason).length + ' / ' + ports.length + ' 在线'
                : '采集离线'
            }}</small>
          </h3>
          <div v-if="shown.length" class="nb-device-grid">
            <ResourceUnit v-for="r in shown" :key="r.id" :r="r" />
          </div>
          <div v-else class="inactive">
            <ResourceUnit v-for="r in inactive" :key="r.id" :r="r" compact />
          </div>
        </section>
      </div>
      <div v-if="shown.length && inactive.length" class="inactive">
        <ResourceUnit v-for="r in inactive" :key="r.id" :r="r" compact />
      </div>
      <OtherResources :machine="machine" cpu />
    </template>
    <div class="empty" v-else-if="host.retrying">
      采集失败，系统将自动重试。请管理员核对 IP 和采集权限。
    </div>
    <div class="empty" v-else>等待采集数据</div>
  </article>
</template>
