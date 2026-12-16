import { createContext, useContext } from 'react'
import type { User } from '../types'
export const Session = createContext<User>(null!)
export function useSession() {
  const user = useContext(Session)
  return { ...user, admin: user.role === 'ADMIN', canReview: user.role !== 'STAFF' }
}
