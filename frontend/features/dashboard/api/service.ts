import { isState } from './decoders'
import { request } from '@/shared/api/client'
export async function load() {
  const v = await request('state')
  if (!isState(v)) throw new Error('数据格式有误')
  return v
}
