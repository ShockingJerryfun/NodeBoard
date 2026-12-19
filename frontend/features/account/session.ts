import { shallowRef } from 'vue'
import { record, request } from '@/shared/api/client'

type User = { name: string; admin: boolean }
export const account = shallowRef<User | null>(null)
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('nodeboard-session') : null
channel?.addEventListener('message', () => window.location.reload())
window.addEventListener('nodeboard-expired', () => {
  account.value = null
})

export function post(path: string, payload: object) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function session(path: 'login' | 'logout' | 'profile' | 'session', payload: object = {}) {
  const result = path === 'session' ? await request(path) : await post(path, payload)
  if (!record(result)) throw new Error('无法识别登录状态')
  const user = result.user
  if (user === null) account.value = null
  else if (record(user) && typeof user.name === 'string' && typeof user.admin === 'boolean') {
    account.value = { name: user.name, admin: user.admin }
  } else throw new Error('无法识别登录状态')
  if (path !== 'session') channel?.postMessage('changed')
}
