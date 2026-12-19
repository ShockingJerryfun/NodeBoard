import { test, expect } from '@playwright/test'
import { login } from './login.mjs'

test.beforeEach(async ({ page }) => {
  await login(page, '测试乙', 'DEMO02')
})

const unit = (page, id) => page.locator('.board-main [data-id="' + id + '"]')
const button = (page, name) => page.getByRole('button', { name, exact: true })

// Feed the same renderer an identified board and an unrelated machine. The isolated
// service continues to handle reservations and conflict checks on the real API.
async function hardware(page, revision, configure) {
  await page.route('**/api/v1/state', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const node of body.nodes) {
      const m = node.metrics
      const known = node.id === 'b'
      const version = revision.value
      m.board = {
        schema: 1,
        product: known ? 'S920X20' : 'Other Platform',
        model: 'Fixture',
        processors: [],
        chassisU: 2,
        firmwareAt: body.at,
        slots: [
          {
            kind: 'slot',
            label: version ? 'PCIe FLEX 7' : 'PCIe FLEX 5',
            bus: m.gpus[0].bus,
            state: 'installed',
            source: 'SMBIOS',
          },
        ],
        dimms: [
          { label: 'DIMM170', socket: 1, channel: 7, index: 0, bytes: 16 * 1024 ** 3, source: 'EDAC' },
          { label: 'DIMM171', socket: 1, channel: 7, index: 1, bytes: 0, source: 'SMBIOS' },
        ],
        functions: [],
        memory: [
          { id: 0, bytes: 0, free: 0, distances: { 0: 10, 1: 12 } },
          { id: 1, bytes: 4096, free: 1024, distances: { 0: 12, 1: 10 } },
        ],
        drives: [
          {
            name: 'nvme7n1',
            bytes: 8192,
            bay: null,
            phy: null,
            bus: '0002:30:00.1',
            model: 'SSD',
            numa: 1,
            mounts: ['/'],
          },
        ],
      }
      m.gpus[0].connector = 0
      m.gpus[0].memoryNodes = [1]
      if (!known) m.board.dimms[0].socket = null
    }
    configure?.(body)
    await route.fulfill({ response, json: body })
  })
}
test('physical geometry, fallback, live remap and accessible device selection', async ({ page }) => {
  const revision = { value: 0 }
  await hardware(page, revision)
  await page.goto('/topology')
  await button(page, '主板 2D').click()
  const panel = page.locator('.mainboard[data-profile="physical"]')
  await expect(panel).toContainText('Node-b')
  await expect(page.locator('.mainboard[data-profile="logical"]')).toContainText('Other Platform')
  await expect(panel.locator('.memory-bank button')).toHaveCount(32)
  await expect(panel.locator('[data-fit="unknown"]')).toHaveCount(30)
  await expect(panel.locator('[data-fit="empty"]')).toHaveCount(1)
  await expect(panel.locator('.chip-title').first()).toContainText('CPU 2')
  await panel.locator('[data-slot="DIMM170"]').click()
  await expect(panel.locator('.pcb-caption')).toContainText('通道 7')
  await expect(panel.locator('.pcb-caption')).toContainText('16.0 GiB')
  await expect(unit(page, 'b:RDMA-b/1').locator('.unit-action')).toBeDisabled()
  const gpu = unit(page, 'b:nv0')
  await gpu.locator('.unit-action').click()
  await expect(panel.locator('.die-memory')).toHaveAttribute('data-id', 'b:numa1')
  await expect(panel.locator('.die-affinity')).toHaveAttribute('data-id', 'b:numa0')
  await expect(gpu).toContainText('PCIe FLEX 5')
  revision.value = 1
  await button(page, '刷新').click()
  await expect(gpu).toContainText('PCIe FLEX 7')
  await expect(gpu.locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '逻辑拓扑').click()
  await expect(gpu.locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '主板 2D').click()
  await button(page, '放大 Node-b').click()
  await expect(page.locator('.mainboard')).toHaveCount(1)
  await panel.locator('.drive-row button').click()
  await expect(panel.locator('.drive-info')).toContainText('预约挂载点 /')
  await button(page, '还原 Node-b').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).resolves.toBe(true)
  await button(page, '深色模式').click()
  await button(page, 'Node-b GPU 0 详情').click()
  await expect(page.locator('aside')).toContainText('最近有内存的节点')
})
test('a booking on the board is visible in both views and to another client', async ({
  page,
  browser,
  baseURL,
}) => {
  await hardware(page, { value: 0 })
  await page.goto('/topology')
  await button(page, '主板 2D').click()
  await unit(page, 'a:memory').locator('.unit-action').click()
  await unit(page, 'b:nv0').locator('.unit-action').click()
  await expect(page.getByLabel('工号')).toHaveCount(0)
  await expect(page.locator('.booking-as')).toContainText('测试乙')
  await page.getByLabel('用途').fill('设备模型验证')
  await button(page, '提交预约').click()
  await expect(unit(page, 'b:nv0')).toContainText('测试乙')
  await expect(unit(page, 'a:memory')).toHaveAttribute('data-status', 'mine')
  await button(page, '仪表盘').click()
  await expect(unit(page, 'b:nv0')).toContainText('测试乙')
  const peer = await browser.newPage({ baseURL })
  try {
    await hardware(peer, { value: 0 })
    await login(peer)
    await peer.goto('/topology')
    await button(peer, '主板 2D').click()
    await expect(unit(peer, 'a:memory')).toHaveAttribute('data-status', 'occupied')
    await expect(unit(peer, 'b:nv0')).toContainText('测试乙')
    await unit(peer, 'b:nv0').locator('.unit-action').click()
    await expect(peer.getByRole('status')).toContainText('冲突')
  } finally {
    await peer.close()
  }
  await button(page, '我的预约').click()
  await page.locator('.booking-entry').first().click()
  await button(page, '释放预约').click()
  await button(page, '确认释放').click()
  await expect(page.getByText('暂无预约')).toBeVisible()
})

test('another chassis can supply geometry at runtime, an ambiguous catalogue falls back safely', async ({
  page,
}) => {
  await hardware(page, { value: 0 })
  const profile = {
    product: 'Other Platform',
    chassisU: 2,
    tiles: [
      { socket: 0, label: 'Package A', left: ['MODULE-X'], right: ['MODULE-Y'] },
      { socket: 1, label: 'Package B', left: ['DIMM170'], right: ['DIMM171'] },
    ],
  }
  let catalogue = [profile]
  await page.route('**/static/boards.json', (route) => route.fulfill({ json: catalogue }))
  await page.goto('/topology')
  await button(page, '主板 2D').click()
  const known = page.locator('.mainboard[data-profile="physical"]')
  await expect(known).toHaveCount(1)
  await expect(known).toContainText('Node-a')
  await expect(known.locator('[data-fit=unknown]')).toHaveCount(2)
  await expect(known.locator('[data-fit=empty]')).toHaveCount(1)
  catalogue = [profile, profile]
  await page.reload()
  await button(page, '主板 2D').click()
  await expect(page.locator('.mainboard[data-profile="logical"]')).toHaveCount(2)
  await expect(known).toHaveCount(0)
  await expect(unit(page, 'a:nv0').locator('.unit-action')).toBeEnabled()
})

test('3D selects live components and preserves reservations when switching projections', async ({
  page,
}) => {
  const revision = { value: 0 }
  await hardware(page, revision)
  await page.goto('/topology')
  const panel = page.getByRole('region', { name: '模型详情' })
  await expect(page.locator('.scene-node')).toHaveCount(2)
  await expect(page.locator('.scene-net')).toContainText('RDMA')
  await page.locator('.scene-node').filter({ hasText: 'Node-a' }).click()
  await expect(panel).toContainText('逻辑排布')
  await button(page, '关闭模型详情').click()
  await page.locator('.scene-node').filter({ hasText: 'Node-b' }).click()
  await expect(panel).toContainText('内存槽 · 32')
  await panel.locator('summary').filter({ hasText: 'GPU' }).click()
  await panel.getByRole('button', { name: 'test GPU' }).click()
  await expect(panel).toContainText('PCIe FLEX 5')
  await unit(page, 'b:nv0').locator('.unit-action').click()
  await button(page, '拆解散热器').click()
  await button(page, '俯视').click()
  revision.value = 1
  await button(page, '刷新').click()
  await expect(panel).toContainText('PCIe FLEX 7')
  await expect(button(page, '拆解散热器')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '主板 2D').click()
  await expect(unit(page, 'b:nv0').locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '清空').click()
  await button(page, '机箱 3D').click()
  await expect(page.locator('.scene-node')).toHaveCount(2)
  await page.getByLabel('聚焦节点').selectOption('b')
  await expect(page.locator('.scene-node')).toHaveCount(1)
  await button(page, '俯视').click()
  // Hit the GPU on the left of the rear bank from the overhead camera.
  const canvas = page.locator('.scene-stage canvas')
  const bounds = await canvas.boundingBox()
  await canvas.click({
    position: { x: bounds.width / 2 - bounds.height * 0.11, y: bounds.height * 0.23 },
  })
  await expect(panel).toContainText('PCIe FLEX 7')
  await page.keyboard.press('Escape')
  await button(page, '复位').click()
  await expect(page.locator('.scene-node')).toHaveCount(2)
})

test('3D separates subnet membership from matched links and removes stale endpoints', async ({
  page,
}) => {
  let mode = 'subnet'
  await hardware(page, { value: 0 }, (body) => {
    body.links = [{ kind: 'UB', from: 'a:nv0', to: 'b:nv0' }]
    body.nodes[0].metrics.ports[0].address = '198.51.100.7/21'
    body.nodes[1].metrics.ports[0].address = '198.51.102.24/21'
    if (mode === 'discovery')
      body.links.push({ kind: 'Ethernet', source: 'LLDP', from: 'a:RDMA-a/1', to: 'b:RDMA-a/1' })
    if (mode === 'offline') {
      body.nodes[1].online = false
      body.links.push({ kind: 'NVLink', from: 'a:nv0', to: 'b:nv0' })
    }
    if (mode === 'missing') {
      body.nodes[1].metrics = null
      body.nodes[1].online = false
      body.links.push({ kind: 'RDMA', from: 'a:RDMA-a/1', to: 'b:RDMA-a/1' })
    }
  })
  await page.goto('/topology')
  await expect(page.locator('.scene-path')).toHaveCount(1)
  await expect(page.locator('.scene-net')).toContainText('198.51.96.0/21')
  await page.locator('.scene-net').click()
  await expect(page.locator('.scene-info')).toContainText('直连关系与可达性未知')
  mode = 'discovery'
  await button(page, '刷新').click()
  await expect(page.locator('.scene-net')).toContainText('双端 LLDP')
  await expect(page.locator('.scene-info')).toHaveCount(0)
  mode = 'offline'
  await button(page, '刷新').click()
  await expect(page.locator('.scene-path')).toHaveAttribute('data-active', 'false')
  await expect(page.locator('.scene-net')).toContainText('端点异常')
  mode = 'missing'
  await button(page, '刷新').click()
  await expect(page.locator('.scene-path')).toHaveCount(0)
  await expect(page.locator('.scene-net')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '全屏展示').click()
  await expect(page.locator('.scene-full')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.scene-full')).toHaveCount(0)
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).resolves.toBe(true)
})

test('without WebGL the catalog and selection remain usable', async ({ page }) => {
  await hardware(page, { value: 0 })
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args)
    }
  })
  await page.goto('/topology')
  await expect(page.getByRole('status')).toContainText('3D 渲染不可用')
  await expect(button(page, '主板 2D')).toHaveAttribute('aria-pressed', 'true')
  await unit(page, 'b:nv0').locator('.unit-action').click()
  await button(page, '逻辑拓扑').click()
  await expect(unit(page, 'b:nv0').locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
})

test('3D keeps independent endpoints across a multi-node fabric and respects filters', async ({
  page,
}) => {
  await hardware(page, { value: 0 }, (body) => {
    const remote = structuredClone(body.nodes[0])
    remote.id = 'gamma'
    remote.name = 'Node-c'
    body.nodes.push(remote)
    for (const n of body.nodes) {
      n.metrics.ports[0].address = null
      n.metrics.board.slots.push({
        kind: 'slot',
        label: 'IO 9',
        state: 'installed',
        bus: null,
        source: 'SMBIOS',
      })
      n.metrics.ports.push({ kind: 'URMA', name: 'port-ub', connector: 1, state: 'ACTIVE', numa: 1 })
      n.metrics.resources.push({ group: 'URMA', key: 'URMA-port-ub', label: 'port-ub' })
    }
    body.links.push(
      { kind: 'UB', from: 'b:URMA-port-ub', to: 'gamma:URMA-port-ub' },
      { kind: 'UB', from: 'gamma:URMA-port-ub', to: 'b:URMA-port-ub' },
      { kind: 'NVLink', from: 'a:nv0', to: 'gamma:nv0' },
    )
  })
  await page.goto('/topology')
  await expect(page.locator('.scene-node')).toHaveCount(3)
  await expect(page.locator('.scene-path')).toHaveCount(3)
  await button(page, '全屏展示').click()
  await page.locator('.scene-net').filter({ hasText: 'UB' }).click()
  const info = page.locator('.scene-info')
  await expect(info).toContainText('Node-c')
  await expect(info).toContainText('Node-b')
  await expect(info).not.toContainText('Node-a')
  await button(page, 'Node-c port-ub 详情').click()
  await expect(page.locator('aside')).toContainText('IO 9')
  await button(page, '关闭详情').click()
  await page.getByLabel('搜索资源').fill('Node-b')
  await expect(page.locator('.scene-path')).toHaveCount(0)
  await expect(page.locator('.scene-node')).toHaveCount(1)
  await expect(info).toHaveCount(0)
})

test('3D stacks chassis vertically, pans without picking and keeps the view through sampling', async ({
  page,
}) => {
  const revision = { value: 0 }
  await hardware(page, revision)
  await page.goto('/topology')
  const nodes = page.locator('.scene-stack')
  const locations = () =>
    nodes.evaluateAll((tags) =>
      tags.map((tag) => {
        const box = tag.getBoundingClientRect()
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      }),
    )
  await expect(nodes).toHaveCount(2)
  await expect(nodes.first()).toContainText('Node-a')
  const [first, second] = await locations()
  expect(first.x).toBeCloseTo(second.x, 0)
  expect(second.y - first.y).toBeGreaterThan(100)
  const viewport = page.locator('.scene-stage')
  const bounds = await viewport.boundingBox()
  const { mouse } = page
  async function drag(button, dx, dy) {
    const x = bounds.x + bounds.width * 0.53
    const y = bounds.y + bounds.height * 0.4
    await mouse.move(x, y)
    await mouse.down({ button })
    await mouse.move(x + dx, y + dy, { steps: 5 })
    await mouse.up({ button })
  }
  await drag('left', 80, 32)
  await expect.poll(async () => (await locations())[0]?.x).toBeCloseTo(first.x + 80, 0)
  const [a, b] = await locations()
  expect(a.y).toBeCloseTo(first.y + 32, 0)
  expect(b.y).toBeCloseTo(second.y + 32, 0)
  await expect(page.locator('.scene-info')).toHaveCount(0)
  revision.value = 1
  await button(page, '刷新').click()
  await expect.poll(async () => (await locations())[0]?.x).toBeCloseTo(a.x, 0)
  await drag('right', 55, -15)
  await expect.poll(async () => Math.abs((await locations())[0].x - a.x)).toBeGreaterThan(4)
  await button(page, '复位').click()
  await expect.poll(async () => (await locations())[0]?.x).toBeCloseTo(first.x, 0)
  await button(page, '收拢机柜').click()
  await expect
    .poll(async () => {
      const [upper, lower] = await locations()
      return lower.y - upper.y
    })
    .toBeLessThan((second.y - first.y) * 0.8)
  await button(page, '展开机柜').click()
  await button(page, '俯视').click()
  await expect(page.getByLabel('聚焦节点')).toHaveValue('a')
  await expect(nodes).toHaveCount(1)
  await page.getByLabel('聚焦节点').selectOption('')
  await expect(nodes).toHaveCount(2)
  await expect(page.locator('.scene-net')).toHaveCount(1)
})

test('3D groups multi-port adapters, separates onboard functions and exposes only reported ports', async ({
  page,
}) => {
  let connected = true
  await hardware(page, { value: 0 }, (body) => {
    const [a, b] = body.nodes.map((node) => node.metrics)
    a.ports.forEach((p, i) => {
      p.bus = '0000:30:01.' + i
      p.connector = a.board.slots.length
      a.board.slots.push({ label: 'LAN' + i, kind: 'onboard', bus: p.bus, state: 'installed' })
      a.board.functions.push({ kind: 'network', bus: p.bus, driver: 'test_lom' })
    })
    b.board.slots.push({ label: 'Riser 6', kind: 'slot', state: 'installed' })
    for (const p of b.ports) p.connector = 1
    if (!connected) return
    a.board.slots.push({ label: 'Riser 4', kind: 'slot', state: 'installed' })
    for (const [m, names] of [
      [a, ['fabric', 'fabric/1']],
      [b, ['fabric']],
    ]) {
      for (const name of names) {
        m.ports.push({ kind: 'URMA', name, state: 'ACTIVE', connector: m === a ? 3 : null })
        m.resources.push({ group: 'URMA', key: 'URMA-' + name, label: name })
      }
    }
    body.links.push({ kind: 'UB', from: 'a:URMA-fabric/1', to: 'b:URMA-fabric' })
  })
  await page.goto('/topology')
  const select = page.getByLabel('聚焦节点')
  const cards = select.locator('optgroup option')
  const panel = page.locator('.scene-info')
  await expect(cards).toHaveCount(4)
  await expect(page.locator('.scene-path[data-kind=UB]')).toHaveCount(1)
  await select.selectOption({ label: 'Node-a · RDMA 板载网口 · LAN0 / LAN1' })
  await expect(panel).toContainText('test_lom')
  await expect(panel.locator('.board-pad')).toHaveCount(2)
  await expect(unit(page, 'a:RDMA-b/1').locator('.unit-action')).toBeDisabled()
  await expect(page.locator('.scene-net')).toHaveCount(0)
  await select.selectOption({ label: 'Node-b · RDMA 网卡 · Riser 6' })
  await expect(panel).toContainText('插卡')
  await expect(panel.locator('.board-pad')).toHaveCount(2)
  await select.selectOption({ label: 'Node-b · UB · fabric' })
  await expect(panel).toContainText('物理位置和形态未知')
  await select.selectOption({ label: 'Node-a · UB 网卡 · Riser 4' })
  await expect(panel).toContainText('URMA')
  await expect(panel.locator('.board-pad')).toHaveCount(2)
  await unit(page, 'a:URMA-fabric/1').locator('.unit-action').click()
  await button(page, '返回整机').click()
  await expect(select).toHaveValue('a')
  await page.locator('.scene-node').click()
  await panel.locator('summary').filter({ hasText: '网卡与接口模块' }).click()
  await panel.getByRole('button', { name: 'UB 网卡 · Riser 4' }).click()
  await button(page, '单独查看网卡').click()
  await expect(unit(page, 'a:URMA-fabric/1').locator('.unit-action')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await button(page, '清空').click()
  connected = false
  await button(page, '刷新').click()
  await expect(cards).toHaveCount(2)
  await expect(select).toHaveValue('')
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.scene-node')).toHaveCount(2)
  await expect(page.locator('.scene-path[data-kind=UB]')).toHaveCount(0)
})

test('3D follows the runtime IO catalogue and requires reciprocal live physical links', async ({
  page,
}) => {
  let paired = true
  await hardware(page, { value: 0 }, (body) => {
    body.nodes.forEach(({ metrics: m }, index) => {
      m.board.product = 'Modular'
      m.board.slots[0].label = 'PCIe SLOT9'
      m.gpus[0].width = 8
      m.ports.push({
        kind: 'URMA',
        name: 'fabric',
        state: 'ACTIVE',
        controller: 7,
        physicalPorts: [
          { index: 3, state: 'DOWN', capacityMbps: 200000 },
          {
            index: 2,
            state: 'UP',
            nominalMbps: 100000,
            local: index ? 'beta' : 'alpha',
            peer: index ? (paired ? 'alpha' : 'none') : 'beta',
          },
          { index: 4, state: 'UNKNOWN' },
          { index: 6, state: 'UP' },
          { index: 8, state: 'DOWN' },
        ],
      })
      m.resources.push({ group: 'URMA', key: 'URMA-fabric', label: 'fabric' })
    })
  })
  const io = [
    { name: 'IO-A', slots: [9], root: '03.0', socket: 0 },
    { name: 'IO-B', slots: [12], root: '04.0', socket: 1, controller: 7, panel: [6, 2, 3, 4] },
  ]
  await page.route('**/static/boards.json', (route) =>
    route.fulfill({ json: [{ product: 'Modular', chassisU: 2, tiles: [], io }] }),
  )
  await page.goto('/topology')
  await expect(page.locator('.scene-path[data-kind=UB]')).toHaveCount(1)
  await page.getByLabel('聚焦节点').selectOption({ label: 'Node-a · UB c7' })
  const info = page.locator('.scene-info')
  await expect(info).toContainText('IO-B')
  const rows = info.locator('.port-line')
  await expect(rows.locator('b')).toHaveText(['M6', 'M2', 'M3', 'M4'])
  await expect(rows.nth(1)).toContainText('已连接100 Gb/s标称双端已确认')
  await expect(rows.nth(2)).toContainText('未连接200 Gb/s能力')
  await expect(rows.nth(3)).toContainText('状态未知速率未知')
  await expect(info.locator('.board-pad')).toHaveCount(1)
  paired = false
  await button(page, '刷新').click()
  await expect(page.locator('.scene-path[data-kind=UB]')).toHaveCount(0)
  await expect(rows.nth(1)).not.toContainText('双端已确认')
  await expect(rows.nth(1)).toContainText('已连接')
  await button(page, '返回整机').click()
  await page.locator('.scene-node').click()
  await info.locator('summary').filter({ hasText: 'GPU' }).click()
  await info.getByRole('button', { name: /test GPU/ }).click()
  await expect(info).toContainText('IO-A')
  await expect(info).toContainText('×8')
  await expect(info.locator('.gpu-stats')).toContainText('显存')
})

test('3D lists PCI functions once and keeps an integrated accelerator out of the GPU calendar', async ({
  page,
}) => {
  await hardware(page, { value: 0 }, (body) => {
    const m = body.nodes[0].metrics
    m.board.functions = [
      { kind: 'accelerator', driver: 'hisi_zip', bus: '0002:12:00.0', numa: 4, width: 1, gtps: 2.5 },
      { kind: 'display', driver: 'hibmc-drm', bus: '0002:12:01.0', numa: 5 },
      { kind: 'storage', driver: 'nvme', bus: m.board.drives[0].bus },
      { kind: 'display', driver: 'gpu', bus: m.gpus[0].bus, connector: 0 },
    ]
  })
  await page.goto('/topology')
  await page.locator('.scene-node').first().click()
  const info = page.locator('.scene-info')
  await info.locator('summary').filter({ hasText: '其他 PCIe 功能 · 2' }).click()
  await expect(info.getByRole('button', { name: /BMC 显示控制器/ })).toBeVisible()
  await info.getByRole('button', { name: /ZIP 压缩加速器/ }).click()
  await expect(info).toContainText('hisi_zip')
  await expect(info).toContainText('NUMA 4')
  await expect(info).toContainText('PCIe 1.0 ×1')
  await expect(info.locator('.board-pad')).toHaveCount(0)
})

function multiport(body) {
  body.links = []
  body.nodes.forEach(({ id, metrics: m }, i) => {
    m.board.slots.push({ kind: 'slot', label: 'PCIe SLOT8', state: 'installed', source: 'SMBIOS' })
    for (const [index, p] of m.ports.entries()) {
      Object.assign(p, {
        bus: '0000:41:00.' + index,
        connector: 1,
        portName: 'p' + index,
        state: 'ACTIVE',
        speed: index ? 100000 : 200000,
        linkLayer: 'Ethernet',
        rx: 1024,
        tx: 4096,
        address: null,
      })
      m.board.functions.push({
        kind: 'network',
        vendor: '0x15b3',
        device: '0x1021',
        driver: 'mlx5_core',
        bus: p.bus,
        connector: 1,
      })
      m.resources.find((r) => r.key === 'RDMA-' + p.name).down = false
    }
    const physicalPorts = [6, 0, 2, 7].map((index, j) => ({
      index,
      state: j === 3 ? 'DOWN' : 'UP',
      capacityMbps: 400000,
      ...(j < 2 ? { local: id + j, peer: (i ? 'a' : 'b') + (1 - j), nominalMbps: 200000 } : {}),
    }))
    m.ports.push({
      kind: 'URMA',
      name: 'test-card',
      numa: 0,
      controller: 9,
      state: 'ACTIVE',
      physicalPorts,
    })
    m.resources.push({ group: 'URMA', key: 'URMA-test-card', label: 'test-card' })
  })
}

test('each UB jack and RDMA port has its own trace across views, without changing the booking unit', async ({
  page,
}) => {
  let online = true
  await hardware(page, { value: 0 }, (body) => {
    multiport(body)
    body.links = [
      { kind: 'Ethernet', source: 'LLDP', from: 'a:RDMA-a/1', to: 'b:RDMA-b/1' },
      { kind: 'RDMA', from: 'a:RDMA-b/1', to: 'b:RDMA-a/1' },
      { kind: 'UB', from: 'a:URMA-test-card', to: 'b:URMA-test-card', fromPort: 6, toPort: 0 },
    ]
    if (!online) body.nodes[1].online = false
  })
  await page.goto('/')
  const ub = unit(page, 'a:URMA-test-card')
  await expect(ub.locator('.socket-value small')).toHaveText(['M6', 'M0', 'M2', 'M7'])
  await expect(ub).toContainText('3/4')
  await expect(unit(page, 'a:nv0').locator('.gpu-die')).toBeVisible()
  await expect(unit(page, 'a:disk-root').locator('.disk-reading')).toBeVisible()
  await expect(unit(page, 'a:RDMA-b/1').locator('.flow-values')).toContainText('4K/s')
  await ub.locator('.unit-action').click()
  await button(page, '拓扑').click()
  await expect(page.locator('.scene-ports [data-jack]')).toHaveCount(12)
  await expect(page.locator('.scene-path[data-kind=UB]')).toHaveCount(2)
  await expect(page.locator('.scene-path[data-kind=RDMA]')).toHaveCount(2)
  await expect(page.locator('.loose-ports button')).toHaveCount(2)
  await page.locator('[data-jack="a:RDMA-a/1"]').click()
  const info = page.locator('.scene-info')
  await expect(info.locator('.port-line')).toHaveCount(2)
  await expect(info.locator('.port-line.current')).toContainText('200 Gb/s')
  await expect(info.locator('.port-line.current')).toContainText('Node-b · b/1 · p1')
  await expect(info.locator('.port-line.current')).toContainText('双端已确认')
  await info.locator('.port-line.current .link').click()
  await expect(page.locator('.scene-ports .highlight')).toHaveCount(2)
  await expect(info).toContainText('双端 LLDP')
  await button(page, '关闭模型详情').click()
  await button(page, 'RDMA').click()
  await expect(page.locator('.scene-path')).toHaveCount(2)
  await button(page, '逻辑拓扑').click()
  const map = page.locator('.patch-map')
  await expect(map.locator('[data-socket]')).toHaveCount(4)
  await map.locator('[data-socket="a:RDMA-a/1"]').click()
  await expect(map.locator('.patch-lines .traced')).toHaveCount(1)
  await expect(map.locator('.traced[data-socket="b:RDMA-b/1"]')).toHaveCount(1)
  await expect(page.locator('.patch-detail')).toContainText('Node-b · b/1 · p1')
  await button(page, '全部互联').click()
  await expect(map.locator('[data-socket]')).toHaveCount(12)
  await expect(map.locator('[data-scope=local]')).toHaveCount(2)
  await expect(map.locator('[data-scope=direct]')).toHaveCount(4)
  await map.locator('[data-socket="a:URMA-test-card/M0"]').click()
  await expect(map.locator('.traced[data-socket="b:URMA-test-card/M6"]')).toHaveCount(1)
  await expect(page.locator('.patch-detail')).toContainText('双端 UBSE')
  await expect(ub.locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '主板 2D').click()
  await expect(ub.locator('.pcb-jacks small')).toHaveText(['M6', 'M0', 'M2', 'M7'])
  await expect(ub.locator('.unit-action')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '逻辑拓扑').click()
  await map.locator('[data-socket="a:URMA-test-card/M0"]').click()
  await expect(page.locator('.patch-detail')).toContainText('双端 UBSE')
  online = false
  await button(page, '刷新').click()
  await expect(map.locator('[data-scope=direct]')).toHaveCount(2)
  await expect(map.locator('.faulty')).toHaveCount(2)
  await expect(page.locator('.patch-detail')).not.toContainText('双端 UBSE')
  await button(page, '清空').click()
})

test('passive switch neighbors, ambiguous port IDs and unpaired carriers stay distinct', async ({
  page,
}) => {
  let mode = 'bridge'
  await hardware(page, { value: 0 }, (body) => {
    body.links = []
    body.nodes.forEach(({ metrics: m }, i) => {
      const port = m.ports[0]
      port.address = null
      port.bridge =
        mode === 'none' ? undefined : { id: 'switch', port: mode === 'shared' ? 'x' : 'x' + i }
    })
  })
  await page.goto('/topology')
  await expect(page.locator('.scene-path')).toHaveCount(1)
  await expect(page.locator('.scene-path')).toContainText('LLDP 桥接邻居')
  await expect(page.locator('.scene-path')).toHaveAttribute('data-kind', 'RDMA')
  await page.locator('.scene-path .wire-name').click()
  await expect(page.locator('.scene-info')).toContainText('独立端口')
  mode = 'shared'
  await button(page, '刷新').click()
  await expect(page.locator('.scene-path')).toHaveCount(0)
  await expect(page.locator('.scene-info')).toHaveCount(0)
  await expect(page.locator('.loose-ports button[data-kind=RDMA]')).toHaveCount(2)
  await page.locator('.loose-ports button').first().click()
  await expect(page.locator('.scene-info')).toContainText('本端已连接')
  await expect(page.locator('.scene-info')).not.toContainText('Node-b')
  mode = 'none'
  await button(page, '刷新').click()
  await button(page, '逻辑拓扑').click()
  await expect(page.locator('.patch-lines [data-scope=local]')).toHaveCount(2)
  await expect(page.locator('.patch-lines [data-scope=direct]')).toHaveCount(0)
  await expect(page.locator('.patch-lines [data-scope=segment]')).toHaveCount(0)
})
