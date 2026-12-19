<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { date, time, label } from '@/shared/format'
const props = defineProps<{ mine?: boolean }>()
const b = useBoard()
const past = ref(false)
const shown = computed(
  () =>
    b.state?.bookings.filter(
      (x) =>
        (props.mine ? x.mine : !x.released) &&
        (x.released !== null || x.end <= (b.state?.at ?? 0)) === past.value,
    ) ?? [],
)
</script>
<template>
  <section class="panel bookings" v-if="b.state">
    <div class="row">
      <h2>{{ mine ? '我的预约' : '团队预约' }}</h2>
      <div class="segmented">
        <button :aria-pressed="!past" @click="past = false">当前与后续</button
        ><button :aria-pressed="past" @click="past = true">历史</button>
      </div>
    </div>
    <p class="empty" v-if="!shown.length">{{ past ? '暂无历史记录' : '暂无预约' }}</p>
    <button v-for="x in shown" :key="x.id" class="booking-entry" @click="b.inspect(x.id)">
      <span
        ><b>{{ x.name }} · {{ x.purpose }}</b
        ><small>{{ x.keys.map((k) => label(b.state?.nodes ?? [], k)).join('、') }}</small></span
      >
      <time>{{ date(x.start) }} {{ time(x.start) }} – {{ date(x.end) }} {{ time(x.end) }}</time>
      <span
        >{{ x.released ? '已释放' : past ? '已结束' : x.start > b.state.at ? '待开始' : '使用中' }}
        <ChevronRight :size="15"
      /></span>
    </button>
  </section>
</template>
