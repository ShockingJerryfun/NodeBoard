<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch, ref } from 'vue'
import { useRoute } from 'vue-router'
import { WifiOff } from 'lucide-vue-next'
import { provideBoard } from './board'
import BoardNavigation from './BoardNavigation.vue'
import DetailDrawer from '@/shared/components/DetailDrawer.vue'
import ReservationDock from '@/features/reservations/components/ReservationDock.vue'
import Schedule from '@/features/reservations/components/Schedule.vue'
import { account } from '@/features/account/session'
import Environment from '@/features/account/Environment.vue'

const b = provideBoard()
const settings = ref(false)
watch(
  () => b.state?.nodes.length,
  (count, previous) => {
    if (account.value?.admin && count === 0 && previous === undefined) settings.value = true
  },
)
const route = useRoute()
const dark = ref(localStorage.getItem('nb.theme') === 'dark')
watch(
  dark,
  (v) => {
    document.documentElement.dataset.theme = v ? 'dark' : 'light'
    localStorage.setItem('nb.theme', v ? 'dark' : 'light')
  },
  { immediate: true },
)
function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || settings.value) return
  if (b.panel) b.close()
  else if (!b.busy) b.expanded = false
}
onMounted(() => window.addEventListener('keydown', escape))
onBeforeUnmount(() => window.removeEventListener('keydown', escape))
</script>
<template>
  <div class="board" :class="{ 'has-drawer': b.panel, 'has-dock': b.dock, expanded: b.expanded }">
    <BoardNavigation v-model:dark="dark" @settings="settings = true" />
    <Environment v-if="settings && account?.admin" @close="settings = false" />
    <main class="board-main">
      <div v-if="b.disconnected" class="banner" role="status">
        <WifiOff :size="16" />连接中断，已暂停预约。<button @click="b.refresh(true)">重试</button>
      </div>
      <div v-if="!b.state && !b.disconnected" class="panel empty">正在读取节点状态…</div>
      <div v-if="b.state && !b.state.nodes.length" class="empty panel">
        <h2>尚未接入节点</h2>
        <button v-if="account?.admin" class="primary" @click="settings = true">初始化环境</button>
        <p v-else>请联系管理员配置节点，采集完成后会自动显示。</p>
      </div>
      <template v-else-if="b.state">
        <RouterView />
        <div v-if="b.inOverview && !b.nodes.length" class="empty panel">
          没有匹配的资源 <button class="link" @click="b.reset">清除筛选</button>
        </div>
        <Schedule v-if="b.inOverview && b.nodes.length" :key="String(route.name)" />
      </template>
    </main>
    <Transition name="slide"
      ><DetailDrawer
        v-if="b.panel && (b.state || b.panel.view === 'profile')"
        :key="b.panel.view + ('id' in b.panel ? b.panel.id : '')"
    /></Transition>
    <Transition name="rise"><ReservationDock v-if="b.dock && b.state" /></Transition>
    <div v-if="b.toast" class="toast" role="status">{{ b.toast }}</div>
  </div>
</template>
