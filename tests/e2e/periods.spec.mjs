import { test, expect } from '@playwright/test'
import { login } from './login.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const choose = (page, key) => page.locator('.board-main [data-id="' + key + '"] .unit-action').click()
const track = (root, key) => root.locator('.time-row[data-resource="' + key + '"] .track')
async function draw(page, row, left, right) {
  await row.scrollIntoViewIfNeeded()
  const box = await row.boundingBox()
  const point = (x) => [box.x + box.width * x, box.y + box.height / 2]
  await page.mouse.move(...point(left))
  await page.mouse.down()
  await page.mouse.move(...point(right), { steps: 8 })
  await expect(row.locator('.drag-time')).toBeVisible()
  await page.mouse.up()
}
async function submit(page, title, path = '') {
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/reservations' + path) && r.request().method() === 'POST',
  )
  await button(page, title).click()
  const saved = await response
  expect(saved.status()).toBe(200)
  return { data: saved.request().postDataJSON(), receipt: await saved.json() }
}
async function release(page, ids) {
  for (const id of ids) {
    const res = await page.request.post('/api/v1/reservations/' + id + '/release', {
      headers: { Origin: 'http://127.0.0.1:18529' },
      data: {},
    })
    expect(res.status()).toBe(200)
  }
}
test.beforeEach(async ({ page }) => {
  await login(page, '甘特测试', 'T46')
})

test('quick duration and exact end both start at submission', async ({ page }) => {
  await page.goto('/')
  const dock = page.locator('.nb-dock')
  await choose(page, 'a:pmu')
  await expect(button(dock, '2 小时')).toHaveAttribute('aria-pressed', 'true')
  await button(dock, '4 小时').click()
  await dock.getByLabel('用途').fill('整小时')
  const first = await submit(page, '提交预约')
  try {
    expect(first.data).toEqual({ durationMinutes: 240, keys: ['a:pmu'], purpose: '整小时' })
    const { bookings } = await (await page.request.get('/api/v1/reservations')).json()
    const entry = bookings.find((b) => b.id === first.receipt.id)
    expect(entry.end - entry.start).toBe(14400)
  } finally {
    await release(page, [first.receipt.id])
  }
  await page.reload()
  await choose(page, 'b:memory')
  const at = new Date(Date.now() + 3 * 3600 * 1000)
  const value = new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  await dock.getByLabel('占用至').fill(value)
  await dock.getByLabel('用途').fill('固定结束')
  const second = await submit(page, '提交预约')
  try {
    expect(second.data).toEqual({
      keys: ['b:memory'],
      end: Date.parse(value) / 1000,
      purpose: '固定结束',
    })
  } finally {
    await release(page, [second.receipt.id])
  }
})

test('drag several periods for two nodes, edit, detect overlap, and submit atomically', async ({
  page,
}) => {
  await page.goto('/')
  await choose(page, 'a:nv0')
  await choose(page, 'b:pmu')
  const dock = page.locator('.nb-dock')
  await button(dock, '甘特图').click()
  const group = track(dock, 'group')
  await draw(page, group, 0.27, 0.37)
  await draw(page, group, 0.63, 0.5)
  await expect(group.locator('.draft-bar')).toHaveCount(2)
  await draw(page, track(dock, 'a:nv0'), 0.78, 0.85)
  await expect(dock.locator('.span-chip')).toHaveCount(3)
  await button(dock, '编辑第 3 段').click()
  const edit = dock.locator('.edit-span')
  await edit.getByLabel('开始').fill(await edit.getByLabel('结束').inputValue())
  await edit.getByLabel('开始').blur()
  await expect(button(dock, '提交 3 个时段')).toBeDisabled()
  await button(dock, '删除第 3 段').click()
  await draw(page, group, 0.45, 0.55)
  await expect(dock.getByRole('status')).toContainText('重叠')
  await button(dock, '删除第 3 段').click()
  await dock.getByLabel('用途').fill('多次排期')
  const { data, receipt } = await submit(page, '提交 2 个时段', '/batch')
  try {
    expect(receipt.ids).toHaveLength(2)
    expect(data.slots.map((s) => s.keys)).toEqual([
      ['a:nv0', 'b:pmu'],
      ['a:nv0', 'b:pmu'],
    ])
    expect(data.slots[0].end).toBeLessThan(data.slots[1].start)
    await expect(dock).toHaveCount(0)
    await choose(page, 'a:nv0')
    await button(dock, '甘特图').click()
    await expect(track(dock, 'a:nv0').locator('.booking-bar')).toHaveCount(2)
    await track(dock, 'a:nv0').locator('.booking-bar').first().click()
    await expect(page.getByLabel('详情', { exact: true })).toContainText('多次排期')
  } finally {
    await release(page, receipt.ids)
  }
})

test('calendar retains separate resource rows and days when drawing', async ({ page }) => {
  await page.goto('/calendar')
  const cal = page.locator('.schedule.full')
  const dock = page.locator('.nb-dock')
  await button(cal, '下一时段').click()
  await button(cal, '按资源').click()
  await draw(page, track(cal, 'a:pmu'), 0.2, 0.3)
  await draw(page, track(cal, 'a:nv0'), 0.2, 0.3)
  await expect(dock.getByRole('status')).toHaveCount(0)
  await button(cal, '下一时段').click()
  await draw(page, track(cal, 'a:nv0'), 0.4, 0.5)
  await button(dock, '删除第 1 段').click()
  await expect(dock).toContainText('已选 1 项')
  await expect(button(dock, '提交 2 个时段')).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await button(dock, '甘特图').click()
  expect(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await button(dock, '清除时段').click()
  await expect(button(dock, '2 小时')).toBeVisible()
})
