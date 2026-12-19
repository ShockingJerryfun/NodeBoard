import {
  provide,
  inject,
  ref,
  shallowRef,
  reactive,
  onMounted,
  onUnmounted,
  computed,
  type InjectionKey,
} from 'vue'
import { readLayouts, type Layout } from '@/features/topology/model/layouts'
import { adapters } from '@/features/topology/model/adapters'
import { connections, routes } from '@/features/topology/model/fabric'
import { useRoute, useRouter } from 'vue-router'
import { useDashboard } from '@/features/dashboard/composables/useDashboard'
import { useSelection } from '@/features/reservations/composables/useSelection'

type Panel =
  | { view: 'node'; id: string; resource?: string }
  | { view: 'profile' }
  | { view: 'booking'; id: number }
const boardKey: InjectionKey<ReturnType<typeof setupBoard>> = Symbol('board')

function setupBoard() {
  const dashboard = useDashboard()
  const layouts = shallowRef<Layout[]>([])
  const controller = new AbortController()
  onMounted(async () => {
    layouts.value = await readLayouts(controller.signal)
  })
  onUnmounted(() => controller.abort())
  const cards = computed(
    () => new Map(dashboard.all.value.map((m) => [m.host.id, adapters(m, layouts.value)])),
  )
  const units = computed(
    () => new Map(dashboard.all.value.flatMap((m) => m.items.map((u) => [u.id, u] as const))),
  )
  const jacks = computed(
    () =>
      new Map(
        [...cards.value.values()].flatMap((group) =>
          group.flatMap((card) => card.jacks.map((j) => [j.key, j] as const)),
        ),
      ),
  )
  const byUnit = computed(
    () =>
      new Map(
        [...cards.value.values()].flatMap((group) =>
          group.flatMap((card) => card.ports.map((p) => [p.id, card] as const)),
        ),
      ),
  )
  const paths = computed(() =>
    routes(
      dashboard.all.value,
      connections(dashboard.all.value, dashboard.state.value?.links ?? []),
      cards.value,
    ),
  )
  const selection = useSelection()
  const panel = ref<Panel | null>(null)
  const toast = ref('')
  const route = useRoute(),
    router = useRouter()
  let messageTimer = 0
  const inOverview = computed(() => route.name === 'dashboard' || route.name === 'topology')
  const lastView = ref<'dashboard' | 'topology'>('dashboard')
  function close() {
    panel.value = null
  }
  function detail(id: string, resource?: string) {
    panel.value = { view: 'node', id, resource }
  }
  function inspect(id: number) {
    panel.value = { view: 'booking', id }
  }
  function notice(text: string) {
    toast.value = text
    clearTimeout(messageTimer)
    messageTimer = window.setTimeout(() => {
      toast.value = ''
    }, 3300)
  }
  onUnmounted(() => clearTimeout(messageTimer))
  function go(name: string) {
    if (inOverview.value) lastView.value = route.name === 'topology' ? 'topology' : 'dashboard'
    close()
    void router.push({ name })
  }
  function overview() {
    if (!inOverview.value) go(lastView.value)
  }
  function create() {
    if (selection.busy.value) return
    if (!inOverview.value) overview()
    selection.open()
  }
  function done(text: string) {
    close()
    notice(text)
    void dashboard.refresh()
  }
  return reactive({
    ...dashboard,
    ...selection,
    layouts,
    cards,
    units,
    jacks,
    byUnit,
    paths,
    inOverview,
    lastView,
    panel,
    toast,
    detail,
    inspect,
    close,
    notice,
    done,
    go,
    overview,
    create,
  })
}
export function provideBoard() {
  const board = setupBoard()
  provide(boardKey, board)
  return board
}
export function useBoard() {
  const board = inject(boardKey)
  if (!board) throw new Error('Missing board context')
  return board
}
