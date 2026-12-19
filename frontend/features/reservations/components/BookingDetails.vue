<script setup lang="ts">
import { ref } from 'vue'
import { useBoard } from '@/app/board'
import { label, message, date, time } from '@/shared/format'
import type { Booking } from '@/shared/types/board'
import { reserve } from '../api/service'
const props = defineProps<{ booking: Booking }>()
const b = useBoard()
const confirming = ref(false),
  error = ref('')
async function update(action: 'release' | 'extend') {
  if (b.busy || b.disconnected) return
  b.busy = true
  try {
    await reserve({}, '/' + props.booking.id + '/' + action)
    b.done(action === 'release' ? '预约已释放' : '预约已延长 1 小时')
  } catch (e) {
    error.value = message(e)
    void b.refresh()
  } finally {
    b.busy = false
  }
}
</script>
<template>
  <div class="info" v-if="b.state">
    <h3>{{ booking.name }} · {{ booking.purpose }}</h3>
    <p>
      {{ date(booking.start) }} {{ time(booking.start) }} – {{ date(booking.end) }}
      {{ time(booking.end) }}
    </p>
    <div v-for="key in booking.keys" class="line" :key="key">{{ label(b.state.nodes, key) }}</div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div v-if="booking.mine && !booking.released && booking.end > b.state.at" class="actions">
      <template v-if="confirming"
        ><button class="secondary" @click="confirming = false">取消</button
        ><button class="danger" :disabled="b.busy || b.disconnected" @click="update('release')">
          确认释放
        </button></template
      >
      <template v-else
        ><button class="secondary" :disabled="b.busy" @click="confirming = true">释放预约</button
        ><button class="primary" :disabled="b.busy || b.disconnected" @click="update('extend')">
          延长 1 小时
        </button></template
      >
    </div>
  </div>
</template>
