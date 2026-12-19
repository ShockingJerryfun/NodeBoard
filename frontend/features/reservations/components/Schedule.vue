<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronLeft, ChevronRight, ChartGantt } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { date, time, fmtDate, label } from '@/shared/format'
import TimeTrack from './TimeTrack.vue'
const props = defineProps<{ full?: boolean; picked?: boolean }>()
const b = useBoard()
const byDevice = ref(false),
  filter = ref('')
const hours = ref(props.full ? 24 : 12)
const focus = ref<number | undefined>(props.picked ? b.spans[b.spans.length - 1]?.start : undefined)
const nodes = computed(() =>
  props.full ? b.pool.filter((m) => !filter.value || m.host.id === filter.value) : b.nodes,
)
const resources = computed(() =>
  b.keys.flatMap((key) => {
    const host = b.state?.nodes.find((n) => n.id === key.split(':')[0])
    return host ? [{ key, host, name: label([host], key) }] : []
  }),
)
function day(at: number, step = 0) {
  const d = new Date(at * 1000)
  d.setDate(d.getDate() + step)
  return d.setHours(0, 0, 0, 0) / 1000
}
function hour(at: number) {
  const d = new Date(at * 1000)
  return d.setMinutes(0, 0, 0) / 1000
}
const start = computed(() => {
  const at = b.state?.at ?? 0
  return focus.value != null ? hour(focus.value) : hours.value === 24 ? day(at) : hour(at) - 3600
})
const now = computed(() => ((b.state?.at ?? 0) - start.value) / (hours.value * 3600))
function next(step: number) {
  focus.value = start.value + step * hours.value * 3600
}
function choose(e: Event) {
  if (e.target instanceof HTMLInputElement)
    focus.value = e.target.value ? Date.parse(e.target.value + 'T00:00') / 1000 : undefined
}
const end = computed(() => start.value + hours.value * 3600 - 1)
</script>
<template>
  <section
    v-if="b.state"
    class="schedule"
    :class="{ panel: !picked, full, chosen: picked }"
    aria-label="预约甘特图"
  >
    <div class="row schedule-head">
      <div class="row title">
        <ChartGantt :size="18" />
        <h2>{{ full ? '资源甘特图' : '预约甘特图' }}</h2>
        <span>{{ date(start) }}{{ day(start) !== day(end) ? ' – ' + date(end) : '' }}</span>
      </div>
      <div class="actions">
        <select v-if="full" v-model="filter" aria-label="筛选节点">
          <option value="">全部节点</option>
          <option v-for="m in b.pool" :key="m.host.id" :value="m.host.id">{{ m.host.name }}</option>
        </select>
        <button
          type="button"
          v-if="!picked"
          class="tool-link"
          :aria-pressed="byDevice"
          @click="byDevice = !byDevice"
        >
          {{ byDevice ? '按主机' : '按资源' }}
        </button>
        <select v-model="hours" aria-label="时间范围" @change="focus = undefined">
          <option v-for="h in [6, 12, 24]" :key="h" :value="h">{{ h }} 小时</option>
        </select>
        <input type="date" :value="fmtDate(start).slice(0, 10)" aria-label="日历日期" @change="choose" />
        <div class="stepper">
          <button type="button" aria-label="上一时段" @click="next(-1)">
            <ChevronLeft :size="15" />
          </button>
          <button type="button" @click="focus = undefined">{{ full ? '今天' : '现在' }}</button>
          <button type="button" aria-label="下一时段" @click="next(1)">
            <ChevronRight :size="15" />
          </button>
        </div>
      </div>
    </div>
    <div class="scroller">
      <div class="timeline" :style="{ '--hours': hours }">
        <div class="time-axis">
          <span>{{ picked ? '已选资源' : '服务器 / 资源' }}</span>
          <time v-for="i in hours" :key="i">{{ time(start + (i - 1) * 3600) }}</time>
        </div>
        <template v-if="picked">
          <TimeTrack
            v-if="resources.length > 1 && resources[0]"
            :n="resources[0].host"
            :members="b.keys"
            name="全部所选"
            :start="start"
            :hours="hours"
            picked
          />
          <TimeTrack
            v-for="r in resources"
            :key="r.key"
            :n="r.host"
            :name="r.name"
            :res="r.key"
            :start="start"
            :hours="hours"
            picked
          />
        </template>
        <template v-else>
          <template v-for="{ host, items } in nodes" :key="host.id">
            <TimeTrack :n="host" :name="host.name + ' · 整机'" :start="start" :hours="hours" />
            <template v-if="byDevice">
              <TimeTrack
                v-for="r in items.filter(
                  (r) => r.group !== 'host' && (!r.faultReason || r.reservations.length),
                )"
                :key="r.id"
                :n="host"
                :name="r.label"
                :res="r.id"
                :start="start"
                :hours="hours"
              />
            </template>
          </template>
        </template>
        <div
          v-if="now >= 0 && now < 1"
          class="now-line"
          :style="{ left: 'calc(var(--label) + (100% - var(--label)) * ' + now + ')' }"
        >
          <span>{{ time(b.state.at) }}</span>
        </div>
      </div>
    </div>
    <div class="row foot">
      <div class="legends"><span>我的预约</span><span>他人预约</span><span>待提交</span></div>
      <small
        >{{ picked && resources.length > 1 ? '首行同时预约全部资源 · ' : '' }}拖画多个时段，每格 15
        分钟，点空白处选 1 小时</small
      >
    </div>
  </section>
</template>
