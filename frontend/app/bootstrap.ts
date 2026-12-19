import { createApp } from 'vue'
import { router } from './router'
import Entry from '@/features/account/Entry.vue'

export function bootstrap() {
  const app = createApp(Entry)
  app.use(router)
  app.mount('#app')
}
