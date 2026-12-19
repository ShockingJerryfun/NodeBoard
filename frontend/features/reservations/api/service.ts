import { record, request } from '@/shared/api/client'
export async function reserve(payload: object, action = '') {
  const r = await request('reservations' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(payload),
  })
  if (
    !record(r) ||
    (action === '/batch' ? !Array.isArray(r.ids) || !r.ids.length : typeof r.id !== 'number')
  )
    throw new Error('请刷新预约列表确认结果')
}
