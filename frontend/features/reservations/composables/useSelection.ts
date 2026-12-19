import { ref, computed } from 'vue'
import { includeKeys } from '@/shared/resources'

export type Span = { id: number; start: number; end: number; keys: string[] }

export function useSelection() {
  const keys = ref<string[]>([])
  const spans = ref<Span[]>([])
  const editing = ref<number>()
  const expanded = ref(false)
  const folded = ref(false)
  const picking = ref(false)
  const busy = ref(false)
  const dock = computed(() => picking.value || keys.value.length > 0)
  let serial = 0
  function add(ids: string[]) {
    if (busy.value) return
    folded.value = false
    picking.value = false
    keys.value = spans.value.length
      ? Array.from(new Set([...keys.value, ...ids]))
      : includeKeys(keys.value, ids)
  }
  function toggle(id: string) {
    if (busy.value) return
    if (!keys.value.includes(id)) return add([id])
    keys.value = keys.value.filter((k) => k !== id)
    spans.value = spans.value
      .map((s) => ({ ...s, keys: s.keys.filter((k) => k !== id) }))
      .filter((s) => s.keys.length)
    if (!keys.value.length) clear()
  }
  function open() {
    if (busy.value) return
    picking.value = true
    folded.value = false
  }
  function draw(ids: string[], start: number, end: number) {
    if (busy.value || end <= start || !ids.length) return
    const members = Array.from(new Set(ids))
    keys.value = Array.from(new Set([...keys.value, ...members]))
    folded.value = picking.value = false
    editing.value = undefined
    spans.value.push({ id: ++serial, start, end, keys: members })
  }
  function removeSpan(id?: number) {
    if (busy.value) return
    const removed = spans.value.find((s) => s.id === id)
    spans.value = id == null ? [] : spans.value.filter((s) => s.id !== id)
    if (removed && spans.value.length) {
      keys.value = keys.value.filter(
        (key) => !removed.keys.includes(key) || spans.value.some((s) => s.keys.includes(key)),
      )
    }
    if (id == null || editing.value === id) editing.value = undefined
  }
  function editSpan(id: number) {
    folded.value = false
    editing.value = editing.value === id ? undefined : id
  }
  function clear() {
    keys.value = []
    spans.value = []
    editing.value = undefined
    expanded.value = folded.value = picking.value = false
  }
  return {
    keys,
    spans,
    editing,
    expanded,
    folded,
    busy,
    dock,
    add,
    toggle,
    open,
    clear,
    draw,
    removeSpan,
    editSpan,
  }
}
