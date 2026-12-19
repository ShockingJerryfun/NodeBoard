<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight, Plus } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { date, time, resolveCpus, matches, overlaps } from '@/shared/format'
import { pcie, ratio, type Machine } from '@/shared/resources'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
import StorageUsage from './StorageUsage.vue'
import SystemUsage from './SystemUsage.vue'
import NetworkUsage from './NetworkUsage.vue'
import MeterRing from '@/shared/components/MeterRing.vue'
import TrafficPlot from '@/shared/components/TrafficPlot.vue'
import PortReadings from '@/features/topology/components/PortReadings.vue'
const props = defineProps<{ machine: Machine; id?: string }>()
const b = useBoard()
const selection = ref('')
const n = computed(() => props.machine.host),
  m = computed(() => n.value.metrics)
const resource = computed(() => props.machine.items.find((x) => x.id === props.id))
const hw = computed(() => resource.value?.hardware)
const chosen = computed(() => resolveCpus([n.value], { [n.value.id]: selection.value }))
const groups = computed(() => m.value?.nodes ?? [])
const network = computed(
  () => m.value?.ports.filter((p) => p.interface && ['UP', 'ACTIVE'].includes(p.state)) ?? [],
)
const root = computed(() => m.value?.disks.find((d) => d.path === '/'))
const list = computed(() => {
  const now = b.state?.at ?? 0
  return (
    b.state?.bookings.filter(
      (x) =>
        !x.released &&
        x.end > now &&
        (resource.value ? overlaps(x, resource.value.id, now, x.end) : matches(x, n.value.id)),
    ) ?? []
  )
})
function add() {
  if (!chosen.value.keys.length || chosen.value.error || !n.value.online || b.busy) return
  b.add(chosen.value.keys)
  b.notice('已添加 ' + chosen.value.keys.length + ' 个逻辑核')
  selection.value = ''
}
</script>
<template>
  <div class="info" v-if="m">
    <div class="row">
      <small>{{ n.address }}</small
      ><small
        >{{ n.online ? '采集于' : '离线 · 最后采样' }}
        {{ new Date(m.stamp * 1000).toTimeString().slice(0, 8) }}</small
      >
    </div>
    <div v-if="!id" class="host-summary">
      <div>
        <b>{{ n.name }}</b
        ><small>{{ m.system }}</small>
      </div>
      <div class="host-meters">
        <span><MeterRing open :percent="m.cpu" />CPU</span
        ><span><MeterRing open :percent="ratio(m.used, m.total)" />RAM</span
        ><span><MeterRing open :percent="root ? ratio(root.used, root.total) : null" />磁盘</span>
      </div>
    </div>
    <p v-if="id && id !== 'cores' && !resource">资源已不在当前清单中</p>
    <ResourceUnit v-if="resource" :r="resource" :details="false" />
    <section v-if="resource && b.byUnit.has(resource.id)">
      <h3>{{ b.byUnit.get(resource.id)?.label }}</h3>
      <PortReadings :unit="resource" :current="resource.id" :paths="b.paths" />
    </section>
    <NetworkUsage v-if="hw && 'state' in hw && hw.interface" :host="n.id" :port="hw" standalone />
    <section v-if="resource?.group === 'cpu'">
      <h3>内存口径</h3>
      <p>此处按该 NUMA 域的非空闲内存计算，包含缓存。整机仪表按系统可用内存计算，已扣除可回收部分。</p>
    </section>
    <section v-if="hw">
      <h3>硬件归属</h3>
      <p>
        Socket {{ groups.find((d) => d.id === hw?.numa)?.socket ?? '未知' }} · NUMA
        {{ hw.numa ?? '未知' }}
      </p>
      <p v-if="hw.connector != null">{{ m.board?.slots[hw.connector]?.label }}</p>
      <p v-if="hw.memoryNodes?.length">最近有内存的节点　NUMA {{ hw.memoryNodes.join('、') }}</p>
      <p v-if="'proximityDomain' in hw && hw.proximityDomain != null">
        固件邻近域　{{ hw.proximityDomain }}
      </p>
      <p v-if="hw.bus" class="nb-num">{{ pcie(hw) }} · {{ hw.bus }}</p>
      <p v-if="hw.bus">上游端口　{{ hw.bridges?.join(' → ') || '未知' }}</p>
      <p v-if="'state' in hw">
        {{ hw.kind }} · {{ hw.name }} · {{ hw.state || '未知'
        }}{{ hw.speed ? ' · ' + hw.speed / 1000 + ' Gb/s' : '' }}
      </p>
    </section>
    <SystemUsage v-if="!id || resource?.group === 'memory'" :m="m" :node="n" :memory-only="!!id" />
    <template v-if="!id">
      <NetworkUsage v-for="p in network" :key="p.name" :host="n.id" :port="p" />
    </template>
    <StorageUsage
      v-for="d in m.disks.filter((d) => !id || id === n.id + ':disk-' + (d.path.slice(1) || 'root'))"
      :key="d.path"
      :disk="d"
      :host="n.id"
      :standalone="!!id"
    />
    <section v-if="!id || id === 'cores' || resource?.group === 'cpu'">
      <h3>系统</h3>
      <p>{{ m.system }} · {{ m.kernel }}</p>
      <p>{{ m.model }} · {{ m.cores }} 逻辑核 · 已运行 {{ Math.floor(m.uptime / 86400) }} 天</p>

      <div class="numas">
        <button v-for="d in groups" :key="d.id" @click="b.detail(n.id, n.id + ':numa' + d.id)">
          <b>NUMA {{ d.id }}</b
          ><small>Socket {{ d.socket ?? '—' }} · CPU {{ d.cpus }}</small>
        </button>
      </div>
      <form class="cpu-picker" @submit.prevent="add">
        <label
          >按逻辑核选择<input v-model="selection" placeholder="如 36,38,40-42" maxlength="640"
        /></label>
        <button class="secondary" :disabled="!n.online || !chosen.keys.length || b.busy">
          <Plus :size="14" />加入清单
        </button>
      </form>
      <small v-if="chosen.error" class="error">{{ chosen.error }}</small>
    </section>
    <section v-for="g in m.gpus.filter((g) => !id || id === n.id + ':' + g.key)" :key="g.key">
      <h3>GPU {{ g.index }} · {{ g.name }}</h3>
      <p>{{ pcie(g) }} · {{ g.bus }} · NUMA {{ g.numa ?? '—' }}</p>
      <div class="readings">
        <div>
          <small>利用率</small><b>{{ g.load ?? '—' }}%</b>
        </div>
        <div>
          <small>显存 · MiB</small><b>{{ g.used ?? '—' }} / {{ g.total ?? '—' }}</b>
        </div>
        <div>
          <small>温度</small><b>{{ g.temp ?? '—' }} °C</b>
        </div>
        <div>
          <small>功耗</small><b>{{ g.power ?? '—' }} W</b>
        </div>
      </div>
    </section>
    <p v-if="m.alerts.length" class="warn">{{ m.alerts.join('、') }} 状态未读到</p>
    <template v-if="!id">
      <TrafficPlot :node="n" />
      <section>
        <h3>网口</h3>
        <button
          v-for="p in m.ports"
          :key="p.kind + p.name"
          class="row line detail-row"
          @click="b.detail(n.id, n.id + ':' + p.kind + '-' + p.name)"
        >
          <span
            >{{ p.kind }} · {{ p.name
            }}<small>{{ p.interface }} · NUMA {{ p.numa ?? '未知' }}</small></span
          >
          <span>{{ p.state || '未知' }} <ChevronRight :size="14" /></span>
        </button>
      </section>
    </template>
    <section>
      <h3>当前及后续预约</h3>
      <small v-if="!list.length">暂无预约</small>
      <button class="row line detail-row" v-for="x in list" :key="x.id" @click="b.inspect(x.id)">
        <span
          >{{ x.name }} · {{ x.purpose
          }}<small
            >{{ date(x.start) }} {{ time(x.start) }} – {{ date(x.end) }} {{ time(x.end) }}</small
          ></span
        ><ChevronRight :size="14" />
      </button>
    </section>
    <button class="secondary" v-if="id" @click="b.detail(n.id)">查看整机详情</button>
  </div>
  <p v-else>暂无采样</p>
</template>
