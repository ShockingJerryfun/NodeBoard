<script setup lang="ts">
import { computed, ref } from 'vue'
import { Server, Plus, Layers } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { overlaps, date, time } from '@/shared/format'
import type { Host } from '@/shared/types/board'

const props = defineProps<{
  n: Host
  start: number
  hours: number
  res?: string
  name: string
  members?: string[]
  picked?: boolean
}>()
const board = useBoard()
const drag = ref<{ anchor: number; end: number; pointer: number }>()
const end = computed(() => props.start + props.hours * 3600)
const targets = computed(() => props.members ?? [props.res ?? props.n.id + ':all'])
const ready = computed(() => props.n.online && end.value > (board.state?.at ?? 0) && !board.busy)
const stamp = (t: number) => date(t) + ' ' + time(t)
const pos = (d: number) => Math.max(0, Math.min(100, (d * 100) / (props.hours * 3600))) + '%'
function bar(start: number, finish: number, row: number) {
  const left = Math.max(start, props.start)
  return {
    left: pos(left - props.start),
    width: pos(Math.min(finish, end.value) - left),
    top: 5 + row * 31 + 'px',
  }
}
const lanes = computed(() => {
  const ends: number[] = []
  function lane(start: number, finish: number) {
    const index = ends.findIndex((t) => t <= start)
    const row = index < 0 ? ends.length : index
    ends[row] = finish
    return bar(start, finish, row)
  }
  const bookings = (board.state?.bookings ?? []).filter((b) =>
    targets.value.some((key) => overlaps(b, key, props.start, end.value)),
  )
  const drafts = board.spans.filter(
    (s) =>
      s.start < end.value &&
      s.end > props.start &&
      (props.members
        ? s.keys.length === props.members.length && props.members.every((k) => s.keys.includes(k))
        : props.res
          ? s.keys.includes(props.res)
          : s.keys.some((k) => k.startsWith(props.n.id + ':'))),
  )
  const items = [
    ...bookings.map((b) => ({
      start: b.start,
      end: b.end,
      id: b.id,
      planned: false,
      index: 0,
      mine: b.mine,
      text: b.name + ' · ' + b.purpose,
    })),
    ...drafts.map((s) => ({
      start: s.start,
      end: s.end,
      id: s.id,
      planned: true,
      index: board.spans.indexOf(s) + 1,
      mine: false,
      text: time(s.start) + ' – ' + time(s.end),
    })),
  ].sort((a, b) => a.start - b.start)
  return {
    items: items.map((item) => ({ ...item, style: lane(item.start, item.end) })),
    count: ends.length,
  }
})
function cursor(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return Math.max(0, Math.min(props.hours * 4, ((e.clientX - box.left) / box.width) * props.hours * 4))
}
const preview = computed(() => {
  const d = drag.value
  if (!d) return
  const tap = Math.abs(d.end - d.anchor) < 0.25
  const startCell = tap ? Math.floor(d.anchor) : Math.round(Math.min(d.anchor, d.end))
  const endCell = tap ? startCell + 4 : Math.max(startCell + 1, Math.round(Math.max(d.anchor, d.end)))
  const start = Math.max(props.start + startCell * 900, board.state?.at ?? 0)
  const finish = Math.min(end.value, props.start + endCell * 900)
  if (start >= finish) return
  return { start, end: finish, style: bar(start, finish, 0) }
})
function down(e: PointerEvent) {
  if (!ready.value || e.button !== 0 || !e.isPrimary || !(e.currentTarget instanceof HTMLElement)) return
  e.currentTarget.setPointerCapture(e.pointerId)
  const point = cursor(e)
  drag.value = { anchor: point, end: point, pointer: e.pointerId }
}
function move(e: PointerEvent) {
  if (drag.value?.pointer === e.pointerId) drag.value.end = cursor(e)
}
function up(e: PointerEvent) {
  if (drag.value?.pointer !== e.pointerId) return
  move(e)
  const range = preview.value
  drag.value = undefined
  if (ready.value && range) board.draw(targets.value, range.start, range.end)
}
</script>
<template>
  <div
    class="time-row"
    :class="{ locked: !ready, collective: members }"
    :data-resource="res || (members ? 'group' : n.id + ':all')"
  >
    <component
      :is="picked ? 'span' : 'button'"
      type="button"
      :title="name"
      class="row-label"
      :class="{ child: res && !picked }"
      :disabled="!n.online || board.busy"
      @click="!picked && board.add(targets)"
    >
      <Layers v-if="members" :size="15" /><Server v-else-if="!res" :size="15" />
      <span class="u-truncate">{{ name }}</span>
      <Plus v-if="ready && !picked" :size="13" />
    </component>
    <div
      class="track"
      :style="{ height: Math.max(38, lanes.count * 31 + 7) + 'px', '--step': 100 / hours + '%' }"
      @pointerdown="down"
      @pointermove="move"
      @pointercancel="drag = undefined"
      @lostpointercapture="drag = undefined"
      @pointerup="up"
    >
      <div class="elapsed" :style="{ width: pos((board.state?.at ?? 0) - start) }" />
      <button
        type="button"
        v-for="item in lanes.items"
        :key="(item.planned ? 'draft' : 'saved') + item.id"
        :class="item.planned ? 'draft-bar' : ['booking-bar', { own: item.mine }]"
        :style="item.style"
        :title="
          (item.planned ? '待预约' : item.text) + ' · ' + stamp(item.start) + ' – ' + stamp(item.end)
        "
        :aria-label="
          (item.planned ? '待预约第 ' + item.index + ' 段' : item.text) +
          ' · ' +
          stamp(item.start) +
          ' – ' +
          stamp(item.end)
        "
        @pointerdown.stop
        @click="item.planned ? board.editSpan(item.id) : board.inspect(item.id)"
      >
        <template v-if="item.planned">
          <span class="period-index">{{ item.index }}</span>
          <span class="period-time">{{ item.text }}</span>
        </template>
        <span v-else>{{ item.text }}</span>
      </button>
      <span v-if="preview" class="select-bar" :style="preview.style" />
      <span
        v-if="preview"
        class="drag-time"
        :style="{
          left: 'clamp(53px, ' + pos((preview.start + preview.end) / 2 - start) + ', 100% - 53px)',
        }"
        >{{ time(preview.start) }} – {{ time(preview.end) }}</span
      >
    </div>
  </div>
</template>
