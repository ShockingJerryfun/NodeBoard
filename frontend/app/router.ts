import { createRouter, createWebHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'dashboard',
      meta: { title: '服务器概览' },
      component: () => import('@/features/dashboard/route/DashboardRoute.vue'),
    },
    {
      path: '/topology',
      name: 'topology',
      meta: { title: '硬件拓扑' },
      component: () => import('@/features/topology/route/TopologyRoute.vue'),
    },
    {
      path: '/calendar',
      name: 'calendar',
      meta: { title: '预约日历' },
      component: () => import('@/features/reservations/route/CalendarRoute.vue'),
    },
    {
      path: '/mine',
      name: 'mine',
      meta: { title: '我的预约' },
      component: () => import('@/features/reservations/route/MyReservationsRoute.vue'),
    },
  ],
  scrollBehavior: () => ({ top: 0 }),
})
router.beforeEach((to) =>
  to.path === '/' && to.hash === '#topology' ? { name: 'topology', replace: true } : true,
)
router.afterEach((to) => {
  document.title = String(to.meta.title) + ' · NodeBoard'
})
