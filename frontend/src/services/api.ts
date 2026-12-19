import axios from 'axios'
import type { User } from '../types'

const baseURL = (import.meta.env.VITE_API_URL || '/api').trim().replace(/\/+$/, '')
export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'X-CareParse': '1' },
})
let token = '',
  refreshing: Promise<void> | undefined
export function setToken(t: string) {
  token = t
}
api.interceptors.request.use((c) => {
  if (token) c.headers.Authorization = 'Bearer ' + token
  if (c.url?.startsWith('/auth/') && !c.timeout) {
    // A sleeping Render instance may still be starting on the first public request.
    c.timeout = c.url === '/auth/options' || c.url === '/auth/demo' ? 75000 : 20000
  }
  return c
})
function isSession(value: unknown): value is User {
  if (!value || typeof value !== 'object') return false
  const user = value as Partial<User>
  return (
    typeof user.id === 'string' &&
    typeof user.name === 'string' &&
    typeof user.org === 'string' &&
    typeof user.organization === 'string' &&
    typeof user.demo === 'boolean' &&
    ['ADMIN', 'REVIEWER', 'STAFF'].includes(user.role ?? '') &&
    Array.isArray(user.memberships) &&
    user.memberships.every((m) => typeof m?.id === 'string' && typeof m?.name === 'string')
  )
}

// Static hosts can return the SPA shell with HTTP 200 for a missing API route.
// Never let a page, or an unexpected JSON envelope, become an active session.
api.interceptors.response.use((response) => {
  const { data, config, headers } = response
  const path = config.url
  if (
    String(headers['content-type']).toLowerCase().includes('text/html') ||
    (path === '/auth/me' && !isSession(data)) ||
    (path === '/auth/options' && typeof data?.demo !== 'boolean') ||
    (path &&
      ['/auth/login', '/auth/register', '/auth/demo', '/auth/refresh', '/auth/switch'].includes(
        path,
      ) &&
      (typeof data?.token !== 'string' || !data.token))
  ) {
    throw new Error('Unexpected response from the CareParse API. Check the server connection.')
  }
  return response
})
export function renew() {
  return (refreshing ??= api
    .post('/auth/refresh')
    .then((r) => setToken(r.data.token))
    .finally(() => {
      refreshing = undefined
    }))
}
api.interceptors.response.use(
  (r) => r,
  async (e) => {
    const c = e.config
    if (
      e.response?.status === 401 &&
      c &&
      !c.retried &&
      (!c.url.startsWith('/auth/') || c.url === '/auth/me')
    ) {
      c.retried = true
      const hadToken = !!token
      try {
        await renew()
      } catch {
        setToken('')
        if (hadToken) window.dispatchEvent(new Event('signed-out'))
        throw e
      }
      return api(c)
    }
    throw e
  },
)
export const errorText = (e: any) =>
  e.response?.data?.error || e.message || 'Could not complete the request'
