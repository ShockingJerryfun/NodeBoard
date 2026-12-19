<script setup lang="ts">
import { ref } from 'vue'
import { LogOut } from 'lucide-vue-next'
import { useBoard } from '@/app/board'
import { message } from '@/shared/format'
import Usage from './Usage.vue'
import { account, post, session } from './session'
const b = useBoard()
const name = ref(account.value?.name ?? '')
const staff = ref('')
const current = ref('')
const password = ref('')
const confirmation = ref('')
const error = ref('')
const busy = ref(false)

async function change(exit = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (exit) {
      await session('logout')
    } else if (account.value?.admin) {
      if (password.value !== confirmation.value) throw new Error('两次输入的新密码不一致')
      await post('admin/password', { current: current.value, new: password.value })
      b.done('管理员密码已修改')
    } else {
      await session('profile', { name: name.value, staff: staff.value })
      b.done('个人信息已保存')
    }
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <form class="info account-form" @submit.prevent="change()" @input="error = ''">
    <fieldset class="info" :disabled="busy">
      <template v-if="account?.admin">
        <section>
          <h3>Administrator</h3>
          <small>管理员可以配置环境。修改密码后，其他管理员会话将退出。</small>
        </section>
        <label
          >当前密码<input
            type="password"
            v-model="current"
            autocomplete="current-password"
            required
            maxlength="128"
        /></label>
        <label
          >新密码<input
            type="password"
            v-model="password"
            placeholder="至少 8 位"
            autocomplete="new-password"
            required
            minlength="8"
            maxlength="128"
        /></label>
        <label
          >确认新密码<input
            type="password"
            v-model="confirmation"
            autocomplete="new-password"
            required
            maxlength="128"
        /></label>
      </template>
      <template v-else>
        <label>姓名<input v-model.trim="name" maxlength="32" autocomplete="off" required /></label>
        <label
          >工号<input
            v-model.trim="staff"
            maxlength="32"
            placeholder="留空保留当前工号"
            autocomplete="off"
            pattern="[a-zA-Z0-9._\-]{2,32}"
            title="2 至 32 位字母、数字、点、横杠或下划线"
        /></label>
        <small>修改后用于新预约，已有预约保留登记时的姓名。工号不会公开。</small>
      </template>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button class="primary">{{ account?.admin ? '修改密码' : '保存' }}</button>
      <button type="button" class="secondary" @click="change(true)">
        <LogOut :size="15" />退出登录
      </button>
    </fieldset>
    <section v-if="b.state" class="service-notes">
      <h3>服务资源</h3>
      <Usage name="主服务" :usage="b.state.service" />
      <small
        >每 {{ b.state.interval }} 秒采集，每台保留最近 60 个采样点。Linux 默认绑定一个可用逻辑
        CPU，与业务共享，内存按需使用。</small
      >
    </section>
  </form>
</template>
