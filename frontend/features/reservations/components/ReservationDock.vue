<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ListChecks, ChevronDown, ChevronUp, Clock3, ChartGantt, X } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { label, fmtDate, message, time, date, overlaps } from '@/shared/format'
import { conflictMessage } from '@/shared/resources'
import { reserve } from '../api/service'
import { account } from '@/features/account/session'
import Schedule from './Schedule.vue'
import type { Span } from '../composables/useSelection'

const b = useBoard()
const purpose = ref(''),
  error = ref('')
const hours = ref(2)
const custom = ref('')
const until = ref<string | null>(null)
const now = computed(() => b.state?.at ?? 0)
const from = computed(() => (custom.value ? Date.parse(custom.value) / 1000 : now.value))
const to = computed(() =>
  until.value == null ? from.value + hours.value * 3600 : Date.parse(until.value) / 1000,
)
const editing = computed(() => b.spans.find((s) => s.id === b.editing))
const names = (s: Span) => s.keys.map((k) => label(b.state?.nodes ?? [], k)).join('、')
const issues = computed(() =>
  b.spans.map((s, i) => {
    if (!b.state) return '等待采集'
    const problem = conflictMessage(b.state, s.keys, s.start, s.end)
    if (problem) return problem
    const index = b.spans.findIndex(
      (other, j) =>
        j < i && s.keys.some((k) => overlaps({ ...other, released: null }, k, s.start, s.end)),
    )
    return index >= 0 ? '与第 ' + (index + 1) + ' 段的资源和时间重叠' : ''
  }),
)
const conflict = computed(() => {
  if (!b.state) return '等待采集'
  if (!b.spans.length) return conflictMessage(b.state, b.keys, from.value, to.value)
  if (b.spans.length > 64) return '一次最多提交 64 段'
  const index = issues.value.findIndex(Boolean)
  if (index >= 0) return '第 ' + (index + 1) + ' 段 · ' + issues.value[index]
  const missing = b.keys.filter((key) => !b.spans.some((s) => s.keys.includes(key)))
  return missing.length ? '还有 ' + missing.length + ' 项未选时段，请在甘特图上拖画或移除该资源' : ''
})
const loadWarning = computed(() =>
  b.state?.nodes.some((n) =>
    n.metrics?.gpus.some(
      (g) =>
        (b.keys.includes(n.id + ':all') || b.keys.includes(n.id + ':' + g.key)) &&
        ((g.load ?? 0) > 0 || (g.used ?? 0) > 0),
    ),
  ),
)
watch(
  [() => b.keys, () => b.spans, hours, custom, until, purpose],
  () => {
    error.value = ''
  },
  { deep: true },
)
function quick(h: number) {
  hours.value = h
  until.value = null
}
function edit(span: Span, field: 'start' | 'end', event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  const timestamp = Date.parse(event.target.value) / 1000
  if (Number.isFinite(timestamp)) span[field] = timestamp
  else event.target.value = fmtDate(span[field])
}
async function submit() {
  if (b.busy || conflict.value || b.disconnected) return
  b.busy = true
  const count = b.spans.length
  try {
    if (count) {
      const slots = b.spans.map(({ keys, start, end }) => ({ keys, start, end }))
      await reserve({ purpose: purpose.value, slots }, '/batch')
    } else {
      const period = custom.value
        ? { start: from.value, end: to.value }
        : until.value !== null
          ? { end: to.value }
          : { durationMinutes: hours.value * 60 }
      await reserve({ purpose: purpose.value, keys: b.keys, ...period })
    }
    b.clear()
    b.done(count > 1 ? '已预约 ' + count + ' 个时段' : '预约成功')
  } catch (e) {
    error.value = message(e)
    void b.refresh()
  } finally {
    b.busy = false
  }
}
function gantt() {
  b.expanded = b.folded || !b.expanded
  b.folded = false
}
</script>
<template>
  <section v-if="b.state" class="nb-dock" aria-label="待预约清单">
    <div class="nb-dock__summary">
      <strong><ListChecks :size="18" />已选 {{ b.keys.length }} 项</strong>
      <div class="nb-dock__chips">
        <button
          v-for="key in b.keys"
          :key="key"
          class="nb-chip"
          :disabled="b.busy"
          :aria-label="'移除 ' + label(b.state.nodes, key)"
          @click="b.toggle(key)"
        >
          {{ label(b.state.nodes, key) }}<X :size="12" />
        </button>
      </div>
      <button class="link" :disabled="b.busy" @click="b.clear">
        {{ b.keys.length ? '清空' : '取消' }}
      </button>
      <button
        class="tool-link"
        v-if="b.keys.length"
        :aria-pressed="b.expanded && !b.folded"
        @click="gantt"
      >
        <ChartGantt :size="16" />甘特图
      </button>
      <button
        class="icon"
        :aria-label="b.folded ? '展开预约' : '收起预约'"
        @click="b.folded = !b.folded"
      >
        <component :is="b.folded ? ChevronUp : ChevronDown" :size="16" />
      </button>
    </div>
    <template v-if="!b.folded">
      <Schedule v-if="b.expanded && b.keys.length" picked />
      <form @submit.prevent="submit">
        <fieldset class="nb-dock__form" :disabled="b.busy">
          <div v-if="!b.spans.length" class="timing">
            <button
              type="button"
              class="start-now"
              v-if="!custom"
              title="指定开始时间"
              @click="custom = fmtDate(now)"
            >
              <Clock3 :size="15" />现在开始<ChevronDown :size="13" />
            </button>
            <div v-else class="actions">
              <input type="datetime-local" aria-label="开始时间" v-model="custom" :min="fmtDate(now)" />
              <button type="button" class="link" @click="custom = ''">现在</button>
            </div>
            <div class="durations" role="group" aria-label="占用时长">
              <button
                type="button"
                v-for="h in [1, 2, 4, 8, 12, 24]"
                :key="h"
                :aria-pressed="hours === h && until === null"
                @click="quick(h)"
              >
                {{ h }} 小时
              </button>
            </div>
            <label class="until"
              >占用至<input
                type="datetime-local"
                required
                aria-label="占用至"
                :min="fmtDate(from)"
                :value="until ?? fmtDate(to)"
                @input="until = ($event.target as HTMLInputElement).value"
            /></label>
          </div>
          <template v-else>
            <div class="span-row">
              <b>{{ b.spans.length }} 个时段</b>
              <div class="span-list">
                <div
                  v-for="(s, i) in b.spans"
                  :key="s.id"
                  class="span-chip"
                  :class="{ invalid: issues[i], editing: editing?.id === s.id }"
                >
                  <button
                    type="button"
                    :title="names(s)"
                    :aria-label="'编辑第 ' + (i + 1) + ' 段'"
                    @click="b.editSpan(s.id)"
                  >
                    <b>{{ i + 1 }}</b
                    ><span v-if="b.keys.length > 1">{{
                      s.keys.length === b.keys.length ? '全部所选' : names(s)
                    }}</span>
                    {{ date(s.start) }} {{ time(s.start) }} –
                    {{ date(s.end) === date(s.start) ? '' : date(s.end) }} {{ time(s.end) }}
                  </button>
                  <button
                    type="button"
                    :aria-label="'删除第 ' + (i + 1) + ' 段'"
                    @click="b.removeSpan(s.id)"
                  >
                    <X :size="13" />
                  </button>
                </div>
              </div>
              <button type="button" class="link" @click="b.removeSpan()">清除时段</button>
            </div>
            <div class="edit-span actions" v-if="editing">
              <label
                >开始<input
                  type="datetime-local"
                  :value="fmtDate(editing.start)"
                  @change="edit(editing, 'start', $event)"
              /></label>
              <label
                >结束<input
                  type="datetime-local"
                  :value="fmtDate(editing.end)"
                  @change="edit(editing, 'end', $event)"
              /></label>
              <button class="secondary" type="button" @click="b.editing = undefined">完成</button>
            </div>
          </template>
          <small class="warn" v-if="loadWarning"
            >所选 GPU 有计算负载或显存占用，请确认实际使用情况。</small
          >
          <small v-if="error || conflict" role="status" :class="b.keys.length ? 'error' : 'hint'">{{
            error || conflict
          }}</small>
          <div class="confirmation">
            <label class="purpose"
              >用途<input required v-model.trim="purpose" maxlength="80" placeholder="实验或任务名称"
            /></label>
            <small class="booking-as">预约人 · {{ account?.name }}</small>
            <button class="primary" :disabled="b.busy || !!conflict || b.disconnected">
              {{
                b.busy
                  ? '提交中…'
                  : b.spans.length > 1
                    ? '提交 ' + b.spans.length + ' 个时段'
                    : '提交预约'
              }}
            </button>
          </div>
        </fieldset>
      </form>
    </template>
  </section>
</template>
