import { test, expect } from '@playwright/test'
const button = (page, name) => page.getByRole('button', { name, exact: true })

test('a fresh browser signs in before loading the board and updates its identity once', async ({
  page,
}) => {
  let stateCalls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/state')) stateCalls++
  })
  await page.goto('/topology')
  await expect(page.getByLabel('工号')).toBeVisible()
  expect(stateCalls).toBe(0)
  await page.getByLabel('姓名').fill('初始姓名')
  await page.getByLabel('工号').fill('T100')
  await button(page, '登录').click()
  await expect(button(page, '个人信息')).toContainText('初始姓名')
  await expect(button(page, '环境配置')).toHaveCount(0)
  await button(page, '个人信息').click()
  await expect(page.locator('.service-notes')).toContainText('主服务')
  await page.getByLabel('姓名').fill('Administrator')
  await button(page, '保存').click()
  await expect(page.getByRole('alert')).toContainText('管理员专用')
  await page.getByLabel('姓名').fill('修改后')
  await page.getByLabel('工号').fill('T200')
  await button(page, '保存').click()
  await expect(button(page, '个人信息')).toContainText('修改后')
  await page.reload()
  await expect(button(page, '个人信息')).toContainText('修改后')
  await button(page, '新建预约').click()
  await expect(page.locator('.booking-as')).toContainText('修改后')
  await expect(page.getByLabel('工号')).toHaveCount(0)
  await button(page, '个人信息').click()
  await button(page, '退出登录').click()
  await expect(page.getByLabel('工号')).toBeVisible()
  expect((await page.request.get('/api/v1/state')).status()).toBe(401)
})

test('administrator enters a password and edits nodes in the isolated calendar fixture', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('姓名').fill('Administrator')
  await expect(page.getByLabel('工号')).toHaveCount(0)
  const password = page.locator('#login-password')
  await password.fill('wrong')
  await button(page, '登录').click()
  await expect(page.getByRole('alert')).toContainText('密码错误')
  await password.fill('test-only-fixture')
  await button(page, '登录').click()
  await button(page, '环境配置').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('节点名称')).toHaveCount(2)
  await dialog.getByLabel('节点名称').first().fill('新名称')
  await button(page, '添加节点').click()
  const added = dialog.locator('.environment-row').last()
  await added.getByLabel('节点名称').fill('远端')
  await expect(dialog.getByLabel('主服务逻辑 CPU')).toBeVisible()
  await expect(dialog.getByText(/通常无需 root/)).toBeVisible()
  await added.getByLabel('SSH 用户').fill('metrics')
  await added.getByLabel('使用已有的 sudo 权限读取槽位').check()
  await added.getByLabel('IP 地址').fill('bad_ip')
  await button(page, '保存并采集').click()
  await expect(dialog.getByRole('alert')).toContainText('IPv4')
  await added.getByLabel('IP 地址').fill('192.0.2.17')
  await button(page, '保存并采集').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.nb-server-card')).toHaveCount(3)
  await page.reload()
  await button(page, '环境配置').click()
  await expect(dialog.getByLabel('节点名称').first()).toHaveValue('新名称')
  await expect(dialog.getByLabel('IP 地址').last()).toHaveValue('192.0.2.17')
  await expect(added.getByLabel('SSH 用户')).toHaveValue('metrics')
  await expect(added.getByLabel('使用已有的 sudo 权限读取槽位')).toBeChecked()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate((x) => x.scrollWidth <= x.clientWidth)).toBe(true)
  await dialog.getByLabel('节点名称').first().fill('Node-a')
  await button(page, '移除 远端').click()
  await button(page, '保存并采集').click()
  await button(page, '确认保存').click()
  await expect(dialog).toHaveCount(0)
})

test('the top project link keeps the current page open and sends no referrer', async ({
  page,
  context,
}) => {
  const target = 'https://github.com/ShockingJerryfun/NodeBoard'
  const project = page.getByRole('link', { name: /NodeBoard 的 GitHub 项目/ })
  const requests = []
  await context.route(target, async (route) => {
    requests.push(route.request().headers().referer)
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'Project' })
  })
  await page.goto('/')
  await expect(page.locator('.entry-brand a')).toHaveAttribute('href', target)
  await expect(project).toHaveAttribute('target', '_blank')
  await page.getByLabel('姓名').fill('测试用户')
  await page.getByLabel('工号').fill('USER04')
  await button(page, '登录').click()
  await expect(page.locator('.nb-bar a')).toHaveAttribute('href', target)
  await button(page, '新建预约').click()
  await page.getByLabel('用途').fill('保留输入')
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(project).toBeVisible()
    await project.click({ trial: true })
    const box = await project.boundingBox()
    expect(box.y + box.height).toBeLessThan(64)
  }
  const popup = page.waitForEvent('popup')
  await project.click()
  const tab = await popup
  await tab.waitForLoadState()
  expect(tab.url()).toBe(target)
  expect(requests).toEqual([undefined])
  await tab.close()
  await expect(page.getByLabel('用途')).toHaveValue('保留输入')
})
