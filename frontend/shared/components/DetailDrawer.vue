<script setup lang="ts">
import { computed } from 'vue'
import { X } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import HostDetails from '@/features/dashboard/components/HostDetails.vue'
import BookingDetails from '@/features/reservations/components/BookingDetails.vue'
import ProfileForm from '@/features/account/ProfileForm.vue'
const b = useBoard()
const node = computed(() => {
  const panel = b.panel
  return panel?.view === 'node' ? b.all.find((m) => m.host.id === panel.id) : undefined
})
const booking = computed(() => {
  const panel = b.panel
  return panel?.view === 'booking' ? b.state?.bookings.find((m) => m.id === panel.id) : undefined
})
</script>
<template>
  <aside class="nb-drawer" aria-label="详情" v-if="b.panel">
    <div class="row heading">
      <h2>{{ node?.host.name ?? (b.panel.view === 'profile' ? '个人信息' : '预约详情') }}</h2>
      <button class="icon" aria-label="关闭详情" @click="b.close"><X :size="18" /></button>
    </div>
    <div
      class="drawer-body"
      :key="b.panel.view === 'node' ? (b.panel.resource ?? b.panel.id) : b.panel.view"
    >
      <HostDetails v-if="b.panel.view === 'node' && node" :machine="node" :id="b.panel.resource" />
      <ProfileForm v-else-if="b.panel.view === 'profile'" />
      <BookingDetails v-else-if="booking" :booking="booking" />
      <p v-else>当前记录已不可用</p>
    </div>
  </aside>
</template>
