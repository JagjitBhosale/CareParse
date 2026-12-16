import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorText } from '../services/api'
import type { Row } from '../types'
import { toast } from 'sonner'
import { useState } from 'react'
export function useData<T = Row>(url: string, interval = false) {
  return useQuery<T>({
    queryKey: [url],
    queryFn: async () => (await api.get(url)).data,
    enabled: !!url,
    refetchInterval: interval ? 10000 : false,
  })
}
export function useAction() {
  const cache = useQueryClient(),
    [busy, set] = useState(false)
  async function act(fn: () => Promise<unknown>, message = 'Saved') {
    if (busy) return
    set(true)
    try {
      await fn()
      await cache.invalidateQueries()
      if (message) toast.success(message)
      return true
    } catch (e) {
      toast.error(errorText(e))
      return false
    } finally {
      set(false)
    }
  }
  return { act, busy }
}
