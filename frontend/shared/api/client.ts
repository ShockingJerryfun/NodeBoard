export function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}
export const request = async (path: string, init?: RequestInit): Promise<unknown> => {
  const ctrl = new AbortController()
  const timeout = window.setTimeout(() => ctrl.abort(), 8000)
  try {
    const r = await fetch('/api/v1/' + path, { cache: 'no-store', signal: ctrl.signal, ...init })
    const body: unknown = await r.json()
    if (r.status === 401 && path !== 'login' && path !== 'admin/password')
      window.dispatchEvent(new Event('nodeboard-expired'))
    if (!r.ok)
      throw new Error(record(body) && typeof body.error === 'string' ? body.error : '服务暂不可用')
    return body
  } finally {
    window.clearTimeout(timeout)
  }
}
