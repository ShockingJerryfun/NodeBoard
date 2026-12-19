import { ref, shallowRef, computed, onMounted, onUnmounted } from 'vue'
import type { State } from '@/shared/types/board'
import { machines, visibleMachines, statuses, type ResourceStatus } from '@/shared/resources'
import { load } from '../api/service'

export function useDashboard() {
  const data = shallowRef<State>()
  const disconnected = ref(false),
    spinning = ref(false)
  let generation = 0,
    timer = 0,
    spinTimer = 0
  const state = computed(() => {
    const s = data.value
    return disconnected.value && s ? { ...s, nodes: s.nodes.map((n) => ({ ...n, online: false })) } : s
  })
  async function refresh(manual = false) {
    const id = ++generation
    clearTimeout(timer)
    if (manual) spinning.value = true
    try {
      const value = await load()
      if (id === generation) {
        data.value = value
        disconnected.value = false
      }
    } catch {
      if (id === generation) disconnected.value = true
    } finally {
      if (manual) {
        clearTimeout(spinTimer)
        spinTimer = window.setTimeout(() => {
          spinning.value = false
        }, 420)
      }
      if (id === generation) timer = window.setTimeout(() => void refresh(), 5000)
    }
  }
  const visible = () => {
    if (!document.hidden) void refresh()
  }
  onMounted(() => {
    void refresh()
    document.addEventListener('visibilitychange', visible)
  })
  onUnmounted(() => {
    generation++
    clearTimeout(timer)
    clearTimeout(spinTimer)
    document.removeEventListener('visibilitychange', visible)
  })

  const scope = ref<'all' | 'online' | 'offline'>('all')
  const query = ref(''),
    cluster = ref(''),
    status = ref<ResourceStatus | null>(null)
  const all = computed(() => (state.value ? machines(state.value) : []))
  const groups = computed(() => [
    ...new Set(all.value.map((m) => m.host.cluster || state.value?.title || '')),
  ])
  const pool = computed(() =>
    all.value.filter((m) => !cluster.value || m.host.cluster === cluster.value),
  )
  const nodes = computed(() =>
    visibleMachines(
      pool.value.filter((m) => scope.value === 'all' || m.host.online === (scope.value === 'online')),
      query.value,
      status.value,
    ),
  )
  const online = computed(() => pool.value.filter((m) => m.host.online).length)
  const counts = computed(() => {
    const counts: Record<ResourceStatus, number> = {
      available: 0,
      mine: 0,
      occupied: 0,
      fault: 0,
      offline: 0,
    }
    for (const m of pool.value) {
      if (!m.items.length && !m.host.online) counts.offline++
      for (const r of m.items) counts[r.status]++
    }
    return (Object.keys(statuses) as ResourceStatus[]).map((key) => ({ key, total: counts[key] }))
  })
  const filtered = computed(() => !!(status.value || query.value.trim()))
  function reset() {
    scope.value = 'all'
    query.value = ''
    cluster.value = ''
    status.value = null
  }
  return {
    scope,
    state,
    refresh,
    disconnected,
    spinning,
    query,
    cluster,
    status,
    all,
    groups,
    nodes,
    pool,
    online,
    counts,
    filtered,
    reset,
  }
}
