import axios from 'axios'
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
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
  return c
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
