import { test, expect } from '@playwright/test'
import { login } from './login.mjs'

test.beforeEach(async ({ page }) => {
  await login(page, '验证甲', 'TEST01')
})

const unit = (page, id) => page.locator('.board-main [data-id="' + id + '"]')
const action = (page, id) => unit(page, id).locator('.unit-action')
const button = (page, name) => page.getByRole('button', { name, exact: true })

test('one reservation spans views, has a visible owner and cannot be released by a peer', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/')
  await expect(unit(page, 'a:nv0')).toContainText('高占用')
  await expect(unit(page, 'a:nv0')).toContainText('空闲可预约')
  await expect(action(page, 'a:RDMA-b/1')).toBeDisabled()
  await action(page, 'a:nv0').click()
  await button(page, '拓扑').click()
  await button(page, '逻辑拓扑').click()
  await expect(action(page, 'a:nv0')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.nb-link-pcie').first()).toHaveAttribute('d', /^M/)
  await action(page, 'b:pmu').click()
  await expect(page.getByText('已选 2 项')).toBeVisible()
  await expect(page.getByLabel('工号')).toHaveCount(0)
  await expect(page.locator('.booking-as')).toContainText('验证甲')
  await page.getByLabel('用途').fill('双机预约')
  await button(page, '提交预约').click()
  await expect(unit(page, 'a:nv0')).toHaveAttribute('data-status', 'mine')
  await button(page, '仪表盘').click()
  await expect(unit(page, 'b:pmu')).toContainText('验证甲')
  const peer = await browser.newPage({ baseURL })
  try {
    await login(peer)
    await peer.goto('/topology')
    await button(peer, '逻辑拓扑').click()
    await expect(unit(peer, 'a:nv0')).toHaveAttribute('data-status', 'occupied')
    await expect(unit(peer, 'a:nv0')).toContainText('验证甲')
    await action(peer, 'a:nv0').click()
    await expect(peer.getByRole('status')).toContainText('冲突')
    await button(peer, '清空').click()
    await peer.locator('.booking-bar').first().click()
    await expect(peer.getByLabel('详情', { exact: true })).toContainText('双机预约')
    await expect(button(peer, '释放预约')).toHaveCount(0)
  } finally {
    await peer.close()
  }
  await button(page, '我的预约').click()
  await page.locator('.booking-entry').first().click()
  await button(page, '延长 1 小时').click()
  await expect(page.getByText('预约已延长 1 小时')).toBeVisible()
  await page.locator('.booking-entry').first().click()
  await button(page, '释放预约').click()
  await button(page, '确认释放').click()
  await expect(page.getByText('暂无预约')).toBeVisible()
})

test('resource details, idle measurements, core picker and calendar are accessible', async ({
  page,
}) => {
  await page.goto('/')
  await button(page, 'Node-a GPU 0 详情').click()
  await expect(page.locator('aside')).toContainText('0000:00:01.0')
  await button(page, '查看整机详情').click()
  await expect(page.locator('aside')).toContainText('192.0.2.1/24')
  await expect(page.locator('aside')).toContainText('/dev/test')
  await expect(page.locator('aside')).toContainText('ext4')
  await action(page, 'b:memory').click()
  await page.getByPlaceholder('如 36,38,40-42').fill('0-1,7')
  await button(page, '加入清单').click()
  await expect(page.getByText('已选 4 项')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '清空').click()
  await button(page, '日历').click()
  await page.reload()
  await button(page, '按资源').click()
  await expect(page.locator('.row-label.child').first()).toBeVisible()
  await page.locator('.row-label.child').first().click()
  await expect(page.getByText('已选 1 项')).toBeVisible()
})

test('detail cards expose their own readings and open at the top', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Node-a 服务器详情').click()
  const detail = page.getByRole('complementary')
  await detail.getByRole('button', { name: '内存使用' }).click()
  await expect(detail.getByRole('heading', { name: '内存使用' })).toBeVisible()
  await expect(detail).toContainText('可用')
  await expect(detail).not.toContainText('NUMA ?')
  await expect(detail).not.toContainText('CPU 利用率')
  await button(page, '查看整机详情').click()
  await detail.getByRole('button', { name: '存储' }).click()
  await expect(detail.getByRole('heading', { name: '存储' })).toBeVisible()
  await expect(detail.locator('.drawer-body')).toHaveJSProperty('scrollTop', 0)
  await expect(detail).toContainText('/dev/test')
  await button(page, '关闭详情').click()
  await button(page, '拓扑').click()
  await button(page, '逻辑拓扑').click()
  await button(page, 'Node-a NUMA 0 详情').click()
  await expect(detail).toContainText('包含缓存')
})

test('mobile layout, theme and filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByLabel('搜索资源').fill('Node-b')
  await expect(page.locator('.nb-server-card')).toHaveCount(1)
  await button(page, '深色模式').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, '拓扑').click()
  await button(page, '逻辑拓扑').click()
  await action(page, 'b:nv0').click()
  await expect(button(page, '提交预约')).toBeEnabled()
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).resolves.toBe(true)
})
