<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowRight, Badge, Eye, EyeOff, KeyRound, ShieldCheck, UserRound } from 'lucide-vue-next'
import AppShell from '@/app/AppShell.vue'
import ProjectLink from '@/shared/components/ProjectLink.vue'
import { message } from '@/shared/format'
import { account, session } from './session'

const checking = ref(true)
const busy = ref(false)
const error = ref('')
const name = ref('')
const staff = ref('')
const password = ref('')
const reveal = ref(false)
const admin = computed(() => name.value.trim().toLowerCase() === 'administrator')

watch(admin, () => {
  password.value = staff.value = error.value = ''
  reveal.value = false
})
onMounted(async () => {
  document.documentElement.dataset.theme = localStorage.getItem('nb.theme') === 'dark' ? 'dark' : 'light'
  try {
    await session('session')
  } catch (e) {
    error.value = message(e)
  } finally {
    checking.value = false
  }
})
async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const id = name.value.trim()
    await session(
      'login',
      admin.value ? { name: id, password: password.value } : { name: id, staff: staff.value.trim() },
    )
    name.value = staff.value = ''
  } catch (e) {
    error.value = message(e)
  } finally {
    password.value = ''
    reveal.value = false
    busy.value = false
  }
}
</script>
<template>
  <AppShell v-if="account" />
  <main v-else class="entry-page">
    <div v-if="checking" class="entry-progress" role="status">正在检查登录状态…</div>
    <form v-else class="entry-card" @submit.prevent="submit" @input="error = ''">
      <div class="row entry-brand">
        <img src="/static/mark.svg" alt="" width="32" height="32" />NodeBoard
        <ProjectLink />
        <svg class="entry-boards" viewBox="0 0 140 110" fill="none" aria-hidden="true">
          <g v-for="(z, i) in [48, 25, 2]" :key="z" :transform="'translate(0 ' + z + ')'">
            <path
              d="M12 25 67 3Q70 2 73 3L128 25V33Q128 36 125 37L73 59Q70 60 67 59L15 37Q12 36 12 33Z"
              fill="var(--pale)"
              stroke="currentColor"
            />
            <path d="m12 26 55 23q3 1 6 0l55-23M70 50v9" stroke="currentColor" />
            <path
              v-for="x in [0, 1, 2, 3, 4]"
              :key="x"
              :d="'M' + (19 + x * 4) + ' ' + (31 + x * 1.7) + 'v4'"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <circle cx="118" cy="35" r="1.8" :fill="i === 2 ? '#16b780' : 'currentColor'" />
          </g>
          <path d="m48 27 22-9 22 9-22 9z" fill="currentColor" />
          <path
            d="m42 25-8-3m8 8-8 3m65-8 8-3m-8 8 8 3m-42 5-7 3m17-3 7 3M65 16l-7-3m17 3 7-3"
            stroke="currentColor"
            stroke-width="1.4"
          />
        </svg>
      </div>
      <h1>{{ admin ? '管理员登录' : '登录' }}</h1>
      <p>{{ admin ? '输入管理员密码，登录后可配置节点。' : '使用姓名和工号登录，预约时自动带入。' }}</p>
      <fieldset :disabled="busy">
        <label
          >姓名
          <span class="entry-input"
            ><UserRound :size="17" /><input
              v-model="name"
              required
              maxlength="32"
              placeholder="请输入姓名"
              autocomplete="username"
              autofocus
          /></span>
        </label>
        <label v-if="admin" for="login-password"
          >管理员密码
          <span class="entry-input"
            ><KeyRound :size="17" /><input
              id="login-password"
              v-model="password"
              required
              maxlength="128"
              :type="reveal ? 'text' : 'password'"
              autocomplete="current-password"
              placeholder="请输入管理员密码"
            />
            <button
              type="button"
              :aria-label="reveal ? '隐藏密码' : '显示密码'"
              @click="reveal = !reveal"
            >
              <component :is="reveal ? EyeOff : Eye" :size="17" />
            </button>
          </span>
        </label>
        <label v-else
          >工号
          <span class="entry-input"
            ><Badge :size="17" /><input
              v-model.trim="staff"
              required
              maxlength="32"
              pattern="[a-zA-Z0-9._\-]{2,32}"
              title="2 至 32 位字母、数字、点、横杠或下划线"
              autocomplete="off"
              placeholder="请输入工号"
          /></span>
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button class="primary entry-login">
          {{ busy ? '登录中…' : '登录' }}<ArrowRight :size="17" />
        </button>
      </fieldset>
      <button
        class="entry-switch"
        type="button"
        :disabled="busy"
        @click="name = admin ? '' : 'Administrator'"
      >
        <component :is="admin ? UserRound : ShieldCheck" :size="15" />{{
          admin ? '返回用户登录' : '管理员登录'
        }}
      </button>
    </form>
  </main>
</template>
