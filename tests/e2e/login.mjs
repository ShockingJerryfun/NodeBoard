import { expect } from '@playwright/test'
export async function login(page, name = '访客', staff = 'T300') {
  const response = await page.request.post('/api/v1/login', {
    data: { name, staff },
    headers: { Origin: 'http://127.0.0.1:18529' },
  })
  expect(response.status()).toBe(200)
}
