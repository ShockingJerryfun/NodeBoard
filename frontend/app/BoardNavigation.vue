<script setup lang="ts">
import { useRoute } from 'vue-router'
import {
  LayoutGrid,
  Network,
  CalendarDays,
  CalendarCheck2,
  Moon,
  Sun,
  Plus,
  UserRound,
  Settings2,
  RotateCw,
  Search,
  X,
  ChevronDown,
} from 'lucide-vue-next'
import { statuses, type ResourceStatus } from '@/shared/resources'
import { useBoard } from './board'
import ProjectLink from '@/shared/components/ProjectLink.vue'
import { account } from '@/features/account/session'
const emit = defineEmits<{ settings: [] }>()
const dark = defineModel<boolean>('dark', { required: true })
const b = useBoard(),
  route = useRoute()
const views = [
  { name: 'dashboard', label: '仪表盘', icon: LayoutGrid },
  { name: 'topology', label: '拓扑', icon: Network },
]
const legend: Record<ResourceStatus, string> = {
  available: '空闲',
  mine: '我的',
  occupied: '已占',
  fault: '异常',
  offline: '离线或未知',
}
function filter(key: ResourceStatus) {
  b.overview()
  b.scope = 'all'
  b.status = b.status === key ? null : key
}
function home() {
  b.reset()
  b.go('dashboard')
}
</script>
<template>
  <header class="nb-bar">
    <div class="left-nav">
      <div class="brand-group">
        <button class="brand" aria-label="返回首页" @click="home">
          <img src="/static/mark.svg" alt="" width="29" height="29" />NodeBoard
        </button>
        <ProjectLink />
      </div>
      <label class="cluster" :class="{ multiple: b.groups.length > 1 }">
        <select v-model="b.cluster" aria-label="选择集群" @change="b.overview">
          <option value="">{{ b.groups.length === 1 ? b.groups[0] : '全部集群' }}</option>
          <template v-if="b.groups.length > 1"
            ><option v-for="g in b.groups" :key="g" :value="g">{{ g }}</option></template
          ></select
        ><ChevronDown :size="14" />
      </label>
      <label class="search"
        ><Search :size="16" /><input
          v-model="b.query"
          type="search"
          placeholder="搜索主机、设备或预约人"
          aria-label="搜索资源"
          @input="b.overview"
      /></label>
    </div>
    <div class="segmented" role="group" aria-label="切换视图">
      <button
        v-for="view in views"
        :key="view.name"
        :aria-pressed="route.name === view.name"
        @click="b.go(view.name)"
      >
        <component :is="view.icon" :size="16" />{{ view.label }}
      </button>
    </div>
    <div class="legend" role="group" aria-label="按预约或设备状态筛选">
      <button
        v-for="{ key, total } in b.counts"
        :key="key"
        :title="statuses[key] + ' · ' + total + ' 项'"
        :aria-label="statuses[key] + ' ' + total + ' 项'"
        :aria-pressed="b.inOverview && b.status === key"
        @click="filter(key)"
      >
        <i :style="{ background: 'var(--nb-status-' + key + '-dot)' }" /><span>{{ legend[key] }}</span
        >{{ total }}
      </button>
    </div>
  </header>
  <div class="toolbar row">
    <div class="row start">
      <h1>{{ route.meta.title }}</h1>
      <small v-if="b.state && !b.disconnected"
        ><span v-if="route.name !== 'dashboard'" class="online-count"
          >{{ b.online }} / {{ b.pool.length }} 在线</span
        ><span class="updated"
          >{{ new Date(b.state.at * 1000).toTimeString().slice(0, 8) }} 更新</span
        ></small
      >
      <button v-if="b.inOverview && b.status" class="filter-reset" @click="b.status = null">
        {{ statuses[b.status] }}<X :size="13" />
      </button>
    </div>
    <nav class="tools" aria-label="看板工具">
      <button class="icon" aria-label="刷新" title="刷新" @click="b.refresh(true)">
        <RotateCw :class="{ rotating: b.spinning }" :size="16" />
      </button>
      <button class="icon" :aria-label="dark ? '浅色模式' : '深色模式'" @click="dark = !dark">
        <component :is="dark ? Sun : Moon" :size="16" />
      </button>
      <button
        class="tool-link"
        :aria-pressed="route.name === 'calendar'"
        @click="b.go(route.name === 'calendar' ? b.lastView : 'calendar')"
      >
        <CalendarDays :size="16" />日历
      </button>
      <button
        class="tool-link"
        :aria-pressed="route.name === 'mine'"
        @click="b.go(route.name === 'mine' ? b.lastView : 'mine')"
      >
        <CalendarCheck2 :size="16" />我的预约
      </button>
      <button
        v-if="account?.admin"
        type="button"
        aria-label="环境配置"
        class="tool-link settings-tool"
        :disabled="b.busy"
        @click="emit('settings')"
      >
        <Settings2 :size="16" /><span>环境配置</span>
      </button>
      <button
        class="tool-link profile"
        aria-label="个人信息"
        :title="account?.name"
        @click="b.panel = { view: 'profile' }"
      >
        <UserRound :size="16" /><span>{{ account?.name }}</span>
      </button>
      <button class="primary" :disabled="!b.online || b.disconnected || b.busy" @click="b.create()">
        <Plus :size="16" />新建预约
      </button>
    </nav>
  </div>
</template>
